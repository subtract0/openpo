import { headers } from 'next/headers';
import { Guide } from './Guide';
import { detectBrandFromHost, getHeaderHost, serializeJsonLd } from '../_lib/brand';
import { buildFaqPageJsonLd, SEO_GUIDES, type SeoGuideSlug } from '../_lib/seo-guides';

export async function SeoGuidePage({ slug }: { slug: SeoGuideSlug }) {
  const host = getHeaderHost(await headers());
  const brand = detectBrandFromHost(host);
  const guide = SEO_GUIDES[slug];
  const brandName = brand === 'openbeleg' ? 'OpenBeleg' : 'OpenPO';
  const faqJsonLd = serializeJsonLd(buildFaqPageJsonLd(guide.faqs));

  return (
    <Guide title={guide.h1} intro={guide.intro} locale="de" brand={brand}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: faqJsonLd }} />

      {/* Direct Action CTAs */}
      <section className="flex flex-wrap gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-5">
        <a
          href={guide.primaryCtaHref}
          className="rounded-lg bg-emerald-900 px-4 py-2.5 text-sm font-semibold !text-white !no-underline hover:bg-emerald-800"
        >
          {guide.primaryCtaLabel}
        </a>
        <a
          href={guide.secondaryCtaHref}
          className="rounded-lg border border-emerald-800/30 bg-white px-4 py-2.5 text-sm font-semibold !text-emerald-900 !no-underline hover:bg-emerald-50"
        >
          {guide.secondaryCtaLabel}
        </a>
        <a
          href="/verify?lang=de"
          className="rounded-lg border border-neutral-300 bg-white px-4 py-2.5 text-sm font-medium !text-neutral-800 !no-underline hover:bg-neutral-50"
        >
          Ed25519-Prüfnachweis verifizieren
        </a>
      </section>

      {/* Main Content Sections */}
      {guide.sections.map((section) => (
        <section key={section.heading}>
          <h2>{section.heading}</h2>
          {section.paragraphs.map((p, idx) => (
            <p key={idx} className={idx > 0 ? 'mt-3' : undefined}>
              {p}
            </p>
          ))}
          {section.bullets && (
            <ul className="mt-3 list-disc space-y-2 pl-6">
              {section.bullets.map((b, idx) => (
                <li key={idx}>{b}</li>
              ))}
            </ul>
          )}
        </section>
      ))}

      {/* Structured Error Code Table (for /en16931-fehlercodes) */}
      {guide.errorTable && (
        <section>
          <h2>Referenz-Tabelle: Häufige EN-16931- &amp; XRechnung-Fehlercodes</h2>
          <div className="mt-3 overflow-x-auto rounded-xl border border-neutral-200">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="bg-neutral-50 text-xs uppercase text-neutral-600">
                <tr>
                  <th className="border-b px-3 py-2.5 font-semibold">Code</th>
                  <th className="border-b px-3 py-2.5 font-semibold">Regel / Ursache</th>
                  <th className="border-b px-3 py-2.5 font-semibold">Konkrete Behebung</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 bg-white">
                {guide.errorTable.map((row) => (
                  <tr key={row.code} className="align-top">
                    <td className="whitespace-nowrap px-3 py-3 font-mono text-xs font-bold text-emerald-900">
                      {row.code}
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-semibold text-neutral-900">{row.title}</div>
                      <div className="mt-1 text-xs text-neutral-600">{row.cause}</div>
                    </td>
                    <td className="px-3 py-3 text-xs text-neutral-700">{row.fix}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* CLI & Keyless MCP Quickstart */}
      <section>
        <h2>{guide.cliTitle}</h2>
        <pre>
          <code>{guide.cliCode}</code>
        </pre>
        <p className="text-sm text-neutral-600">
          Maschinenlesbare Einstiegspunkte für KI-Agenten: <a href="/llms.txt">/llms.txt</a> ·{' '}
          <a href="/SKILL.md">/SKILL.md</a> · <a href="/openapi.json">/openapi.json</a> ·{' '}
          <a href="/.well-known/openbeleg-jwks.json">Ed25519 JWKS</a>.
        </p>
      </section>

      {/* FAQs (matching FAQPage JSON-LD) */}
      <section>
        <h2>Häufige Fragen (FAQ)</h2>
        <dl className="mt-3 space-y-4">
          {guide.faqs.map((faq) => (
            <div key={faq.question} className="rounded-lg border border-neutral-200 bg-neutral-50/60 p-4">
              <dt className="font-semibold text-neutral-950">{faq.question}</dt>
              <dd className="mt-1.5 text-sm text-neutral-700">{faq.answer}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Transparent § 5a UWG Scope & Cross-Links */}
      <section className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 text-xs text-neutral-700">
        <strong className="text-neutral-900">Transparenzhinweis (§ 5a UWG):</strong> {brandName}{' '}
        stellt eine offene, quelloffene technische EN-16931-Selbstprüfung mit Ed25519-Prüfnachweis bereit —{' '}
        <strong>kein amtliches Gütesiegel, keine DAkkS-Akkreditierung und kein qualifiziertes eIDAS-Siegel</strong>.
        Für B2G-Behördenabgaben ergänzend den offiziellen KoSIT-Validator nutzen. Alle Prüfregeln stehen offen unter{' '}
        <a href={brand === 'openbeleg' ? '/kriterien' : '/trust?lang=de'}>
          {brand === 'openbeleg' ? '/kriterien' : '/trust'}
        </a>
        .
      </section>

      <section>
        <h2>Weiterführende Praxis-Leitfäden</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-6 text-sm">
          {guide.related.map((item) => (
            <li key={item.href}>
              <a href={item.href}>{item.label}</a>
            </li>
          ))}
        </ul>
      </section>
    </Guide>
  );
}
