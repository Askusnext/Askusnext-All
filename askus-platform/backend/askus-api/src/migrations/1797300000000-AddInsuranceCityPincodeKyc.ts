import { MigrationInterface, QueryRunner } from 'typeorm';

/** City, pincode and KYC status of the vehicle owner on an insurance work item. */
export class AddInsuranceCityPincodeKyc1797300000000 implements MigrationInterface {
  name = 'AddInsuranceCityPincodeKyc1797300000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."insurance_details" ADD COLUMN IF NOT EXISTS "owner_city" character varying(60), ADD COLUMN IF NOT EXISTS "owner_pincode" character varying(6), ADD COLUMN IF NOT EXISTS "kyc_status" character varying(10)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."insurance_details" DROP COLUMN IF EXISTS "owner_city", DROP COLUMN IF EXISTS "owner_pincode", DROP COLUMN IF EXISTS "kyc_status"`);
  }
}
