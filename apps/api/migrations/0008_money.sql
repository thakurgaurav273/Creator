-- Up Migration
-- P5 Money (BUILD_SPEC §3G, §6 Money, §7 Invoices, FRONTEND_CONTRACT §2.7, ADR-005, Q5–Q8, Q25, Q26).
-- Grovyn keeps records only: it never moves money. All amounts are paise (bigint); rates are basis points.

-- Invoicing settings and the details printed on the creator's invoices. PAN and GSTIN are encrypted (Q8).
ALTER TABLE creators
  ADD COLUMN invoice_prefix   text NOT NULL DEFAULT 'INV-' CHECK (invoice_prefix ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,11}$'),
  ADD COLUMN gst_registered   boolean NOT NULL DEFAULT false,
  ADD COLUMN gst_state_code   char(2) REFERENCES states (gst_state_code) ON DELETE RESTRICT,
  ADD COLUMN business_name    text CHECK (length(btrim(business_name)) BETWEEN 1 AND 120),
  ADD COLUMN billing_address  text CHECK (length(billing_address) <= 500),
  ADD COLUMN pan_encrypted    text,
  ADD COLUMN gstin_encrypted  text;

-- The state a brand is billed in decides the GST split (same state → CGST + SGST, else IGST).
ALTER TABLE brands
  ADD COLUMN gst_state_code   char(2) REFERENCES states (gst_state_code) ON DELETE RESTRICT,
  ADD COLUMN billing_address  text CHECK (length(billing_address) <= 500),
  ADD COLUMN gstin            text CHECK (gstin ~ '^[0-9]{2}[A-Z0-9]{13}$');

-- How brands pay the creator, printed on invoices (UPI QR, bank transfer). The account number is encrypted (Q8).
CREATE TABLE creator_payment_details (
  creator_id                uuid PRIMARY KEY REFERENCES creators (id) ON DELETE CASCADE,
  upi_id                    text CHECK (length(upi_id) <= 320 AND upi_id ~ '^[a-zA-Z0-9._-]{2,}@[a-zA-Z][a-zA-Z0-9]{1,63}$'),
  account_holder            text CHECK (length(btrim(account_holder)) BETWEEN 1 AND 120),
  bank_name                 text CHECK (length(btrim(bank_name)) BETWEEN 1 AND 120),
  account_number_encrypted  text,
  account_last4             char(4) CHECK (account_last4 ~ '^[0-9]{4}$'),
  ifsc                      text CHECK (ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  version                   integer NOT NULL DEFAULT 1,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  CHECK ((account_number_encrypted IS NULL) = (account_last4 IS NULL)),
  CHECK (account_number_encrypted IS NULL OR ifsc IS NOT NULL)
);
CREATE TRIGGER creator_payment_details_updated_at BEFORE UPDATE ON creator_payment_details
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Gapless numbering per creator per Indian financial year (April–March, IST). The row is locked by the issuing
-- transaction, so a rolled-back issue gives its number back.
CREATE TABLE invoice_number_counters (
  creator_id  uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  fy          text NOT NULL CHECK (fy ~ '^[0-9]{4}-[0-9]{2}$'),
  next_value  integer NOT NULL CHECK (next_value >= 1),
  PRIMARY KEY (creator_id, fy)
);

CREATE TABLE invoices (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id         uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  collaboration_id   uuid REFERENCES collaborations (id) ON DELETE RESTRICT,
  brand_id           uuid REFERENCES brands (id) ON DELETE RESTRICT,
  kind               text NOT NULL DEFAULT 'FULL' CHECK (kind IN ('ADVANCE', 'BALANCE', 'FULL', 'OTHER')),
  -- Bill to: copied from the brand, or typed for an "Other client"; frozen when the invoice is issued.
  client_name        text NOT NULL CHECK (length(btrim(client_name)) BETWEEN 1 AND 120),
  client_address     text CHECK (length(client_address) <= 500),
  client_gstin       text CHECK (client_gstin ~ '^[0-9]{2}[A-Z0-9]{13}$'),
  client_state_code  char(2) REFERENCES states (gst_state_code) ON DELETE RESTRICT,
  -- Assigned at issue (Q6: {prefix}{FY}/{seq}).
  number             text CHECK (length(number) <= 40),
  fy                 text CHECK (fy ~ '^[0-9]{4}-[0-9]{2}$'),
  seq                integer CHECK (seq >= 1),
  issue_date         date,
  due_date           date NOT NULL,
  currency           char(3) NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  subtotal_paise     bigint NOT NULL DEFAULT 0 CHECK (subtotal_paise BETWEEN 0 AND 100000000000),
  gst_rate_bp        integer NOT NULL DEFAULT 0 CHECK (gst_rate_bp BETWEEN 0 AND 2800),
  gst_type           text NOT NULL DEFAULT 'NONE' CHECK (gst_type IN ('NONE', 'CGST_SGST', 'IGST')),
  cgst_paise         bigint NOT NULL DEFAULT 0 CHECK (cgst_paise >= 0),
  sgst_paise         bigint NOT NULL DEFAULT 0 CHECK (sgst_paise >= 0),
  igst_paise         bigint NOT NULL DEFAULT 0 CHECK (igst_paise >= 0),
  total_paise        bigint NOT NULL DEFAULT 0 CHECK (total_paise >= 0),
  -- The TDS the client is expected to deduct (Q5); what was actually deducted is on each payment (Q26).
  tds_rate_bp        integer NOT NULL DEFAULT 0 CHECK (tds_rate_bp BETWEEN 0 AND 3000),
  tds_section        text CHECK (length(tds_section) <= 20),
  status             text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID')),
  issued_at          timestamptz,
  voided_at          timestamptz,
  void_reason        text CHECK (length(btrim(void_reason)) BETWEEN 1 AND 500),
  notes              text CHECK (length(notes) <= 2000),
  version            integer NOT NULL DEFAULT 1,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (creator_id, number),
  UNIQUE (creator_id, fy, seq),
  CHECK ((number IS NULL) = (status = 'DRAFT')),
  CHECK ((number IS NULL) = (fy IS NULL) AND (number IS NULL) = (seq IS NULL) AND (number IS NULL) = (issue_date IS NULL)
         AND (number IS NULL) = (issued_at IS NULL)),
  CHECK ((status = 'VOID') = (voided_at IS NOT NULL) AND (status = 'VOID') = (void_reason IS NOT NULL)),
  CHECK (total_paise = subtotal_paise + cgst_paise + sgst_paise + igst_paise),
  CHECK (gst_type <> 'NONE' OR (cgst_paise = 0 AND sgst_paise = 0 AND igst_paise = 0)),
  CHECK (gst_type <> 'CGST_SGST' OR (igst_paise = 0 AND cgst_paise = sgst_paise)),
  CHECK (gst_type <> 'IGST' OR (cgst_paise = 0 AND sgst_paise = 0)),
  CHECK (gst_type = 'NONE' OR gst_rate_bp > 0),
  CHECK (status = 'DRAFT' OR subtotal_paise > 0)
);
CREATE INDEX invoices_creator_created_idx ON invoices (creator_id, created_at DESC, id DESC);
CREATE INDEX invoices_creator_open_idx ON invoices (creator_id, due_date) WHERE status IN ('ISSUED', 'PARTIALLY_PAID');
CREATE INDEX invoices_collaboration_idx ON invoices (collaboration_id) WHERE collaboration_id IS NOT NULL;
CREATE INDEX invoices_brand_idx ON invoices (brand_id) WHERE brand_id IS NOT NULL;
CREATE INDEX invoices_client_state_idx ON invoices (client_state_code) WHERE client_state_code IS NOT NULL;
CREATE TRIGGER invoices_updated_at BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE invoice_line_items (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id        uuid NOT NULL REFERENCES invoices (id) ON DELETE CASCADE,
  position          integer NOT NULL CHECK (position >= 0),
  description       text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 300),
  quantity          integer NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 10000),
  unit_price_paise  bigint NOT NULL CHECK (unit_price_paise BETWEEN 0 AND 100000000000),
  amount_paise      bigint NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (invoice_id, position),
  CHECK (amount_paise = quantity * unit_price_paise)
);

CREATE TABLE payments (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id          uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  invoice_id          uuid NOT NULL REFERENCES invoices (id) ON DELETE RESTRICT,
  amount_paise        bigint NOT NULL CHECK (amount_paise >= 0),
  tds_deducted_paise  bigint NOT NULL DEFAULT 0 CHECK (tds_deducted_paise >= 0),
  received_on         date NOT NULL,
  method              text NOT NULL DEFAULT 'UPI' CHECK (method IN ('BANK_TRANSFER', 'UPI', 'CHEQUE', 'CASH', 'OTHER')),
  reference           text CHECK (length(reference) <= 100),
  notes               text CHECK (length(notes) <= 1000),
  created_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (amount_paise + tds_deducted_paise > 0)
);
CREATE INDEX payments_invoice_idx ON payments (invoice_id);
CREATE INDEX payments_creator_received_idx ON payments (creator_id, received_on);

CREATE TABLE expenses (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id        uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  spent_on          date NOT NULL,
  description       text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 200),
  amount_paise      bigint NOT NULL CHECK (amount_paise BETWEEN 1 AND 100000000000),
  collaboration_id  uuid REFERENCES collaborations (id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX expenses_creator_spent_idx ON expenses (creator_id, spent_on DESC, id DESC);
CREATE INDEX expenses_collaboration_idx ON expenses (collaboration_id) WHERE collaboration_id IS NOT NULL;
CREATE TRIGGER expenses_updated_at BEFORE UPDATE ON expenses FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Payment reminders. COPIED records that the creator copied the reminder text (WS "logged on copy"); IN_APP and
-- EMAIL_TO_CREATOR are reminders to the creator at remind_at. Grovyn never messages the brand (§3, out of scope).
CREATE TABLE reminders (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id   uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  target_type  text NOT NULL DEFAULT 'INVOICE' CHECK (target_type IN ('INVOICE')),
  target_id    uuid NOT NULL REFERENCES invoices (id) ON DELETE CASCADE,
  channel      text NOT NULL CHECK (channel IN ('IN_APP', 'EMAIL_TO_CREATOR', 'COPIED')),
  remind_at    timestamptz NOT NULL,
  sent_at      timestamptz,
  note         text CHECK (length(note) <= 500),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (channel <> 'COPIED' OR sent_at IS NOT NULL)
);
CREATE INDEX reminders_target_idx ON reminders (target_id, created_at DESC);
CREATE INDEX reminders_creator_idx ON reminders (creator_id, remind_at);
CREATE INDEX reminders_due_idx ON reminders (remind_at) WHERE sent_at IS NULL;
CREATE TRIGGER reminders_updated_at BEFORE UPDATE ON reminders FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Money tasks on Today (§3C): invoice a completed collaboration, payment due/overdue, the creator's own reminders.
ALTER TABLE tasks DROP CONSTRAINT tasks_kind_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_kind_check
  CHECK (kind IN ('MANUAL', 'ENQUIRY', 'FOLLOW_UP', 'DELIVERABLE', 'REVISION', 'PUBLISH', 'WAITING', 'RIGHTS_ENDING',
                  'EXCLUSIVITY_ENDING', 'CONTENT', 'INVOICE', 'PAYMENT', 'REMINDER'));
ALTER TABLE tasks DROP CONSTRAINT tasks_source_type_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_source_type_check
  CHECK (source_type IN ('BRAND_ENQUIRY', 'DEAL', 'DELIVERABLE', 'COLLABORATION', 'CONTENT_PLAN_ITEM', 'INVOICE'));

-- Invoice issue and void, payment and payment-detail changes are audited (§9).
ALTER TABLE audit_log DROP CONSTRAINT audit_log_category_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_category_check
  CHECK (category IN ('AUTH', 'DECISIONS', 'ENQUIRIES', 'PRIVACY', 'SETTINGS', 'EXPORTS', 'TEAM', 'PROFILES', 'MONEY'));

-- Down Migration
UPDATE audit_log SET category = 'SETTINGS' WHERE category = 'MONEY';
ALTER TABLE audit_log DROP CONSTRAINT audit_log_category_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_category_check
  CHECK (category IN ('AUTH', 'DECISIONS', 'ENQUIRIES', 'PRIVACY', 'SETTINGS', 'EXPORTS', 'TEAM', 'PROFILES'));
DELETE FROM tasks WHERE kind IN ('INVOICE', 'PAYMENT', 'REMINDER') OR source_type = 'INVOICE';
ALTER TABLE tasks DROP CONSTRAINT tasks_source_type_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_source_type_check
  CHECK (source_type IN ('BRAND_ENQUIRY', 'DEAL', 'DELIVERABLE', 'COLLABORATION', 'CONTENT_PLAN_ITEM'));
ALTER TABLE tasks DROP CONSTRAINT tasks_kind_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_kind_check
  CHECK (kind IN ('MANUAL', 'ENQUIRY', 'FOLLOW_UP', 'DELIVERABLE', 'REVISION', 'PUBLISH', 'WAITING', 'RIGHTS_ENDING',
                  'EXCLUSIVITY_ENDING', 'CONTENT'));
DROP TABLE reminders;
DROP TABLE expenses;
DROP TABLE payments;
DROP TABLE invoice_line_items;
DROP TABLE invoices;
DROP TABLE invoice_number_counters;
DROP TABLE creator_payment_details;
ALTER TABLE brands
  DROP COLUMN gstin,
  DROP COLUMN billing_address,
  DROP COLUMN gst_state_code;
ALTER TABLE creators
  DROP COLUMN gstin_encrypted,
  DROP COLUMN pan_encrypted,
  DROP COLUMN billing_address,
  DROP COLUMN business_name,
  DROP COLUMN gst_state_code,
  DROP COLUMN gst_registered,
  DROP COLUMN invoice_prefix;
