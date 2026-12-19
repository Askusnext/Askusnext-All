import { MigrationInterface, QueryRunner } from 'typeorm';

/** A short code for each staff member and partner (AP000001, EM000001, AD000001, SA000001), numbered per role in joining order. */
export class AddUserCode1799300000000 implements MigrationInterface {
  name = 'AddUserCode1799300000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "identity"."users" ADD COLUMN IF NOT EXISTS "user_code" varchar(8)`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_users_user_code" ON "identity"."users" ("user_code")`);
    for (const p of ['sa', 'ad', 'em', 'ap']) await q.query(`CREATE SEQUENCE IF NOT EXISTS "identity"."user_code_${p}_seq" START 1`);
    // People already in the system are numbered in the order they joined.
    await q.query(`
      WITH tagged AS (
        SELECT id, created_at, CASE
          WHEN roles ~ '(^|,)SUPER_ADMIN(,|$)' THEN 'SA' WHEN roles ~ '(^|,)ADMIN(,|$)' THEN 'AD'
          WHEN roles ~ '(^|,)EMPLOYEE(,|$)' THEN 'EM' WHEN roles ~ '(^|,)AGENT(,|$)' THEN 'AP' END AS p
        FROM "identity"."users" WHERE user_code IS NULL
      ), numbered AS (
        SELECT id, p, row_number() OVER (PARTITION BY p ORDER BY created_at, id) AS rn FROM tagged WHERE p IS NOT NULL
      )
      UPDATE "identity"."users" u SET user_code = n.p || lpad(n.rn::text, 6, '0') FROM numbered n WHERE u.id = n.id`);
    for (const p of ['SA', 'AD', 'EM', 'AP']) {
      await q.query(`
        SELECT setval('"identity"."user_code_${p.toLowerCase()}_seq"', COALESCE(max(substr(user_code, 3)::int), 1), max(user_code) IS NOT NULL)
        FROM "identity"."users" WHERE user_code LIKE '${p}%'`);
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const p of ['sa', 'ad', 'em', 'ap']) await q.query(`DROP SEQUENCE IF EXISTS "identity"."user_code_${p}_seq"`);
    await q.query(`DROP INDEX IF EXISTS "identity"."UQ_users_user_code"`);
    await q.query(`ALTER TABLE "identity"."users" DROP COLUMN IF EXISTS "user_code"`);
  }
}
