-- OpenPO v2 Pass 22 Migration
-- Allow opt-in DATEV EXTF v700 Buchungsstapel batches in export_batches & export_batch_items

ALTER TABLE export_batches
  DROP CONSTRAINT IF EXISTS export_batches_export_kind_check;

ALTER TABLE export_batches
  ADD CONSTRAINT export_batches_export_kind_check
  CHECK (export_kind IN ('accounting_csv', 'accounting_json', 'datev_extf_v700', 'sepa_pain001'));

ALTER TABLE export_batch_items
  DROP CONSTRAINT IF EXISTS export_batch_items_export_kind_check;

ALTER TABLE export_batch_items
  ADD CONSTRAINT export_batch_items_export_kind_check
  CHECK (export_kind IN ('accounting_csv', 'accounting_json', 'datev_extf_v700', 'sepa_pain001'));
