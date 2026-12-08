-- Pass 37 (Waves A1 + A6 + B2):
-- 1. Server-side B2B (§ 14 BGB), Terms & DPA consent ledger for workspace creation & Stripe Checkout.
-- 2. Structured Enterprise commercial licence inquiries table (replaces bare mailto).
-- 3. Self-service workspace deletion flag + trigger update preserving active-workspace GoBD immutability.

CREATE TABLE IF NOT EXISTS billing_consents (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id   UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  actor_user_id  UUID,
  terms_version  TEXT NOT NULL,
  dpa_version    TEXT NOT NULL,
  b2b_confirmed  BOOLEAN NOT NULL,
  ip_hash        TEXT NOT NULL,
  accepted_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_billing_consents_b2b CHECK (b2b_confirmed = true)
);

CREATE INDEX IF NOT EXISTS idx_billing_consents_ws_accepted
  ON billing_consents (workspace_id, accepted_at DESC);

CREATE TABLE IF NOT EXISTS enterprise_inquiries (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inquiry_ref    TEXT NOT NULL UNIQUE,
  company_name   TEXT NOT NULL,
  vat_id         TEXT,
  contact_email  TEXT NOT NULL,
  use_case       TEXT NOT NULL,
  locale         TEXT NOT NULL DEFAULT 'de',
  ip_hash        TEXT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_enterprise_inquiries_created
  ON enterprise_inquiries (created_at DESC);

ALTER TABLE workspaces
  ADD COLUMN IF NOT EXISTS deletion_requested_at TIMESTAMPTZ;

-- Allow owner-initiated self-service deletion (AGB § 7(4) / AVV § 7(2)) inside an atomic delete transaction
-- while keeping active production workspaces strictly append-only (GoBD immutability).
CREATE OR REPLACE FUNCTION prevent_audit_events_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' AND EXISTS (
    SELECT 1 FROM workspaces
     WHERE id = OLD.workspace_id
       AND ((is_demo AND expires_at < NOW()) OR deletion_requested_at IS NOT NULL)
  ) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Table audit_events is append-only (GoBD audit immutability)';
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION prevent_budget_ledger_mutation()
RETURNS TRIGGER AS $$
DECLARE
  ws_id UUID;
  ws_can_delete BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_TABLE_NAME = 'budget_journal_batches' THEN
      ws_id := OLD.workspace_id;
    ELSIF TG_TABLE_NAME = 'budget_ledger_lines' THEN
      SELECT workspace_id INTO ws_id FROM budget_periods WHERE id = OLD.budget_period_id;
    END IF;

    IF ws_id IS NOT NULL THEN
      SELECT ((is_demo = TRUE AND expires_at IS NOT NULL AND expires_at < NOW()) OR deletion_requested_at IS NOT NULL)
        INTO ws_can_delete
        FROM workspaces
       WHERE id = ws_id;
    END IF;

    IF COALESCE(ws_can_delete, FALSE) THEN
      RETURN OLD;
    END IF;
  END IF;

  RAISE EXCEPTION 'Table % is append-only (GoBD immutability); post a compensating journal batch instead', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION prevent_export_batches_mutation()
RETURNS TRIGGER AS $$
DECLARE
  ws_can_delete BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT ((is_demo = TRUE AND expires_at IS NOT NULL AND expires_at < NOW()) OR deletion_requested_at IS NOT NULL)
      INTO ws_can_delete
      FROM workspaces
     WHERE id = OLD.workspace_id;
    IF COALESCE(ws_can_delete, FALSE) THEN
      RETURN OLD;
    END IF;
  END IF;

  RAISE EXCEPTION 'Table export_batches is immutable; issue a new batch or compensating entry instead';
END;
$$ LANGUAGE plpgsql;
