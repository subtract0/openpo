import { describe, it, expect } from 'vitest';
import {
  buildBrandJsonLd,
  detectBrandFromHost,
  getHeaderHost,
  getRobotsForHost,
  getRootMetadataForHost,
  getRouteMetadataForHost,
  getSitemapForHost,
  serializeJsonLd,
} from '../app/_lib/brand';
import {
  buildFaqPageJsonLd,
  EN16931_ERROR_CODE_ROWS,
  SEO_GUIDES,
} from '../app/_lib/seo-guides';

describe('Pass 24 — Dual-Brand Host-Aware Metadata, Robots & Sitemap', () => {
  it('prefers x-forwarded-host over host and detects brands accurately', () => {
    const h = new Headers({ host: 'openpo-web:3000', 'x-forwarded-host': 'verify.openbeleg.de, 10.0.0.1' });
    expect(getHeaderHost(h)).toBe('verify.openbeleg.de');
    expect(detectBrandFromHost(getHeaderHost(h))).toBe('openbeleg');
    expect(detectBrandFromHost('openbeleg.de:443')).toBe('openbeleg');
    expect(detectBrandFromHost('www.openbeleg.de')).toBe('openbeleg');
    expect(detectBrandFromHost('openpo.dev')).toBe('openpo');
    expect(detectBrandFromHost('localhost:3000')).toBe('openpo');
  });

  it('serves German OpenBeleg metadata on openbeleg.de and verify.openbeleg.de', () => {
    const root = getRootMetadataForHost('openbeleg.de');
    expect(root.brand).toBe('openbeleg');
    expect(root.lang).toBe('de');
    expect(String(root.metadata.metadataBase)).toBe('https://openbeleg.de/');
    expect(String(root.metadata.title)).toContain('OpenBeleg');
    expect(String(root.metadata.title)).not.toContain('OpenPO');

    const verify = getRootMetadataForHost('verify.openbeleg.de');
    expect(verify.lang).toBe('de');
    expect(String(verify.metadata.metadataBase)).toBe('https://verify.openbeleg.de/');
    expect(String(verify.metadata.title)).toContain('OpenBeleg Verify');

    const kriterien = getRouteMetadataForHost('openbeleg.de', 'trust');
    expect(String(kriterien.title)).toContain('OpenBeleg');
    expect(String(kriterien.title)).not.toContain('OpenPO');

    for (const route of [
      'billing',
      'docs',
      'developers',
      'terms',
      'dpa',
      'privacy',
      'zugferdPruefen',
      'xrechnungPruefen',
      'en16931Fehlercodes',
      'kleinunternehmerErechnung',
      'reverseChargeErechnung',
      'intraCommunityErechnung',
    ] as const) {
      const belegMeta = getRouteMetadataForHost('openbeleg.de', route);
      expect(String(belegMeta.title)).toContain('OpenBeleg');
      const poMeta = getRouteMetadataForHost('openpo.dev', route);
      expect(String(poMeta.title)).toContain('OpenPO');
    }
  });

  it('keeps English OpenPO metadata intact on openpo.dev', () => {
    const root = getRootMetadataForHost('openpo.dev');
    expect(root.brand).toBe('openpo');
    expect(root.lang).toBe('en');
    expect(String(root.metadata.metadataBase)).toBe('https://openpo.dev/');
    expect(String(root.metadata.title)).toContain('OpenPO');
  });

  it('isolates robots.txt and sitemap.xml per domain with zero cross-brand leakage', () => {
    const belegRobots = getRobotsForHost('openbeleg.de');
    expect(belegRobots.sitemap).toBe('https://openbeleg.de/sitemap.xml');

    const belegMap = getSitemapForHost('openbeleg.de').map((e) => e.url);
    expect(belegMap).toContain('https://openbeleg.de/');
    expect(belegMap).toContain('https://openbeleg.de/kriterien');
    expect(belegMap).toContain('https://openbeleg.de/zugferd-pruefen');
    expect(belegMap).toContain('https://openbeleg.de/xrechnung-pruefen');
    expect(belegMap).toContain('https://openbeleg.de/en16931-fehlercodes');
    expect(belegMap).toContain('https://openbeleg.de/kleinunternehmer-erechnung');
    expect(belegMap).toContain('https://openbeleg.de/reverse-charge-erechnung');
    expect(belegMap).toContain('https://openbeleg.de/innergemeinschaftliche-lieferung-erechnung');
    expect(belegMap).toContain('https://verify.openbeleg.de/');
    expect(belegMap.every((u) => u.includes('openbeleg.de'))).toBe(true);

    const poRobots = getRobotsForHost('openpo.dev');
    expect(poRobots.sitemap).toBe('https://openpo.dev/sitemap.xml');

    const poMap = getSitemapForHost('openpo.dev').map((e) => e.url);
    expect(poMap).toContain('https://openpo.dev/generate');
    expect(poMap).toContain('https://openpo.dev/trust');
    expect(poMap.every((u) => u.includes('openpo.dev'))).toBe(true);
  });

  it('builds safe Schema.org WebApplication JSON-LD for both brands without HTML injection', () => {
    const belegLd = buildBrandJsonLd('openbeleg', 'de');
    expect(belegLd['@type']).toBe('WebApplication');
    expect(belegLd.name).toBe('OpenBeleg');
    expect(belegLd.url).toBe('https://openbeleg.de/');
    expect(belegLd.isAccessibleForFree).toBe(true);

    const poLd = buildBrandJsonLd('openpo', 'en');
    expect(poLd.name).toBe('OpenPO');
    expect(poLd.url).toBe('https://openpo.dev/');

    const escaped = serializeJsonLd({ test: '</script><script>alert(1)</script>' });
    expect(escaped).not.toContain('</script>');
    expect(escaped).toContain('\\u003c/script>');
  });

  it('builds valid FAQPage JSON-LD and complete EN 16931 error reference for German SEO guides', () => {
    for (const slug of [
      'zugferd-pruefen',
      'xrechnung-pruefen',
      'en16931-fehlercodes',
      'kleinunternehmer-erechnung',
      'reverse-charge-erechnung',
      'innergemeinschaftliche-lieferung-erechnung',
    ] as const) {
      const guide = SEO_GUIDES[slug];
      expect(guide.faqs.length).toBeGreaterThanOrEqual(4);
      const faqLd = buildFaqPageJsonLd(guide.faqs) as {
        '@context': string;
        '@type': string;
        mainEntity: Array<{ '@type': string; name: string; acceptedAnswer: { '@type': string; text: string } }>;
      };
      expect(faqLd['@context']).toBe('https://schema.org');
      expect(faqLd['@type']).toBe('FAQPage');
      expect(faqLd.mainEntity).toHaveLength(guide.faqs.length);
      expect(faqLd.mainEntity[0]['@type']).toBe('Question');
      expect(faqLd.mainEntity[0].acceptedAnswer['@type']).toBe('Answer');
    }
    expect(SEO_GUIDES['kleinunternehmer-erechnung'].primaryCtaHref).toBe(
      '/generate?lang=de&preset=kleinunternehmer'
    );
    expect(SEO_GUIDES['reverse-charge-erechnung'].primaryCtaHref).toBe(
      '/generate?lang=de&preset=reverse-charge'
    );
    expect(SEO_GUIDES['innergemeinschaftliche-lieferung-erechnung'].primaryCtaHref).toBe(
      '/generate?lang=de&preset=intra-community'
    );
    const codes = EN16931_ERROR_CODE_ROWS.map((r) => r.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'BR-CO-10',
        'BR-CO-13',
        'BR-CO-15',
        'BR-CO-16 / BT-115',
        'BR-08 / BR-10',
        'BR-DE-18',
        'BR-E-10 / BR-AE-02',
        'BR-IC-02 / BR-IC-10',
      ])
    );
  });
});
