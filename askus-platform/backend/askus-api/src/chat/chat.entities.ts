import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

const SCHEMA = 'solutions';

export type ChatKind = 'direct' | 'group';
export type ChatMessageKind = 'text' | 'file' | 'call' | 'system';
export type AttachmentKind = 'image' | 'video' | 'file';

export interface ChatAttachment {
  /** Private storage key: chat/<conversationId>/<uuid>.<ext>. Never sent to the browser; a signed link is issued per request. */
  key: string;
  fileName: string;
  size: number;
  contentType: string;
  kind: AttachmentKind;
}

export interface CallMeta {
  mode: 'audio' | 'video';
  status: 'ended' | 'missed' | 'declined' | 'cancelled';
  durationSec: number;
  startedById: string;
}

/** A one-to-one chat or a group. Staff only (Super Admin, Admin, Employee). */
@Entity({ schema: SCHEMA, name: 'chat_conversations' })
export class ChatConversation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', default: 'direct' })
  kind: ChatKind;

  @Column({ type: 'varchar', length: 120, nullable: true })
  title: string | null;

  @Column({ type: 'uuid' })
  createdById: string;

  /** Sorted "idA:idB" of a one-to-one chat, so the same two people always share one conversation. */
  @Index('IDX_chat_conversations_direct_key', { unique: true })
  @Column({ type: 'varchar', length: 80, nullable: true })
  directKey: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Index('IDX_chat_conversations_last_message_at')
  @Column({ type: 'timestamptz', default: () => 'now()' })
  lastMessageAt: Date;
}

@Entity({ schema: SCHEMA, name: 'chat_members' })
@Index('IDX_chat_members_conversation_user', ['conversationId', 'userId'], { unique: true })
export class ChatMember {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  conversationId: string;

  @Index('IDX_chat_members_user')
  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar', default: 'member' })
  role: 'owner' | 'member';

  @CreateDateColumn({ type: 'timestamptz' })
  joinedAt: Date;

  /** Everything up to here has been seen; what arrives after it counts as unread. */
  @Column({ type: 'timestamptz', default: () => 'now()' })
  lastReadAt: Date;
}

@Entity({ schema: SCHEMA, name: 'chat_messages' })
@Index('IDX_chat_messages_conversation_created', ['conversationId', 'createdAt'])
export class ChatMessage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  conversationId: string;

  /** Null for system and call entries. */
  @Column({ type: 'uuid', nullable: true })
  senderId: string | null;

  @Column({ type: 'varchar', length: 200, default: '' })
  senderName: string;

  @Column({ type: 'varchar', default: 'text' })
  kind: ChatMessageKind;

  @Column({ type: 'text', nullable: true })
  body: string | null;

  @Column({ type: 'jsonb', nullable: true })
  attachment: ChatAttachment | null;

  @Column({ type: 'jsonb', nullable: true })
  meta: CallMeta | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  deletedAt: Date | null;

  /** Set the first time its body is changed; shown as "Edited" next to the message. */
  @Column({ type: 'timestamptz', nullable: true })
  editedAt: Date | null;
}
