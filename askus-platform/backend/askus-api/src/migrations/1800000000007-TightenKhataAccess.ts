import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * What a shop's own requests may do in the database, cut down to what the code really does. Even a mistake in the code can then
 * not erase a posted entry, rewrite the activity list or mark a plan as paid.
 */
export class TightenKhataAccess1800000000007 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`
REVOKE DELETE ON ALL TABLES IN SCHEMA khata FROM khata_shop;
GRANT DELETE ON khata.bill_drafts, khata.bill_lines, khata.roles, khata.members, khata.party_notes, khata.attendance, khata.price_lists, khata.price_list_items TO khata_shop;
REVOKE UPDATE ON khata.activity, khata.bill_revisions, khata.ticket_messages, khata.subscription_payments FROM khata_shop;
`);
  }
  async down(q: QueryRunner) {
    await q.query(`
GRANT DELETE ON ALL TABLES IN SCHEMA khata TO khata_shop;
REVOKE DELETE ON khata.plans, khata.subscriptions FROM khata_shop;
GRANT UPDATE ON khata.activity, khata.bill_revisions, khata.ticket_messages, khata.subscription_payments TO khata_shop;
`);
  }
}
