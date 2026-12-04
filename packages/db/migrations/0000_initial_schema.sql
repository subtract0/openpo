-- OpenPO v2 Baseline Schema Migration (Pass 6 Unified Single-Source DDL)
-- Matches packages/db/src/schema.ts 1:1. Safe for zero-devdep transactional execution via migrate-prod.ts.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Workspaces
CREATE TABLE IF NOT EXISTS workspaces (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name                   TEXT NOT NULL,
  base_currency          CHAR(3) NOT NULL DEFAULT 'EUR',
  plan_tier              TEXT NOT NULL DEFAULT 'free',
  stripe_customer_id     TEXT UNIQUE,
  stripe_subscription_id TEXT UNIQUE,
  subscription_status    TEXT NOT NULL DEFAULT 'active',
  auto_approve_max_minor BIGINT NOT NULL DEFAULT 25000,
  price_tol_bps          INTEGER NOT NULL DEFAULT 100,
  qty_tol_bps            INTEGER NOT NULL DEFAULT 0,
  abs_tol_minor          BIGINT NOT NULL DEFAULT 500,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Scoped API Keys
CREATE TABLE IF NOT EXISTS api_keys (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id   UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  key_prefix     TEXT NOT NULL,
  key_hash       TEXT NOT NULL UNIQUE,
  agent_id       TEXT NOT NULL,
  requester_type TEXT NOT NULL DEFAULT 'agent',
  role           TEXT NOT NULL DEFAULT 'agent',
  scopes         TEXT[] NOT NULL DEFAULT ARRAY['mcp:read', 'mcp:write']::TEXT[],
  revoked_at     TIMESTAMPTZ,
  last_used_at   TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_api_key_hash ON api_keys (key_hash);

-- 3. Multi-Tenant Notification Channels
CREATE TABLE IF NOT EXISTS workspace_notification_channels (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id        UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  channel_type        TEXT NOT NULL,
  target_id           TEXT NOT NULL,
  encrypted_bot_token BYTEA NOT NULL,
  active              BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ws_channel_type
  ON workspace_notification_channels (workspace_id, channel_type);

-- 4. Workspace Approvers
CREATE TABLE IF NOT EXISTS workspace_approvers (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id      UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id           UUID NOT NULL,
  channel           TEXT NOT NULL,
  external_user_id  TEXT NOT NULL,
  max_approve_minor BIGINT,
  active            BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ws_approver
  ON workspace_approvers (workspace_id, channel, external_user_id);

-- 5. Budget Periods
CREATE TABLE IF NOT EXISTS budget_periods (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id     UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  cost_center_code TEXT NOT NULL,
  name             TEXT NOT NULL,
  currency         CHAR(3) NOT NULL DEFAULT 'EUR',
  period_start     DATE NOT NULL,
  period_end       DATE NOT NULL,
  allocated_minor  BIGINT NOT NULL,
  owner_user_id    UUID NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_budget_period
  ON budget_periods (workspace_id, cost_center_code, period_start);

-- 6. Double-Entry Budget Journal & Ledger Lines
CREATE TABLE IF NOT EXISTS budget_journal_batches (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id     UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  budget_period_id UUID NOT NULL REFERENCES budget_periods(id),
  event_type       TEXT NOT NULL,
  reference_type   TEXT NOT NULL,
  reference_id     UUID NOT NULL,
  idempotency_key  TEXT NOT NULL UNIQUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS budget_ledger_lines (
  id               BIGSERIAL PRIMARY KEY,
  batch_id         UUID NOT NULL REFERENCES budget_journal_batches(id) ON DELETE RESTRICT,
  budget_period_id UUID NOT NULL REFERENCES budget_periods(id),
  bucket           TEXT NOT NULL,
  delta_minor      BIGINT NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_budget_ledger_period
  ON budget_ledger_lines (budget_period_id, bucket);

-- 7. Agent Spend Policies
CREATE TABLE IF NOT EXISTS agent_spend_policies (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id             UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  agent_id                 TEXT NOT NULL,
  max_single_po_minor      BIGINT NOT NULL DEFAULT 25000,
  max_rolling_24h_minor    BIGINT NOT NULL DEFAULT 75000,
  max_same_vendor_7d_minor BIGINT NOT NULL DEFAULT 50000,
  allowed_cost_centers     TEXT[] NOT NULL,
  active                   BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_agent_spend_policy
  ON agent_spend_policies (workspace_id, agent_id);

-- 8. Vendors
CREATE TABLE IF NOT EXISTS vendors (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id       UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  legal_name         TEXT NOT NULL,
  vat_id             TEXT,
  iban_hash          TEXT,
  iban_encrypted     BYTEA,
  bic                TEXT,
  payment_terms_days INTEGER NOT NULL DEFAULT 30,
  status             TEXT NOT NULL DEFAULT 'pending_onboarding',
  portal_email       TEXT NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_vat
  ON vendors (workspace_id, vat_id);

-- 9. PO Sequences
CREATE TABLE IF NOT EXISTS po_sequences (
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  fiscal_year  INTEGER NOT NULL,
  last_number  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (workspace_id, fiscal_year)
);

-- 10. Requisitions
CREATE TABLE IF NOT EXISTS requisitions (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id        UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  budget_period_id    UUID NOT NULL REFERENCES budget_periods(id),
  vendor_id           UUID NOT NULL REFERENCES vendors(id),
  requester_type      TEXT NOT NULL,
  requester_id        TEXT NOT NULL,
  justification       TEXT NOT NULL,
  currency            CHAR(3) NOT NULL DEFAULT 'EUR',
  total_net_minor     BIGINT NOT NULL,
  lines_json          JSONB NOT NULL,
  escalation_reasons  TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  status              TEXT NOT NULL DEFAULT 'pending_approval',
  idempotency_key     TEXT NOT NULL UNIQUE,
  approved_by_user_id UUID,
  approved_at         TIMESTAMPTZ,
  last_nudged_at      TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_req_agent_velocity
  ON requisitions (workspace_id, requester_id, created_at);

-- 11. Purchase Orders & Lines
CREATE TABLE IF NOT EXISTS purchase_orders (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id               UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  requisition_id             UUID UNIQUE REFERENCES requisitions(id),
  budget_period_id           UUID NOT NULL REFERENCES budget_periods(id),
  vendor_id                  UUID NOT NULL REFERENCES vendors(id),
  po_number                  TEXT NOT NULL,
  currency                   CHAR(3) NOT NULL DEFAULT 'EUR',
  total_net_minor            BIGINT NOT NULL,
  encumbered_remaining_minor BIGINT NOT NULL,
  status                     TEXT NOT NULL DEFAULT 'issued',
  supplier_portal_token      TEXT NOT NULL UNIQUE,
  issued_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_po_number
  ON purchase_orders (workspace_id, po_number);

CREATE TABLE IF NOT EXISTS purchase_order_lines (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  po_id             UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  line_number       INTEGER NOT NULL,
  sku               TEXT,
  description       TEXT NOT NULL,
  uom_code          TEXT NOT NULL DEFAULT 'C62',
  qty_ordered_micro BIGINT NOT NULL,
  unit_price_minor  BIGINT NOT NULL,
  line_net_minor    BIGINT NOT NULL,
  vat_rate_bps      INTEGER NOT NULL DEFAULT 1900
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_po_line_num
  ON purchase_order_lines (po_id, line_number);

-- 12. Spend Leases
CREATE TABLE IF NOT EXISTS spend_leases (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id     UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  po_id            UUID NOT NULL UNIQUE REFERENCES purchase_orders(id),
  vendor_vat_id    TEXT NOT NULL,
  max_amount_minor BIGINT NOT NULL,
  currency         CHAR(3) NOT NULL DEFAULT 'EUR',
  jwt_jti          TEXT NOT NULL UNIQUE,
  status           TEXT NOT NULL DEFAULT 'active',
  expires_at       TIMESTAMPTZ NOT NULL,
  redeemed_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. Vendor Contracts (Renewal-Trap Watchdog)
CREATE TABLE IF NOT EXISTS vendor_contracts (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id       UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  vendor_id          UUID NOT NULL REFERENCES vendors(id),
  annual_value_minor BIGINT NOT NULL,
  renewal_date       DATE NOT NULL,
  notice_period_days INTEGER NOT NULL DEFAULT 30,
  auto_renews        BOOLEAN NOT NULL DEFAULT TRUE,
  last_alerted_at    TIMESTAMPTZ
);

-- 14. Receipts & Receipt Lines
CREATE TABLE IF NOT EXISTS receipts (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id      UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  po_id             UUID NOT NULL REFERENCES purchase_orders(id),
  recorded_by_type  TEXT NOT NULL,
  recorded_by_id    TEXT NOT NULL,
  delivery_note_ref TEXT,
  received_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS receipt_lines (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id         UUID NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
  po_line_id         UUID NOT NULL REFERENCES purchase_order_lines(id),
  qty_accepted_micro BIGINT NOT NULL,
  qty_rejected_micro BIGINT NOT NULL DEFAULT 0,
  notes              TEXT
);

-- 15. Inbound Invoices & Lines
CREATE TABLE IF NOT EXISTS inbound_invoices (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id             UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  vendor_id                UUID REFERENCES vendors(id),
  matched_po_id            UUID REFERENCES purchase_orders(id),
  source_format            TEXT NOT NULL,
  profile_urn              TEXT,
  invoice_number           TEXT NOT NULL,
  invoice_type_code        TEXT NOT NULL DEFAULT '380',
  preceding_invoice_number TEXT,
  issue_date               DATE NOT NULL,
  currency                 CHAR(3) NOT NULL,
  buyer_reference          TEXT,
  po_reference_raw         TEXT,
  seller_vat_id            TEXT,
  seller_iban_hash         TEXT,
  doc_allowances_minor     BIGINT NOT NULL DEFAULT 0,
  doc_charges_minor        BIGINT NOT NULL DEFAULT 0,
  total_net_minor          BIGINT NOT NULL,
  total_vat_minor          BIGINT NOT NULL,
  total_gross_minor        BIGINT NOT NULL,
  raw_xml_sha256           TEXT NOT NULL,
  worm_archive_uri         TEXT NOT NULL,
  match_status             TEXT NOT NULL DEFAULT 'pending',
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_raw_sha256
  ON inbound_invoices (workspace_id, raw_xml_sha256);
CREATE INDEX IF NOT EXISTS idx_invoice_status
  ON inbound_invoices (workspace_id, match_status, created_at);

CREATE TABLE IF NOT EXISTS inbound_invoice_lines (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id         UUID NOT NULL REFERENCES inbound_invoices(id) ON DELETE CASCADE,
  invoice_line_id    TEXT NOT NULL,
  po_line_ref        INTEGER,
  matched_po_line_id UUID REFERENCES purchase_order_lines(id),
  sku                TEXT,
  description        TEXT NOT NULL,
  uom_code           TEXT,
  qty_invoiced_micro BIGINT NOT NULL,
  unit_price_minor   BIGINT NOT NULL,
  line_net_minor     BIGINT NOT NULL
);

-- 16. Three-Way Match Audit Records
CREATE TABLE IF NOT EXISTS three_way_matches (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id         UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  invoice_id           UUID NOT NULL REFERENCES inbound_invoices(id),
  po_id                UUID REFERENCES purchase_orders(id),
  outcome              TEXT NOT NULL,
  price_variance_minor BIGINT NOT NULL DEFAULT 0,
  qty_variance_micro   BIGINT NOT NULL DEFAULT 0,
  exceptions_json      JSONB NOT NULL DEFAULT '[]'::JSONB,
  budget_batch_id      UUID REFERENCES budget_journal_batches(id),
  evaluated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
