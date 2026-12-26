import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The daily renewal list (who had it, and when), and the calendar entry eleven months after resolving for the insurance work
 * items that were already resolved: for every Employee, and separately for the partner who referred the customer.
 */
export class AddRenewalFollowUp1799800000000 implements MigrationInterface {
  name = 'AddRenewalFollowUp1799800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "solutions"."renewal_list_sends" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(), "user_id" uuid NOT NULL, "day" character varying(10) NOT NULL, "items" integer NOT NULL,
      "result" character varying(300), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_renewal_list_sends" PRIMARY KEY ("id"))`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_renewal_list_sends_user_day" ON "solutions"."renewal_list_sends" ("user_id", "day")`);

    await q.query(`CREATE TEMP TABLE follow_up ON COMMIT DROP AS
      SELECT t.id, t.referred_by_id AS partner_id,
        (((COALESCE(t.resolved_at, t.closed_at) AT TIME ZONE 'Asia/Kolkata')::date + interval '11 months')::date + time '10:00') AT TIME ZONE 'Asia/Kolkata' AS starts,
        COALESCE(CASE WHEN t.assigned_to_id::text ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN t.assigned_to_id::text END, t.created_by_id::text) AS owner_id,
        left('Renewal follow-up' || COALESCE(' (policy expires ' || substring(t.policy ->> 'expiryDate' from '^\\d{4}-\\d{2}-(\\d{2})') || '/' || substring(t.policy ->> 'expiryDate' from '^\\d{4}-(\\d{2})') || '/' || substring(t.policy ->> 'expiryDate' from '^(\\d{4})') || ')', '') || ': '
          || COALESCE(NULLIF(t.vehicle_reg_no, ''), t.ticket_number) || ' — ' || t.customer_name, 300) AS title
      FROM solutions.tickets t
      WHERE t.ticket_type = 'Insurance' AND t.is_draft = false AND t.deleted_at IS NULL AND t.status IN ('Resolved','Closed') AND COALESCE(t.resolved_at, t.closed_at) IS NOT NULL`);
    await q.query(`DELETE FROM follow_up WHERE starts < date_trunc('day', now())`);
    // Entries that exist already are only shared with everyone; the others are added.
    const add = (owner: string, prefix: string) => q.query(`INSERT INTO solutions.meetings (user_id, title, start_time, end_time, source, visibility_scope, external_id, created_by)
      SELECT f.${owner}::uuid, f.title, f.starts, f.starts + interval '30 minutes', 'manual', 'team', '${prefix}' || f.id, f.${owner}::uuid FROM follow_up f
      WHERE f.${owner} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM solutions.meetings m WHERE m.external_id = '${prefix}' || f.id)`);
    await add('owner_id', 'renewal-start:');
    await add('partner_id', 'renewal-partner:');
    await q.query(`INSERT INTO solutions.meeting_attendees (meeting_id, employee_id, name)
      SELECT m.id, u.id, COALESCE(u.full_name, 'Employee') FROM follow_up f JOIN solutions.meetings m ON m.external_id = 'renewal-start:' || f.id
      JOIN identity.users u ON u.is_active AND 'EMPLOYEE' = ANY(string_to_array(u.roles, ',')) AND u.id <> m.user_id
      WHERE NOT EXISTS (SELECT 1 FROM solutions.meeting_attendees a WHERE a.meeting_id = m.id AND a.employee_id = u.id)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "solutions"."renewal_list_sends"`);
  }
}
