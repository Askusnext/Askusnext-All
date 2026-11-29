import { MigrationInterface, QueryRunner } from 'typeorm';

/** Staff age, edited from User Management. Nullable: not collected for existing accounts. */
export class AddUserAge1796100000000 implements MigrationInterface {
  name = 'AddUserAge1796100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "identity"."users" ADD COLUMN IF NOT EXISTS "age" smallint`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "identity"."users" DROP COLUMN IF EXISTS "age"`);
  }
}
