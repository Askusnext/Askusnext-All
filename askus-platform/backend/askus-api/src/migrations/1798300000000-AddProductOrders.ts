import { MigrationInterface, QueryRunner } from 'typeorm';

/** Online purchases of Askus's own products. */
export class AddProductOrders1798300000000 implements MigrationInterface {
  name = 'AddProductOrders1798300000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "solutions"."product_orders" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "txn_id" character varying(25) NOT NULL,
        "plan_id" character varying(40) NOT NULL,
        "plan_name" character varying(120) NOT NULL,
        "base_amount" numeric(12,2) NOT NULL,
        "gst_amount" numeric(12,2) NOT NULL,
        "amount" numeric(12,2) NOT NULL,
        "name" character varying(80) NOT NULL,
        "mobile" character varying(10) NOT NULL,
        "email" character varying(120) NOT NULL,
        "status" character varying(10) NOT NULL DEFAULT 'Pending',
        "paid_at" TIMESTAMPTZ,
        "refunded_at" TIMESTAMPTZ,
        "refund_note" character varying(300),
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_product_orders" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_product_orders_txn" UNIQUE ("txn_id")
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_product_orders_created_at" ON "solutions"."product_orders" ("created_at")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "solutions"."product_orders"`);
  }
}
