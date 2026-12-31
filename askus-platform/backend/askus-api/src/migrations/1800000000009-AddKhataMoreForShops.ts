import { MigrationInterface, QueryRunner } from 'typeorm';

/** Messages after an entry, the business card, bills that repeat, counting stock and old bills from another app. */
export class AddKhataMoreForShops1800000000009 implements MigrationInterface {
  name = 'AddKhataMoreForShops1800000000009';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
ALTER TABLE khata.businesses ADD COLUMN tell_customers boolean NOT NULL DEFAULT true,
  ADD COLUMN message_lang varchar(2) NOT NULL DEFAULT 'en' CHECK (message_lang IN ('en','hi','mr','gu','bn','ta','te','kn','ml','pa','or')), ADD COLUMN card jsonb;

-- A sale bill that comes back every month. next_on moves on when it is made or skipped, so no month is billed twice.
CREATE TABLE khata.bill_repeats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id), party_id uuid NOT NULL, bill jsonb NOT NULL, total_paise bigint NOT NULL CHECK (total_paise > 0),
  month_day int NOT NULL CHECK (month_day BETWEEN 1 AND 31), next_on date NOT NULL, pay_within int CHECK (pay_within BETWEEN 0 AND 90), auto boolean NOT NULL DEFAULT true, last_bill_id uuid, problem varchar(300),
  created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), ended_at timestamptz,
  FOREIGN KEY (business_id, party_id) REFERENCES khata.parties(business_id, id), FOREIGN KEY (business_id, last_bill_id) REFERENCES khata.bills(business_id, id));
CREATE INDEX ON khata.bill_repeats(business_id) WHERE ended_at IS NULL;
CREATE INDEX ON khata.bill_repeats(next_on) WHERE ended_at IS NULL;
CREATE INDEX ON khata.bill_repeats(last_bill_id) WHERE last_bill_id IS NOT NULL;

-- Counting what is really on the shelf. Stock changes only when the count is finished. seen_milli is what the books said when that item was counted.
CREATE TABLE khata.stock_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id), location_id uuid, note varchar(120), status varchar(7) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','DONE','DROPPED')),
  created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), closed_by uuid, closed_at timestamptz, UNIQUE (business_id, id),
  FOREIGN KEY (business_id, location_id) REFERENCES khata.locations(business_id, id));
CREATE UNIQUE INDEX stock_counts_open_uq ON khata.stock_counts(business_id, COALESCE(location_id, '00000000-0000-0000-0000-000000000000')) WHERE status='OPEN';
CREATE TABLE khata.stock_count_lines (
  business_id uuid NOT NULL, count_id uuid NOT NULL, item_id uuid NOT NULL, seen_milli bigint NOT NULL, counted_milli bigint NOT NULL CHECK (counted_milli BETWEEN 0 AND 1000000000), counted_by uuid NOT NULL, counted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (count_id, item_id), FOREIGN KEY (business_id, count_id) REFERENCES khata.stock_counts(business_id, id), FOREIGN KEY (business_id, item_id) REFERENCES khata.items(business_id, id));
CREATE INDEX ON khata.stock_count_lines(item_id);

-- Bills from the app a shop used before. Only to look at: balances and stock were brought over as they stood, so these must never be counted again.
CREATE TABLE khata.old_bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id), load_id uuid NOT NULL, kind varchar(8) NOT NULL CHECK (kind IN ('SALE','PURCHASE')), number varchar(40) NOT NULL, bill_date date NOT NULL,
  party_id uuid, party_name varchar(120) NOT NULL, total_paise bigint NOT NULL CHECK (total_paise >= 0), paid_paise bigint CHECK (paid_paise >= 0), lines jsonb NOT NULL DEFAULT '[]', created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, kind, number, bill_date), FOREIGN KEY (business_id, party_id) REFERENCES khata.parties(business_id, id));
CREATE INDEX ON khata.old_bills(business_id, bill_date DESC);
CREATE INDEX ON khata.old_bills(party_id) WHERE party_id IS NOT NULL;

DO $$ DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['bill_repeats','stock_counts','stock_count_lines','old_bills'] LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON khata.%I TO khata_shop', t);
    EXECUTE format('ALTER TABLE khata.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY own_shop ON khata.%I TO khata_shop USING (business_id = current_setting(''app.shop'')::uuid) WITH CHECK (business_id = current_setting(''app.shop'')::uuid)', t);
  END LOOP;
END $$;
-- A wrong count of one item can be taken out, and a wrong file of old bills. Neither ever touched stock or balances.
GRANT DELETE ON khata.stock_count_lines, khata.old_bills TO khata_shop;
REVOKE UPDATE ON khata.old_bills FROM khata_shop;
`);
  }

  async down(): Promise<void> {
    throw new Error('Restore a backup instead: this change cannot be undone without losing records');
  }
}
