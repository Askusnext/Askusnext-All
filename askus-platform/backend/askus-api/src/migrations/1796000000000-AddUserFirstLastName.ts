import { MigrationInterface, QueryRunner } from 'typeorm';

/** First and last name captured by the staff access request. Nullable: accounts that already exist have only full_name. */
export class AddUserFirstLastName1796000000000 implements MigrationInterface {
  name = 'AddUserFirstLastName1796000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "identity"."users" ADD COLUMN IF NOT EXISTS "first_name" character varying(60)`);
    await q.query(`ALTER TABLE "identity"."users" ADD COLUMN IF NOT EXISTS "last_name" character varying(60)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "identity"."users" DROP COLUMN IF EXISTS "last_name"`);
    await q.query(`ALTER TABLE "identity"."users" DROP COLUMN IF EXISTS "first_name"`);
  }
}
