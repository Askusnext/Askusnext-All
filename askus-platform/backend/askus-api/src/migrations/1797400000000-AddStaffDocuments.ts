import { MigrationInterface, QueryRunner } from 'typeorm';

/** Staff-only Documents library: nested folders, documents (PDF / Word / video / note) and their version history. */
export class AddStaffDocuments1797400000000 implements MigrationInterface {
  name = 'AddStaffDocuments1797400000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "solutions"."doc_folders" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "parent_id" uuid,
      "name" character varying(120) NOT NULL,
      "description" character varying(500),
      "created_by_id" uuid NOT NULL,
      "created_by_name" character varying(120) NOT NULL,
      "updated_by_id" uuid,
      "updated_by_name" character varying(120),
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_doc_folders_id" PRIMARY KEY ("id"),
      CONSTRAINT "FK_0b33774f9983f4cc199fb2f6d74" FOREIGN KEY ("parent_id") REFERENCES "solutions"."doc_folders"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_0b33774f9983f4cc199fb2f6d7" ON "solutions"."doc_folders" ("parent_id")`);

    await q.query(`CREATE TABLE IF NOT EXISTS "solutions"."doc_items" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "folder_id" uuid,
      "title" character varying(200) NOT NULL,
      "description" character varying(1000),
      "kind" character varying(10) NOT NULL,
      "format" character varying(10),
      "file_name" character varying(200),
      "mime_type" character varying(100),
      "size_bytes" bigint,
      "storage_key" character varying(300),
      "body" text,
      "preview_html" text,
      "version" integer NOT NULL DEFAULT 1,
      "created_by_id" uuid NOT NULL,
      "created_by_name" character varying(120) NOT NULL,
      "updated_by_id" uuid,
      "updated_by_name" character varying(120),
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_doc_items_id" PRIMARY KEY ("id"),
      CONSTRAINT "FK_58d8592eebd1aadc44109e77e02" FOREIGN KEY ("folder_id") REFERENCES "solutions"."doc_folders"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_58d8592eebd1aadc44109e77e0" ON "solutions"."doc_items" ("folder_id")`);

    await q.query(`CREATE TABLE IF NOT EXISTS "solutions"."doc_item_versions" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "item_id" uuid NOT NULL,
      "version" integer NOT NULL,
      "change_note" character varying(500),
      "title" character varying(200) NOT NULL,
      "file_name" character varying(200),
      "size_bytes" bigint,
      "storage_key" character varying(300),
      "edited_by_id" uuid NOT NULL,
      "edited_by_name" character varying(120) NOT NULL,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_doc_item_versions_id" PRIMARY KEY ("id"),
      CONSTRAINT "FK_ac51a0bfc337a8c8db150d8c8f2" FOREIGN KEY ("item_id") REFERENCES "solutions"."doc_items"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_9dce73fa335c98307b0e4a87f3" ON "solutions"."doc_item_versions" ("item_id", "version")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "solutions"."doc_item_versions"`);
    await q.query(`DROP TABLE IF EXISTS "solutions"."doc_items"`);
    await q.query(`DROP TABLE IF EXISTS "solutions"."doc_folders"`);
  }
}
