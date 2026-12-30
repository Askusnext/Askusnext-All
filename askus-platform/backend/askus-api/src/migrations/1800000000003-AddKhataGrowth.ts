import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Background jobs, scheduled reminders, notifications, exports, customer notes, loyalty, online shop, custom roles, plans.
 * Ends by turning on Row-Level Security: requests for a shop run as the role khata_shop, which can only see that shop's rows.
 */
export class AddKhataGrowth1800000000003 implements MigrationInterface {
  name = 'AddKhataGrowth1800000000003';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
CREATE TABLE khata.jobs (
  id bigserial PRIMARY KEY, business_id uuid REFERENCES khata.businesses(id), kind varchar(30) NOT NULL, payload jsonb NOT NULL DEFAULT '{}', dedupe_key varchar(120) UNIQUE,
  status varchar(8) NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','RUNNING','DONE','FAILED')),
  run_at timestamptz NOT NULL DEFAULT now(), attempts int NOT NULL DEFAULT 0, locked_at timestamptz, last_error varchar(300), created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX ON khata.jobs(run_at) WHERE status IN ('QUEUED','RUNNING');

CREATE TABLE khata.notifications (
  id bigserial PRIMARY KEY, business_id uuid NOT NULL REFERENCES khata.businesses(id), kind varchar(20) NOT NULL, permission varchar(20) NOT NULL,
  title varchar(120) NOT NULL, body varchar(500), link varchar(200), created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX ON khata.notifications(business_id, id DESC);
ALTER TABLE khata.members ADD COLUMN seen_notification_id bigint NOT NULL DEFAULT 0;

-- Reminders
ALTER TABLE khata.businesses ADD COLUMN daily_summary boolean NOT NULL DEFAULT true,
  ADD COLUMN loyalty_earn_paise bigint CHECK (loyalty_earn_paise > 0), ADD COLUMN loyalty_value_paise bigint CHECK (loyalty_value_paise > 0);
CREATE TABLE khata.reminder_rules (
  business_id uuid PRIMARY KEY REFERENCES khata.businesses(id), enabled boolean NOT NULL DEFAULT false, before_days int CHECK (before_days BETWEEN 1 AND 30), on_due boolean NOT NULL DEFAULT true,
  repeat_days int CHECK (repeat_days BETWEEN 1 AND 60), send_hour int NOT NULL DEFAULT 10 CHECK (send_hour BETWEEN 9 AND 19), updated_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE khata.parties ADD COLUMN auto_remind boolean NOT NULL DEFAULT true, ADD COLUMN tags varchar(30)[] NOT NULL DEFAULT '{}';
ALTER TABLE khata.reminders ALTER COLUMN created_by DROP NOT NULL, ADD COLUMN status varchar(10) NOT NULL DEFAULT 'OPENED' CHECK (status IN ('READY','QUEUED','OPENED','SENT','DELIVERED','READ','FAILED')),
  ADD COLUMN for_day date, ADD COLUMN provider_id varchar(200), ADD COLUMN error varchar(200), ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(), ADD UNIQUE (party_id, for_day);
CREATE INDEX ON khata.reminders(business_id, created_at DESC);
CREATE UNIQUE INDEX ON khata.reminders(provider_id) WHERE provider_id IS NOT NULL;

CREATE TABLE khata.exports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id), report varchar(30) NOT NULL, params jsonb NOT NULL DEFAULT '{}', format varchar(4) NOT NULL CHECK (format IN ('pdf','xlsx')),
  title varchar(120) NOT NULL, status varchar(8) NOT NULL DEFAULT 'WAITING' CHECK (status IN ('WAITING','READY','FAILED')), file_id uuid, created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, file_id) REFERENCES khata.files(business_id, id));
CREATE INDEX ON khata.exports(business_id, created_at DESC);

-- Customers
CREATE TABLE khata.party_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL, party_id uuid NOT NULL, text varchar(500) NOT NULL, follow_up_on date, done_at timestamptz,
  created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY (business_id, party_id) REFERENCES khata.parties(business_id, id));
CREATE INDEX ON khata.party_notes(party_id);
CREATE INDEX ON khata.party_notes(business_id, follow_up_on) WHERE done_at IS NULL AND follow_up_on IS NOT NULL;
CREATE INDEX ON khata.parties USING gin (tags);
ALTER TABLE khata.ledger_entries DROP CONSTRAINT ledger_entries_source_check, ADD CONSTRAINT ledger_entries_source_check CHECK (source IN ('MANUAL','OPENING','BILL','BILL_PAYMENT','LOYALTY'));
CREATE TABLE khata.loyalty_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL, party_id uuid NOT NULL, points_count int NOT NULL CHECK (points_count <> 0), bill_id uuid, ledger_entry_id uuid,
  created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), voided_at timestamptz,
  FOREIGN KEY (business_id, party_id) REFERENCES khata.parties(business_id, id), FOREIGN KEY (business_id, bill_id) REFERENCES khata.bills(business_id, id),
  FOREIGN KEY (business_id, ledger_entry_id) REFERENCES khata.ledger_entries(business_id, id));
CREATE INDEX ON khata.loyalty_entries(party_id) WHERE voided_at IS NULL;
CREATE INDEX ON khata.loyalty_entries(bill_id);

-- Online shop
ALTER TABLE khata.items ADD COLUMN online boolean NOT NULL DEFAULT false, ADD COLUMN photo_file_id uuid, ADD COLUMN description varchar(500), ADD FOREIGN KEY (business_id, photo_file_id) REFERENCES khata.files(business_id, id);
CREATE TABLE khata.storefronts (
  business_id uuid PRIMARY KEY REFERENCES khata.businesses(id), slug varchar(40) NOT NULL UNIQUE, enabled boolean NOT NULL DEFAULT false, headline varchar(160),
  delivers boolean NOT NULL DEFAULT false, delivery_paise bigint NOT NULL DEFAULT 0 CHECK (delivery_paise >= 0), min_order_paise bigint NOT NULL DEFAULT 0 CHECK (min_order_paise >= 0), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE khata.store_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id), client_id uuid NOT NULL, number varchar(30) NOT NULL, track_token varchar(40) NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(18),'hex'),
  status varchar(10) NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW','ACCEPTED','READY','DONE','REJECTED')), name varchar(120) NOT NULL, mobile varchar(20) NOT NULL, address varchar(400), note varchar(300),
  delivery_paise bigint NOT NULL DEFAULT 0, total_paise bigint NOT NULL, lines jsonb NOT NULL, bill_id uuid, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, number), UNIQUE (business_id, client_id), FOREIGN KEY (business_id, bill_id) REFERENCES khata.bills(business_id, id));
CREATE INDEX ON khata.store_orders(business_id, created_at DESC);

-- Roles the owner makes. A member without one has the usual Manager or Staff rights.
CREATE TABLE khata.roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id), name varchar(40) NOT NULL, permissions varchar(20)[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (business_id, id), UNIQUE (business_id, name));
ALTER TABLE khata.members ADD COLUMN role_id uuid, ADD FOREIGN KEY (business_id, role_id) REFERENCES khata.roles(business_id, id);

-- Plans. No price means it cannot be bought yet; a limit that is not set means no limit.
CREATE TABLE khata.plans (code varchar(12) PRIMARY KEY, name varchar(40) NOT NULL, position int NOT NULL, price_paise bigint CHECK (price_paise > 0), team_limit int, reminder_limit int, online_shop boolean NOT NULL DEFAULT true);
INSERT INTO khata.plans (code, name, position) VALUES ('STARTER','Starter',1), ('GROWTH','Growth',2), ('PRO','Business Pro',3), ('ENTERPRISE','Enterprise',4);
CREATE TABLE khata.subscriptions (business_id uuid PRIMARY KEY REFERENCES khata.businesses(id), plan_code varchar(12) NOT NULL REFERENCES khata.plans(code), paid_until date NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE khata.subscription_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id), plan_code varchar(12) NOT NULL REFERENCES khata.plans(code), amount_paise bigint NOT NULL,
  provider_link_id varchar(60) NOT NULL UNIQUE, provider_payment_id varchar(60) UNIQUE, created_at timestamptz NOT NULL DEFAULT now(), paid_at timestamptz, from_date date, to_date date);
CREATE INDEX ON khata.subscription_payments(business_id);

DO $$ BEGIN CREATE ROLE khata_shop NOLOGIN; EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END $$;
DO $$ BEGIN
  IF NOT pg_has_role(current_user, 'khata_shop', 'MEMBER') THEN EXECUTE format('GRANT khata_shop TO %I', current_user); END IF;
END $$;
GRANT USAGE ON SCHEMA khata, identity TO khata_shop;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA khata TO khata_shop;
REVOKE INSERT, UPDATE, DELETE ON khata.plans, khata.subscriptions FROM khata_shop;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA khata TO khata_shop;
GRANT SELECT (id, mobile, full_name, mobile_verified_at) ON identity.users TO khata_shop;
DO $$ DECLARE t text; k text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='khata' AND tablename <> 'plans' LOOP
    k := CASE t WHEN 'businesses' THEN 'id' ELSE 'business_id' END;
    EXECUTE format('ALTER TABLE khata.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY own_shop ON khata.%I TO khata_shop USING (%I = current_setting(''app.shop'')::uuid) WITH CHECK (%I = current_setting(''app.shop'')::uuid)', t, k, k);
  END LOOP;
END $$;
`);
  }

  async down(): Promise<void> {
    throw new Error('Restore a backup instead: this change cannot be undone without losing records');
  }
}
