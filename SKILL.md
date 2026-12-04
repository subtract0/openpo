---
name: openpo-procurement
description: Safely check department budgets, submit spend requisitions, issue Purchase Orders, mint Ed25519 spend leases, log receipts, and run deterministic EN 16931 3-way invoice matching via OpenPO MCP.
---

# OpenPO Agent Execution Protocol

1. **Pre-Flight Budget Check:** Read `po://budgets/summary` or invoke `budget_check_availability` for the target `cost_center_code` before proposing spend. All amounts use integer minor units (`20000` = 200.00 EUR); all quantities use integer micro-units (`1000000` = 1.0 unit).
2. **Verify Approved Vendor:** Call `vendor_lookup_or_invite`. Only `status: "approved"` vendors can receive Purchase Orders; never attempt to bypass pending vendor onboarding.
3. **Compare Competitive Bids (Optional):** When purchasing tail-spend above 500 EUR, invoke `rfq_broadcast_and_compare` with structured numeric quotes from approved vendors.
4. **Submit Requisition:** Call `requisition_create` with a deterministic `idempotency_key` (e.g., `req-{ticket}-{date}`). Never split one order into multiple small POs to evade caps—rolling 24h and 7d same-vendor anti-smurfing velocity checks automatically escalate splits.
   - If `status === "pending_approval"`, stop and notify the user that a 1-tap Slack/Telegram approval card has been dispatched. Use `approval_get_status` to poll (nudges are rate-limited to once per 12 hours).
   - If `status === "approved"`, proceed immediately to Step 5.
5. **Issue PO & Spend Lease:** Call `po_issue_to_vendor` to obtain the gapless `po_number` (`PO-YYYY-NNNNN`) and branded supplier portal link. When executing automated checkout, call `lease_mint_for_po` for a single-use Ed25519 Spend Lease.
6. **Close the Loop:** After delivery, invoke `receipt_log_delivery` with accepted micro-quantities, then pass any received XRechnung XML or ZUGFeRD PDF/A-3 bytes directly to `invoice_run_three_way_match` without manually parsing supplier prose.
