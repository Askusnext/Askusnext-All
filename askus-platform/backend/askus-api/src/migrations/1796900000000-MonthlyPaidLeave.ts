import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * One paid leave of 18 days a year, earned at 1.5 days a month, replaces Casual, Sick and Earned.
 * The old types are switched off, not deleted, so past requests keep their names. Days already used
 * under them count against the new leave, and requests still waiting move to it.
 * A new, empty database is left alone: the API creates its leave types on first start.
 */
export class MonthlyPaidLeave1796900000000 implements MigrationInterface {
  name = 'MonthlyPaidLeave1796900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const old = `('Casual', 'Sick', 'Earned')`;
    await queryRunner.query(`ALTER TABLE "solutions"."leave_types" ADD COLUMN IF NOT EXISTS "accrues_monthly" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`INSERT INTO "solutions"."leave_types" ("name", "default_days_per_year", "is_paid", "is_active", "accrues_monthly")
      SELECT 'Paid Leave', 18, true, true, true WHERE EXISTS (SELECT 1 FROM "solutions"."leave_types")
      ON CONFLICT ("name") DO NOTHING`);
    await queryRunner.query(`INSERT INTO "solutions"."leave_balances" ("user_id", "leave_type_id", "year", "total_allotted", "used")
      SELECT b."user_id", p."id", b."year", 18, SUM(b."used")::int
      FROM "solutions"."leave_balances" b
      JOIN "solutions"."leave_types" o ON o."id" = b."leave_type_id" AND o."name" IN ${old}
      CROSS JOIN (SELECT "id" FROM "solutions"."leave_types" WHERE "name" = 'Paid Leave') p
      GROUP BY b."user_id", p."id", b."year" HAVING SUM(b."used") > 0
      ON CONFLICT ("user_id", "leave_type_id", "year") DO NOTHING`);
    await queryRunner.query(`UPDATE "solutions"."leave_requests" r SET "leave_type_id" = p."id", "leave_type_name" = p."name"
      FROM "solutions"."leave_types" p, "solutions"."leave_types" o
      WHERE p."name" = 'Paid Leave' AND o."id" = r."leave_type_id" AND o."name" IN ${old} AND r."status" = 'pending'`);
    await queryRunner.query(`UPDATE "solutions"."leave_types" SET "is_active" = false
      WHERE "name" IN ${old} AND EXISTS (SELECT 1 FROM "solutions"."leave_types" WHERE "name" = 'Paid Leave')`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // The new leave is only switched off: requests and balances may already point at it.
    await queryRunner.query(`UPDATE "solutions"."leave_types" SET "is_active" = true WHERE "name" IN ('Casual', 'Sick', 'Earned')`);
    await queryRunner.query(`UPDATE "solutions"."leave_types" SET "is_active" = false WHERE "name" = 'Paid Leave'`);
    await queryRunner.query(`ALTER TABLE "solutions"."leave_types" DROP COLUMN "accrues_monthly"`);
  }
}
