---
name: openpo-procurement
description: Safely check department budgets, submit spend requisitions, issue Purchase Orders, mint Ed25519 spend leases, run deterministic EN 16931 3-way invoice matching, export DATEV EXTF v700 / SEPA pain.001, and inspect/generate XRechnung/ZUGFeRD e-invoices via OpenPO & OpenBeleg MCP.
---

# OpenPO & OpenBeleg Agent Execution Protocol

## Endpoints
- **Keyless Public EN 16931 MCP (6 tools + 2 resources, zero auth):** `https://api.openbeleg.de/v1/mcp/public` (DE/OpenBeleg) or `https://api.openpo.dev/v1/mcp/public` (EN/OpenPO)
- **Authenticated Workspace MCP (16 tools, Bearer token):** `https://api.openpo.dev/v1/mcp`
- **Machine-Readable Discovery:** `/llms.txt`, `/SKILL.md`, `/openapi.json`, `/.well-known/agent-card.json`, `/.well-known/openbeleg-jwks.json`
- **Zero-AGPL MIT Node SDK (`@openpo/sdk`):** `verifyOpenBelegReceipt`, `fetchOpenBelegJwks`, `inspectEinvoicePublic`, `generateEinvoicePublic`, `verifyThreeWayPublic`, `verifyOpenPoSpendLease`

## Stateless E-Invoice & Ed25519 Receipt Workflow (Keyless or Authenticated)
1. **Smoke Test / Fixtures:** Call `einvoice_list_samples` to inspect the 5 deterministic test fixtures.
2. **Inspect & Sign Receipt:** Call `einvoice_inspect` with `sample_id`, `xml`, or `file_base64` (+ optional `expected_iban`, `expected_po_number`, `expected_net_eur`) to get deterministic EN 16931 math checks, exact `BT-115` payable, and a signed `openbeleg.receipt.v1` Ed25519 receipt.
3. **Render Printable QR Prüfbericht PDF:** Call `einvoice_render_report_pdf` with `{ receipt, checks, locale }` to receive a base64 1-page A4 PDF Prüfbericht containing a scannable verification QR code and embedded `openbeleg-receipt.json` (rejects unsigned or tampered receipts).
4. **Verify Receipt or Prüfbericht PDF:** Call `einvoice_verify_receipt` with `receipt` (JSON) or `pdf_base64`. Any 1-cent tamper fails with `PAYLOAD_HASH_MISMATCH_TAMPERED`.
5. **Generate XRechnung / ZUGFeRD:** Call `einvoice_generate` (`format: "xml"` or `"zugferd_pdf"`; `tax_regime: "standard"`, `"kleinunternehmer"` for § 19 UStG Cat. E with `seller_tax_number`, `"reverse_charge"` for § 13b UStG Cat. AE with `buyer_vat_id`, or `"intra_community"` for § 4 Nr. 1b UStG Cat. K / `VATEX-EU-IC`) using integer minor units (`"10000"` = 100.00 EUR) and integer micro-units (`"1000000"` = 1.0 unit). Local CLI parity includes `check`, `verify`, `verify-batch`, `verify-receipt`, `render-report`, and `generate`.
6. **Stateless 6-Gate 3-Way Match (Zero DB):** Call `einvoice_verify_three_way` (or HTTP `POST https://api.openbeleg.de/api/v1/public/verify-three-way`) with `sample_id`, `xml`, or `file_base64` plus optional `approved_vendor` (`status`, `vat_id`, `iban`), `order` (`po_number`, `currency`, `lines[]` with `qty_ordered_micro`, `unit_price_minor`, `qty_received_micro`), and `tolerance_bps` to obtain deterministic `APPROVE_FOR_PAYMENT` / `HOLD_FOR_REVIEW` / `HALT_FRAUD_RISK` / `REJECT_COMPLIANCE` decisions, exact `BT-115` payable, and `BR-DE-18` Skonto math.

## Authenticated Workspace Procurement Protocol
1. **Pre-Flight Budget Check:** Read `po://budgets/summary` or invoke `budget_check_availability` for the target `cost_center_code` before proposing spend. All amounts use integer minor units (`20000` = 200.00 EUR); all quantities use integer micro-units (`1000000` = 1.0 unit).
2. **Verify Approved Vendor:** Call `vendor_lookup_or_invite`. Only `status: "approved"` vendors can receive Purchase Orders; never attempt to bypass pending vendor onboarding or 4-eyes IBAN change holds.
3. **Compare Competitive Bids (Optional):** When purchasing tail-spend above 500 EUR, invoke `rfq_broadcast_and_compare` with structured numeric quotes from approved vendors.
4. **Submit Requisition:** Call `requisition_create` with a deterministic `idempotency_key` (e.g., `req-{ticket}-{date}`). Never split one order into multiple small POs to evade caps—rolling 24h and 7d same-vendor anti-smurfing velocity checks automatically escalate splits.
   - If `status === "pending_approval"`, stop and notify the user that a 1-tap Slack/Telegram approval card has been dispatched. Use `approval_get_status` to poll (nudges are rate-limited to once per 12 hours).
   - If `status === "approved"`, proceed immediately to Step 5.
5. **Issue PO & Spend Lease:** Call `po_issue_to_vendor` to obtain the gapless `po_number` (`PO-YYYY-NNNNN`) and branded supplier portal link. When executing automated checkout, call `lease_mint_for_po` for a single-use Ed25519 Spend Lease.
6. **Close the Loop & Export:** After delivery, invoke `receipt_log_delivery` with accepted micro-quantities, pass any received XRechnung XML or ZUGFeRD PDF/A-3 bytes directly to `invoice_run_three_way_match`, and export approved payables via `voucher_export_approved` (`format`: `datev_extf_v700` with `SKR03`/`SKR04`, `datev_csv`, `sepa_pain001`, or `json`).
