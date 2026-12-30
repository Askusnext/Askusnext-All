import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { promises as fs } from 'fs';
import { DataSource, Repository } from 'typeorm';
import { ActivityService } from '../activity/activity.service';
import type { AuthUser } from '../common/access';
import { canEditDocument, canManageDocuments, canUseDocuments, documentRights } from './documents.access';
import { DocFolder, DocItem, DocItemVersion } from './documents.entities';
import { detectFileType, excelToHtml, FILE_TYPES, MAX_DIRECT_VIDEO_BYTES, parseRange, textToHtml, wordToHtml } from './documents.files';
import { DocumentsStorage } from './documents.storage';

export interface UploadedTemp {
  path: string;
  originalname: string;
  size: number;
}

/** How long a video link handed to the in-app player stays valid. */
const STREAM_TTL_SECONDS = 4 * 60 * 60;

const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const clean = (s: string | undefined | null, max: number) => {
  const v = (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  return v || null;
};

@Injectable()
export class DocumentsService {
  constructor(
    @InjectRepository(DocFolder) private readonly folders: Repository<DocFolder>,
    @InjectRepository(DocItem) private readonly items: Repository<DocItem>,
    @InjectRepository(DocItemVersion) private readonly versions: Repository<DocItemVersion>,
    private readonly files: DocumentsStorage,
    private readonly activity: ActivityService,
    private readonly config: ConfigService,
    private readonly db: DataSource,
  ) {}

  // ───────────────────────── guards ─────────────────────────

  /** The server-side checks; the controller's role guard is the first door, these are the second. */
  private assertStaff(user: AuthUser) {
    if (!canUseDocuments(user)) throw new ForbiddenException('Documents are only for Askus staff.');
  }

  private assertManager(user: AuthUser, what: string) {
    this.assertStaff(user);
    if (!canManageDocuments(user)) throw new ForbiddenException(`Only an Admin or Super Admin can ${what}.`);
  }

  private assertEditor(user: AuthUser, createdById: string) {
    this.assertStaff(user);
    if (!canEditDocument(user, createdById)) throw new ForbiddenException('You can only edit what you created.');
  }

  // ───────────────────────── reading ─────────────────────────

  private async folderOrFail(id: string) {
    const folder = await this.folders.findOne({ where: { id } });
    if (!folder) throw new NotFoundException('Folder not found.');
    return folder;
  }

  private async itemOrFail(id: string, withKey = false) {
    const qb = this.items.createQueryBuilder('i').where('i.id = :id', { id });
    if (withKey) qb.addSelect(['i.storageKey', 'i.previewHtml']);
    const item = await qb.getOne();
    if (!item) throw new NotFoundException('Document not found.');
    return item;
  }

  /** Top level first, ending with the folder itself. */
  async breadcrumbs(folderId: string | null): Promise<{ id: string; name: string }[]> {
    if (!folderId) return [];
    const rows: { id: string; name: string; depth: number }[] = await this.db.query(
      `WITH RECURSIVE up AS (
         SELECT id, name, parent_id, 0 AS depth FROM solutions.doc_folders WHERE id = $1
         UNION ALL
         SELECT f.id, f.name, f.parent_id, up.depth + 1 FROM solutions.doc_folders f JOIN up ON f.id = up.parent_id WHERE up.depth < 50
       ) SELECT id, name, depth FROM up ORDER BY depth DESC`,
      [folderId],
    );
    return rows.map((r) => ({ id: r.id, name: r.name }));
  }

  private folderView(user: AuthUser, f: DocFolder, counts?: { folders: number; items: number }) {
    return {
      ...f,
      canEdit: canEditDocument(user, f.createdById),
      canDelete: canManageDocuments(user),
      ...(counts ? { folderCount: counts.folders, itemCount: counts.items } : {}),
    };
  }

  private itemView(user: AuthUser, i: DocItem) {
    const { storageKey: _k, previewHtml: _p, ...rest } = i;
    return { ...rest, ...documentRights(user, i.createdById) };
  }

  async browse(user: AuthUser, folderId?: string) {
    this.assertStaff(user);
    const folder = folderId ? await this.folderOrFail(folderId) : null;
    const parent = folder?.id ?? null;
    const [folders, items, path] = await Promise.all([
      this.folders.createQueryBuilder('f').where(parent ? 'f.parentId = :parent' : 'f.parentId IS NULL', { parent }).orderBy('LOWER(f.name)').getMany(),
      this.items.createQueryBuilder('i').where(parent ? 'i.folderId = :parent' : 'i.folderId IS NULL', { parent }).orderBy('LOWER(i.title)').getMany(),
      this.breadcrumbs(parent),
    ]);
    const counts = await this.childCounts(folders.map((f) => f.id));
    return {
      folder: folder ? this.folderView(user, folder) : null,
      breadcrumbs: path,
      folders: folders.map((f) => this.folderView(user, f, counts.get(f.id) ?? { folders: 0, items: 0 })),
      items: items.map((i) => this.itemView(user, i)),
      rights: { canManage: canManageDocuments(user) },
    };
  }

  private async childCounts(ids: string[]) {
    const out = new Map<string, { folders: number; items: number }>();
    if (!ids.length) return out;
    const rows: { id: string; folders: string; items: string }[] = await this.db.query(
      `SELECT f.id,
              (SELECT COUNT(*) FROM solutions.doc_folders c WHERE c.parent_id = f.id) AS folders,
              (SELECT COUNT(*) FROM solutions.doc_items i WHERE i.folder_id = f.id) AS items
         FROM solutions.doc_folders f WHERE f.id = ANY($1::uuid[])`,
      [ids],
    );
    for (const r of rows) out.set(r.id, { folders: Number(r.folders), items: Number(r.items) });
    return out;
  }

  /** Folders and documents anywhere in the library whose name (or a document's file name) matches. */
  async search(user: AuthUser, q: string, kind?: string) {
    this.assertStaff(user);
    const term = (q ?? '').trim().slice(0, 100);
    if (!term && !kind) return { folders: [], items: [] };
    const itemsQb = this.items.createQueryBuilder('i').orderBy('i.updatedAt', 'DESC').take(100);
    if (term) itemsQb.andWhere(`(i.title ILIKE :t ESCAPE '\\' OR i.fileName ILIKE :t ESCAPE '\\' OR i.description ILIKE :t ESCAPE '\\')`, { t: like(term) });
    if (kind && ['file', 'video', 'note'].includes(kind)) itemsQb.andWhere('i.kind = :kind', { kind });
    const [folders, items] = await Promise.all([
      term && !kind
        ? this.folders.createQueryBuilder('f').where(`f.name ILIKE :t ESCAPE '\\'`, { t: like(term) }).orderBy('LOWER(f.name)').take(50).getMany()
        : Promise.resolve([] as DocFolder[]),
      itemsQb.getMany(),
    ]);
    // Where each result lives, so the list can say "in Insurance / Claims".
    const paths = new Map<string, string>();
    for (const id of new Set([...folders.map((f) => f.parentId), ...items.map((i) => i.folderId)].filter((x): x is string => !!x))) {
      paths.set(id, (await this.breadcrumbs(id)).map((b) => b.name).join(' / '));
    }
    return {
      folders: folders.map((f) => ({ ...this.folderView(user, f), location: f.parentId ? paths.get(f.parentId) ?? '' : '' })),
      items: items.map((i) => ({ ...this.itemView(user, i), location: i.folderId ? paths.get(i.folderId) ?? '' : '' })),
    };
  }

  async getItem(user: AuthUser, id: string) {
    this.assertStaff(user);
    const item = await this.itemOrFail(id);
    const [history, path] = await Promise.all([
      this.versions.find({ where: { itemId: id }, order: { version: 'DESC' } }),
      this.breadcrumbs(item.folderId),
    ]);
    return {
      ...this.itemView(user, item),
      breadcrumbs: path,
      history: history.map(({ storageKey: _k, ...v }) => ({ ...v, downloadable: canManageDocuments(user) && Boolean(v.fileName) })),
    };
  }

  /** Read-only HTML of a Word document or a note. */
  async preview(user: AuthUser, id: string) {
    this.assertStaff(user);
    const item = await this.itemOrFail(id, true);
    if (item.kind === 'note') return { html: textToHtml(item.body ?? '') };
    if (!['doc', 'docx', 'xls', 'xlsx'].includes(item.format ?? '')) throw new BadRequestException('This document has no text preview.');
    return { html: item.previewHtml ?? null };
  }

  /** The PDF itself, for the in-app viewer (staff may read it; only managers get the download endpoint). */
  async pdfContent(user: AuthUser, id: string) {
    this.assertStaff(user);
    const item = await this.itemOrFail(id, true);
    if (item.format !== 'pdf' || !item.storageKey || !item.sizeBytes) throw new BadRequestException('This document is not a PDF.');
    return { item, file: await this.files.read(item.storageKey, 0, item.sizeBytes - 1) };
  }

  /** Original file as an attachment: Admin and Super Admin only. */
  async download(user: AuthUser, id: string, versionId?: string) {
    this.assertManager(user, 'download files');
    const item = await this.itemOrFail(id, true);
    let key = item.storageKey;
    let fileName = item.fileName;
    let size = item.sizeBytes;
    if (versionId) {
      const v = await this.versions.createQueryBuilder('v').addSelect('v.storageKey').where('v.id = :versionId AND v.itemId = :id', { versionId, id }).getOne();
      if (!v) throw new NotFoundException('Version not found.');
      [key, fileName, size] = [v.storageKey, v.fileName, v.sizeBytes];
    }
    if (!key || !size || !fileName) throw new BadRequestException('There is no file to download.');
    await this.activity.log(user, {
      module: 'documents', action: 'document.downloaded', entityType: 'document', entityId: id, entityLabel: item.title,
      summary: `Downloaded "${item.title}"${versionId ? ' (older version)' : ''}`,
    });
    return { fileName, mime: item.mimeType ?? 'application/octet-stream', file: await this.files.read(key, 0, size - 1) };
  }

  // ───────────────────────── video streaming ─────────────────────────

  private streamSig(userId: string, itemId: string, manager: boolean, exp: number) {
    return createHmac('sha256', this.config.getOrThrow<string>('JWT_SECRET')).update(`doc-stream|${userId}|${itemId}|${manager ? 1 : 0}|${exp}`).digest('hex');
  }

  /** A short-lived link for the in-app video player (a <video> element cannot send the login header). */
  async streamToken(user: AuthUser, id: string) {
    this.assertStaff(user);
    const item = await this.itemOrFail(id);
    if (item.kind !== 'video') throw new BadRequestException('This document is not a video.');
    const manager = canManageDocuments(user);
    const exp = Math.floor(Date.now() / 1000) + STREAM_TTL_SECONDS;
    return { token: `${user.id}.${manager ? 1 : 0}.${exp}.${this.streamSig(user.id, id, manager, exp)}`, expiresAt: new Date(exp * 1000).toISOString() };
  }

  /** Checks a stream token; returns whether it was issued to an Admin / Super Admin. */
  verifyStreamToken(itemId: string, token: string | undefined): { userId: string; manager: boolean } {
    const [userId, m, expRaw, sig] = (token ?? '').split('.');
    const exp = Number(expRaw);
    if (!userId || !sig || (m !== '0' && m !== '1') || !Number.isFinite(exp) || exp < Date.now() / 1000) {
      throw new ForbiddenException('This video link is not valid or has expired. Open the video again.');
    }
    const want = Buffer.from(this.streamSig(userId, itemId, m === '1', exp));
    const got = Buffer.from(sig);
    if (want.length !== got.length || !timingSafeEqual(want, got)) throw new ForbiddenException('This video link is not valid or has expired. Open the video again.');
    return { userId, manager: m === '1' };
  }

  async videoRange(itemId: string, range: string | undefined) {
    const item = await this.itemOrFail(itemId, true);
    if (item.kind !== 'video' || !item.storageKey || !item.sizeBytes) throw new NotFoundException('Video not found.');
    const size = item.sizeBytes;
    const r = parseRange(range, size);
    if (r === false) return { item, size, unsatisfiable: true as const };
    // Without a range, still send it in pieces so a whole video is never pushed in one response.
    const start = r ? r.start : 0;
    const end = r ? Math.min(r.end, start + 8 * 1024 * 1024 - 1) : Math.min(size - 1, 8 * 1024 * 1024 - 1);
    return { item, size, partial: Boolean(r) || end < size - 1, file: await this.files.read(item.storageKey, start, end) };
  }

  // ───────────────────────── folders ─────────────────────────

  private async assertUniqueName(parentId: string | null, name: string, exceptId?: string) {
    const qb = this.folders.createQueryBuilder('f').where('LOWER(f.name) = LOWER(:name)', { name });
    qb.andWhere(parentId ? 'f.parentId = :parentId' : 'f.parentId IS NULL', { parentId });
    if (exceptId) qb.andWhere('f.id <> :exceptId', { exceptId });
    if (await qb.getExists()) throw new ConflictException('A folder with this name already exists here.');
  }

  async createFolder(user: AuthUser, body: { name: string; parentId?: string | null; description?: string | null }) {
    this.assertStaff(user);
    const name = clean(body.name, 120);
    if (!name) throw new BadRequestException('Give the folder a name.');
    const parentId = body.parentId ?? null;
    if (parentId) await this.folderOrFail(parentId);
    await this.assertUniqueName(parentId, name);
    const saved = await this.folders.save(this.folders.create({
      name, parentId, description: clean(body.description, 500), createdById: user.id, createdByName: user.name, updatedById: user.id, updatedByName: user.name,
    }));
    await this.activity.log(user, { module: 'documents', action: 'folder.created', entityType: 'doc_folder', entityId: saved.id, entityLabel: name, summary: `Created folder "${name}"` });
    return this.folderView(user, saved);
  }

  async updateFolder(user: AuthUser, id: string, body: { name?: string; description?: string | null; parentId?: string | null }) {
    const folder = await this.folderOrFail(id);
    this.assertEditor(user, folder.createdById);
    if (body.parentId !== undefined && body.parentId !== folder.parentId) {
      if (body.parentId) {
        await this.folderOrFail(body.parentId);
        // A folder cannot go inside itself or one of its own sub-folders.
        if ((await this.breadcrumbs(body.parentId)).some((b) => b.id === id)) throw new BadRequestException('A folder cannot be moved inside itself.');
      }
      folder.parentId = body.parentId ?? null;
    }
    if (body.name !== undefined) {
      const name = clean(body.name, 120);
      if (!name) throw new BadRequestException('Give the folder a name.');
      folder.name = name;
    }
    if (body.description !== undefined) folder.description = clean(body.description, 500);
    await this.assertUniqueName(folder.parentId, folder.name, id);
    Object.assign(folder, { updatedById: user.id, updatedByName: user.name });
    const saved = await this.folders.save(folder);
    return this.folderView(user, saved);
  }

  /** Admin / Super Admin; only an empty folder, so nothing is ever lost by accident. */
  async deleteFolder(user: AuthUser, id: string) {
    this.assertManager(user, 'delete folders');
    const folder = await this.folderOrFail(id);
    const counts = (await this.childCounts([id])).get(id);
    if (counts && (counts.folders || counts.items)) throw new ConflictException('This folder is not empty. Move or delete what is inside first.');
    await this.folders.delete({ id });
    await this.activity.log(user, { module: 'documents', action: 'folder.deleted', entityType: 'doc_folder', entityId: id, entityLabel: folder.name, summary: `Deleted folder "${folder.name}"` });
    return { deleted: true };
  }

  // ───────────────────────── documents ─────────────────────────

  private async head(path: string) {
    const fh = await fs.open(path, 'r');
    try {
      const buf = Buffer.alloc(16);
      const { bytesRead } = await fh.read(buf, 0, 16, 0);
      return buf.subarray(0, bytesRead);
    } finally {
      await fh.close();
    }
  }

  /** Checks and stores an uploaded file; returns the columns to set on the document. */
  private async storeUpload(itemId: string, file: UploadedTemp) {
    const type = detectFileType(file.originalname, await this.head(file.path), file.size);
    const key = `doc-library/${itemId}/${randomUUID()}.${type.ext}`;
    const previewHtml = type.ext === 'doc' || type.ext === 'docx' ? await wordToHtml(file.path, type.ext)
      : type.ext === 'xls' || type.ext === 'xlsx' ? await excelToHtml(file.path, type.ext, file.size) : null;
    await this.files.put(key, file.path, type.mime, file.size);
    return {
      kind: type.kind, format: type.ext, mimeType: type.mime, fileName: file.originalname.slice(0, 200), sizeBytes: file.size, storageKey: key, previewHtml,
    };
  }

  private uploadSig(data: string) {
    return createHmac('sha256', this.config.getOrThrow<string>('JWT_SECRET')).update(`doc-upload|${data}`).digest('hex');
  }

  /** Step 1 of a large video: where the browser should send it. */
  async startVideoUpload(user: AuthUser, fileName: string, sizeBytes: number) {
    this.assertStaff(user);
    const ext = (fileName.split('.').pop() ?? '').toLowerCase();
    const type = FILE_TYPES[ext];
    if (type?.kind !== 'video') throw new BadRequestException('Only video (.mp4, .webm, .mov) files can be sent this way.');
    if (sizeBytes > MAX_DIRECT_VIDEO_BYTES) throw new BadRequestException('The file is larger than 5 GB.');
    const id = randomUUID();
    const key = `doc-library/${id}/${randomUUID()}.${ext}`;
    const url = this.files.directUploadUrl(key, type.mime, sizeBytes);
    if (!url) return { direct: false as const };
    const data = Buffer.from(JSON.stringify({ u: user.id, id, k: key, s: sizeBytes, e: Math.floor(Date.now() / 1000) + 12 * 3600 })).toString('base64url');
    return { direct: true as const, url, mime: type.mime, token: `${data}.${this.uploadSig(data)}` };
  }

  /** Step 2: the file has arrived in storage; check it really is a video and add it to the library. */
  async finishVideoUpload(user: AuthUser, body: { token: string; fileName: string; title?: string; description?: string; folderId?: string | null }) {
    this.assertStaff(user);
    const [data, sig] = body.token.split('.');
    const want = Buffer.from(this.uploadSig(data ?? ''));
    const got = Buffer.from(sig ?? '');
    const bad = () => new BadRequestException('This upload has expired or is not valid. Please upload the file again.');
    if (want.length !== got.length || !timingSafeEqual(want, got)) throw bad();
    const t = JSON.parse(Buffer.from(data, 'base64url').toString()) as { u: string; id: string; k: string; s: number; e: number };
    if (t.u !== user.id || t.e < Date.now() / 1000) throw bad();
    const folderId = body.folderId || null;
    if (folderId) await this.folderOrFail(folderId);
    // A second call for the same upload must not touch the file of the document already made.
    if (await this.items.existsBy({ id: t.id })) return this.getItem(user, t.id);

    const read = await this.files.read(t.k, 0, 15);
    const chunks: Buffer[] = [];
    for await (const c of read.stream) chunks.push(Buffer.from(c as Buffer));
    const ext = t.k.split('.').pop() as string;
    let type: ReturnType<typeof detectFileType>;
    try {
      type = detectFileType(`video.${ext}`, Buffer.concat(chunks), t.s, MAX_DIRECT_VIDEO_BYTES);
    } catch (e) {
      await this.files.remove(t.k).catch(() => undefined);
      throw e;
    }
    return this.addFileDocument(user, t.id, folderId, body, body.fileName, {
      kind: type.kind, format: type.ext, mimeType: type.mime, fileName: body.fileName.slice(0, 200), sizeBytes: t.s, storageKey: t.k, previewHtml: null,
    });
  }

  async createFromUpload(user: AuthUser, body: { title?: string; description?: string; folderId?: string | null }, file: UploadedTemp) {
    this.assertStaff(user);
    const folderId = body.folderId || null;
    if (folderId) await this.folderOrFail(folderId);
    const id = randomUUID();
    const stored = await this.storeUpload(id, file);
    return this.addFileDocument(user, id, folderId, body, file.originalname, stored);
  }

  private async addFileDocument(
    user: AuthUser, id: string, folderId: string | null, body: { title?: string; description?: string }, originalName: string,
    stored: Awaited<ReturnType<DocumentsService['storeUpload']>>,
  ) {
    const title = clean(body.title, 200) ?? clean(originalName.replace(/\.[^.]+$/, ''), 200) ?? 'Untitled';
    try {
      await this.db.transaction(async (m) => {
        await m.getRepository(DocItem).insert({
          id, folderId, title, description: clean(body.description, 1000), ...stored, body: null, version: 1,
          createdById: user.id, createdByName: user.name, updatedById: user.id, updatedByName: user.name,
        });
        await m.getRepository(DocItemVersion).insert({
          itemId: id, version: 1, changeNote: 'First version', title, fileName: stored.fileName, sizeBytes: stored.sizeBytes, storageKey: stored.storageKey,
          editedById: user.id, editedByName: user.name,
        });
      });
    } catch (e) {
      await this.files.remove(stored.storageKey).catch(() => undefined);
      throw e;
    }
    await this.activity.log(user, { module: 'documents', action: 'document.created', entityType: 'document', entityId: id, entityLabel: title, summary: `Added "${title}" (${stored.format})` });
    return this.getItem(user, id);
  }

  async createNote(user: AuthUser, body: { title: string; body: string; description?: string; folderId?: string | null }) {
    this.assertStaff(user);
    const folderId = body.folderId || null;
    if (folderId) await this.folderOrFail(folderId);
    const title = clean(body.title, 200);
    if (!title) throw new BadRequestException('Give the document a title.');
    const id = randomUUID();
    await this.db.transaction(async (m) => {
      await m.getRepository(DocItem).insert({
        id, folderId, title, description: clean(body.description, 1000), kind: 'note', body: body.body ?? '', version: 1,
        createdById: user.id, createdByName: user.name, updatedById: user.id, updatedByName: user.name,
      });
      await m.getRepository(DocItemVersion).insert({ itemId: id, version: 1, changeNote: 'First version', title, editedById: user.id, editedByName: user.name });
    });
    await this.activity.log(user, { module: 'documents', action: 'document.created', entityType: 'document', entityId: id, entityLabel: title, summary: `Wrote note "${title}"` });
    return this.getItem(user, id);
  }

  /** Title, description, folder, note text. A change to the content (note text) makes a new version. */
  async updateItem(user: AuthUser, id: string, body: { title?: string; description?: string | null; folderId?: string | null; body?: string; changeNote?: string }) {
    const item = await this.itemOrFail(id);
    this.assertEditor(user, item.createdById);
    if (body.folderId !== undefined && body.folderId !== item.folderId) {
      if (body.folderId) await this.folderOrFail(body.folderId);
      item.folderId = body.folderId ?? null;
    }
    if (body.title !== undefined) {
      const title = clean(body.title, 200);
      if (!title) throw new BadRequestException('Give the document a title.');
      item.title = title;
    }
    if (body.description !== undefined) item.description = clean(body.description, 1000);
    const contentChanged = item.kind === 'note' && body.body !== undefined && body.body !== item.body;
    if (contentChanged) {
      item.body = body.body ?? '';
      item.version += 1;
    }
    Object.assign(item, { updatedById: user.id, updatedByName: user.name });
    await this.db.transaction(async (m) => {
      await m.getRepository(DocItem).save(item);
      if (contentChanged) {
        await m.getRepository(DocItemVersion).insert({
          itemId: id, version: item.version, changeNote: clean(body.changeNote, 500) ?? 'Text updated', title: item.title, editedById: user.id, editedByName: user.name,
        });
      }
    });
    return this.getItem(user, id);
  }

  /** Uploads a new copy of the file; the old copy is kept in the history. */
  async replaceFile(user: AuthUser, id: string, file: UploadedTemp, changeNote?: string) {
    const item = await this.itemOrFail(id);
    this.assertEditor(user, item.createdById);
    if (item.kind === 'note') throw new BadRequestException('A note has no file to replace.');
    const stored = await this.storeUpload(id, file);
    if (stored.kind !== item.kind) {
      await this.files.remove(stored.storageKey).catch(() => undefined);
      throw new BadRequestException(item.kind === 'video' ? 'Replace a video with another video.' : 'Replace a document with a PDF, Word or Excel file.');
    }
    const version = item.version + 1;
    await this.db.transaction(async (m) => {
      await m.getRepository(DocItem).update({ id }, { ...stored, version, updatedById: user.id, updatedByName: user.name });
      await m.getRepository(DocItemVersion).insert({
        itemId: id, version, changeNote: clean(changeNote, 500) ?? 'New file uploaded', title: item.title, fileName: stored.fileName, sizeBytes: stored.sizeBytes,
        storageKey: stored.storageKey, editedById: user.id, editedByName: user.name,
      });
    });
    await this.activity.log(user, { module: 'documents', action: 'document.updated', entityType: 'document', entityId: id, entityLabel: item.title, summary: `Uploaded version ${version} of "${item.title}"` });
    return this.getItem(user, id);
  }

  /** Admin / Super Admin: the document, its history and every stored copy. */
  async deleteItem(user: AuthUser, id: string) {
    this.assertManager(user, 'delete documents');
    const item = await this.itemOrFail(id, true);
    const old = await this.versions.createQueryBuilder('v').addSelect('v.storageKey').where('v.itemId = :id', { id }).getMany();
    // Files first: if storage fails, nothing is gone from the list and the delete can be tried again.
    for (const key of new Set([item.storageKey, ...old.map((v) => v.storageKey)])) await this.files.remove(key);
    await this.items.delete({ id });
    await this.activity.log(user, { module: 'documents', action: 'document.deleted', entityType: 'document', entityId: id, entityLabel: item.title, summary: `Deleted "${item.title}"` });
    return { deleted: true };
  }
}
