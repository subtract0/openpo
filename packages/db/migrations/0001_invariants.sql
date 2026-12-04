-- 1. Zero-sum deferred double-entry ledger trigger
CREATE OR REPLACE FUNCTION check_budget_batch_balanced()
RETURNS TRIGGER AS $$
DECLARE
  net_sum BIGINT;
  line_count INTEGER;
  target_batch_id UUID;
BEGIN
  target_batch_id := COALESCE(NEW.batch_id, OLD.batch_id);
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

DROP TRIGGER IF EXISTS trg_budget_batch_balanced ON budget_ledger_lines;
CREATE CONSTRAINT TRIGGER trg_budget_batch_balanced
  AFTER INSERT OR UPDATE OR DELETE ON budget_ledger_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_budget_batch_balanced();

-- 2. Idempotent domain check constraints
DO $$ BEGIN
  ALTER TABLE budget_ledger_lines
    ADD CONSTRAINT chk_ledger_bucket
    CHECK (bucket IN ('funding_source', 'available', 'encumbered', 'actual'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE budget_periods
    ADD CONSTRAINT chk_allocated_nonneg
    CHECK (allocated_minor >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE purchase_orders
    ADD CONSTRAINT chk_encumbered_remaining_nonneg
    CHECK (encumbered_remaining_minor >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE workspace_notification_channels
    ADD CONSTRAINT chk_notification_channel_type
    CHECK (channel_type IN ('slack', 'telegram'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3. NULLS NOT DISTINCT duplicate-invoice index (Postgres 15+)
CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_dedupe_nnd
  ON inbound_invoices (workspace_id, seller_vat_id, invoice_number)
  NULLS NOT DISTINCT;

-- 4. GoBD append-only immutability on double-entry budget ledger tables
CREATE OR REPLACE FUNCTION prevent_budget_ledger_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only (GoBD immutability); post a compensating journal batch instead', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_budget_ledger_lines_immutable ON budget_ledger_lines;
CREATE TRIGGER trg_budget_ledger_lines_immutable
  BEFORE UPDATE OR DELETE ON budget_ledger_lines
  FOR EACH ROW EXECUTE FUNCTION prevent_budget_ledger_mutation();

DROP TRIGGER IF EXISTS trg_budget_journal_batches_immutable ON budget_journal_batches;
CREATE TRIGGER trg_budget_journal_batches_immutable
  BEFORE UPDATE OR DELETE ON budget_journal_batches
  FOR EACH ROW EXECUTE FUNCTION prevent_budget_ledger_mutation();
