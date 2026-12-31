import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Stock policy, locations, batches, purchase orders, drafts, bill editing, daily closing, device sessions.
 * Balances and stock are now kept up to date by triggers, inside the same transaction as the entry that changes them,
 * so lists can be sorted and paged without adding up the whole ledger.
 */
export class AddKhataShopOperations1800000000002 implements MigrationInterface {
  name = 'AddKhataShopOperations1800000000002';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);
    await q.query(`
ALTER TABLE identity.sessions ADD COLUMN IF NOT EXISTS user_agent varchar(300), ADD COLUMN IF NOT EXISTS app varchar(10);

ALTER TABLE khata.files ALTER COLUMN mime TYPE varchar(120), ALTER COLUMN data DROP NOT NULL, ADD COLUMN storage_key varchar(200), ADD CHECK (data IS NOT NULL OR storage_key IS NOT NULL);
ALTER TABLE khata.businesses
  ADD COLUMN business_type varchar(12) CHECK (business_type IN ('RETAILER','WHOLESALER','MANUFACTURER','DISTRIBUTOR','SERVICES','OTHER')),
  ADD COLUMN logo_file_id uuid,
  ADD COLUMN allow_negative_stock boolean NOT NULL DEFAULT false,
  ADD FOREIGN KEY (id, logo_file_id) REFERENCES khata.files(business_id, id);

-- Balances
ALTER TABLE khata.parties ADD COLUMN balance_paise bigint NOT NULL DEFAULT 0, ADD COLUMN last_entry_at timestamptz,
  ADD COLUMN share_expires_on date, ADD COLUMN share_pin_hash varchar(64), ADD COLUMN share_pin_tries int NOT NULL DEFAULT 0;
UPDATE khata.parties p SET balance_paise=x.b, last_entry_at=x.t FROM (
  SELECT party_id, sum(CASE kind WHEN 'GAVE' THEN amount_paise ELSE -amount_paise END) AS b, max(created_at) AS t FROM khata.ledger_entries WHERE voided_at IS NULL GROUP BY 1) x WHERE x.party_id=p.id;
CREATE FUNCTION khata.keep_balance() RETURNS trigger LANGUAGE plpgsql AS $$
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
CREATE TRIGGER keep_balance AFTER INSERT OR UPDATE OF voided_at ON khata.ledger_entries FOR EACH ROW EXECUTE FUNCTION khata.keep_balance();
CREATE INDEX ON khata.parties(business_id, last_entry_at DESC);
CREATE INDEX ON khata.parties USING gin (name gin_trgm_ops);
CREATE INDEX ON khata.items USING gin (name gin_trgm_ops);
CREATE INDEX ON khata.bills(business_id, party_id, bill_date DESC);

-- Stock by place and batch. No location means the shop itself.
CREATE TABLE khata.locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id),
  name varchar(60) NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), archived_at timestamptz, UNIQUE (business_id, id));
CREATE UNIQUE INDEX locations_name_uq ON khata.locations(business_id, lower(name)) WHERE archived_at IS NULL;
CREATE TABLE khata.stock_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL, item_id uuid NOT NULL,
  batch_no varchar(40) NOT NULL, expiry_date date, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id), UNIQUE (item_id, batch_no), FOREIGN KEY (business_id, item_id) REFERENCES khata.items(business_id, id));
CREATE INDEX ON khata.stock_batches(business_id, expiry_date);
CREATE TABLE khata.stock_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id), client_id uuid,
  from_location_id uuid, to_location_id uuid, move_date date NOT NULL, note varchar(300),
  created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (business_id, id), UNIQUE (business_id, client_id),
  CHECK (from_location_id IS DISTINCT FROM to_location_id),
  FOREIGN KEY (business_id, from_location_id) REFERENCES khata.locations(business_id, id), FOREIGN KEY (business_id, to_location_id) REFERENCES khata.locations(business_id, id));
ALTER TABLE khata.items ADD COLUMN stock_milli bigint NOT NULL DEFAULT 0, ADD COLUMN barcode varchar(48), ADD COLUMN track_batches boolean NOT NULL DEFAULT false, ADD COLUMN reorder_milli bigint NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX items_barcode_uq ON khata.items(business_id, barcode) WHERE barcode IS NOT NULL AND archived_at IS NULL;
ALTER TABLE khata.stock_moves ADD COLUMN location_id uuid, ADD COLUMN batch_id uuid, ADD COLUMN transfer_id uuid,
  ADD FOREIGN KEY (business_id, location_id) REFERENCES khata.locations(business_id, id), ADD FOREIGN KEY (business_id, batch_id) REFERENCES khata.stock_batches(business_id, id),
  ADD FOREIGN KEY (business_id, transfer_id) REFERENCES khata.stock_transfers(business_id, id),
  DROP CONSTRAINT stock_moves_reason_check, ADD CONSTRAINT stock_moves_reason_check CHECK (reason IN ('OPENING','IN','OUT','BILL','TRANSFER'));
CREATE TABLE khata.stock_levels (
  business_id uuid NOT NULL, item_id uuid NOT NULL, location_id uuid, batch_id uuid, qty_milli bigint NOT NULL,
  UNIQUE NULLS NOT DISTINCT (item_id, location_id, batch_id), FOREIGN KEY (business_id, item_id) REFERENCES khata.items(business_id, id));
CREATE INDEX ON khata.stock_levels(business_id);
INSERT INTO khata.stock_levels SELECT business_id, item_id, NULL, NULL, sum(qty_milli) FROM khata.stock_moves WHERE voided_at IS NULL GROUP BY 1,2;
UPDATE khata.items i SET stock_milli=l.qty_milli FROM khata.stock_levels l WHERE l.item_id=i.id;
CREATE FUNCTION khata.keep_stock() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d bigint := NEW.qty_milli;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF OLD.voided_at IS NOT NULL OR NEW.voided_at IS NULL THEN RETURN NULL; END IF;
    d := -d;
  END IF;
  UPDATE khata.items SET stock_milli=stock_milli+d WHERE id=NEW.item_id;
  INSERT INTO khata.stock_levels AS l VALUES (NEW.business_id, NEW.item_id, NEW.location_id, NEW.batch_id, d)
    ON CONFLICT (item_id, location_id, batch_id) DO UPDATE SET qty_milli=l.qty_milli+d;
  RETURN NULL;
END $$;
CREATE TRIGGER keep_stock AFTER INSERT OR UPDATE OF voided_at ON khata.stock_moves FOR EACH ROW EXECUTE FUNCTION khata.keep_stock();

CREATE TABLE khata.price_lists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id), name varchar(60) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (business_id, id), UNIQUE (business_id, name));
CREATE TABLE khata.price_list_items (
  business_id uuid NOT NULL, price_list_id uuid NOT NULL, item_id uuid NOT NULL, price_paise bigint NOT NULL CHECK (price_paise >= 0), PRIMARY KEY (price_list_id, item_id),
  FOREIGN KEY (business_id, price_list_id) REFERENCES khata.price_lists(business_id, id) ON DELETE CASCADE, FOREIGN KEY (business_id, item_id) REFERENCES khata.items(business_id, id));
ALTER TABLE khata.parties ADD COLUMN price_list_id uuid, ADD FOREIGN KEY (business_id, price_list_id) REFERENCES khata.price_lists(business_id, id);

-- Purchase orders
CREATE TABLE khata.purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL, client_id uuid, number varchar(30) NOT NULL, party_id uuid NOT NULL, location_id uuid,
  order_date date NOT NULL, expected_date date, notes varchar(500), total_paise bigint NOT NULL,
  created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), cancelled_at timestamptz,
  UNIQUE (business_id, id), UNIQUE (business_id, number), UNIQUE (business_id, client_id),
  FOREIGN KEY (business_id, party_id) REFERENCES khata.parties(business_id, id), FOREIGN KEY (business_id, location_id) REFERENCES khata.locations(business_id, id));
CREATE INDEX ON khata.purchase_orders(business_id, order_date DESC);
CREATE TABLE khata.purchase_order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL, purchase_order_id uuid NOT NULL, position int NOT NULL, item_id uuid,
  name varchar(160) NOT NULL, hsn varchar(10), unit varchar(12) NOT NULL, qty_milli bigint NOT NULL CHECK (qty_milli > 0), received_milli bigint NOT NULL DEFAULT 0 CHECK (received_milli >= 0),
  price_paise bigint NOT NULL CHECK (price_paise >= 0), gst_bps int NOT NULL DEFAULT 0, UNIQUE (business_id, id),
  FOREIGN KEY (business_id, purchase_order_id) REFERENCES khata.purchase_orders(business_id, id), FOREIGN KEY (business_id, item_id) REFERENCES khata.items(business_id, id));
CREATE INDEX ON khata.purchase_order_lines(purchase_order_id);

-- Bills: drafts, edits, place
ALTER TABLE khata.bills ADD COLUMN location_id uuid, ADD COLUMN purchase_order_id uuid, ADD COLUMN edited_at timestamptz,
  ADD FOREIGN KEY (business_id, location_id) REFERENCES khata.locations(business_id, id), ADD FOREIGN KEY (business_id, purchase_order_id) REFERENCES khata.purchase_orders(business_id, id);
ALTER TABLE khata.bill_lines ADD COLUMN batch_no varchar(120), ADD COLUMN expiry_date date, ADD COLUMN order_line_id uuid, ADD FOREIGN KEY (business_id, order_line_id) REFERENCES khata.purchase_order_lines(business_id, id);
CREATE TABLE khata.bill_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id), type varchar(16) NOT NULL, title varchar(120) NOT NULL, total_paise bigint NOT NULL DEFAULT 0,
  data jsonb NOT NULL, created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX ON khata.bill_drafts(business_id, updated_at DESC);
CREATE TABLE khata.bill_revisions (
  id bigserial PRIMARY KEY, business_id uuid NOT NULL, bill_id uuid NOT NULL, snapshot jsonb NOT NULL, edited_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, bill_id) REFERENCES khata.bills(business_id, id));
CREATE INDEX ON khata.bill_revisions(bill_id);

-- Closing the day
ALTER TABLE khata.cash_entries ADD COLUMN replaces_id uuid REFERENCES khata.cash_entries(id), ADD UNIQUE (business_id, id),
  DROP CONSTRAINT cash_entries_source_check, ADD CONSTRAINT cash_entries_source_check CHECK (source IN ('MANUAL','LEDGER','BILL','STAFF','CLOSING'));
CREATE TABLE khata.daily_closings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL REFERENCES khata.businesses(id), day_date date NOT NULL,
  opening_paise bigint NOT NULL, cash_in_paise bigint NOT NULL, cash_out_paise bigint NOT NULL, expected_paise bigint NOT NULL, counted_paise bigint NOT NULL CHECK (counted_paise >= 0),
  cash_entry_id uuid, note varchar(300), closed_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), voided_at timestamptz,
  FOREIGN KEY (business_id, cash_entry_id) REFERENCES khata.cash_entries(business_id, id));
CREATE UNIQUE INDEX daily_closings_uq ON khata.daily_closings(business_id, day_date) WHERE voided_at IS NULL;
`);
  }

  async down(): Promise<void> {
    throw new Error('Restore a backup instead: this change cannot be undone without losing records');
  }
}
