import { Column, CreateDateColumn, Entity, Index, ManyToOne, JoinColumn, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

const SCHEMA = 'solutions';

/** What a document is: an uploaded file (PDF / Word / Excel), a video, or a note written in the app. */
export type DocItemKind = 'file' | 'video' | 'note';

/** A folder of the staff Documents library. Folders nest; a folder with no parent sits at the top level. */
@Entity({ schema: SCHEMA, name: 'doc_folders' })
@Index(['parentId'])
export class DocFolder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', nullable: true })
  parentId: string | null;

  @ManyToOne(() => DocFolder, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'parent_id' })
  parent?: DocFolder | null;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  description: string | null;

  @Column({ type: 'uuid' })
  createdById: string;

  @Column({ type: 'varchar', length: 120 })
  createdByName: string;

  @Column({ type: 'uuid', nullable: true })
  updatedById: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  updatedByName: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

/**
 * One document in the library. The file itself is in private storage (R2, or private-uploads/ locally) under
 * `storageKey`, and is only ever returned through the authenticated Documents API.
 */
@Entity({ schema: SCHEMA, name: 'doc_items' })
@Index(['folderId'])
export class DocItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', nullable: true })
  folderId: string | null;

  @ManyToOne(() => DocFolder, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'folder_id' })
  folder?: DocFolder | null;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  description: string | null;

  @Column({ type: 'varchar', length: 10 })
  kind: DocItemKind;

  /** File extension: pdf, doc, docx, xls, xlsx, mp4, webm, mov. Null for notes. */
  @Column({ type: 'varchar', length: 10, nullable: true })
  format: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  fileName: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  mimeType: string | null;

  @Column({ type: 'bigint', nullable: true, transformer: { to: (v?: number | null) => v, from: (v?: string | null) => (v == null ? null : Number(v)) } })
  sizeBytes: number | null;

  /** Never returned by the API. */
  @Column({ type: 'varchar', length: 300, nullable: true, select: false })
  storageKey: string | null;

  /** Text of a note. */
  @Column({ type: 'text', nullable: true })
  body: string | null;

  /** Read-only HTML made from a Word file when it was uploaded, so viewers never need the file itself. */
  @Column({ type: 'text', nullable: true, select: false })
  previewHtml: string | null;

  @Column({ type: 'int', default: 1 })
  version: number;

  @Column({ type: 'uuid' })
  createdById: string;

  @Column({ type: 'varchar', length: 120 })
  createdByName: string;

  @Column({ type: 'uuid', nullable: true })
  updatedById: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  updatedByName: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

/** History of a document: one row per version (the first upload and every later change). */
@Entity({ schema: SCHEMA, name: 'doc_item_versions' })
@Index(['itemId', 'version'])
export class DocItemVersion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  itemId: string;

  @ManyToOne(() => DocItem, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'item_id' })
  item?: DocItem;

  @Column({ type: 'int' })
  version: number;

  /** What changed, in the editor's words (or a short automatic note). */
  @Column({ type: 'varchar', length: 500, nullable: true })
  changeNote: string | null;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'varchar', length: 200, nullable: true })
  fileName: string | null;

  @Column({ type: 'bigint', nullable: true, transformer: { to: (v?: number | null) => v, from: (v?: string | null) => (v == null ? null : Number(v)) } })
  sizeBytes: number | null;

  /** The file of this version, kept so an admin can still get an older copy. Never returned by the API. */
  @Column({ type: 'varchar', length: 300, nullable: true, select: false })
  storageKey: string | null;

  @Column({ type: 'uuid' })
  editedById: string;

  @Column({ type: 'varchar', length: 120 })
  editedByName: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
