import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Sizes are shown in the order the shop typed them: S, M, L, XL. */
export class AddKhataVariantOrder1800000000006 implements MigrationInterface {
  name = 'AddKhataVariantOrder1800000000006';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE khata.items ADD COLUMN position smallint`);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE khata.items DROP COLUMN position`);
  }
}
