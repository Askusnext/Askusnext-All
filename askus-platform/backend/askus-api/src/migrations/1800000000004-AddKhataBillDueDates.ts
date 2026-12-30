import type { MigrationInterface, QueryRunner } from 'typeorm';

/** A due date written on a bill now makes its customer due, until payments have covered that bill. */
export class AddKhataBillDueDates1800000000004 implements MigrationInterface {
  name = 'AddKhataBillDueDates1800000000004';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
ALTER TABLE khata.parties ADD COLUMN bill_due_on date;
-- Payments settle the oldest amounts first, the same way the ageing in Insights counts them.
CREATE FUNCTION khata.next_bill_due(shop uuid, party uuid) RETURNS date LANGUAGE sql STABLE AS $$
  SELECT min(b.due_date) FROM (
    SELECT e.bill_id, sum(e.amount_paise) OVER (ORDER BY e.entry_date, e.created_at, e.id) AS upto
    FROM khata.ledger_entries e WHERE e.business_id=shop AND e.party_id=party AND e.kind='GAVE' AND e.voided_at IS NULL) g
  JOIN khata.bills b ON b.id=g.bill_id
  WHERE b.due_date IS NOT NULL AND g.upto > (SELECT COALESCE(sum(amount_paise),0) FROM khata.ledger_entries WHERE business_id=shop AND party_id=party AND kind='GOT' AND voided_at IS NULL)
$$;
CREATE OR REPLACE FUNCTION khata.keep_balance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d bigint := CASE NEW.kind WHEN 'GAVE' THEN NEW.amount_paise ELSE -NEW.amount_paise END;
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.voided_at IS NULL THEN
      -- A date the shop chose is used up once a payment clears the khata.
      UPDATE khata.parties SET balance_paise=balance_paise+d, last_entry_at=greatest(last_entry_at, NEW.created_at),
        due_date=CASE WHEN type='CUSTOMER' AND NEW.kind='GOT' AND balance_paise+d<=0 THEN NULL ELSE due_date END,
        bill_due_on=CASE WHEN type='CUSTOMER' AND balance_paise+d>0 THEN khata.next_bill_due(NEW.business_id, NEW.party_id) END WHERE id=NEW.party_id;
    END IF;
  ELSIF OLD.voided_at IS NULL AND NEW.voided_at IS NOT NULL THEN
    UPDATE khata.parties SET balance_paise=balance_paise-d,
      last_entry_at=(SELECT max(created_at) FROM khata.ledger_entries WHERE party_id=NEW.party_id AND voided_at IS NULL),
      bill_due_on=CASE WHEN type='CUSTOMER' AND balance_paise-d>0 THEN khata.next_bill_due(NEW.business_id, NEW.party_id) END WHERE id=NEW.party_id;
  END IF;
  RETURN NULL;
END $$;
UPDATE khata.parties SET bill_due_on=khata.next_bill_due(business_id, id) WHERE type='CUSTOMER' AND balance_paise>0;
`);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query(`
CREATE OR REPLACE FUNCTION khata.keep_balance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d bigint := CASE NEW.kind WHEN 'GAVE' THEN NEW.amount_paise ELSE -NEW.amount_paise END;
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.voided_at IS NULL THEN UPDATE khata.parties SET balance_paise=balance_paise+d, last_entry_at=greatest(last_entry_at, NEW.created_at) WHERE id=NEW.party_id; END IF;
  ELSIF OLD.voided_at IS NULL AND NEW.voided_at IS NOT NULL THEN
    UPDATE khata.parties SET balance_paise=balance_paise-d,
      last_entry_at=(SELECT max(created_at) FROM khata.ledger_entries WHERE party_id=NEW.party_id AND voided_at IS NULL) WHERE id=NEW.party_id;
  END IF;
  RETURN NULL;
END $$;
DROP FUNCTION khata.next_bill_due(uuid, uuid);
ALTER TABLE khata.parties DROP COLUMN bill_due_on;
`);
  }
}
