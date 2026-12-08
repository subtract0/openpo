import {
  DPA_VERSION,
  MCP_TOOL_COUNTS,
  PLAN_MATRIX_TIERS,
  TERMS_VERSION,
  type VerificationBrand,
} from '@openpo/einvoice';

const OPENPO_VERSION = '2.0.0';

export function buildLlmsTxt(brand: VerificationBrand): string {
  if (brand === 'openbeleg') {
    return [
      '# OpenBeleg — Offene technische Prüfstelle für E-Rechnungen (EN 16931)',
      '',
      '> Kostenlose, zustandslose Prüfung, Erstellung und kryptografische Ed25519-Verifikation von XRechnung 3.0.2 (UBL/CII) und ZUGFeRD 2.4/2.5 Hybrid-PDFs — ohne Login, ohne Dateispeicherung im Arbeitsspeicher.',
      '> Rechtlicher Hinweis (§ 5a UWG): Automatisierte technische Selbstprüfung und Ed25519-Prüfnachweis, kein amtliches oder akkreditiertes DAkkS-/eIDAS-/KoSIT-Drittzertifikat.',
      '',
      '## Agent-Native Quickstart (Zero Auth)',
      '- Public Streamable HTTP MCP (keyless): `https://api.openbeleg.de/v1/mcp/public`',
      '- Tools exposed via MCP: `einvoice_list_samples`, `einvoice_inspect`, `einvoice_verify_receipt`, `einvoice_generate`, `einvoice_render_report_pdf`, `einvoice_verify_three_way`',
      '- Stateless 3-Way Match HTTP API: `POST https://api.openbeleg.de/api/v1/public/verify-three-way`',
      '- Resources exposed via MCP: `openbeleg://jwks`, `openbeleg://criteria`',
      '- Agent Skill (copy directly into Claude Code / Codex / Cursor / Hermes): https://openbeleg.de/SKILL.md',
      '- OpenAPI 3.1 Spec: https://openbeleg.de/openapi.json',
      '- A2A Agent Card: https://openbeleg.de/.well-known/agent-card.json',
      '- Protocol Manifest: https://openbeleg.de/.well-known/openbeleg.json',
      '- Public Ed25519 JWKS (offline verification): https://openbeleg.de/.well-known/openbeleg-jwks.json',
      '',
      '## Core Pages & Stateless HTTP API',
      '- [Startseite & Offene Prüfstelle](https://openbeleg.de/): Prüfen und Erstellen kostenlos; bezahlte Tarife nur für Workspace-Volumen, White-Label-Portal und kommerzielle Lizenz.',
      '- [Reproduzierbarer 18-Fälle-Benchmark](https://openbeleg.de/benchmark): Deterministische Messwerte (8 saubere Belege, 10 Fallen) & Ed25519-signiertes JSON unter `/api/benchmark`.',
      '- [E-Rechnung prüfen & Prüfbericht](https://openbeleg.de/check): Einzel- & Stapelprüfung (bis 15 Dateien) inkl. Ed25519-Prüfnachweis & 1-Klick-PDF-Prüfbericht.',
      '- [Prüfnachweis & PDF verifizieren](https://verify.openbeleg.de/): Offline-/Online-Verifikation von ZUGFeRD-PDFs, XRechnungen und `openbeleg.receipt.v1`-Nachweisen.',
      '- [XRechnung 3.0 & ZUGFeRD-PDF erstellen](https://openbeleg.de/generate): Mehrseitig, inkl. Kleinunternehmer (§ 19 UStG), Reverse Charge (§ 13b UStG), innergem. EU-Lieferung (§ 4 Nr. 1b UStG / Kat. K), Skonto (BR-DE-18), Anzahlung (BT-113/115), Goldsiegel & 1-Klick-Ed25519-Prüfbericht.',
      '- [Offene Prüfkriterien & §-5a-UWG-Abgrenzung](https://openbeleg.de/kriterien): Vollständige EN-16931-Prüfregeln & einbettbare SVG-Siegel (`/api/badge`).',
      '- [ZUGFeRD PDF prüfen (2.4 / 2.5 / Factur-X)](https://openbeleg.de/zugferd-pruefen): Praxis-Leitfaden zu Hybrid-PDF/A-3, verlorenem `factur-x.xml`, BT-115 & IBAN-Abgleich.',
      '- [XRechnung 3.0.2 prüfen (UBL & CII)](https://openbeleg.de/xrechnung-pruefen): Leitweg-ID (`BT-10`), `BR-DE-2`, Skonto (`BR-DE-18`) & ehrliche B2G-KoSIT-Abgrenzung.',
      '- [E-Rechnung als Kleinunternehmer (§ 19 UStG)](https://openbeleg.de/kleinunternehmer-erechnung): Empfangspflicht 2025 vs. § 34a UStDV, Kategorie `E`, `BT-120`, Steuernummer `BT-32` & vorbefüllter Generator.',
      '- [Reverse-Charge-E-Rechnung (§ 13b UStG / EU-B2B)](https://openbeleg.de/reverse-charge-erechnung): Kategorie `AE`, `VATEX-EU-AE`, Pflicht-USt-IdNr. `BT-31` & `BT-48`, `BR-AE-02/10`-Prüfung & vorbefüllter Generator.',
      '- [Innergemeinschaftliche Lieferung E-Rechnung (§ 4 Nr. 1b UStG / Kat. K)](https://openbeleg.de/innergemeinschaftliche-lieferung-erechnung): Kategorie `K`, `VATEX-EU-IC`, Pflicht-USt-IdNr. `BT-31` & `BT-48`, `BR-IC-02/05/10`-Schutz & vorbefüllter Generator.',
      '- [EN 16931 & XRechnung Fehlercodes lösen](https://openbeleg.de/en16931-fehlercodes): Kompakte Fehlercode-Referenz (`BR-CO-10/13/15/16`, `BT-115`, `BR-E-10`, `BR-AE-02`, `BR-IC-02`, `BR-08/10`, `BT-25`) mit Behebung.',
      '- [Entwickler & Zero-DB CLI](https://openbeleg.de/developers): Lokale CLI (`check`, `verify`, `verify-batch`, `verify-receipt`, `render-report`, `generate`), MIT-SDK (`@openpo/sdk`: `verifyOpenBelegReceipt`, `inspectEinvoicePublic`, `generateEinvoicePublic`, `verifyThreeWayPublic`) & MCP-Brücke (`@openpo/mcp --public`).',
      '- [Tarife für Volumen, White-Label & kommerzielle Lizenz](https://openbeleg.de/billing): Community 0 € · Growth 139 €/Mon. · Scale 369 €/Mon. · Enterprise (kommerzielle Lizenz) 2.490 €/Mon. netto zzgl. USt. (Self-Service, kein Support, kein SLA).',
      '- [Quellcode (AGPLv3 / MIT)](https://github.com/subtract0/openpo)',
      '',
    ].join('\n');
  }

  return [
    '# OpenPO — Agent-Native Procurement Ledger & EN 16931 E-Invoicing',
    '',
    '> Deterministic double-entry budget encumbrances, 4-eyes supplier IBAN protection, Ed25519 spend leases, 6-gate EN 16931 (XRechnung 3.0.2 / ZUGFeRD 2.4–2.5) 3-way invoice matching, and opt-in DATEV EXTF v700 (SKR03/SKR04) + SEPA pain.001.001.09 exports.',
    '',
    '## Agent-Native Interfaces',
    '- Public Keyless Streamable HTTP MCP (6 tools: EN 16931 inspect/generate/verify receipt/render PDF report/stateless 3-way PO+receipt match): `https://api.openpo.dev/v1/mcp/public`',
    '- Authenticated Workspace Streamable HTTP MCP (16 tools incl. Budgets, POs, 3-Way Match, DATEV EXTF v700, Spend Leases + all 6 stateless EN 16931 tools): `https://api.openpo.dev/v1/mcp` (Bearer token)',
    '- Local stdio MCP bridge (MIT): `@openpo/mcp` (`--public` for keyless mode, `OPENPO_API_KEY` for workspace mode)',
    '- Agent Skill: https://openpo.dev/SKILL.md',
    '- OpenAPI 3.1 Spec: https://openpo.dev/openapi.json',
    '- A2A Agent Card: https://openpo.dev/.well-known/agent-card.json',
    '- Protocol Manifest: https://openpo.dev/.well-known/openpo.json',
    '- Public Ed25519 JWKS: https://openpo.dev/.well-known/openbeleg-jwks.json',
    '',
    '## Core Pages & Public Endpoints',
    '- [OpenPO Home](https://openpo.dev/) · [Deutsch](https://openpo.dev/de)',
    '- [OpenBeleg Public Verification Hub (DE)](https://openbeleg.de/): Free EN 16931 technical verification hub with Ed25519 receipts & QR PDF reports.',
    '- [Invoice Checker & Batch Audit](https://openpo.dev/check): Inspect single invoices or up to 15 XML/PDF files with Ed25519 receipt + PDF report.',
    '- [Verify Received Invoice or Receipt](https://openpo.dev/verify): Verify ZUGFeRD PDF, XRechnung XML, or Ed25519 receipt.',
    '- [XRechnung 3.0 & ZUGFeRD PDF Generator](https://openpo.dev/generate): Multi-line XML & Hybrid PDF generator with field-level EN 16931 diagnostics.',
    '- [Workspace Demo](https://openpo.dev/dashboard?autostart=demo): Try the full AP/PO + 4-eyes IBAN + DATEV EXTF v700 workflow with fictional data.',
    '- [Developer Guide](https://openpo.dev/developers): Zero-DB CLI (`check`, `verify`, `verify-batch`, `verify-receipt`, `render-report`, `generate`), stateless HTTP API, Streamable HTTP MCP, and MIT Node SDK (`@openpo/sdk`: `verifyOpenBelegReceipt`, `inspectEinvoicePublic`, `generateEinvoicePublic`, `verifyThreeWayPublic`).',
    '- [Reproducible 18-Case Benchmark](https://openpo.dev/benchmark): Deterministic EN 16931 / XRechnung 3.0.2 & ZUGFeRD benchmark (8 clean, 10 traps) with Ed25519-signed JSON at `/api/benchmark`.',
    '- [Trust, Criteria & Seal](https://openpo.dev/trust): Open verification criteria, § 5a UWG disclosure, and embeddable badges (`/api/badge`).',
    '- [Pricing & Commercial Licence](https://openpo.dev/billing): Community €0 · Growth €139/mo · Scale €369/mo · Enterprise (commercial non-AGPL licence) €2,490/mo net ex. VAT — all engine features in every plan; self-service, no personal support, no SLA.',
    '- [Repository](https://github.com/subtract0/openpo)',
    '',
  ].join('\n');
}

export function buildSkillMd(brand: VerificationBrand): string {
  if (brand === 'openbeleg') {
    return [
      '---',
      'name: openbeleg-einvoice',
      'description: Inspect, generate, and cryptographically verify German/EU EN 16931 e-invoices (XRechnung 3.0.2 XML & ZUGFeRD Hybrid PDF) with offline-verifiable Ed25519 receipts via OpenBeleg keyless MCP, HTTP API, or local CLI.',
      '---',
      '',
      '# OpenBeleg Agent Execution Protocol (Keyless · Zero Storage)',
      '',
      'Use this skill whenever you need deterministic EN 16931 arithmetic checks (`BR-CO-10/13/14/15/16`, `BG-27/28` line allowances/charges, sub-cent 6-decimal `BT-146`/`BT-149` unit-price math), `BT-115` prepayment payable calculation, IBAN-swap fraud detection, XRechnung/ZUGFeRD generation, or cryptographic Ed25519 receipt verification.',
      '',
      '## 1. Preferred Path: Public Streamable HTTP MCP (No API Key Required)',
      '- Endpoint: `https://api.openbeleg.de/v1/mcp/public`',
      '- Smoke test immediately: call `einvoice_list_samples`, then `einvoice_inspect` with `sample_id: "prepaid-xrechnung"`.',
      '- Inspect real invoice: call `einvoice_inspect` with `xml` (UTF-8 string) or `file_base64` (ZUGFeRD PDF/A-3 or XML, max 2 MB) plus optional `expected_iban`, `expected_po_number`, `expected_net_eur`.',
      '  - Never trust prose totals alone — rely on `verdict` (`PASS`, `FAIL_COMPLIANCE`, `HALT_FRAUD_RISK`), `totals.duePayableFormatted` (`BT-115`), `vatBreakdown` (`BG-23` / `BR-E-10` / `BR-AE-02`), `skontoTerms` (`BR-DE-18` cash-discount net payable), `sellerTaxNumber` (`BT-32`), and `receipt` (`openbeleg.receipt.v1`).',
      '- Render printable QR Prüfbericht PDF: call `einvoice_render_report_pdf` with `{ receipt, checks, locale: "de" }` to get a base64 1-page A4 PDF with scannable QR code and embedded `openbeleg-receipt.json` (unsigned or tampered receipts are deterministically rejected).',
      '- Verify receipt or Prüfbericht PDF: call `einvoice_verify_receipt` with `receipt` (JSON) or `pdf_base64`. Tampering of even 1 cent fails deterministically (`PAYLOAD_HASH_MISMATCH_TAMPERED`).',
      '- Generate compliant outgoing invoice: call `einvoice_generate` (`tax_regime`: `"standard"`, `"kleinunternehmer"` for § 19 UStG Category E + `seller_tax_number`, `"reverse_charge"` for § 13b UStG Category AE + `buyer_vat_id`, or `"intra_community"` for § 4 Nr. 1b UStG Category K / `VATEX-EU-IC` cross-border EU goods) using integer minor units (`unit_price_minor: "10000"` = 100.00 EUR) and integer micro-units (`qty_micro: "1000000"` = 1.0 unit). If validation returns `XRECHNUNG_VALIDATION_FAILED`, fix each exact `field` / `btCode` in `issues` and retry once.',
      '- Run stateless 6-gate 3-way PO & goods-receipt match (zero database): call `einvoice_verify_three_way` with `sample_id`, `xml`, or `file_base64` plus optional `approved_vendor` (`status`, `vat_id`, `iban`), `order` (`po_number`, `currency`, `lines[]` with `qty_ordered_micro`, `unit_price_minor`, `qty_received_micro`), and `tolerance_bps` (default `100` = 1%) to get deterministic `APPROVE_FOR_PAYMENT` / `HOLD_FOR_REVIEW` / `HALT_FRAUD_RISK` / `REJECT_COMPLIANCE` decisions, exact `BT-115` payable, and `BR-DE-18` Skonto math.',
      '',
      '## 2. Stateless HTTP Fallback (Zero Auth)',
      '- Inspect + sign Ed25519 receipt: `POST https://openbeleg.de/api/inspect-einvoice` (multipart `file` or JSON `{ xml, expectedIban }`)',
      '- Stateless 6-gate 3-way PO & goods-receipt match: `POST https://api.openbeleg.de/api/v1/public/verify-three-way` (JSON `{ xml | fileBase64, approvedVendor, order, toleranceBps }`)',
      '- Render QR Prüfbericht PDF: `POST https://openbeleg.de/api/receipt-pdf` with `{ receipt, checks, locale: "de" }`',
      '- Verify receipt or PDF: `POST https://openbeleg.de/api/verify-receipt`',
      '- Generate XML / ZUGFeRD PDF: `POST https://openbeleg.de/api/generate-xrechnung`',
      '- Public Ed25519 JWKS: `GET https://openbeleg.de/.well-known/openbeleg-jwks.json`',
      '- Machine-readable API contract: `GET https://openbeleg.de/openapi.json`',
      '',
      '## 3. Offline CLI & MIT SDK Verification (Pinned Trust Anchor)',
      '- Verify receipt or Prüfbericht PDF via CLI: `node packages/einvoice/dist/cli.js verify-receipt pruefbericht.pdf --online` (pinned exclusively to `openbeleg.de` / `openpo.dev` JWKS; never follows arbitrary untrusted URLs in documents).',
      '- Render verified Prüfbericht PDF locally: `node packages/einvoice/dist/cli.js render-report receipt.json --out pruefbericht.pdf --online` (verifies Ed25519 signature before writing PDF).',
      '- Zero-AGPL MIT Node SDK (`@openpo/sdk`): `verifyOpenBelegReceipt(receipt, await fetchOpenBelegJwks("openbeleg"))`, `inspectEinvoicePublic(...)`, `generateEinvoicePublic(...)`, `verifyThreeWayPublic(...)`.',
      '',
      '## 4. Legal & Safety Boundary',
      '- OpenBeleg issues automated technical EN 16931 check receipts — never claim DAkkS, eIDAS, or KoSIT accreditation (§ 5a UWG).',
      '- Raw supplier IBANs are hashed and never echoed back in reports.',
      '',
    ].join('\n');
  }

  return [
    '---',
    'name: openpo-procurement',
    'description: Safely check department budgets, submit spend requisitions, issue Purchase Orders, mint Ed25519 spend leases, run EN 16931 3-way invoice matching, export DATEV EXTF v700 / SEPA pain.001, and inspect/generate XRechnung/ZUGFeRD e-invoices via OpenPO MCP.',
    '---',
    '',
    '# OpenPO Agent Execution Protocol',
    '',
    '## Endpoints',
    '- **Authenticated Workspace MCP (16 tools):** `https://api.openpo.dev/v1/mcp` (`Authorization: Bearer <scoped_agent_key>`)',
    '- **Public Keyless E-Invoice MCP (6 tools):** `https://api.openpo.dev/v1/mcp/public` (no auth required)',
    '- **OpenAPI 3.1 Spec:** `https://openpo.dev/openapi.json` · **Agent Card:** `https://openpo.dev/.well-known/agent-card.json`',
    '',
    '## Procurement & AP Workflow (Authenticated MCP)',
    '1. **Pre-Flight Budget Check:** Read `po://budgets/summary` or call `budget_check_availability` for `cost_center_code`. All amounts use integer minor units (`20000` = 200.00 EUR); quantities use integer micro-units (`1000000` = 1.0 unit).',
    '2. **Verify Approved Vendor:** Call `vendor_lookup_or_invite`. Only `status: "approved"` vendors can receive POs; agents can never self-approve vendors or bypass 4-eyes IBAN change holds.',
    '3. **Compare Competitive Bids (Optional):** Above 500 EUR tail-spend, call `rfq_broadcast_and_compare` with numeric quotes.',
    '4. **Submit Requisition:** Call `requisition_create` with a deterministic `idempotency_key`. Never split orders to evade caps (24h/7d anti-smurfing velocity checks escalate splits). If `pending_approval`, stop and wait for human approval; poll with `approval_get_status`.',
    '5. **Issue PO & Spend Lease:** Call `po_issue_to_vendor` for a gapless `PO-YYYY-NNNNN` and supplier portal URL. Call `lease_mint_for_po` for a single-use Ed25519 Spend Lease.',
    '6. **Close the Loop & Export:** Log deliveries via `receipt_log_delivery`, run 6-gate EN 16931 matching via `invoice_run_three_way_match`, then export matched payables via `voucher_export_approved` (`format`: `datev_extf_v700` with `SKR03`/`SKR04`, `datev_csv`, `sepa_pain001`, or `json`).',
    '7. **Stateless E-Invoice Utilities:** Use `einvoice_inspect`, `einvoice_verify_three_way`, `einvoice_render_report_pdf`, `einvoice_verify_receipt`, `einvoice_generate`, and `einvoice_list_samples` directly inside the same MCP connection (or keyless at `/v1/mcp/public`).',
    '',
  ].join('\n');
}

export function buildProtocolManifest(
  brand: VerificationBrand,
  manifestKind: 'openpo' | 'openbeleg'
): Record<string, unknown> {
  const isBeleg = manifestKind === 'openbeleg' || brand === 'openbeleg';
  const webBase = isBeleg ? 'https://openbeleg.de' : 'https://openpo.dev';
  const apiBase = isBeleg ? 'https://api.openbeleg.de' : 'https://api.openpo.dev';

  return {
    protocol: isBeleg ? 'openbeleg-v1' : 'openpo-v2',
    version: OPENPO_VERSION,
    brand: isBeleg ? 'openbeleg' : 'openpo',
    homepage: webBase,
    locales: isBeleg
      ? { de: 'https://openbeleg.de', verify: 'https://verify.openbeleg.de' }
      : { en: 'https://openpo.dev', de: 'https://openpo.dev/de' },
    repository: 'https://github.com/subtract0/openpo',
    license: { core: 'AGPL-3.0-only', mcp_cli: 'MIT', sdk: 'MIT' },
    mcp: {
      public_streamable_http: `${apiBase}/v1/mcp/public`,
      public_auth_scheme: 'none',
      public_tools: [
        'einvoice_list_samples',
        'einvoice_inspect',
        'einvoice_verify_receipt',
        'einvoice_generate',
        'einvoice_render_report_pdf',
        'einvoice_verify_three_way',
      ],
      authenticated_streamable_http: 'https://api.openpo.dev/v1/mcp',
      authenticated_auth_scheme: 'Bearer',
      stdio_cli: '@openpo/mcp (--public for keyless mode)',
      stdio_build_instructions: `${webBase}/developers`,
    },
    receipt_signing: {
      schema: 'openbeleg.receipt.v1',
      algorithm: 'Ed25519',
      jwks_url: `${webBase}/.well-known/openbeleg-jwks.json`,
      verify_ui: isBeleg ? 'https://verify.openbeleg.de/' : 'https://openpo.dev/verify',
      verify_api: `${webBase}/api/verify-receipt`,
      report_pdf_api: `${webBase}/api/receipt-pdf`,
    },
    public_tools: {
      einvoice_inspector_ui: `${webBase}/check`,
      einvoice_inspector_api: `${webBase}/api/inspect-einvoice`,
      three_way_verifier_api: `${apiBase}/api/v1/public/verify-three-way`,
      einvoice_generator_ui: `${webBase}/generate`,
      einvoice_generator_api: `${webBase}/api/generate-xrechnung`,
      batch_verifier_api: `${webBase}/api/verify-batch`,
      benchmark_ui: `${webBase}/benchmark`,
      benchmark_api: `${webBase}/api/benchmark`,
      criteria_and_uwg_scope: isBeleg ? 'https://openbeleg.de/kriterien' : 'https://openpo.dev/trust',
      ...(isBeleg
        ? {
            enterprise_backend: 'https://openpo.dev',
            guides: {
              zugferd_pruefen: 'https://openbeleg.de/zugferd-pruefen',
              xrechnung_pruefen: 'https://openbeleg.de/xrechnung-pruefen',
              kleinunternehmer_erechnung: 'https://openbeleg.de/kleinunternehmer-erechnung',
              reverse_charge_erechnung: 'https://openbeleg.de/reverse-charge-erechnung',
              innergemeinschaftliche_lieferung_erechnung:
                'https://openbeleg.de/innergemeinschaftliche-lieferung-erechnung',
              en16931_fehlercodes: 'https://openbeleg.de/en16931-fehlercodes',
            },
          }
        : {
            one_click_demo_ui: 'https://openpo.dev/dashboard?autostart=demo',
            signup_api: 'https://api.openpo.dev/api/v1/public/workspaces',
            docs_and_diagnostics: 'https://openpo.dev/docs',
          }),
    },
    exports: {
      accounting: ['DATEV EXTF v700 (SKR03/SKR04, Windows-1252, opt-in)', 'Structured JSON'],
      sepa: 'pain.001.001.09 XML (demo only; hosted real payment files paused)',
    },
    plans: {
      currency: 'EUR',
      vat_basis: 'net_ex_vat',
      support_policy: 'self_service_no_sla',
      mcp_tool_counts: MCP_TOOL_COUNTS,
      tiers: PLAN_MATRIX_TIERS.map((t) => ({
        id: t.id,
        monthly_eur: t.monthlyEur,
        annual_eur: t.annualEur,
        max_pos_per_month: t.maxPosPerMonth,
        max_budgets: t.maxBudgets,
        white_label_portal: t.whiteLabelPortal,
        commercial_non_agpl_license: t.commercialNonAgplLicense,
      })),
    },
    discovery: {
      llms_txt: `${webBase}/llms.txt`,
      skill_md: `${webBase}/SKILL.md`,
      openapi: `${webBase}/openapi.json`,
      agent_card: `${webBase}/.well-known/agent-card.json`,
      jwks: `${webBase}/.well-known/openbeleg-jwks.json`,
      benchmark: `${webBase}/api/benchmark`,
    },
    legal: {
      terms: `${webBase}/terms`,
      terms_version: TERMS_VERSION,
      dpa: `${webBase}/dpa`,
      dpa_version: DPA_VERSION,
      privacy: `${webBase}/privacy`,
      impressum: `${webBase}/impressum`,
    },
    docs_ui: `${webBase}/docs`,
    docs: `${webBase}/llms.txt`,
  };
}

export function buildAgentCard(brand: VerificationBrand): Record<string, unknown> {
  const isBeleg = brand === 'openbeleg';
  const webBase = isBeleg ? 'https://openbeleg.de' : 'https://openpo.dev';
  const apiBase = isBeleg ? 'https://api.openbeleg.de' : 'https://api.openpo.dev';

  return {
    schema_version: 'a2a.agent-card.v1',
    name: isBeleg ? 'OpenBeleg' : 'OpenPO',
    description: isBeleg
      ? 'Offene technische Prüfstelle für deutsche/EU-E-Rechnungen (EN 16931, XRechnung 3.0.2, ZUGFeRD 2.4/2.5) mit kostenlosem schlüsselfreiem MCP-Server, Ed25519-Prüfnachweisen und PDF-Prüfberichten.'
      : 'Agent-native procurement ledger, budget encumbrances, Ed25519 spend leases, deterministic EN 16931 3-way invoice matching, and opt-in DATEV EXTF v700 / SEPA exports.',
    url: `${webBase}/`,
    version: OPENPO_VERSION,
    provider: {
      organization: isBeleg ? 'OpenBeleg (powered by OpenPO)' : 'OpenPO',
      url: `${webBase}/`,
      contact: isBeleg ? 'info@openbeleg.de' : 'contact@openpo.dev',
    },
    capabilities: {
      streaming: false,
      stateless_public_mcp: true,
      authenticated_workspace_mcp: !isBeleg,
      offline_cryptographic_verification: true,
      zero_server_storage_public_tier: true,
    },
    interfaces: [
      {
        protocol: 'mcp-streamable-http',
        mode: 'public-keyless',
        url: `${apiBase}/v1/mcp/public`,
        authentication: { type: 'none' },
      },
      ...(!isBeleg
        ? [
            {
              protocol: 'mcp-streamable-http',
              mode: 'workspace-scoped',
              url: 'https://api.openpo.dev/v1/mcp',
              authentication: { type: 'bearer', header: 'Authorization' },
            },
          ]
        : []),
      {
        protocol: 'openapi-3.1',
        url: `${webBase}/openapi.json`,
      },
    ],
    authentication: isBeleg
      ? { schemes: ['none'], notes: 'Public verification and generation require no API key.' }
      : {
          schemes: ['none', 'bearer'],
          notes:
            'Public EN 16931 tools require no auth (/v1/mcp/public); workspace ledger tools require a scoped Bearer token (/v1/mcp).',
        },
    skills: [
      {
        id: 'einvoice_inspect',
        name: 'Inspect EN 16931 E-Invoice & Issue Ed25519 Receipt',
        description:
          'Verify XRechnung XML or ZUGFeRD PDF/A-3 arithmetic (BR-CO-10/13/15), BT-115 due payable, BG-23 tax exemptions (BR-E-10 / BR-AE-02 / BT-32), BR-DE-18 Skonto math, and IBAN-swap fraud, returning a signed openbeleg.receipt.v1 receipt.',
        inputModes: ['application/json', 'application/xml', 'application/pdf'],
        outputModes: ['application/json'],
      },
      {
        id: 'einvoice_verify_receipt',
        name: 'Verify Signed Ed25519 Receipt or Prüfbericht PDF',
        description:
          'Verify cryptographic signature and canonical SHA-256 payload integrity of an openbeleg.receipt.v1 JSON or Prüfbericht PDF.',
        inputModes: ['application/json', 'application/pdf'],
        outputModes: ['application/json'],
      },
      {
        id: 'einvoice_render_report_pdf',
        name: 'Render Printable QR Prüfbericht PDF from Signed Receipt',
        description:
          'Verify an Ed25519 openbeleg.receipt.v1 receipt and render a 1-page A4 Prüfbericht PDF containing a scannable verification QR code and embedded openbeleg-receipt.json.',
        inputModes: ['application/json'],
        outputModes: ['application/json', 'application/pdf'],
      },
      {
        id: 'einvoice_generate',
        name: 'Generate XRechnung 3.0.2 XML or ZUGFeRD Hybrid PDF',
        description:
          'Generate valid EN 16931 CII XML (380/381/384; standard, § 19 UStG Kleinunternehmer Category E, § 13b UStG Reverse Charge Category AE, or § 4 Nr. 1b UStG EU Intra-Community Supply Category K / VATEX-EU-IC; BT-113/115, BR-DE-18 Skonto) or ZUGFeRD Hybrid PDF with golden seal and field-level diagnostics.',
        inputModes: ['application/json'],
        outputModes: ['application/json', 'application/xml', 'application/pdf'],
      },
      {
        id: 'einvoice_verify_three_way',
        name: 'Stateless 6-Gate 3-Way PO / Goods-Receipt / IBAN Verification',
        description:
          'Run deterministic zero-database 6-gate EN 16931 3-way matching against an approved vendor (BT-31/BT-32/IBAN) and Purchase Order / Goods Receipt lines (BT-132/SKU, qty-over-receipt, price tolerance, BG-23 VAT regimes, BT-115 payable, BR-DE-18 Skonto).',
        inputModes: ['application/json', 'application/xml', 'application/pdf'],
        outputModes: ['application/json'],
      },
      ...(!isBeleg
        ? [
            {
              id: 'procurement_three_way_match_and_export',
              name: 'Budget-Encumbered Procurement, 3-Way Match & DATEV EXTF / SEPA Export',
              description:
                'End-to-end PO lifecycle, anti-smurfing requisition approvals, Ed25519 spend leases, 4-eyes IBAN guard, and atomic DATEV EXTF v700 / SEPA pain.001 batches.',
              inputModes: ['application/json'],
              outputModes: ['application/json'],
            },
          ]
        : []),
    ],
    discovery: {
      llms_txt_url: `${webBase}/llms.txt`,
      skill_md_url: `${webBase}/SKILL.md`,
      openapi_url: `${webBase}/openapi.json`,
      jwks_uri: `${webBase}/.well-known/openbeleg-jwks.json`,
      criteria_url: isBeleg ? 'https://openbeleg.de/kriterien' : 'https://openpo.dev/trust',
    },
  };
}

export function buildOpenApiSpec(brand: VerificationBrand): Record<string, unknown> {
  const isBeleg = brand === 'openbeleg';
  const webBase = isBeleg ? 'https://openbeleg.de' : 'https://openpo.dev';
  const apiBase = isBeleg ? 'https://api.openbeleg.de' : 'https://api.openpo.dev';

  return {
    openapi: '3.1.0',
    info: {
      title: isBeleg
        ? 'OpenBeleg Public E-Invoice Verification API'
        : 'OpenPO & OpenBeleg Agent-Native API',
      version: OPENPO_VERSION,
      summary: isBeleg
        ? 'Stateless EN 16931 / XRechnung 3.0.2 / ZUGFeRD verification, generation, and Ed25519 receipt signing.'
        : 'Stateless EN 16931 verification & generation plus agent-native procurement API and MCP endpoints.',
      contact: {
        name: isBeleg ? 'OpenBeleg' : 'OpenPO',
        email: isBeleg ? 'info@openbeleg.de' : 'contact@openpo.dev',
        url: webBase,
      },
      license: {
        name: 'AGPL-3.0-only (MIT for @openpo/mcp and @openpo/sdk)',
        url: 'https://github.com/subtract0/openpo/blob/main/LICENSE',
      },
    },
    servers: [
      { url: webBase, description: 'Primary Web & Stateless E-Invoice Edge' },
      { url: apiBase, description: 'Streamable HTTP MCP & Public API Server' },
    ],
    'x-mcp': {
      public_streamable_http: `${apiBase}/v1/mcp/public`,
      authenticated_streamable_http: 'https://api.openpo.dev/v1/mcp',
      skill_md: `${webBase}/SKILL.md`,
      agent_card: `${webBase}/.well-known/agent-card.json`,
    },
    paths: {
      '/api/inspect-einvoice': {
        post: {
          operationId: 'inspectEinvoice',
          summary: 'Inspect XRechnung XML or ZUGFeRD PDF and issue signed Ed25519 receipt',
          description:
            'Runs deterministic EN 16931 math, BT-115 prepayment, and IBAN-swap checks in memory (zero storage, max 2 MB) and signs an openbeleg.receipt.v1 receipt.',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    sampleId: {
                      type: 'string',
                      enum: [
                        'clean-xrechnung',
                        'prepaid-xrechnung',
                        'fraud-iban-swap',
                        'math-tampered-cii',
                        'zugferd-pdf',
                      ],
                    },
                    xml: { type: 'string', description: 'Raw UTF-8 EN 16931 XML' },
                    expectedIban: { type: 'string' },
                    expectedPoNumber: { type: 'string' },
                    expectedNetEur: { type: 'string' },
                    expectedGrossEur: { type: 'string' },
                  },
                },
              },
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  required: ['file'],
                  properties: {
                    file: { type: 'string', format: 'binary' },
                    expectedIban: { type: 'string' },
                    expectedPoNumber: { type: 'string' },
                    expectedNetEur: { type: 'string' },
                    expectedGrossEur: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Deterministic inspection report with signed Ed25519 receipt' },
            '422': { description: 'Unparseable or blocked invoice input (e.g. XXE or corrupt PDF)' },
            '429': { description: 'Rate limit exceeded' },
          },
        },
      },
      '/api/verify-receipt': {
        post: {
          operationId: 'verifyReceipt',
          summary: 'Verify an openbeleg.receipt.v1 JSON receipt or Prüfbericht PDF',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    receipt: { type: 'object', description: 'Signed openbeleg.receipt.v1 object' },
                  },
                },
              },
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  required: ['file'],
                  properties: {
                    file: { type: 'string', format: 'binary' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Receipt signature and payload hash verified valid' },
            '422': { description: 'Tampered, unsigned, or invalid receipt' },
          },
        },
      },
      '/api/receipt-pdf': {
        post: {
          operationId: 'renderReceiptPdf',
          summary: 'Render printable Prüfbericht PDF with verification QR code and embedded JSON receipt',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['receipt'],
                  properties: {
                    receipt: { type: 'object' },
                    checks: { type: 'array', items: { type: 'object' } },
                    locale: { type: 'string', enum: ['de', 'en'], default: 'de' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Signed PDF verification report',
              content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } },
            },
            '422': { description: 'Refused: unsigned or tampered receipt' },
          },
        },
      },
      '/api/generate-xrechnung': {
        post: {
          operationId: 'generateXrechnung',
          summary: 'Generate EN 16931 / XRechnung 3.0.2 XML or ZUGFeRD Hybrid PDF',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: [
                    'invoiceNumber',
                    'buyerName',
                    'sellerName',
                    'sellerIban',
                    'currency',
                    'lines',
                  ],
                  properties: {
                    invoiceNumber: { type: 'string' },
                    documentType: { type: 'string', enum: ['380', '381', '384'], default: '380' },
                    taxRegime: {
                      type: 'string',
                      enum: ['standard', 'kleinunternehmer', 'reverse_charge', 'intra_community'],
                      default: 'standard',
                    },
                    vatExemptionReason: { type: 'string' },
                    currency: { type: 'string', default: 'EUR' },
                    buyerName: { type: 'string' },
                    buyerVatId: { type: 'string' },
                    sellerName: { type: 'string' },
                    sellerVatId: { type: 'string' },
                    sellerTaxNumber: { type: 'string' },
                    sellerIban: { type: 'string' },
                    format: { type: 'string', enum: ['xml', 'zugferd_pdf'], default: 'xml' },
                    locale: { type: 'string', enum: ['de', 'en'], default: 'de' },
                    brand: { type: 'string', enum: ['openbeleg', 'openpo'] },
                    lines: {
                      type: 'array',
                      minItems: 1,
                      items: {
                        type: 'object',
                        required: ['description', 'qtyMicro', 'unitPriceMinor'],
                        properties: {
                          description: { type: 'string' },
                          qtyMicro: { type: 'string', example: '1000000' },
                          unitPriceMinor: { type: 'string', example: '10000' },
                          vatRateBps: { type: 'integer', default: 1900 },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Generated XML JSON envelope or ZUGFeRD Hybrid PDF' },
            '422': { description: 'Structured EN 16931 field validation issues' },
          },
        },
      },
      '/api/verify-batch': {
        post: {
          operationId: 'verifyInvoiceBatch',
          summary: 'Stateless batch verification of up to 15 XML/PDF e-invoices + standalone HTML audit report',
          description:
            'Accepts multipart/form-data with up to 15 XRechnung XML or ZUGFeRD PDF files (max 2 MB each, 10 MB total) plus optional expectedIban, expectedVatId, expectedPoNumber, and lang (de|en). Returns deterministic per-file decisions, aggregate totals, and a standalone HTML audit report (zero storage).',
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  required: ['files'],
                  properties: {
                    files: {
                      type: 'array',
                      items: { type: 'string', format: 'binary' },
                      maxItems: 15,
                    },
                    expectedIban: { type: 'string' },
                    expectedVatId: { type: 'string' },
                    expectedPoNumber: { type: 'string' },
                    lang: { type: 'string', enum: ['de', 'en'], default: 'de' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Batch verification report + standalone HTML report' },
            '400': { description: 'Missing or too many files' },
            '413': { description: 'Single file > 2 MB or total batch > 10 MB' },
            '429': { description: 'Rate limit exceeded' },
          },
        },
      },
      '/api/v1/public/verify-three-way': {
        post: {
          operationId: 'verifyThreeWayStateless',
          summary: 'Stateless 6-gate EN 16931 3-way PO, goods-receipt & IBAN verification (api host)',
          description: `Served at ${apiBase}/api/v1/public/verify-three-way. Runs deterministic zero-database 6-gate matching (vendor status/BT-31/BT-32/IBAN, PO/goods-receipt line matching, BG-23 tax exemptions, BT-115 due payable, BR-DE-18 Skonto) in memory (max 2 MB, zero storage).`,
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    xml: { type: 'string', description: 'Raw UTF-8 EN 16931 XML' },
                    fileBase64: { type: 'string', description: 'Base64 ZUGFeRD PDF or XML (max 2 MB)' },
                    mimeType: { type: 'string', enum: ['application/xml', 'application/pdf'] },
                    approvedVendor: {
                      type: 'object',
                      properties: {
                        status: { type: 'string', enum: ['approved', 'blocked', 'pending'] },
                        vatId: { type: 'string' },
                        iban: { type: 'string' },
                      },
                    },
                    order: {
                      type: 'object',
                      properties: {
                        poNumber: { type: 'string' },
                        currency: { type: 'string' },
                        lines: { type: 'array', items: { type: 'object' } },
                      },
                    },
                    toleranceBps: { type: 'integer', default: 100, minimum: 0, maximum: 2500 },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Deterministic 6-gate 3-way verification decision & findings' },
            '400': { description: 'Missing XML/fileBase64 or invalid request bounds' },
            '422': { description: 'Unparseable or blocked invoice document' },
            '429': { description: 'Rate limit exceeded' },
          },
        },
      },
      '/.well-known/openbeleg-jwks.json': {
        get: {
          operationId: 'getEd25519Jwks',
          summary: 'Fetch public Ed25519 JWK Set for offline receipt verification',
          responses: {
            '200': { description: 'RFC 8037 OKP Ed25519 JWKS JSON' },
          },
        },
      },
      '/api/benchmark': {
        get: {
          operationId: 'getEn16931Benchmark',
          summary: 'Fetch reproducible 18-case EN 16931 benchmark result with Ed25519 signature',
          responses: {
            '200': { description: 'Deterministic benchmark corpus summary, per-case outcomes, and Ed25519 signature' },
          },
        },
      },
      '/v1/mcp/public': {
        post: {
          operationId: 'callPublicMcp',
          summary: 'Keyless Streamable HTTP MCP endpoint (JSON-RPC 2.0 on api host)',
          description: `Served at ${apiBase}/v1/mcp/public. Exposes einvoice_list_samples, einvoice_inspect, einvoice_verify_receipt, einvoice_generate, einvoice_render_report_pdf, einvoice_verify_three_way, and resources openbeleg://jwks + openbeleg://criteria.`,
          responses: {
            '200': { description: 'JSON-RPC 2.0 MCP response' },
            '429': { description: 'Rate limit exceeded' },
          },
        },
      },
    },
  };
}
