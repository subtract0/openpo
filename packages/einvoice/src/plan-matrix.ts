/**
 * Single source of truth for OpenPO / OpenBeleg plan tiers, legal versions, MCP tool counts,
 * fair-use bounds, and Stripe product descriptions (Pass 37 · Wave B1 + OPUS-COPY-R2).
 *
 * Browser-safe and zero-dependency so @openpo/web, @openpo/api, @openpo/core, and
 * scripts/provision-prod.ts consume the exact same factual matrix verified by automated tests.
 */

export type BillingPlanTierId = 'free' | 'growth' | 'scale' | 'enterprise';

export const TERMS_VERSION = 'agb-1.0-2026-12' as const;
export const DPA_VERSION = 'avv-1.0-2026-12' as const;
/** Flipped to true only after explicit operator release (Wave C4). Controls Draft/Entwurf banners. */
export const LEGAL_EFFECTIVE = false as const;

export const MCP_TOOL_COUNTS = {
  public: 6,
  workspace: 16,
} as const;

export const FAIR_USE = {
  reqPerSecAvg5m: 50,
  reqPerMonth: 5_000_000,
  publicPer5MinPerIp: 20,
  publicMcpPer5MinPerIp: 40,
  publicMaxUploadMb: 2,
} as const;

export interface BilingualText {
  de: string;
  en: string;
}

export interface PlanMatrixTierSpec {
  id: BillingPlanTierId;
  name: BilingualText;
  tagline: BilingualText;
  monthlyEur: number;
  monthlyUsd: number;
  annualEur: number;
  annualUsd: number;
  maxPosPerMonth: number | null;
  maxBudgets: number | null;
  whiteLabelPortal: boolean;
  commercialNonAgplLicense: boolean;
  eeModules: ReadonlyArray<'audit_sink'>;
  selfServeCheckout: boolean;
  highlights: ReadonlyArray<BilingualText>;
}

export interface PlanMatrixDiffRow {
  id: string;
  de: string;
  en: string;
  community: BilingualText | boolean;
  growth: BilingualText | boolean;
  scale: BilingualText | boolean;
  enterprise: BilingualText | boolean;
}

export interface PlanMatrixIncludedItem {
  id: string;
  de: string;
  en: string;
}

/**
 * Only the real differences between tiers (shown in plan cards & comparison matrix).
 */
export const PLAN_MATRIX_DIFF_ROWS: ReadonlyArray<PlanMatrixDiffRow> = [
  {
    id: 'orders',
    de: 'Bestellungen pro Monat',
    en: 'Purchase orders per month',
    community: { de: '15', en: '15' },
    growth: { de: '150', en: '150' },
    scale: { de: 'unbegrenzt¹', en: 'unlimited¹' },
    enterprise: { de: 'unbegrenzt¹', en: 'unlimited¹' },
  },
  {
    id: 'budgets',
    de: 'Kostenstellen-Budgets',
    en: 'Cost-centre budgets',
    community: { de: '1', en: '1' },
    growth: { de: '10', en: '10' },
    scale: { de: 'unbegrenzt¹', en: 'unlimited¹' },
    enterprise: { de: 'unbegrenzt¹', en: 'unlimited¹' },
  },
  {
    id: 'whitelabel_portal',
    de: 'White-Label-Lieferantenportal (ohne OpenPO-/OpenBeleg-Branding im Portal)',
    en: 'White-label supplier portal (no OpenPO/OpenBeleg branding in the portal)',
    community: false,
    growth: false,
    scale: true,
    enterprise: true,
  },
  {
    id: 'commercial_license',
    de: 'Kommerzielle Lizenz: Einbettung ohne AGPL-Pflichten',
    en: 'Commercial licence: embed without AGPL obligations',
    community: false,
    growth: false,
    scale: false,
    enterprise: true,
  },
  {
    id: 'ee_modules',
    de: 'Erweiterungsmodule (ee/) inkl. SIEM-Webhook-Ausgabe, per Lizenzschlüssel',
    en: 'Extension modules (ee/) incl. SIEM webhook sink, via licence key',
    community: false,
    growth: false,
    scale: false,
    enterprise: true,
  },
  {
    id: 'billing_selfservice',
    de: 'Rechnungen, Zahlungsmittel und Kündigung im Stripe-Kundenportal',
    en: 'Invoices, payment method and cancellation in the Stripe customer portal',
    community: false,
    growth: true,
    scale: true,
    enterprise: true,
  },
];

/**
 * Engine capabilities included across EVERY plan (Community Free through Enterprise).
 * Displayed once below the cards — never marketed as paid-tier exclusives (UWG § 5 / § 5a).
 */
export const PLAN_MATRIX_ALL_TIERS: ReadonlyArray<PlanMatrixIncludedItem> = [
  {
    id: 'check',
    de: 'E-Rechnungsprüfung nach EN 16931 (XRechnung 3.0.2, ZUGFeRD) im Browser, per API und MCP',
    en: 'EN 16931 e-invoice checks (XRechnung 3.0.2, ZUGFeRD) in browser, API and MCP',
  },
  {
    id: 'receipt',
    de: 'Ed25519-Prüfnachweis und PDF-Prüfbericht',
    en: 'Ed25519 receipt and PDF check report',
  },
  {
    id: 'generate',
    de: 'XRechnung- und ZUGFeRD-Generator inkl. Skonto',
    en: 'XRechnung and ZUGFeRD generator incl. early-payment discount',
  },
  {
    id: 'mcp',
    de: 'MCP: 6 Tools ohne Schlüssel, 16 Tools mit Workspace-Schlüssel, Spend Leases',
    en: 'MCP: 6 keyless tools, 16 workspace tools, spend leases',
  },
  {
    id: 'match',
    de: '3-Wege-Abgleich, IBAN-Tresor mit 4-Augen-Sperre, Audit-Journal, Backup-Admin-Schlüssel',
    en: 'Three-way match, IBAN vault with four-eyes hold, audit journal, backup admin keys',
  },
  {
    id: 'datev',
    de: 'DATEV-Export (EXTF v700, SKR03/SKR04)',
    en: 'DATEV export (EXTF v700, SKR03/SKR04)',
  },
  {
    id: 'opensource',
    de: 'Quellcode offen (AGPLv3), SDK und MCP-Client unter MIT',
    en: 'Open source (AGPLv3), SDK and MCP client under MIT',
  },
  {
    id: 'support',
    de: 'Self-Service mit öffentlicher Doku — kein persönlicher Support, kein SLA (auch nicht in Enterprise)',
    en: 'Self-service with public docs — no personal support, no SLA (Enterprise included)',
  },
];

export const PLAN_MATRIX_TIERS: ReadonlyArray<PlanMatrixTierSpec> = [
  {
    id: 'free',
    name: { de: 'Community', en: 'Community' },
    tagline: {
      de: 'Kostenlos für Prüfung, Erstellung und kleine Workspaces',
      en: 'Free for checking, creating and small workspaces',
    },
    monthlyEur: 0,
    monthlyUsd: 0,
    annualEur: 0,
    annualUsd: 0,
    maxPosPerMonth: 15,
    maxBudgets: 1,
    whiteLabelPortal: false,
    commercialNonAgplLicense: false,
    eeModules: [],
    selfServeCheckout: false,
    highlights: [
      {
        de: '15 Bestellungen pro Monat & 1 Kostenstellen-Budget im Workspace',
        en: '15 purchase orders per month & 1 cost-centre budget in workspace',
      },
      {
        de: 'Öffentliche Prüfung, Generator & 6 MCP-Tools ohne Schlüssel (Fair Use: 20 Anfr. / 5 Min.)',
        en: 'Public checks, generator & 6 keyless MCP tools (fair use: 20 req / 5 min)',
      },
      {
        de: 'Alle Engine-Funktionen inklusive (16 Workspace-MCP-Tools, DATEV EXTF v700, 3-Wege-Abgleich)',
        en: 'Every engine feature included (16 workspace MCP tools, DATEV EXTF v700, 3-way match)',
      },
    ],
  },
  {
    id: 'growth',
    name: { de: 'Growth', en: 'Growth' },
    tagline: {
      de: 'Für KMU und Kanzleien mit regelmäßigem Bestellvolumen',
      en: 'For SMBs and accounting firms with regular order volume',
    },
    monthlyEur: 139,
    monthlyUsd: 149,
    annualEur: 1390,
    annualUsd: 1490,
    maxPosPerMonth: 150,
    maxBudgets: 10,
    whiteLabelPortal: false,
    commercialNonAgplLicense: false,
    eeModules: [],
    selfServeCheckout: true,
    highlights: [
      {
        de: '150 Bestellungen pro Monat & 10 Kostenstellen-Budgets',
        en: '150 purchase orders per month & 10 cost-centre budgets',
      },
      {
        de: 'Alle Engine-Funktionen inklusive (siehe Block unten)',
        en: 'Every engine feature included (see section below)',
      },
      {
        de: 'Rechnungen, Zahlungsmittel und Kündigung im Stripe-Kundenportal',
        en: 'Invoices, payment method and cancellation in the Stripe customer portal',
      },
    ],
  },
  {
    id: 'scale',
    name: { de: 'Scale', en: 'Scale' },
    tagline: {
      de: 'Unbegrenztes Volumen und White-Label-Lieferantenportal',
      en: 'Unlimited volume and white-label supplier portal',
    },
    monthlyEur: 369,
    monthlyUsd: 399,
    annualEur: 3690,
    annualUsd: 3990,
    maxPosPerMonth: null,
    maxBudgets: null,
    whiteLabelPortal: true,
    commercialNonAgplLicense: false,
    eeModules: [],
    selfServeCheckout: true,
    highlights: [
      {
        de: 'Unbegrenzte Bestellungen pro Monat & unbegrenzte Kostenstellen-Budgets¹',
        en: 'Unlimited purchase orders per month & unlimited cost-centre budgets¹',
      },
      {
        de: 'White-Label-Lieferantenportal (ohne OpenPO-/OpenBeleg-Branding im Portal)',
        en: 'White-label supplier portal (no OpenPO/OpenBeleg branding in the portal)',
      },
      {
        de: 'Rechnungen, Zahlungsmittel und Kündigung im Stripe-Kundenportal',
        en: 'Invoices, payment method and cancellation in the Stripe customer portal',
      },
    ],
  },
  {
    id: 'enterprise',
    name: {
      de: 'Enterprise · kommerzielle Lizenz',
      en: 'Enterprise · commercial licence',
    },
    tagline: {
      de: 'OpenPO ohne AGPL-Pflichten in eigene Produkte einbetten',
      en: 'Embed OpenPO in your own products without AGPL obligations',
    },
    monthlyEur: 2490,
    monthlyUsd: 2690,
    annualEur: 24900,
    annualUsd: 26900,
    maxPosPerMonth: null,
    maxBudgets: null,
    whiteLabelPortal: true,
    commercialNonAgplLicense: true,
    eeModules: ['audit_sink'],
    selfServeCheckout: false,
    highlights: [
      {
        de: 'Kommerzielle Lizenz: Einbettung in eigene Produkte ohne AGPL-Pflichten (§ 8 AGB)',
        en: 'Commercial licence: embed in your own products without AGPL obligations (Terms § 8)',
      },
      {
        de: 'Erweiterungsmodule (ee/) inkl. SIEM-Webhook-Ausgabe, per Lizenzschlüssel',
        en: 'Extension modules (ee/) incl. SIEM webhook sink, via licence key',
      },
      {
        de: 'Gehosteter Workspace mit Scale-Grenzen¹ & White-Label-Lieferantenportal — kein Support, kein SLA',
        en: 'Hosted workspace with Scale limits¹ & white-label supplier portal — no support, no SLA',
      },
    ],
  },
];

export const STRIPE_PRODUCT_CATALOG = {
  growth: {
    id: 'prod_openpo_growth_v2',
    name: 'OpenPO Growth',
    description:
      'OpenPO Growth — hosted workspace with 150 purchase orders per month and 10 cost-centre budgets. Includes every engine feature (EN 16931 checks, Ed25519 receipts, MCP, three-way match, DATEV EXTF). Self-service; no personal support, no SLA. Business customers only.',
    metadata: {
      plan_tier: 'growth',
      max_pos_per_month: '150',
      max_budgets: '10',
      terms_version: TERMS_VERSION,
      dpa_version: DPA_VERSION,
      support: 'self_service_no_sla',
      sla_response_hours: '',
    },
  },
  scale: {
    id: 'prod_openpo_scale_v2',
    name: 'OpenPO Scale',
    description:
      'OpenPO Scale — hosted workspace with unlimited purchase orders and budgets (fair use per Terms § 6) and a white-label supplier portal. Includes every engine feature. Self-service; no personal support, no SLA. Business customers only.',
    metadata: {
      plan_tier: 'scale',
      max_pos_per_month: 'unlimited',
      max_budgets: 'unlimited',
      terms_version: TERMS_VERSION,
      dpa_version: DPA_VERSION,
      support: 'self_service_no_sla',
      sla_response_hours: '',
    },
  },
  enterprise: {
    id: 'prod_openpo_enterprise_v2',
    name: 'OpenPO Enterprise (Commercial Licence)',
    description:
      'OpenPO Enterprise — commercial licence to embed OpenPO in your own products without AGPL obligations, plus ee/ extension modules (incl. SIEM webhook sink) via licence key, and a hosted workspace with Scale limits. Self-service; no development or support services, no SLA. Business customers only.',
    metadata: {
      plan_tier: 'enterprise',
      max_pos_per_month: 'unlimited',
      max_budgets: 'unlimited',
      commercial_non_agpl_license: 'true',
      terms_version: TERMS_VERSION,
      dpa_version: DPA_VERSION,
      support: 'self_service_no_sla',
      sla_response_hours: '',
    },
  },
} as const;
