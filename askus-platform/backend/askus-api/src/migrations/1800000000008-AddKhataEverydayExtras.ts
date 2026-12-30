import { MigrationInterface, QueryRunner } from 'typeorm';

/** Upcoming payments, weekly and monthly news, bill designs, shifts, Home choices, ratings, payment links and keys for other software. */
export class AddKhataEverydayExtras1800000000008 implements MigrationInterface {
  name = 'AddKhataEverydayExtras1800000000008';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
ALTER TABLE khata.businesses ADD COLUMN weekly_summary boolean NOT NULL DEFAULT true, ADD COLUMN monthly_report boolean NOT NULL DEFAULT true,
  ADD COLUMN bill_design varchar(8) NOT NULL DEFAULT 'CLASSIC' CHECK (bill_design IN ('CLASSIC','BAND','BOXED','ROLL')),
  ADD COLUMN bill_color varchar(7) NOT NULL DEFAULT '#0D5560' CHECK (bill_color ~ '^#[0-9A-F]{6}$'), ADD COLUMN bill_signature boolean NOT NULL DEFAULT false;
-- What one person wants on Home, in their order. Not set: everything.
ALTER TABLE khata.members ADD COLUMN home_cards varchar(12)[];

-- An expense that comes back every month. next_on moves on when it is added or skipped, so it can never be added twice for one month.
CREATE TABLE khata.repeats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id), category varchar(60) NOT NULL, amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  mode varchar(6) NOT NULL CHECK (mode IN ('CASH','ONLINE')), note varchar(300), month_day int NOT NULL CHECK (month_day BETWEEN 1 AND 31), next_on date NOT NULL, auto boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), ended_at timestamptz);
CREATE INDEX ON khata.repeats(business_id) WHERE ended_at IS NULL;
CREATE INDEX ON khata.repeats(next_on) WHERE ended_at IS NULL;
-- Money the shop means to pay a supplier on a day. Nothing is in the khata until it is paid.
CREATE TABLE khata.planned_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id), client_id uuid, position int NOT NULL DEFAULT 0, party_id uuid NOT NULL, bill_id uuid,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0), due_on date NOT NULL, note varchar(300), cash_entry_id uuid, paid_at timestamptz, cancelled_at timestamptz,
  created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (business_id, client_id, position),
  FOREIGN KEY (business_id, party_id) REFERENCES khata.parties(business_id, id), FOREIGN KEY (business_id, bill_id) REFERENCES khata.bills(business_id, id), FOREIGN KEY (business_id, cash_entry_id) REFERENCES khata.cash_entries(business_id, id));
CREATE INDEX ON khata.planned_payments(business_id, due_on) WHERE paid_at IS NULL AND cancelled_at IS NULL;
CREATE INDEX ON khata.planned_payments(due_on) WHERE paid_at IS NULL AND cancelled_at IS NULL;
CREATE INDEX ON khata.planned_payments(cash_entry_id) WHERE cash_entry_id IS NOT NULL;
CREATE INDEX ON khata.planned_payments(bill_id) WHERE bill_id IS NOT NULL;

-- Shifts, and one row for each person and day: the shift they were given and when they came and left.
CREATE TABLE khata.shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id), name varchar(40) NOT NULL, starts_at time NOT NULL, ends_at time NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), archived_at timestamptz, UNIQUE (business_id, id));
CREATE UNIQUE INDEX shifts_name_uq ON khata.shifts(business_id, lower(name)) WHERE archived_at IS NULL;
CREATE TABLE khata.work_days (
  business_id uuid NOT NULL, employee_id uuid NOT NULL, day_date date NOT NULL, shift_id uuid, in_at timestamptz, out_at timestamptz, updated_by uuid NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (employee_id, day_date), CHECK (out_at IS NULL OR (in_at IS NOT NULL AND out_at > in_at)),
  FOREIGN KEY (business_id, employee_id) REFERENCES khata.employees(business_id, id), FOREIGN KEY (business_id, shift_id) REFERENCES khata.shifts(business_id, id));
CREATE INDEX ON khata.work_days(business_id, day_date);

-- One rating for a finished online order, or one from a customer's statement link. The buyer can change theirs.
ALTER TABLE khata.store_orders ADD UNIQUE (business_id, id);
ALTER TABLE khata.storefronts ADD COLUMN show_ratings boolean NOT NULL DEFAULT false;
CREATE TABLE khata.ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id), party_id uuid, store_order_id uuid UNIQUE, name varchar(120) NOT NULL, stars int NOT NULL CHECK (stars BETWEEN 1 AND 5), text varchar(500),
  hidden boolean NOT NULL DEFAULT false, reply varchar(500), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), CHECK ((party_id IS NULL) <> (store_order_id IS NULL)),
  FOREIGN KEY (business_id, party_id) REFERENCES khata.parties(business_id, id), FOREIGN KEY (business_id, store_order_id) REFERENCES khata.store_orders(business_id, id));
CREATE UNIQUE INDEX ratings_party_uq ON khata.ratings(party_id) WHERE party_id IS NOT NULL;
CREATE INDEX ON khata.ratings(business_id, updated_at DESC);

-- A shop's own payment account. Money goes straight to the shop. Both secrets are encrypted before they get here.
CREATE TABLE khata.gateways (
  business_id uuid PRIMARY KEY REFERENCES khata.businesses(id), key_id varchar(60) NOT NULL, key_secret varchar(400) NOT NULL, hook_secret varchar(400) NOT NULL, hook_token varchar(40) NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(18),'hex'),
  enabled boolean NOT NULL DEFAULT true, heard_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE khata.payment_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id), client_id uuid, party_id uuid NOT NULL, bill_id uuid, amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  status varchar(9) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','PAID','CHECK','SETTLED','CANCELLED')), provider_link_id varchar(60) UNIQUE, url varchar(300), provider_payment_id varchar(60) UNIQUE, received_paise bigint, problem varchar(200),
  cash_entry_id uuid, created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), paid_at timestamptz, UNIQUE (business_id, client_id),
  FOREIGN KEY (business_id, party_id) REFERENCES khata.parties(business_id, id), FOREIGN KEY (business_id, bill_id) REFERENCES khata.bills(business_id, id), FOREIGN KEY (business_id, cash_entry_id) REFERENCES khata.cash_entries(business_id, id));
CREATE INDEX ON khata.payment_links(business_id, created_at DESC);
CREATE INDEX ON khata.payment_links(bill_id) WHERE bill_id IS NOT NULL;

-- Keys for other software. Only a fingerprint of the key is kept.
ALTER TABLE khata.plans ADD COLUMN api boolean NOT NULL DEFAULT true;
CREATE TABLE khata.api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id), name varchar(40) NOT NULL, key_hash varchar(64) NOT NULL UNIQUE, ending varchar(4) NOT NULL, can_write boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), last_used_at timestamptz, revoked_at timestamptz);
CREATE INDEX ON khata.api_keys(business_id);

ALTER TABLE khata.exports DROP CONSTRAINT exports_format_check, ADD CONSTRAINT exports_format_check CHECK (format IN ('pdf','xlsx','bak'));

DO $$ DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['repeats','planned_payments','shifts','work_days','ratings','gateways','payment_links','api_keys'] LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON khata.%I TO khata_shop', t);
    EXECUTE format('ALTER TABLE khata.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY own_shop ON khata.%I TO khata_shop USING (business_id = current_setting(''app.shop'')::uuid) WITH CHECK (business_id = current_setting(''app.shop'')::uuid)', t);
  END LOOP;
END $$;
-- Unchanged except for the first line.
CREATE OR REPLACE FUNCTION khata.keep_balance()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE d bigint := CASE NEW.kind WHEN 'GAVE' THEN NEW.amount_paise ELSE -NEW.amount_paise END;
BEGIN
  -- A backup that is being loaded brings its own totals, which are checked at the end.
  IF current_setting('app.loading', true)='on' THEN RETURN NULL; END IF;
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
END $function$
;
CREATE OR REPLACE FUNCTION khata.keep_stock()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE d bigint := NEW.qty_milli;
BEGIN
  -- A backup that is being loaded brings its own totals, which are checked at the end.
  IF current_setting('app.loading', true)='on' THEN RETURN NULL; END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.voided_at IS NOT NULL OR NEW.voided_at IS NULL THEN RETURN NULL; END IF;
    d := -d;
  END IF;
  UPDATE khata.items SET stock_milli=stock_milli+d WHERE id=NEW.item_id;
  INSERT INTO khata.stock_levels AS l VALUES (NEW.business_id, NEW.item_id, NEW.location_id, NEW.batch_id, d)
    ON CONFLICT (item_id, location_id, batch_id) DO UPDATE SET qty_milli=l.qty_milli+d;
  RETURN NULL;
END $function$
;

-- A saved key can be switched off, never swapped for another.
REVOKE UPDATE ON khata.api_keys FROM khata_shop;
GRANT UPDATE (revoked_at) ON khata.api_keys TO khata_shop;
`);
  }

  async down(): Promise<void> {
    throw new Error('Restore a backup instead: this change cannot be undone without losing records');
  }
}
