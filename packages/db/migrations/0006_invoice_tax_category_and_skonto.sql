-- OpenPO v2 Pass 35 Migration
-- Persist primary EN 16931 BG-23 tax category (S/Z/E/AE/K/G/O) and BR-DE-18 Skonto amount
-- on inbound_invoices so DATEV EXTF v700 exports automatically emit BU 94 (§ 13b), BU 19 (EU K),
-- blank BU (Kleinunternehmer E), and Column 13 Skonto without manual accountant edits.

ALTER TABLE inbound_invoices
  ADD COLUMN IF NOT EXISTS primary_tax_category TEXT;

ALTER TABLE inbound_invoices
  ADD COLUMN IF NOT EXISTS skonto_minor BIGINT NOT NULL DEFAULT 0;
