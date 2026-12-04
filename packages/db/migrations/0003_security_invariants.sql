-- OpenPO v2 Security & Multi-Tenant Invariants Migration (Pass 10)
-- 1. Replaces global idempotency_key uniqueness with tenant-scoped UNIQUE (workspace_id, idempotency_key)
-- 2. Adds partial index for O(log N) cumulative BT-3=381 credit-note ceiling queries
-- 3. Adds workspace IANA timezone column for accurate local fiscal-year PO sequencing
-- 4. Migrates purchase_orders.supplier_portal_token -> SHA-256 supplier_portal_token_hash and drops plaintext

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Drop legacy single-column global UNIQUE constraints on idempotency_key
DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT t.relname AS tbl_name, c.conname AS con_name
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname IN ('requisitions', 'budget_journal_batches')
      AND c.contype = 'u'
      AND array_length(c.conkey, 1) = 1
      AND EXISTS (
        SELECT 1 FROM pg_attribute a
        WHERE a.attrelid = t.oid
          AND a.attnum = c.conkey[1]
          AND a.attname = 'idempotency_key'
      )
  LOOP
    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I', rec.tbl_name, rec.con_name);
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_requisitions_ws_idempotency
  ON requisitions (workspace_id, idempotency_key);

CREATE UNIQUE INDEX IF NOT EXISTS uq_budget_batches_ws_idempotency
  ON budget_journal_batches (workspace_id, idempotency_key);

-- 2. Fast partial lookup index for cumulative BT-3=381 credit-note ceiling checks
CREATE INDEX IF NOT EXISTS idx_invoices_credit_notes_parent
  ON inbound_invoices (workspace_id, seller_vat_id, preceding_invoice_number)
  WHERE invoice_type_code = '381'
    AND match_status IN ('matched_auto', 'matched_override', 'exported');

-- 3. Workspace-local IANA timezone for accurate Jan 1 fiscal-year PO sequencing
ALTER TABLE workspaces
  ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'Europe/Berlin';

-- 4. Hash supplier portal tokens (SHA-256) and eliminate plaintext bearer token storage
ALTER TABLE purchase_orders
  ADD COLUMN IF NOT EXISTS supplier_portal_token_hash TEXT;

DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'purchase_orders' AND column_name = 'supplier_portal_token'
  ) THEN
    UPDATE purchase_orders
      SET supplier_portal_token_hash = encode(digest(supplier_portal_token, 'sha256'), 'hex')
      WHERE supplier_portal_token_hash IS NULL AND supplier_portal_token IS NOT NULL;
    ALTER TABLE purchase_orders ALTER COLUMN supplier_portal_token_hash SET NOT NULL;
    ALTER TABLE purchase_orders DROP COLUMN supplier_portal_token;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_po_portal_token_hash
  ON purchase_orders (supplier_portal_token_hash);
