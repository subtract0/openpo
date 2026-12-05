-- OpenPO v2 Pass 16 Hardening Migration
-- 1. Persist EN 16931 BT-113 (prepaid), BT-114 (rounding), BT-115 (due_payable_minor) and approved vendor IBAN snapshot
-- 2. Decouple Accounting CSV/JSON exports from SEPA pain.001 payment runs with immutable, re-downloadable export_batches
-- 3. Add append-only audit_events journal (immutable via trigger for production workspaces)
-- 4. Isolate demo workspaces (is_demo + expires_at) with safe expired-demo purge support while preserving GoBD immutability on real workspaces
-- 5. Track vendor iban_version on IBAN rotations

ALTER TABLE workspaces
  ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_workspaces_demo_expiry
  ON workspaces (is_demo, expires_at)
  WHERE is_demo = TRUE;

ALTER TABLE vendors
  ADD COLUMN IF NOT EXISTS iban_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE inbound_invoices
  ADD COLUMN IF NOT EXISTS prepaid_minor BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rounding_minor BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS due_payable_minor BIGINT,
  ADD COLUMN IF NOT EXISTS matched_vendor_iban_hash TEXT,
  ADD COLUMN IF NOT EXISTS accounting_exported_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS accounting_export_run_id UUID,
  ADD COLUMN IF NOT EXISTS sepa_exported_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS sepa_payment_run_id UUID;

-- Historical documents did not record BT-115 or the approved bank snapshot. Preserve
-- the original rows for accounting and require reconciliation before a payment file.
ALTER TABLE inbound_invoices ADD COLUMN IF NOT EXISTS sepa_hold_reason TEXT;
UPDATE inbound_invoices SET sepa_hold_reason = 'LEGACY_PAYABLE_UNVERIFIED'
 WHERE due_payable_minor IS NULL;

CREATE INDEX IF NOT EXISTS idx_invoices_accounting_pending
  ON inbound_invoices (workspace_id, match_status, created_at)
  WHERE accounting_exported_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_invoices_sepa_pending
  ON inbound_invoices (workspace_id, match_status, created_at)
  WHERE sepa_exported_at IS NULL;

-- Immutable export batches (Accounting CSV/JSON & SEPA pain.001.001.09 payment runs)
CREATE TABLE IF NOT EXISTS export_batches (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id      UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  export_kind       TEXT NOT NULL CHECK (export_kind IN ('accounting_csv', 'accounting_json', 'sepa_pain001')),
  item_count        INTEGER NOT NULL CHECK (item_count > 0),
  total_amount_minor BIGINT NOT NULL DEFAULT 0,
  currency          CHAR(3) NOT NULL DEFAULT 'EUR',
  payload_sha256    TEXT NOT NULL,
  filename          TEXT NOT NULL,
  payload_text      TEXT NOT NULL,
  created_by_id     UUID,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_export_batches_ws_created
  ON export_batches (workspace_id, export_kind, created_at DESC);

CREATE TABLE IF NOT EXISTS export_batch_items (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id          UUID NOT NULL REFERENCES export_batches(id) ON DELETE CASCADE,
  workspace_id      UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  invoice_id        UUID NOT NULL REFERENCES inbound_invoices(id) ON DELETE CASCADE,
  export_kind       TEXT NOT NULL CHECK (export_kind IN ('accounting_csv', 'accounting_json', 'sepa_pain001')),
  amount_minor      BIGINT NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- An invoice can be exported at most ONCE per channel (accounting vs SEPA payment), never cannibalizing the other
CREATE UNIQUE INDEX IF NOT EXISTS uq_export_batch_item_channel
  ON export_batch_items (workspace_id, invoice_id, export_kind);

-- Append-only audit events table (immutable for production workspaces)
CREATE TABLE IF NOT EXISTS audit_events (
  id                BIGSERIAL PRIMARY KEY,
  workspace_id      UUID NOT NULL,
  actor_type        TEXT NOT NULL,
  actor_id          TEXT NOT NULL,
  action            TEXT NOT NULL,
  target_type       TEXT NOT NULL,
  target_id         TEXT NOT NULL,
  reason            TEXT,
  metadata_json     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_events_ws_created
  ON audit_events (workspace_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_audit_events_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' AND EXISTS (SELECT 1 FROM workspaces WHERE id = OLD.workspace_id AND is_demo AND expires_at < NOW()) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Table audit_events is append-only (GoBD audit immutability)';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_events_immutable ON audit_events;
CREATE TRIGGER trg_audit_events_immutable
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_events_mutation();

-- Preserve strict GoBD immutability on all production workspaces, while allowing TTL purge of expired demo sandboxes
CREATE OR REPLACE FUNCTION prevent_budget_ledger_mutation()
RETURNS TRIGGER AS $$
DECLARE
  ws_id UUID;
  ws_is_expired_demo BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_TABLE_NAME = 'budget_journal_batches' THEN
      ws_id := OLD.workspace_id;
    ELSIF TG_TABLE_NAME = 'budget_ledger_lines' THEN
      SELECT workspace_id INTO ws_id FROM budget_periods WHERE id = OLD.budget_period_id;
    END IF;

    IF ws_id IS NOT NULL THEN
      SELECT (is_demo = TRUE AND expires_at IS NOT NULL AND expires_at < NOW())
        INTO ws_is_expired_demo
        FROM workspaces
       WHERE id = ws_id;
    END IF;

    IF COALESCE(ws_is_expired_demo, FALSE) THEN
      RETURN OLD;
    END IF;
  END IF;

  RAISE EXCEPTION 'Table % is append-only (GoBD immutability); post a compensating journal batch instead', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION prevent_export_batches_mutation()
RETURNS TRIGGER AS $$
DECLARE
  ws_is_expired_demo BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT (is_demo = TRUE AND expires_at IS NOT NULL AND expires_at < NOW())
      INTO ws_is_expired_demo
      FROM workspaces
     WHERE id = OLD.workspace_id;
    IF COALESCE(ws_is_expired_demo, FALSE) THEN
      RETURN OLD;
    END IF;
  END IF;

  RAISE EXCEPTION 'Table export_batches is immutable; issue a new batch or compensating entry instead';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_export_batches_immutable ON export_batches;
CREATE TRIGGER trg_export_batches_immutable
  BEFORE UPDATE OR DELETE ON export_batches
  FOR EACH ROW EXECUTE FUNCTION prevent_export_batches_mutation();

CREATE TRIGGER trg_export_batch_items_immutable
  BEFORE UPDATE OR DELETE ON export_batch_items
  FOR EACH ROW EXECUTE FUNCTION prevent_export_batches_mutation();

CREATE OR REPLACE FUNCTION check_budget_batch_balanced()
RETURNS TRIGGER AS $$
DECLARE
  net_sum BIGINT;
  line_count INTEGER;
  target_batch_id UUID;
BEGIN
  target_batch_id := COALESCE(NEW.batch_id, OLD.batch_id);
  -- Only expired demo journals can pass the BEFORE DELETE guard. Their batch
  -- no longer exists when this deferred row check fires at commit.
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM budget_journal_batches WHERE id = target_batch_id) THEN
    RETURN OLD;
  END IF;
  SELECT COALESCE(SUM(delta_minor), 0), COUNT(*)
    INTO net_sum, line_count
    FROM budget_ledger_lines
   WHERE batch_id = target_batch_id;

  IF line_count < 2 THEN
    RAISE EXCEPTION 'Budget journal batch % requires at least 2 legs (got %)', target_batch_id, line_count;
  END IF;
  IF net_sum <> 0 THEN
    RAISE EXCEPTION 'Unbalanced budget journal batch %: SUM(delta_minor) = %', target_batch_id, net_sum;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;
