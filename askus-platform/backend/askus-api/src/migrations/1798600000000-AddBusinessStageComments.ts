import { MigrationInterface, QueryRunner } from 'typeorm';
import { STAGE_COMMENTS_SQL } from '../business/schema';

/** The comment given each time a Business Suite record moves to another stage or status. Append-only. */
export class AddBusinessStageComments1798600000000 implements MigrationInterface {
  name = 'AddBusinessStageComments1798600000000';

  public async up(q: QueryRunner): Promise<void> {
    for (const sql of STAGE_COMMENTS_SQL) await q.query(sql);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS business.stage_comments`);
  }
}
