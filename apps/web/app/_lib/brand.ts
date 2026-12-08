import type { Metadata, MetadataRoute } from 'next';
import type { VerificationBrand } from '@openpo/einvoice';

export interface HeaderLookupLike {
  get(name: string): string | null;
}

export function getHeaderHost(headersLike: HeaderLookupLike): string {
  const forwarded = headersLike.get('x-forwarded-host')?.split(',')[0]?.trim();
  if (forwarded) return forwarded;
  return headersLike.get('host')?.trim() ?? '';
}

export function normalizeHostname(rawHost: string | null | undefined): string {
  return (rawHost ?? '').toLowerCase().trim().split(':')[0] ?? '';
}

export function detectBrandFromHost(rawHost: string | null | undefined): VerificationBrand {
  const host = normalizeHostname(rawHost);
  if (host === 'openbeleg.de' || host.endsWith('.openbeleg.de')) {
    return 'openbeleg';
  }
  return 'openpo';
}

export function isVerifySubdomain(rawHost: string | null | undefined): boolean {
  return normalizeHostname(rawHost) === 'verify.openbeleg.de';
}

export function getReceiptSigningKeyPem(): string | null {
  const dedicated = process.env.OPENBELEG_SIGNING_PRIVATE_KEY_PEM?.trim();
  if (dedicated) return dedicated;
  const shared = process.env.OPENPO_LEASE_PRIVATE_KEY_PEM?.trim();
  if (shared) return shared;
  return null;
}

export function getIssuerBaseUrlForBrand(brand: VerificationBrand): string {
  return brand === 'openbeleg' ? 'https://openbeleg.de' : 'https://openpo.dev';
}

export function getBrandContactInfo(brand: VerificationBrand): {
  brandName: string;
  domain: string;
  primaryEmail: string;
} {
  if (brand === 'openbeleg') {
    return {
      brandName: 'OpenBeleg',
      domain: 'openbeleg.de',
      primaryEmail: 'info@openbeleg.de',
    };
  }
  return {
    brandName: 'OpenPO',
    domain: 'openpo.dev',
    primaryEmail: 'contact@openpo.dev',
  };
}

export function getRootMetadataForHost(rawHost: string | null | undefined): {
  brand: VerificationBrand;
  lang: 'de' | 'en';
  metadata: Metadata;
} {
  const brand = detectBrandFromHost(rawHost);
  if (brand === 'openbeleg') {
    const isVerify = isVerifySubdomain(rawHost);
    const title = isVerify
      ? 'OpenBeleg Verify | E-Rechnung & Ed25519-Prüfnachweis verifizieren'
      : 'OpenBeleg | Offene technische Prüfstelle für E-Rechnungen (EN 16931)';
    const description = isVerify
      ? 'Empfangene ZUGFeRD-PDFs, XRechnungen und Ed25519-Prüfnachweise kostenlos auf Rechenregeln, SHA-256-Integrität und IBAN-Abweichungen verifizieren — ohne Login, ohne Speicherung.'
      : 'E-Rechnungen kostenlos prüfen und erzeugen, mit Ed25519-Prüfnachweis. Bezahlte Tarife nur für Workspace-Volumen, White-Label-Portal und kommerzielle Lizenz.';
    return {
      brand,
      lang: 'de',
      metadata: {
        metadataBase: new URL(isVerify ? 'https://verify.openbeleg.de' : 'https://openbeleg.de'),
        title,
        description,
        openGraph: {
          type: 'website',
          locale: 'de_DE',
          siteName: 'OpenBeleg',
          title,
          description,
        },
        twitter: {
          card: 'summary_large_image',
          title,
          description,
        },
      },
    };
  }

  const title = 'OpenPO — Open EN 16931 & agent procurement engine (API · MCP · SDK)';
  const description =
    'Validate, generate and pay-guard EN 16931 e-invoices from your product or AI agent. Open-source core (AGPLv3), MIT SDK & MCP, keyless public API. Commercial embedding licence available.';
  return {
    brand,
    lang: 'en',
    metadata: {
      metadataBase: new URL('https://openpo.dev'),
      title,
      description,
      openGraph: { type: 'website', siteName: 'OpenPO', title, description },
      twitter: { card: 'summary_large_image', title, description },
    },
  };
}

export type BrandedRouteKey =
  | 'verify'
  | 'generate'
  | 'check'
  | 'trust'
  | 'benchmark'
  | 'billing'
  | 'docs'
  | 'developers'
  | 'terms'
  | 'dpa'
  | 'privacy'
  | 'zugferdPruefen'
  | 'xrechnungPruefen'
  | 'en16931Fehlercodes'
  | 'kleinunternehmerErechnung'
  | 'reverseChargeErechnung'
  | 'intraCommunityErechnung';

export function getRouteMetadataForHost(
  rawHost: string | null | undefined,
  route: BrandedRouteKey
): Metadata {
  const isBeleg = detectBrandFromHost(rawHost) === 'openbeleg';
  const siteName = isBeleg ? 'OpenBeleg' : 'OpenPO';

  const map: Record<BrandedRouteKey, { title: string; description: string }> = isBeleg
    ? {
        verify: {
          title: 'E-Rechnung & Prüfnachweis verifizieren | OpenBeleg',
          description:
            'ZUGFeRD-PDFs, XRechnungen und Ed25519-Prüfnachweise kostenlos im Arbeitsspeicher verifizieren — inkl. PDF-Prüfbericht mit QR-Code und eingebettetem JSON-Nachweis.',
        },
        generate: {
          title: 'XRechnung 3.0 & ZUGFeRD-PDF kostenlos erstellen | OpenBeleg',
          description:
            'Mehrseitige ZUGFeRD-Hybrid-PDFs und XRechnung 3.0.2 XML inkl. Skonto (BR-DE-18), Anzahlung (BT-113/115) und OpenBeleg-Goldsiegel ohne Login erzeugen.',
        },
        check: {
          title: 'XRechnung & ZUGFeRD Einzel- und Stapelprüfung | OpenBeleg',
          description:
            'Bis zu 15 E-Rechnungen gleichzeitig auf EN-16931-Rechenregeln, Pflichtfelder und IBAN-Abweichungen prüfen — kostenlos und ohne Dateispeicherung.',
        },
        trust: {
          title: 'Offene Prüfkriterien, Ed25519-Siegel & Normenradar | OpenBeleg',
          description:
            'Alle automatisierten EN-16931-/XRechnung-Prüfkriterien, §-5a-UWG-Abgrenzung, öffentlicher Ed25519-JWKS-Schlüssel und einbettbare OpenBeleg-Siegel.',
        },
        benchmark: {
          title: 'Reproduzierbarer EN-16931-Benchmark (18 Fälle) | OpenBeleg',
          description:
            'Öffentlicher, lokal reproduzierbarer 18-Fälle-Benchmark für XRechnung 3.0.2 & ZUGFeRD (8 saubere Belege, 10 Fallen inkl. BT-115 & IBAN-Swap) mit Ed25519-signiertem JSON.',
        },
        billing: {
          title: 'Tarife, Volumen & kommerzielle Lizenz | OpenBeleg',
          description:
            'Kostenloser Community-Tarif (0 €) sowie Growth-, Scale- und Enterprise-Tarife für Workspace-Volumen, White-Label-Portal und kommerzielle Lizenz inkl. Stripe-Kundenportal.',
        },
        docs: {
          title: 'Anleitung: E-Rechnung, Ed25519, DATEV EXTF & MCP | OpenBeleg',
          description:
            'Praxisanleitung für Einzel- und Stapelprüfung, Ed25519-Prüfnachweise, PDF-Prüfberichte, schlüsselfreien MCP-Zugang, DATEV EXTF v700 und GoBD-Grenzen.',
        },
        developers: {
          title: 'Entwickler, schlüsselfreier MCP, CLI & OpenAPI | OpenBeleg',
          description:
            'OpenBeleg ohne API-Key per Streamable HTTP MCP (/v1/mcp/public), lokalem @openpo/einvoice CLI (verify-receipt), OpenAPI 3.1 und /SKILL.md einbinden.',
        },
        terms: {
          title: 'B2B-AGB (Entwurf zur Freigabe) | OpenBeleg',
          description:
            'Zweisprachige B2B-Nutzungsbedingungen (§ 14 BGB) für OpenBeleg und die verwalteten OpenPO-Tarife (Release-Candidate-Entwurf vor Checkout-Freigabe).',
        },
        dpa: {
          title: 'Auftragsverarbeitungsvertrag (Art. 28 DSGVO · Entwurf) | OpenBeleg',
          description:
            'Standard-AVV nach Art. 28 DSGVO inkl. Verarbeitungsgegenstand, TOMs (Art. 32 DSGVO) und Unterauftragsverarbeitern für OpenBeleg und OpenPO.',
        },
        privacy: {
          title: 'Datenschutz & Datenverarbeitung | OpenBeleg',
          description:
            'Transparente Erklärung zur zustandslosen Arbeitsspeicher-Prüfung auf openbeleg.de, zu gehosteten Workspaces, Stripe-Abrechnung und Betroffenenrechten.',
        },
        zugferdPruefen: {
          title: 'ZUGFeRD PDF kostenlos prüfen (2.4 / 2.5 / Factur-X) | OpenBeleg',
          description:
            'ZUGFeRD- und Factur-X-Hybrid-PDFs kostenlos im Arbeitsspeicher auf eingebettetes XML, EN-16931-Rechenregeln, BT-115-Zahlbetrag und IBAN-Abweichungen prüfen — inkl. Ed25519-Prüfbericht.',
        },
        xrechnungPruefen: {
          title: 'XRechnung 3.0.2 kostenlos prüfen (UBL & CII XML) | OpenBeleg',
          description:
            'XRechnung-XML (UBL 2.1 & UN/CEFACT CII) kostenlos auf EN 16931, Leitweg-ID (BT-10), BR-DE-2, Skonto (BR-DE-18) und BT-115 prüfen — ohne Login, ohne Speicherung.',
        },
        en16931Fehlercodes: {
          title: 'EN 16931 & XRechnung Fehlercodes lösen (BT-115, BR-CO-10/15) | OpenBeleg',
          description:
            'Praxis-Referenz für EN-16931- und XRechnung-Fehlercodes (BR-CO-10/13/15/16, BT-115, BR-08/10, BR-DE-2, BR-DE-18, BT-25, IBAN-Swap) mit Ursache, Lösung und kostenlosem Gegentest.',
        },
        kleinunternehmerErechnung: {
          title: 'E-Rechnung als Kleinunternehmer (§ 19 UStG) kostenlos erstellen | OpenBeleg',
          description:
            'XRechnung 3.0.2 & ZUGFeRD-PDF für Kleinunternehmer (§ 19 UStG, Kategorie E, BT-120, Steuernummer BT-32) kostenlos ohne Login erstellen und eingehende E-Rechnungen prüfen.',
        },
        reverseChargeErechnung: {
          title: 'Reverse-Charge-E-Rechnung (§ 13b UStG / EU-B2B) erstellen & prüfen | OpenBeleg',
          description:
            'XRechnung 3.0.2 & ZUGFeRD-PDF für Reverse Charge (§ 13b UStG, Kategorie AE, VATEX-EU-AE, BT-31 & BT-48) kostenlos ohne Login erstellen und auf BR-AE-02/10 prüfen.',
        },
        intraCommunityErechnung: {
          title: 'Innergemeinschaftliche Lieferung E-Rechnung (§ 4 Nr. 1b UStG · Kat. K) | OpenBeleg',
          description:
            'XRechnung 3.0.2 & ZUGFeRD-PDF für steuerfreie innergemeinschaftliche EU-Warenlieferungen (Kategorie K, VATEX-EU-IC, BT-31 & BT-48) kostenlos ohne Login erstellen und prüfen.',
        },
      }
    : {
        verify: {
          title: 'Verify e-invoice & Ed25519 receipt | OpenPO',
          description:
            'Verify received ZUGFeRD PDFs, XRechnung XML files, and signed Ed25519 receipts against SHA-256 fingerprints and supplier IBANs in seconds.',
        },
        generate: {
          title: 'Create XRechnung 3.0 & ZUGFeRD PDF | OpenPO',
          description:
            'Generate EN 16931 / XRechnung 3.0.2 CII XML or multi-page ZUGFeRD Hybrid PDFs with BR-DE-18 Skonto and BT-115 due payable — free with zero storage.',
        },
        check: {
          title: 'Check XRechnung & ZUGFeRD invoices | OpenPO',
          description:
            'Run deterministic EN 16931 math, BT-115 prepayment, and IBAN-swap checks on single invoices or up to 15 files in a batch.',
        },
        trust: {
          title: 'Open verification criteria, standards & seal | OpenPO',
          description:
            'Inspect every deterministic EN 16931 / XRechnung 3.0.2 check, legal scope boundaries, and embeddable verification badges.',
        },
        benchmark: {
          title: 'Reproducible EN 16931 Benchmark (18 cases) | OpenPO',
          description:
            'Deterministic, locally reproducible 18-case EN 16931 / XRechnung 3.0.2 & ZUGFeRD benchmark (8 clean invoices, 10 traps incl. BT-115 & IBAN swap) with Ed25519-signed JSON.',
        },
        billing: {
          title: 'Pricing, Quotas & Commercial Licence | OpenPO',
          description:
            'Community (€0), Growth (€139/mo), Scale (€369/mo), and Enterprise commercial licence (€2,490/mo) — all engine features in every plan, self-service with Stripe portal.',
        },
        docs: {
          title: 'Guide: Invoice Checks, DATEV EXTF v700 & MCP | OpenPO',
          description:
            'How to verify XRechnung/ZUGFeRD invoices, run 3-way PO matching, export DATEV EXTF v700 (SKR03/SKR04), connect MCP agents, and manage archive scope.',
        },
        developers: {
          title: 'Local E-Rechnung CLI, Verifier, MCP and SDK | OpenPO',
          description:
            'Run local zero-database XRechnung 3.0 generation and Ed25519 receipt verification, connect keyless or workspace MCP, or verify spend leases with the Node SDK.',
        },
        terms: {
          title: 'B2B Service Terms (Release-Candidate Draft) | OpenPO',
          description:
            'Bilingual B2B service terms (§ 14 BGB) covering free stateless EN 16931 tools and hosted OpenPO workspaces pending final release sign-off.',
        },
        dpa: {
          title: 'Data Processing Agreement (GDPR Art. 28 · Draft) | OpenPO',
          description:
            'GDPR Article 28 Data Processing Agreement draft with Processing Annex, Technical & Organizational Measures (Art. 32), and Subprocessor list.',
        },
        privacy: {
          title: 'Privacy and Data Handling | OpenPO',
          description:
            'How the stateless public checker & keyless MCP, hosted workspaces, Stripe billing, and operator correspondence handle data under GDPR.',
        },
        zugferdPruefen: {
          title: 'ZUGFeRD PDF kostenlos prüfen (2.4 / 2.5 / Factur-X) | OpenPO',
          description:
            'ZUGFeRD- und Factur-X-Hybrid-PDFs deterministisch auf eingebettetes XML, EN-16931-Rechenregeln, BT-115 und IBAN-Abweichungen prüfen — ohne Login, ohne Speicherung.',
        },
        xrechnungPruefen: {
          title: 'XRechnung 3.0.2 kostenlos prüfen (UBL & CII XML) | OpenPO',
          description:
            'XRechnung-XML (UBL 2.1 & UN/CEFACT CII) deterministisch auf EN 16931, BT-10, BR-DE-2, Skonto (BR-DE-18) und BT-115 prüfen — ohne Login, ohne Speicherung.',
        },
        en16931Fehlercodes: {
          title: 'EN 16931 & XRechnung Fehlercodes lösen (BT-115, BR-CO-10/15) | OpenPO',
          description:
            'Praxis-Referenz für EN-16931- und XRechnung-Fehlercodes (BR-CO-10/13/15/16, BT-115, BR-08/10, BR-DE-2, BR-DE-18, BT-25) mit Ursache, Lösung und kostenlosem Gegentest.',
        },
        kleinunternehmerErechnung: {
          title: 'E-Rechnung als Kleinunternehmer (§ 19 UStG) erstellen | OpenPO',
          description:
            'XRechnung 3.0.2 & ZUGFeRD-PDF für Kleinunternehmer (§ 19 UStG, Kategorie E, BT-120, Steuernummer BT-32) deterministisch erstellen und eingehende E-Rechnungen prüfen.',
        },
        reverseChargeErechnung: {
          title: 'Reverse-Charge-E-Rechnung (§ 13b UStG / EU-B2B) erstellen & prüfen | OpenPO',
          description:
            'XRechnung 3.0.2 & ZUGFeRD-PDF für Reverse Charge (§ 13b UStG, Kategorie AE, VATEX-EU-AE, BT-31 & BT-48) deterministisch erstellen und auf BR-AE-02/10 prüfen.',
        },
        intraCommunityErechnung: {
          title: 'Innergemeinschaftliche Lieferung E-Rechnung (§ 4 Nr. 1b UStG · Kat. K) | OpenPO',
          description:
            'XRechnung 3.0.2 & ZUGFeRD-PDF für steuerfreie innergemeinschaftliche EU-Warenlieferungen (Kategorie K, VATEX-EU-IC, BT-31 & BT-48) deterministisch erstellen und prüfen.',
        },
      };

  const entry = map[route];
  return {
    title: entry.title,
    description: entry.description,
    openGraph: {
      type: 'website',
      siteName,
      title: entry.title,
      description: entry.description,
    },
    twitter: {
      card: 'summary_large_image',
      title: entry.title,
      description: entry.description,
    },
  };
}

export function getRobotsForHost(rawHost: string | null | undefined): MetadataRoute.Robots {
  if (detectBrandFromHost(rawHost) === 'openbeleg') {
    return {
      rules: [
        {
          userAgent: '*',
          allow: [
            '/',
            '/verify',
            '/check',
            '/generate',
            '/kriterien',
            '/trust',
            '/benchmark',
            '/api/benchmark',
            '/zugferd-pruefen',
            '/xrechnung-pruefen',
            '/en16931-fehlercodes',
            '/kleinunternehmer-erechnung',
            '/reverse-charge-erechnung',
            '/innergemeinschaftliche-lieferung-erechnung',
            '/docs',
            '/developers',
            '/billing',
            '/privacy',
            '/terms',
            '/dpa',
            '/impressum',
            '/llms.txt',
            '/SKILL.md',
            '/openapi.json',
            '/.well-known/openbeleg-jwks.json',
            '/.well-known/agent-card.json',
            '/.well-known/openbeleg.json',
          ],
          disallow: ['/o/', '/api/', '/dashboard'],
        },
      ],
      sitemap: 'https://openbeleg.de/sitemap.xml',
    };
  }

  return {
    rules: [
      {
        userAgent: '*',
          allow: [
            '/',
            '/de',
            '/check',
            '/generate',
            '/verify',
            '/trust',
            '/benchmark',
            '/api/benchmark',
            '/docs',
            '/developers',
            '/billing',
            '/privacy',
            '/terms',
            '/dpa',
            '/impressum',
            '/llms.txt',
            '/SKILL.md',
            '/openapi.json',
            '/.well-known/openbeleg-jwks.json',
            '/.well-known/agent-card.json',
            '/.well-known/openpo.json',
          ],
        disallow: ['/o/', '/api/', '/dashboard'],
      },
    ],
    sitemap: 'https://openpo.dev/sitemap.xml',
  };
}

export function getSitemapForHost(rawHost: string | null | undefined): MetadataRoute.Sitemap {
  if (detectBrandFromHost(rawHost) === 'openbeleg') {
    const primaryPaths = [
      '/',
      '/verify',
      '/check',
      '/generate',
      '/kriterien',
      '/benchmark',
      '/zugferd-pruefen',
      '/xrechnung-pruefen',
      '/en16931-fehlercodes',
      '/kleinunternehmer-erechnung',
      '/reverse-charge-erechnung',
      '/innergemeinschaftliche-lieferung-erechnung',
      '/docs',
      '/developers',
      '/billing',
      '/privacy',
      '/terms',
      '/dpa',
      '/impressum',
    ];
    return [
      ...primaryPaths.map((path) => ({ url: `https://openbeleg.de${path}` })),
      { url: 'https://verify.openbeleg.de/' },
    ];
  }

  return [
    '/',
    '/de',
    '/check',
    '/generate',
    '/trust',
    '/verify',
    '/benchmark',
    '/docs',
    '/developers',
    '/billing',
    '/privacy',
    '/terms',
    '/dpa',
    '/impressum',
  ].map((path) => ({ url: `https://openpo.dev${path}` }));
}

export function buildBrandJsonLd(
  brand: VerificationBrand,
  locale: 'de' | 'en' = brand === 'openbeleg' ? 'de' : 'en'
): Record<string, unknown> {
  if (brand === 'openbeleg') {
    return {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'OpenBeleg',
      alternateName: 'OpenBeleg · Offene technische Prüfstelle für E-Rechnungen',
      url: 'https://openbeleg.de/',
      inLanguage: 'de',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web',
      isAccessibleForFree: true,
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'EUR',
      },
      description:
        'Offene technische Prüfstelle für XRechnung 3.0.2 und ZUGFeRD 2.4/2.5 nach EN 16931 mit kryptografischem Ed25519-Prüfnachweis, druckbarem PDF-Prüfbericht samt QR-Code und Goldsiegel — ohne Login, ohne Dateispeicherung.',
      featureList: [
        'EN 16931 / XRechnung 3.0.2 & ZUGFeRD 2.4/2.5 Prüfung',
        'Ed25519-signierter Prüfnachweis (openbeleg.receipt.v1)',
        'Druckbarer PDF-Prüfbericht mit QR-Code & eingebettetem JSON',
        'Mehrseitiger ZUGFeRD-Hybrid-PDF- & XRechnung-Generator mit BR-DE-18 Skonto',
        'Stapelprüfung bis 15 Rechnungen mit HTML-Bericht',
      ],
      codeRepository: 'https://github.com/subtract0/openpo',
      license: 'https://www.gnu.org/licenses/agpl-3.0.html',
      sameAs: ['https://openpo.dev', 'https://github.com/subtract0/openpo'],
    };
  }

  const de = locale === 'de';
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'OpenPO',
    url: de ? 'https://openpo.dev/de' : 'https://openpo.dev/',
    inLanguage: de ? 'de' : 'en',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    isAccessibleForFree: true,
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'EUR',
    },
    description: de
      ? 'Deterministische E-Rechnungsprüfung (XRechnung 3.0.2, ZUGFeRD), 3-Wege-PO-Abgleich, 4-Augen-IBAN-Schutz und DATEV EXTF v700 Export.'
      : 'Deterministic EN 16931 / XRechnung 3.0.2 & ZUGFeRD invoice checker, 3-way PO matching, 4-eyes supplier IBAN protection, and DATEV EXTF v700 export.',
    featureList: de
      ? [
          'EN 16931 / XRechnung 3.0.2 & ZUGFeRD Prüfung mit Ed25519-Prüfnachweis',
          '3-Wege-Abgleich gegen Bestellung, Wareneingang & Lieferanten-IBAN',
          'DATEV EXTF v700 Buchungsstapel (SKR03/SKR04)',
          'Open-Source-CLI (@openpo/einvoice) & MCP-Anbindung',
        ]
      : [
          'EN 16931 / XRechnung 3.0.2 & ZUGFeRD verification with Ed25519 receipts',
          '3-way matching against purchase orders, goods receipts, and supplier IBANs',
          'DATEV EXTF v700 accounting export (SKR03/SKR04)',
          'Zero-database open-source CLI (@openpo/einvoice) & MCP server',
        ],
    codeRepository: 'https://github.com/subtract0/openpo',
    license: 'https://www.gnu.org/licenses/agpl-3.0.html',
    sameAs: ['https://openbeleg.de', 'https://github.com/subtract0/openpo'],
  };
}

export function serializeJsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
