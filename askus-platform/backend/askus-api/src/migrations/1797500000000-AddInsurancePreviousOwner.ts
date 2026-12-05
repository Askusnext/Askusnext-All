import { MigrationInterface, QueryRunner } from 'typeorm';

/** Previous owner's details on an insurance work item, collected when the vehicle's ownership has changed. */
export class AddInsurancePreviousOwner1797500000000 implements MigrationInterface {
  name = 'AddInsurancePreviousOwner1797500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."insurance_details" ADD COLUMN IF NOT EXISTS "previous_owner_name" character varying(80), ADD COLUMN IF NOT EXISTS "previous_owner_address" character varying(300), ADD COLUMN IF NOT EXISTS "previous_owner_city" character varying(60), ADD COLUMN IF NOT EXISTS "previous_owner_pincode" character varying(6), ADD COLUMN IF NOT EXISTS "previous_owner_phone" character varying(15)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."insurance_details" DROP COLUMN IF EXISTS "previous_owner_name", DROP COLUMN IF EXISTS "previous_owner_address", DROP COLUMN IF EXISTS "previous_owner_city", DROP COLUMN IF EXISTS "previous_owner_pincode", DROP COLUMN IF EXISTS "previous_owner_phone"`);
  }
}
