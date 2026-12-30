import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * All money is stored as whole paise and all quantities as thousandths, so nothing is ever rounded by floats.
 * Child tables point at their parent with (business_id, id), so the database itself refuses a row that mixes two shops.
 * Ledger, stock and cash rows are never edited or deleted: a correction voids the old row and adds a new one.
 */
export class AddKhata1800000000001 implements MigrationInterface {
  name = 'AddKhata1800000000001';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto`);
    await q.query(`CREATE SCHEMA IF NOT EXISTS khata`);
    await q.query(`
CREATE TABLE khata.businesses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  name varchar(120) NOT NULL,
  category varchar(60),
  phone varchar(20), email varchar(160), address varchar(400),
  gstin varchar(15), state_code varchar(2),
  upi_id varchar(100), invoice_prefix varchar(4) NOT NULL DEFAULT 'INV',
  invoice_terms varchar(500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX ON khata.businesses(owner_id);

CREATE TABLE khata.members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES khata.businesses(id),
  user_id uuid,
  mobile varchar(20) NOT NULL,
  name varchar(120) NOT NULL,
  role varchar(10) NOT NULL CHECK (role IN ('OWNER','MANAGER','STAFF')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, mobile)
);
CREATE INDEX ON khata.members(user_id);
CREATE INDEX ON khata.members(mobile);

CREATE TABLE khata.parties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES khata.businesses(id),
  type varchar(10) NOT NULL CHECK (type IN ('CUSTOMER','SUPPLIER')),
  name varchar(120) NOT NULL,
  mobile varchar(20), address varchar(400), gstin varchar(15), state_code varchar(2),
  notes varchar(500),
  credit_limit_paise bigint CHECK (credit_limit_paise >= 0),
  due_date date,
  share_token varchar(40) NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(18),'hex'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz,
  UNIQUE (business_id, id)
);
CREATE INDEX ON khata.parties(business_id, type);
CREATE UNIQUE INDEX parties_mobile_uq ON khata.parties(business_id, type, mobile) WHERE mobile IS NOT NULL AND archived_at IS NULL;

CREATE TABLE khata.files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES khata.businesses(id),
  mime varchar(60) NOT NULL,
  size int NOT NULL,
  data bytea NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, id)
);

CREATE TABLE khata.items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES khata.businesses(id),
  kind varchar(10) NOT NULL DEFAULT 'PRODUCT' CHECK (kind IN ('PRODUCT','SERVICE')),
  name varchar(160) NOT NULL,
  unit varchar(12) NOT NULL DEFAULT 'pcs',
  sku varchar(60), hsn varchar(10), category varchar(60),
  sale_price_paise bigint NOT NULL DEFAULT 0 CHECK (sale_price_paise >= 0),
  purchase_price_paise bigint NOT NULL DEFAULT 0 CHECK (purchase_price_paise >= 0),
  tax_inclusive boolean NOT NULL DEFAULT false,
  gst_bps int NOT NULL DEFAULT 0 CHECK (gst_bps BETWEEN 0 AND 10000),
  low_stock_milli bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz,
  UNIQUE (business_id, id)
);

CREATE TABLE khata.bill_counters (
  business_id uuid NOT NULL REFERENCES khata.businesses(id),
  series varchar(20) NOT NULL,
  last_no int NOT NULL,
  PRIMARY KEY (business_id, series)
);

CREATE TABLE khata.bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES khata.businesses(id),
  client_id uuid,
  type varchar(16) NOT NULL CHECK (type IN ('SALE','PURCHASE','SALE_RETURN','PURCHASE_RETURN','ESTIMATE')),
  number varchar(30) NOT NULL,
  reference_no varchar(40),
  party_id uuid,
  party_name varchar(120) NOT NULL,
  party_gstin varchar(15),
  bill_date date NOT NULL,
  due_date date,
  state_code varchar(2),
  interstate boolean NOT NULL DEFAULT false,
  subtotal_paise bigint NOT NULL,
  discount_paise bigint NOT NULL,
  taxable_paise bigint NOT NULL,
  cgst_paise bigint NOT NULL, sgst_paise bigint NOT NULL, igst_paise bigint NOT NULL,
  round_off_paise bigint NOT NULL,
  total_paise bigint NOT NULL CHECK (total_paise >= 0),
  paid_paise bigint NOT NULL DEFAULT 0,
  notes varchar(500),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz, cancelled_by uuid,
  CHECK (paid_paise BETWEEN 0 AND total_paise),
  UNIQUE (business_id, id),
  UNIQUE (business_id, number),
  UNIQUE (business_id, client_id),
  FOREIGN KEY (business_id, party_id) REFERENCES khata.parties(business_id, id)
);
CREATE INDEX ON khata.bills(business_id, bill_date DESC);
CREATE INDEX ON khata.bills(party_id);

CREATE TABLE khata.bill_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  bill_id uuid NOT NULL,
  position int NOT NULL,
  item_id uuid,
  name varchar(160) NOT NULL,
  hsn varchar(10), unit varchar(12) NOT NULL,
  qty_milli bigint NOT NULL CHECK (qty_milli > 0),
  price_paise bigint NOT NULL CHECK (price_paise >= 0),
  cost_paise bigint NOT NULL DEFAULT 0,
  discount_paise bigint NOT NULL DEFAULT 0,
  tax_inclusive boolean NOT NULL,
  gst_bps int NOT NULL,
  taxable_paise bigint NOT NULL,
  cgst_paise bigint NOT NULL, sgst_paise bigint NOT NULL, igst_paise bigint NOT NULL,
  total_paise bigint NOT NULL,
  FOREIGN KEY (business_id, bill_id) REFERENCES khata.bills(business_id, id),
  FOREIGN KEY (business_id, item_id) REFERENCES khata.items(business_id, id)
);
CREATE INDEX ON khata.bill_lines(bill_id);
CREATE INDEX ON khata.bill_lines(item_id);

CREATE TABLE khata.ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  party_id uuid NOT NULL,
  client_id uuid,
  kind varchar(4) NOT NULL CHECK (kind IN ('GAVE','GOT')),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  entry_date date NOT NULL,
  note varchar(500),
  mode varchar(6) CHECK (mode IN ('CASH','ONLINE')),
  source varchar(12) NOT NULL DEFAULT 'MANUAL' CHECK (source IN ('MANUAL','OPENING','BILL','BILL_PAYMENT')),
  bill_id uuid, file_id uuid,
  replaces_id uuid REFERENCES khata.ledger_entries(id),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz, voided_by uuid,
  UNIQUE (business_id, id),
  UNIQUE (business_id, client_id),
  FOREIGN KEY (business_id, party_id) REFERENCES khata.parties(business_id, id),
  FOREIGN KEY (business_id, bill_id) REFERENCES khata.bills(business_id, id),
  FOREIGN KEY (business_id, file_id) REFERENCES khata.files(business_id, id)
);
CREATE INDEX ON khata.ledger_entries(business_id, party_id, entry_date) WHERE voided_at IS NULL;
CREATE INDEX ON khata.ledger_entries(business_id, entry_date);
CREATE INDEX ON khata.ledger_entries(bill_id);

CREATE TABLE khata.stock_moves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  item_id uuid NOT NULL,
  qty_milli bigint NOT NULL CHECK (qty_milli <> 0),
  reason varchar(12) NOT NULL CHECK (reason IN ('OPENING','IN','OUT','BILL')),
  bill_id uuid,
  note varchar(300),
  move_date date NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  FOREIGN KEY (business_id, item_id) REFERENCES khata.items(business_id, id),
  FOREIGN KEY (business_id, bill_id) REFERENCES khata.bills(business_id, id)
);
CREATE INDEX ON khata.stock_moves(item_id) WHERE voided_at IS NULL;
CREATE INDEX ON khata.stock_moves(bill_id);

CREATE TABLE khata.employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES khata.businesses(id),
  name varchar(120) NOT NULL,
  mobile varchar(20),
  salary_type varchar(8) NOT NULL CHECK (salary_type IN ('MONTHLY','DAILY')),
  salary_paise bigint NOT NULL CHECK (salary_paise >= 0),
  joined_on date NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz,
  UNIQUE (business_id, id)
);
CREATE TABLE khata.attendance (
  business_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  day_date date NOT NULL,
  status varchar(8) NOT NULL CHECK (status IN ('PRESENT','ABSENT','HALF','LEAVE')),
  marked_by uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (employee_id, day_date),
  FOREIGN KEY (business_id, employee_id) REFERENCES khata.employees(business_id, id)
);
CREATE TABLE khata.employee_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  client_id uuid,
  kind varchar(10) NOT NULL CHECK (kind IN ('SALARY','ADVANCE','BONUS','DEDUCTION')),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  mode varchar(6) CHECK (mode IN ('CASH','ONLINE')),
  pay_date date NOT NULL,
  note varchar(300),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  UNIQUE (business_id, id),
  UNIQUE (business_id, client_id),
  FOREIGN KEY (business_id, employee_id) REFERENCES khata.employees(business_id, id)
);

CREATE TABLE khata.cash_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES khata.businesses(id),
  client_id uuid,
  direction varchar(3) NOT NULL CHECK (direction IN ('IN','OUT')),
  mode varchar(6) NOT NULL CHECK (mode IN ('CASH','ONLINE')),
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  entry_date date NOT NULL,
  category varchar(60),
  note varchar(500),
  source varchar(8) NOT NULL DEFAULT 'MANUAL' CHECK (source IN ('MANUAL','LEDGER','BILL','STAFF')),
  ledger_entry_id uuid, bill_id uuid, employee_payment_id uuid, file_id uuid,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz, voided_by uuid,
  UNIQUE (business_id, client_id),
  FOREIGN KEY (business_id, ledger_entry_id) REFERENCES khata.ledger_entries(business_id, id),
  FOREIGN KEY (business_id, bill_id) REFERENCES khata.bills(business_id, id),
  FOREIGN KEY (business_id, employee_payment_id) REFERENCES khata.employee_payments(business_id, id),
  FOREIGN KEY (business_id, file_id) REFERENCES khata.files(business_id, id)
);
CREATE INDEX ON khata.cash_entries(business_id, entry_date);

CREATE TABLE khata.reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  party_id uuid NOT NULL,
  channel varchar(10) NOT NULL CHECK (channel IN ('WHATSAPP','SMS','SHARE')),
  balance_paise bigint NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, party_id) REFERENCES khata.parties(business_id, id)
);
CREATE INDEX ON khata.reminders(party_id, created_at DESC);

CREATE TABLE khata.activity (
  id bigserial PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES khata.businesses(id),
  user_id uuid NOT NULL,
  action varchar(40) NOT NULL,
  summary varchar(300) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON khata.activity(business_id, id DESC);
`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP SCHEMA khata CASCADE`);
  }
}
