import { MigrationInterface, QueryRunner } from 'typeorm';

/** Sizes and colours, coupons, approvals, support tickets, a photo on a bill, and devices that get push notifications. */
export class AddKhataVariantsCouponsApprovals1800000000005 implements MigrationInterface {
  name = 'AddKhataVariantsCouponsApprovals1800000000005';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
-- Each size or colour is an item of its own, so stock, prices, barcodes, bills and reports treat it like any other item.
CREATE TABLE khata.item_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id), name varchar(80) NOT NULL,
  option_names varchar(20)[] NOT NULL CHECK (cardinality(option_names) BETWEEN 1 AND 3),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (business_id, id));
ALTER TABLE khata.items ADD COLUMN group_id uuid, ADD COLUMN options varchar(24)[],
  ADD FOREIGN KEY (business_id, group_id) REFERENCES khata.item_groups(business_id, id), ADD CHECK ((group_id IS NULL) = (options IS NULL));
CREATE UNIQUE INDEX items_variant_uq ON khata.items(group_id, options) WHERE group_id IS NOT NULL AND archived_at IS NULL;

-- A coupon counts as used by bills that are not cancelled and online orders still waiting for a bill, so nothing has to be counted up or down.
CREATE TABLE khata.coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id), code varchar(20) NOT NULL,
  percent_bps int CHECK (percent_bps BETWEEN 1 AND 10000), amount_paise bigint CHECK (amount_paise > 0), max_paise bigint CHECK (max_paise > 0), min_bill_paise bigint NOT NULL DEFAULT 0 CHECK (min_bill_paise >= 0),
  starts_on date, ends_on date, max_uses int CHECK (max_uses > 0), per_customer_uses int CHECK (per_customer_uses > 0), online boolean NOT NULL DEFAULT false, active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id), UNIQUE (business_id, code), CHECK ((percent_bps IS NULL) <> (amount_paise IS NULL)));
ALTER TABLE khata.bills ADD COLUMN coupon_id uuid, ADD COLUMN coupon_code varchar(20), ADD COLUMN coupon_paise bigint NOT NULL DEFAULT 0 CHECK (coupon_paise >= 0), ADD COLUMN file_id uuid,
  ADD FOREIGN KEY (business_id, coupon_id) REFERENCES khata.coupons(business_id, id), ADD FOREIGN KEY (business_id, file_id) REFERENCES khata.files(business_id, id);
CREATE INDEX ON khata.bills(coupon_id) WHERE coupon_id IS NOT NULL;
ALTER TABLE khata.bill_lines ADD COLUMN coupon_paise bigint NOT NULL DEFAULT 0 CHECK (coupon_paise >= 0);
ALTER TABLE khata.store_orders ADD COLUMN coupon_id uuid, ADD COLUMN coupon_code varchar(20), ADD COLUMN coupon_paise bigint NOT NULL DEFAULT 0 CHECK (coupon_paise >= 0),
  ADD FOREIGN KEY (business_id, coupon_id) REFERENCES khata.coupons(business_id, id);
CREATE INDEX ON khata.store_orders(coupon_id) WHERE coupon_id IS NOT NULL;

-- Approvals. A limit that is not set means nothing has to be approved. The request is kept whole and carried out when someone approves it.
ALTER TABLE khata.businesses ADD COLUMN approve_discount_bps int CHECK (approve_discount_bps BETWEEN 0 AND 10000),
  ADD COLUMN approve_return_paise bigint CHECK (approve_return_paise >= 0), ADD COLUMN approve_purchase_paise bigint CHECK (approve_purchase_paise >= 0);
CREATE TABLE khata.approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id), client_id uuid,
  kind varchar(16) NOT NULL CHECK (kind IN ('BILL','BILL_EDIT','BILL_CANCEL','PURCHASE_ORDER')), title varchar(200) NOT NULL, reason varchar(200) NOT NULL, note varchar(300), amount_paise bigint NOT NULL, payload jsonb NOT NULL,
  bill_id uuid, purchase_order_id uuid, status varchar(9) NOT NULL DEFAULT 'WAITING' CHECK (status IN ('WAITING','APPROVED','REJECTED','WITHDRAWN')),
  asked_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), decided_by uuid, decided_at timestamptz, answer varchar(300),
  UNIQUE (business_id, client_id), FOREIGN KEY (business_id, bill_id) REFERENCES khata.bills(business_id, id), FOREIGN KEY (business_id, purchase_order_id) REFERENCES khata.purchase_orders(business_id, id));
CREATE INDEX ON khata.approvals(business_id, created_at DESC);
-- Set: only this person sees it, whatever their role.
ALTER TABLE khata.notifications ADD COLUMN user_id uuid;

-- Support tickets
CREATE TABLE khata.tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id), ticket_no bigserial UNIQUE, topic varchar(12) NOT NULL, subject varchar(120) NOT NULL,
  status varchar(8) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ANSWERED','CLOSED')), opened_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (business_id, id));
CREATE INDEX ON khata.tickets(business_id, updated_at DESC);
CREATE INDEX ON khata.tickets(status, updated_at);
CREATE TABLE khata.ticket_messages (
  id bigserial PRIMARY KEY, business_id uuid NOT NULL, ticket_id uuid NOT NULL, from_support boolean NOT NULL DEFAULT false, user_id uuid NOT NULL, text varchar(2000) NOT NULL, file_id uuid, created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, ticket_id) REFERENCES khata.tickets(business_id, id), FOREIGN KEY (business_id, file_id) REFERENCES khata.files(business_id, id));
CREATE INDEX ON khata.ticket_messages(ticket_id, id);

-- Phones and browsers that get push notifications. Tied to the login, so signing out stops them.
CREATE TABLE identity.push_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE, family_id uuid NOT NULL, kind varchar(3) NOT NULL CHECK (kind IN ('APP','WEB')),
  token varchar(1000) NOT NULL UNIQUE, keys jsonb, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX ON identity.push_devices(user_id);

DO $$ DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['item_groups','coupons','approvals','tickets','ticket_messages'] LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON khata.%I TO khata_shop', t);
    EXECUTE format('ALTER TABLE khata.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY own_shop ON khata.%I TO khata_shop USING (business_id = current_setting(''app.shop'')::uuid) WITH CHECK (business_id = current_setting(''app.shop'')::uuid)', t);
  END LOOP;
END $$;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA khata TO khata_shop;
`);
  }

  async down(): Promise<void> {
    throw new Error('Restore a backup instead: this change cannot be undone without losing records');
  }
}
