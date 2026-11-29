import { MigrationInterface, QueryRunner } from 'typeorm';

/** The office day now starts at 09:00. A start time an admin has changed by hand is left alone. */
export class ShiftStartNine1796800000000 implements MigrationInterface {
  name = 'ShiftStartNine1796800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "solutions"."attendance_config" ALTER COLUMN "shift_start" SET DEFAULT '09:00'`);
    await queryRunner.query(`UPDATE "solutions"."attendance_config" SET "shift_start" = '09:00' WHERE "id" = 'default' AND "shift_start" = '09:30'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "solutions"."attendance_config" ALTER COLUMN "shift_start" SET DEFAULT '09:30'`);
    await queryRunner.query(`UPDATE "solutions"."attendance_config" SET "shift_start" = '09:30' WHERE "id" = 'default' AND "shift_start" = '09:00'`);
  }
}
