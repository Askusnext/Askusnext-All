import { MigrationInterface, QueryRunner } from 'typeorm';

/** User codes take the Askus prefix: ASSP (super admin), ASAD (admin), ASEM (employee), ASPA (partner). The numbers stay. */
export class WidenUserCodePrefix1799500000000 implements MigrationInterface {
  name = 'WidenUserCodePrefix1799500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "identity"."users" ALTER COLUMN "user_code" TYPE varchar(10)`);
    for (const [from, to] of [['SA', 'ASSP'], ['AD', 'ASAD'], ['EM', 'ASEM'], ['AP', 'ASPA']]) {
      await q.query(`UPDATE "identity"."users" SET user_code = '${to}' || substr(user_code, 3) WHERE length(user_code) = 8 AND user_code LIKE '${from}%'`);
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const [from, to] of [['ASSP', 'SA'], ['ASAD', 'AD'], ['ASEM', 'EM'], ['ASPA', 'AP']]) {
      await q.query(`UPDATE "identity"."users" SET user_code = '${to}' || substr(user_code, 5) WHERE user_code LIKE '${from}%'`);
    }
    await q.query(`ALTER TABLE "identity"."users" ALTER COLUMN "user_code" TYPE varchar(8)`);
  }
}
