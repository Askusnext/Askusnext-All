import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { EventEmitter } from 'events';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import type { AuthUser } from '../common/access';
import { User } from '../identity/identity.entities';
import { StorageService } from '../storage/storage.service';
import { toTmsRole, type TmsRole } from '../solutions/tms-role';
import {
  attachmentRule, canUseChat, chatKeyPattern, directKeyOf, EDIT_WINDOW_MS, iceServers, MAX_BODY, MAX_GROUP_MEMBERS,
} from './chat.access';
import { CallRegistry, type ActiveCallInfo, type EndedCall } from './chat.calls';
import { ChatAttachment, ChatConversation, ChatMember, ChatMessage } from './chat.entities';

/** In-process pipe from the services to the live connections (single API instance by design, like presence). */
@Injectable()
export class ChatBus extends EventEmitter {
  push(users: string[], msg: Record<string, unknown>) {
    if (users.length) this.emit('push', users, msg);
  }
}

export interface PersonView { id: string; name: string; role: TmsRole }
export interface MessageView {
  id: string; conversationId: string; senderId: string | null; senderName: string; kind: ChatMessage['kind'];
  body: string | null; attachment: Omit<ChatAttachment, 'key'> | null; meta: ChatMessage['meta']; createdAt: string; deleted: boolean;
  editedAt: string | null;
}
export interface ConversationView {
  id: string; kind: ChatConversation['kind']; title: string | null; createdById: string; members: PersonView[];
  lastMessage: MessageView | null; unread: number; lastMessageAt: string; activeCall: ActiveCallInfo | null;
  /** When each member last read the conversation; someone who has not opened it since joining is left out. */
  reads: Record<string, string>;
}

const STAFF_ROLES_SQL = `u.roles ~ '(^|,)(SUPER_ADMIN|ADMIN|EMPLOYEE)(,|$)'`;
const nameOf = (u: Pick<User, 'fullName' | 'email' | 'mobile'>) => u.fullName ?? u.email ?? u.mobile ?? 'User';
const personOf = (u: User): PersonView => ({ id: u.id, name: nameOf(u), role: toTmsRole(u.roles) });
const isManager = (role: TmsRole) => role === 'SuperAdmin' || role === 'Admin';
const clean = (s: string | undefined | null, max: number) => (s ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);

export function messageView(m: ChatMessage): MessageView {
  const gone = m.deletedAt !== null;
  return {
    id: m.id, conversationId: m.conversationId, senderId: m.senderId, senderName: m.senderName, kind: gone ? 'text' : m.kind,
    body: gone ? null : m.body,
    attachment: gone || !m.attachment ? null : { fileName: m.attachment.fileName, size: m.attachment.size, contentType: m.attachment.contentType, kind: m.attachment.kind },
    meta: gone ? null : m.meta, createdAt: m.createdAt.toISOString(), deleted: gone,
    editedAt: gone || !m.editedAt ? null : m.editedAt.toISOString(),
  };
}

@Injectable()
export class ChatService {
  constructor(
    @InjectRepository(ChatConversation) private readonly convs: Repository<ChatConversation>,
    @InjectRepository(ChatMember) private readonly members: Repository<ChatMember>,
    @InjectRepository(ChatMessage) private readonly messages: Repository<ChatMessage>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectDataSource() private readonly db: DataSource,
    private readonly storage: StorageService,
    private readonly bus: ChatBus,
    private readonly calls: CallRegistry,
  ) {}

  // ───────────────────────── who may chat ─────────────────────────

  /** The signed-in person as the database knows them now. Roles are read here, never trusted from the token. */
  async viewer(actor: Pick<AuthUser, 'id'>): Promise<PersonView> {
    const u = await this.users.findOne({ where: { id: actor.id } });
    if (!u || !u.isActive || u.approvalStatus !== 'APPROVED' || !canUseChat(u)) throw new ForbiddenException('Team chat is only for Askus staff.');
    return personOf(u);
  }

  /** Active, approved staff (Super Admin, Admin, Employee) among these ids; anyone else is simply not returned. */
  private async eligible(ids: string[]): Promise<User[]> {
    if (!ids.length) return [];
    const rows = await this.users.createQueryBuilder('u').where('u.id IN (:...ids)', { ids }).andWhere('u.isActive = true').andWhere(`u.approvalStatus = 'APPROVED'`).andWhere(STAFF_ROLES_SQL).getMany();
    return rows.filter((u) => canUseChat(u));
  }

  async people(actor: AuthUser, q?: string): Promise<PersonView[]> {
    await this.viewer(actor);
    const qb = this.users.createQueryBuilder('u').where('u.isActive = true').andWhere(`u.approvalStatus = 'APPROVED'`).andWhere(STAFF_ROLES_SQL).andWhere('u.id <> :me', { me: actor.id });
    const term = clean(q, 80);
    if (term) qb.andWhere(`(u.fullName ILIKE :t OR u.email ILIKE :t)`, { t: `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%` });
    const rows = await qb.orderBy('u.fullName', 'ASC', 'NULLS LAST').take(300).getMany();
    return rows.filter((u) => canUseChat(u)).map(personOf);
  }

  async iceServers(actor: AuthUser) {
    return { iceServers: await iceServers(actor.id) };
  }

  // ───────────────────────── membership ─────────────────────────

  async memberIds(conversationId: string): Promise<string[]> {
    return (await this.members.find({ where: { conversationId }, select: { userId: true } })).map((m) => m.userId);
  }

  async isMember(conversationId: string, userId: string) {
    return this.members.existsBy({ conversationId, userId });
  }

  private async mine(conversationId: string, userId: string) {
    const conversation = await this.convs.findOneBy({ id: conversationId });
    const member = conversation ? await this.members.findOneBy({ conversationId, userId }) : null;
    // A conversation you are not in looks exactly like one that does not exist.
    if (!conversation || !member) throw new NotFoundException('Conversation not found');
    return { conversation, member };
  }

  /** For the live connection: the details a call needs about a conversation the person belongs to. */
  /** Whether this person may be added to a call: the same staff who may use chat at all. */
  async canBeCalled(userId: string) {
    return /^[0-9a-f-]{36}$/i.test(userId) && (await this.eligible([userId])).length > 0;
  }

  async callContext(userId: string, conversationId: string) {
    const { conversation } = await this.mine(conversationId, userId);
    return { memberIds: await this.memberIds(conversationId), title: conversation.title, isGroup: conversation.kind === 'group' };
  }

  // ───────────────────────── conversations ─────────────────────────

  async list(actor: AuthUser): Promise<ConversationView[]> {
    await this.viewer(actor);
    const mine = await this.members.find({ where: { userId: actor.id } });
    if (!mine.length) return [];
    const ids = mine.map((m) => m.conversationId);
    const [convs, allMembers] = await Promise.all([
      this.convs.find({ where: { id: In(ids) }, order: { lastMessageAt: 'DESC' } }),
      this.members.find({ where: { conversationId: In(ids) } }),
    ]);
    const people = new Map((await this.users.find({ where: { id: In([...new Set(allMembers.map((m) => m.userId))]) } })).map((u) => [u.id, personOf(u)] as const));
    const last = await this.db.query<Record<string, unknown>[]>(
      `SELECT DISTINCT ON (conversation_id) * FROM solutions.chat_messages WHERE conversation_id = ANY($1) ORDER BY conversation_id, created_at DESC`, [ids],
    );
    const lastBy = new Map(last.map((r) => [r.conversation_id as string, this.fromRow(r)] as const));
    const unread = await this.db.query<{ conversation_id: string; n: string }[]>(
      `SELECT m.conversation_id, count(*)::text AS n FROM solutions.chat_messages m
         JOIN solutions.chat_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = $1
        WHERE m.conversation_id = ANY($2) AND m.created_at > cm.last_read_at AND m.deleted_at IS NULL AND m.sender_id IS DISTINCT FROM $1
        GROUP BY m.conversation_id`, [actor.id, ids],
    );
    const unreadBy = new Map(unread.map((r) => [r.conversation_id, Number(r.n)] as const));
    return convs.map((c) => ({
      id: c.id, kind: c.kind, title: c.title, createdById: c.createdById,
      members: allMembers.filter((m) => m.conversationId === c.id).flatMap((m) => (people.get(m.userId) ? [people.get(m.userId)!] : [])),
      lastMessage: lastBy.get(c.id) ? messageView(lastBy.get(c.id)!) : null,
      unread: unreadBy.get(c.id) ?? 0, lastMessageAt: c.lastMessageAt.toISOString(), activeCall: this.calls.activeFor(c.id),
      reads: Object.fromEntries(allMembers.filter((m) => m.conversationId === c.id && m.lastReadAt > m.joinedAt).map((m) => [m.userId, m.lastReadAt.toISOString()])),
    }));
  }

  private fromRow(r: Record<string, unknown>): ChatMessage {
    return Object.assign(new ChatMessage(), {
      id: r.id, conversationId: r.conversation_id, senderId: r.sender_id, senderName: r.sender_name, kind: r.kind, body: r.body,
      attachment: r.attachment, meta: r.meta, createdAt: new Date(r.created_at as string), deletedAt: r.deleted_at ? new Date(r.deleted_at as string) : null,
      editedAt: r.edited_at ? new Date(r.edited_at as string) : null,
    });
  }

  async one(actor: AuthUser, id: string): Promise<ConversationView> {
    const found = (await this.list(actor)).find((c) => c.id === id);
    if (!found) throw new NotFoundException('Conversation not found');
    return found;
  }

  async openDirect(actor: AuthUser, userId: string): Promise<ConversationView> {
    await this.viewer(actor);
    if (userId === actor.id) throw new BadRequestException('Pick someone else to chat with.');
    if (!(await this.eligible([userId])).length) throw new BadRequestException('That person is not an active staff member.');
    const directKey = directKeyOf(actor.id, userId);
    let conv = await this.convs.findOneBy({ directKey });
    if (!conv) {
      try {
        conv = await this.db.transaction(async (m) => {
          const c = await m.getRepository(ChatConversation).save(m.getRepository(ChatConversation).create({ kind: 'direct', createdById: actor.id, directKey, title: null }));
          await m.getRepository(ChatMember).save([actor.id, userId].map((id) => m.getRepository(ChatMember).create({ conversationId: c.id, userId: id, role: 'member' })));
          return c;
        });
      } catch {
        conv = await this.convs.findOneBy({ directKey }); // the other person opened it at the same moment
        if (!conv) throw new BadRequestException('Could not open the chat.');
      }
      this.bus.push([actor.id, userId], { type: 'conversation:new', conversationId: conv.id });
    }
    return this.one(actor, conv.id);
  }

  async createGroup(actor: AuthUser, title: string, memberIds: string[]): Promise<ConversationView> {
    await this.viewer(actor);
    const name = clean(title, 120);
    if (!name) throw new BadRequestException('Give the group a name.');
    const others = [...new Set(memberIds)].filter((id) => id !== actor.id);
    if (!others.length) throw new BadRequestException('Add at least one other person.');
    if (others.length + 1 > MAX_GROUP_MEMBERS) throw new BadRequestException(`A group can have at most ${MAX_GROUP_MEMBERS} people.`);
    if ((await this.eligible(others)).length !== others.length) throw new BadRequestException('One of the people picked is not an active staff member.');
    const conv = await this.db.transaction(async (m) => {
      const c = await m.getRepository(ChatConversation).save(m.getRepository(ChatConversation).create({ kind: 'group', createdById: actor.id, directKey: null, title: name }));
      await m.getRepository(ChatMember).save([actor.id, ...others].map((id) => m.getRepository(ChatMember).create({ conversationId: c.id, userId: id, role: id === actor.id ? 'owner' : 'member' })));
      return c;
    });
    await this.system(conv.id, `${(await this.viewer(actor)).name} created the group`);
    this.bus.push([actor.id, ...others], { type: 'conversation:new', conversationId: conv.id });
    return this.one(actor, conv.id);
  }

  async rename(actor: AuthUser, id: string, title: string) {
    const me = await this.viewer(actor);
    const { conversation, member } = await this.mine(id, actor.id);
    if (conversation.kind !== 'group') throw new BadRequestException('Only a group can be renamed.');
    if (member.role !== 'owner' && !isManager(me.role)) throw new ForbiddenException('Only the group owner or an Admin can rename it.');
    const name = clean(title, 120);
    if (!name) throw new BadRequestException('Give the group a name.');
    conversation.title = name;
    await this.convs.save(conversation);
    await this.system(id, `${me.name} renamed the group to "${name}"`);
    this.bus.push(await this.memberIds(id), { type: 'conversation:updated', conversationId: id });
    return this.one(actor, id);
  }

  async addMembers(actor: AuthUser, id: string, userIds: string[]) {
    const me = await this.viewer(actor);
    const { conversation } = await this.mine(id, actor.id);
    if (conversation.kind !== 'group') throw new BadRequestException('People can only be added to a group.');
    const existing = new Set(await this.memberIds(id));
    const fresh = [...new Set(userIds)].filter((u) => !existing.has(u));
    if (!fresh.length) return this.one(actor, id);
    if (existing.size + fresh.length > MAX_GROUP_MEMBERS) throw new BadRequestException(`A group can have at most ${MAX_GROUP_MEMBERS} people.`);
    const people = await this.eligible(fresh);
    if (people.length !== fresh.length) throw new BadRequestException('One of the people picked is not an active staff member.');
    await this.members.save(fresh.map((u) => this.members.create({ conversationId: id, userId: u, role: 'member' })));
    await this.system(id, `${me.name} added ${people.map(nameOf).join(', ')}`);
    this.bus.push([...existing, ...fresh], { type: 'conversation:updated', conversationId: id });
    return this.one(actor, id);
  }

  /** Leave a group yourself, or (owner / Admin) remove someone else. */
  async removeMember(actor: AuthUser, id: string, userId: string) {
    const me = await this.viewer(actor);
    const { conversation, member } = await this.mine(id, actor.id);
    if (conversation.kind !== 'group') throw new BadRequestException('You cannot leave a one-to-one chat.');
    const self = userId === actor.id;
    if (!self && member.role !== 'owner' && !isManager(me.role)) throw new ForbiddenException('Only the group owner or an Admin can remove people.');
    const target = await this.members.findOneBy({ conversationId: id, userId });
    if (!target) throw new NotFoundException('That person is not in the group.');
    const before = await this.memberIds(id);
    await this.members.delete({ id: target.id });
    const rest = await this.members.find({ where: { conversationId: id }, order: { joinedAt: 'ASC' } });
    if (target.role === 'owner' && rest.length && !rest.some((m) => m.role === 'owner')) await this.members.update({ id: rest[0].id }, { role: 'owner' });
    const targetUser = self ? null : await this.users.findOneBy({ id: userId });
    const who = self ? me.name : targetUser ? nameOf(targetUser) : 'someone';
    if (rest.length) await this.system(id, self ? `${who} left` : `${me.name} removed ${who}`);
    this.bus.push(before, { type: 'conversation:updated', conversationId: id });
    return { ok: true };
  }

  // ───────────────────────── messages ─────────────────────────

  async history(actor: AuthUser, id: string, before?: string, limit = 40) {
    await this.viewer(actor);
    await this.mine(id, actor.id);
    const take = Math.min(100, Math.max(1, limit));
    const qb = this.messages.createQueryBuilder('m').where('m.conversationId = :id', { id });
    if (before) {
      const t = new Date(before);
      if (Number.isNaN(t.getTime())) throw new BadRequestException('Bad "before" time.');
      qb.andWhere('m.createdAt < :t', { t });
    }
    const rows = await qb.orderBy('m.createdAt', 'DESC').take(take + 1).getMany();
    return { messages: rows.slice(0, take).reverse().map(messageView), hasMore: rows.length > take };
  }

  /** Messages in one conversation whose text or file name contains the words typed, newest first. */
  async search(actor: AuthUser, id: string, q: string, limit = 50) {
    await this.viewer(actor);
    await this.mine(id, actor.id);
    const term = clean(q, 80);
    if (term.length < 2) return { messages: [] as MessageView[] };
    const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = await this.messages.createQueryBuilder('m')
      .where('m.conversationId = :id', { id })
      .andWhere('m.deletedAt IS NULL')
      .andWhere(`m.kind IN ('text', 'file')`)
      .andWhere(`(m.body ILIKE :like OR m.attachment ->> 'fileName' ILIKE :like)`, { like })
      .orderBy('m.createdAt', 'DESC').take(Math.min(100, Math.max(1, limit))).getMany();
    return { messages: rows.map(messageView) };
  }

  private async system(conversationId: string, body: string) {
    const m = await this.messages.save(this.messages.create({ conversationId, senderId: null, senderName: '', kind: 'system', body, attachment: null, meta: null }));
    await this.convs.update({ id: conversationId }, { lastMessageAt: m.createdAt });
    this.bus.push(await this.memberIds(conversationId), { type: 'message:new', message: messageView(m) });
    return m;
  }

  async send(actor: AuthUser, id: string, dto: { body?: string; attachment?: { key: string; fileName: string; size: number; contentType: string } }): Promise<MessageView> {
    const me = await this.viewer(actor);
    await this.mine(id, actor.id);
    const body = clean(dto.body, MAX_BODY);
    let attachment: ChatAttachment | null = null;
    if (dto.attachment) {
      const a = dto.attachment;
      if (!chatKeyPattern(id).test(a.key)) throw new BadRequestException('That file reference is not valid.');
      const rule = attachmentRule(a.contentType, a.size);
      if ('error' in rule) throw new BadRequestException(rule.error);
      if (!a.key.toLowerCase().endsWith(`.${rule.rule.ext}`)) throw new BadRequestException('The file type does not match its reference.');
      if (!(await this.storage.exists(a.key))) throw new BadRequestException('That file was not uploaded.');
      const used = await this.messages.createQueryBuilder('m').where(`m.attachment ->> 'key' = :k`, { k: a.key }).getExists();
      if (used) throw new BadRequestException('That file was already sent.');
      attachment = { key: a.key, fileName: clean(a.fileName.replace(/[\\/]/g, '_'), 160) || `file.${rule.rule.ext}`, size: a.size, contentType: a.contentType, kind: rule.rule.kind };
    }
    if (!body && !attachment) throw new BadRequestException('Write a message or attach a file.');
    const saved = await this.db.transaction(async (m) => {
      const msg = await m.getRepository(ChatMessage).save(m.getRepository(ChatMessage).create({
        conversationId: id, senderId: me.id, senderName: me.name, kind: attachment ? 'file' : 'text', body: body || null, attachment, meta: null,
      }));
      await m.getRepository(ChatConversation).update({ id }, { lastMessageAt: msg.createdAt });
      await m.getRepository(ChatMember).update({ conversationId: id, userId: me.id }, { lastReadAt: msg.createdAt });
      return msg;
    });
    const view = messageView(saved);
    this.bus.push(await this.memberIds(id), { type: 'message:new', message: view });
    return view;
  }

  /** Only your own last message, and only within an hour of sending it. */
  async editMessage(actor: AuthUser, messageId: string, body: string): Promise<MessageView> {
    const me = await this.viewer(actor);
    const msg = await this.messages.findOneBy({ id: messageId });
    if (!msg) throw new NotFoundException('Message not found');
    await this.mine(msg.conversationId, actor.id);
    if (msg.deletedAt) throw new BadRequestException('That message was deleted.');
    if (msg.kind === 'system' || msg.kind === 'call') throw new BadRequestException('That entry cannot be edited.');
    if (msg.senderId !== me.id) throw new ForbiddenException('You can only edit your own messages.');
    if (Date.now() - msg.createdAt.getTime() > EDIT_WINDOW_MS) throw new BadRequestException('This message is too old to edit.');
    const latest = await this.messages.createQueryBuilder('m')
      .where('m.conversationId = :id AND m.senderId = :me AND m.deletedAt IS NULL', { id: msg.conversationId, me: me.id })
        .andWhere(`m.kind IN ('text', 'file')`)
      .orderBy('m.createdAt', 'DESC').getOne();
    if (latest?.id !== msg.id) throw new BadRequestException('Only your last message can be edited.');
    const text = clean(body, MAX_BODY) || null;
    if (!text && !msg.attachment) throw new BadRequestException('Write a message.');
    if (text === msg.body) return messageView(msg);
    Object.assign(msg, { body: text, editedAt: new Date() });
    // Only while it still exists: a delete that lands at the same moment wins.
    const done = await this.messages.update({ id: msg.id, deletedAt: IsNull() }, { body: msg.body, editedAt: msg.editedAt });
    if (!done.affected) throw new BadRequestException('That message was deleted.');
    const view = messageView(msg);
    this.bus.push(await this.memberIds(msg.conversationId), { type: 'message:edited', message: view });
    return view;
  }

  async deleteMessage(actor: AuthUser, messageId: string) {
    const me = await this.viewer(actor);
    const msg = await this.messages.findOneBy({ id: messageId });
    if (!msg) throw new NotFoundException('Message not found');
    await this.mine(msg.conversationId, actor.id);
    if (msg.deletedAt) return { ok: true };
    if (msg.kind === 'system' || msg.kind === 'call') throw new BadRequestException('That entry cannot be deleted.');
    if (msg.senderId !== me.id && !isManager(me.role)) throw new ForbiddenException('You can only delete your own messages.');
    const key = msg.attachment?.key;
    msg.deletedAt = new Date();
    msg.attachment = null;
    msg.body = null;
    await this.messages.save(msg);
    if (key && this.storage.configured) await this.storage.delete(key).catch(() => undefined);
    this.bus.push(await this.memberIds(msg.conversationId), { type: 'message:deleted', conversationId: msg.conversationId, messageId });
    return { ok: true };
  }

  async markRead(actor: AuthUser, id: string) {
    await this.viewer(actor);
    await this.mine(id, actor.id);
    // The database's clock, the same one that stamps the messages this is compared with.
    await this.members.update({ conversationId: id, userId: actor.id }, { lastReadAt: () => 'now()' });
    const { lastReadAt } = await this.members.findOneByOrFail({ conversationId: id, userId: actor.id });
    this.bus.push([actor.id], { type: 'read', conversationId: id });
    const others = (await this.memberIds(id)).filter((u) => u !== actor.id);
    this.bus.push(others, { type: 'seen', conversationId: id, userId: actor.id, at: lastReadAt.toISOString() });
    return { ok: true };
  }

  // ───────────────────────── files ─────────────────────────

  async attachmentUploadUrl(actor: AuthUser, id: string, dto: { contentType: string; size: number }, baseUrl: string) {
    await this.viewer(actor);
    await this.mine(id, actor.id);
    const rule = attachmentRule(dto.contentType, dto.size);
    if ('error' in rule) throw new BadRequestException(rule.error);
    const key = `chat/${id}/${randomUUID()}.${rule.rule.ext}`;
    const uploadUrl = this.storage.configured ? this.storage.signUpload(key, dto.contentType, dto.size) : this.storage.signLocal('PUT', key, dto.size, baseUrl);
    return { key, uploadUrl };
  }

  async attachmentUrl(actor: AuthUser, messageId: string, baseUrl: string) {
    await this.viewer(actor);
    const msg = await this.messages.findOneBy({ id: messageId });
    if (!msg?.attachment || msg.deletedAt) throw new NotFoundException('File not found');
    await this.mine(msg.conversationId, actor.id);
    const url = this.storage.configured ? this.storage.signDownload(msg.attachment.key, msg.attachment.fileName) : this.storage.signLocal('GET', msg.attachment.key, 0, baseUrl);
    return { url };
  }

  // ───────────────────────── calls ─────────────────────────

  /** A finished call leaves one line in the conversation: who called, for how long, or that it was missed. */
  async logCall(ended: EndedCall) {
    const starter = await this.users.findOneBy({ id: ended.startedById });
    const msg = await this.messages.save(this.messages.create({
      conversationId: ended.conversationId, senderId: ended.startedById, senderName: starter ? nameOf(starter) : '', kind: 'call', body: null, attachment: null,
      meta: { mode: ended.mode, status: ended.status, durationSec: ended.durationSec, startedById: ended.startedById },
    }));
    await this.convs.update({ id: ended.conversationId }, { lastMessageAt: msg.createdAt });
    this.bus.push(await this.memberIds(ended.conversationId), { type: 'message:new', message: messageView(msg) });
  }
}
