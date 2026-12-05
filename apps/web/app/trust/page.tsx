'use client';

import { useEffect, useState } from 'react';
import { SiteNav } from '../_components/SiteNav';
import { SiteFooter } from '../_components/SiteFooter';

export default function TrustAndStandardsPage() {
  const [locale, setLocale] = useState<'de' | 'en'>('de');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const lang = new URLSearchParams(window.location.search).get('lang');
      if (lang === 'en') setLocale('en');
      else if (lang === 'de') setLocale('de');
    }
  }, []);

  const de = locale === 'de';

  const snippets = [
    {
      id: 'seal',
      title: de ? 'Rundes Gold-Siegel (180×180)' : 'Round Golden Seal (180×180)',
      src: `/api/badge?style=seal&lang=${locale}`,
      html: `<a href="https://openpo.dev/trust" target="_blank" rel="noopener"><img src="https://openpo.dev/api/badge?style=seal&lang=${locale}" alt="Made with OpenPO — EN 16931 / XRechnung 3.0 & ZUGFeRD" width="140" height="140" /></a>`,
      md: `[![Made with OpenPO — EN 16931](https://openpo.dev/api/badge?style=seal&lang=${locale})](https://openpo.dev/trust)`,
    },
    {
      id: 'pill',
      title: de ? 'Website-Vertrauensleiste (310×48)' : 'Website Trust Pill (310×48)',
      src: `/api/badge?style=pill&lang=${locale}`,
      html: `<a href="https://openpo.dev/trust" target="_blank" rel="noopener"><img src="https://openpo.dev/api/badge?style=pill&lang=${locale}" alt="Made with OpenPO — EN 16931 / XRechnung 3.0.2 & ZUGFeRD" width="310" height="48" /></a>`,
      md: `[![Made with OpenPO — EN 16931](https://openpo.dev/api/badge?style=pill&lang=${locale})](https://openpo.dev/trust)`,
    },
    {
      id: 'compact',
      title: de ? 'Kompakt-Badge für Footer & GitHub (214×28)' : 'Compact Footer & GitHub Badge (214×28)',
      src: `/api/badge?style=compact&lang=${locale}`,
      html: `<a href="https://openpo.dev/trust" target="_blank" rel="noopener"><img src="https://openpo.dev/api/badge?style=compact&lang=${locale}" alt="Made with OpenPO · EN 16931" width="214" height="28" /></a>`,
      md: `[![Made with OpenPO · EN 16931](https://openpo.dev/api/badge?style=compact&lang=${locale})](https://openpo.dev/trust)`,
    },
  ];

  async function copyText(id: string, text: string) {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
  }

  return (
    <div lang={locale} className="min-h-screen bg-neutral-50 text-neutral-900">
      <SiteNav locale={locale} />

      <main className="mx-auto max-w-5xl space-y-10 px-5 py-10 sm:px-8">
        {/* Hero with Golden Seal */}
        <section className="rounded-2xl border border-amber-300/80 bg-gradient-to-br from-emerald-950 via-emerald-900 to-neutral-950 p-8 text-white shadow-sm">
          <div className="flex flex-col items-start justify-between gap-8 md:flex-row md:items-center">
            <div className="max-w-2xl space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="rounded-full border border-amber-300/60 bg-amber-400/15 px-3 py-1 font-mono text-xs font-semibold text-amber-200">
                  {de ? 'OFFENE PRÜFKRITERIEN · STAND DEZEMBER 2026' : 'OPEN VERIFICATION CRITERIA · DECEMBER 2026'}
                </span>
                <div className="flex gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setLocale('de')}
                    className={`rounded border px-2 py-0.5 ${de ? 'border-amber-300 bg-amber-300 text-neutral-950 font-semibold' : 'border-white/30 text-white/80'}`}
                  >
                    DE
                  </button>
                  <button
                    type="button"
                    onClick={() => setLocale('en')}
                    className={`rounded border px-2 py-0.5 ${!de ? 'border-amber-300 bg-amber-300 text-neutral-950 font-semibold' : 'border-white/30 text-white/80'}`}
                  >
                    EN
                  </button>
                </div>
              </div>
              <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
                {de
                  ? '„Made with OpenPO“ — nachprüfbare E-Rechnung statt leerer Siegel.'
                  : '“Made with OpenPO” — verifiable e-invoicing instead of empty badges.'}
              </h1>
              <p className="text-sm leading-relaxed text-emerald-100/90">
                {de
                  ? 'Jede kostenlose OpenPO-ZUGFeRD-Rechnung trägt unser goldenes Herkunfts- und Eigenprüfzeichen samt SHA-256-Prüfsumme. Empfänger und Steuerberater können Echtheit, Rechenregeln und IBAN in Sekunden unter openpo.dev/verify gegenprüfen — kostenlos, quelloffen und ohne Anmeldung.'
                  : 'Every free OpenPO ZUGFeRD invoice carries our golden origin & self-check emblem with its SHA-256 XML fingerprint. Recipients and accountants can verify integrity, arithmetic, and supplier IBAN in seconds at openpo.dev/verify — free, open-source, and with zero login.'}
              </p>
              <div className="flex flex-wrap gap-3 pt-1">
                <a
                  href={de ? '/generate?lang=de' : '/generate'}
                  className="rounded-lg bg-amber-300 px-4 py-2.5 text-xs font-bold text-neutral-950 hover:bg-amber-200"
                >
                  {de ? 'Kostenlose ZUGFeRD-/XRechnung erstellen →' : 'Create free ZUGFeRD / XRechnung →'}
                </a>
                <a
                  href={de ? '/verify?lang=de' : '/verify'}
                  className="rounded-lg border border-white/30 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/10"
                >
                  {de ? 'Beleg-Prüfsumme verifizieren' : 'Verify an invoice fingerprint'}
                </a>
              </div>
            </div>
            <div className="shrink-0 self-center">
              <img
                src={`/api/badge?style=seal&lang=${locale}`}
                alt="Made with OpenPO — EN 16931 / XRechnung 3.0 & ZUGFeRD"
                width={176}
                height={176}
                className="drop-shadow-[0_12px_28px_rgba(212,167,56,0.35)]"
              />
            </div>
          </div>
        </section>

        {/* UWG / Legal Honesty Disclosure (BGH § 5a UWG transparent criteria) */}
        <section className="rounded-xl border border-emerald-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-bold text-neutral-950">
            {de
              ? 'Klare Abgrenzung: Was das „Made with OpenPO“-Zeichen bedeutet (und was nicht)'
              : 'Plain scope: What the “Made with OpenPO” mark means (and what it does not)'}
          </h2>
          <div className="mt-3 grid gap-4 text-sm text-neutral-700 md:grid-cols-2">
            <div className="rounded-lg border border-emerald-100 bg-emerald-50/50 p-4">
              <h3 className="font-semibold text-emerald-950">
                {de ? 'Technisch & deterministisch geprüft' : 'Deterministically verified by OpenPO'}
              </h3>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-xs leading-relaxed">
                <li>
                  {de
                    ? 'Exakte Cent- und Mengenarithmetik ohne Gleitkommafehler (BigInt): BR-CO-10, BR-CO-13, BR-CO-15 und BR-CO-16 (inkl. Anzahlung BT-113 & Zahlbetrag BT-115).'
                    : 'Exact integer math with zero float drift (BigInt): BR-CO-10, BR-CO-13, BR-CO-15, and BR-CO-16 (including BT-113 prepaid & BT-115 due payable).'}
                </li>
                <li>
                  {de
                    ? 'Pflichtfelder nach EN 16931 / XRechnung 3.0.2: Postanschriften (BR-08/BR-10), Verkäuferkontakt (BR-DE-2), elektronische Adressen (BT-34/BT-49), Belegarten 380/381/384 mit Bezug (BT-25).'
                    : 'Mandatory EN 16931 / XRechnung 3.0.2 fields: postal addresses (BR-08/BR-10), seller contact (BR-DE-2), electronic addresses (BT-34/BT-49), Types 380/381/384 with BT-25 reference.'}
                </li>
                <li>
                  {de
                    ? 'Kryptografische Integrität: SHA-256-Fingerabdruck des eingebetteten factur-x.xml und gehashter IBAN-Abgleich ohne Klartext-IBAN in Protokollen.'
                    : 'Cryptographic integrity: SHA-256 fingerprint of embedded factur-x.xml and hashed IBAN verification with zero plaintext IBANs in logs.'}
                </li>
                <li>
                  {de
                    ? 'Vollständig offener, einsehbarer Prüfcode (packages/einvoice/src/) und reproduzierbare Tests in GitHub Actions.'
                    : '100% inspectable open-source verification engine (packages/einvoice/src/) with reproducible GitHub Actions CI.'}
                </li>
              </ul>
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-4">
              <h3 className="font-semibold text-amber-950">
                {de ? 'Kein amtliches oder externes Drittzertifikat' : 'Not an official or third-party certification'}
              </h3>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-xs leading-relaxed">
                <li>
                  {de
                    ? '„Made with OpenPO“ ist ein eigenes Herkunfts- und Eigenprüfzeichen von OpenPO — keine Zertifizierung durch DIN, ISO, TÜV, FeRD oder die KoSIT.'
                    : '“Made with OpenPO” is OpenPO’s own origin and automated self-check mark — not an accredited certification from DIN, ISO, TÜV, FeRD, or KoSIT.'}
                </li>
                <li>
                  {de
                    ? 'Für verbindliche öffentliche Aufträge (B2G) oder Sonderprofile ergänzend den offiziellen KoSIT-Validator mit aktuellem Regelsatz laufen lassen.'
                    : 'For formal public-sector submissions (B2G) or custom profiles, additionally run the official KoSIT validator with the applicable rule set.'}
                </li>
                <li>
                  {de
                    ? 'Prüf- und Generator-Seiten speichern keine hochgeladenen Rechnungen dauerhaft; die gesetzliche GoBD-Aufbewahrung erfolgt im eigenen Archiv.'
                    : 'Stateless checker and generator pages do not retain your invoices; statutory archiving remains in your primary GoBD archive.'}
                </li>
              </ul>
            </div>
          </div>
        </section>

        {/* Live Standards & Version Radar (December 2026) */}
        <section className="rounded-xl border bg-white p-6 shadow-sm">
          <h2 className="text-base font-bold text-neutral-950">
            {de ? 'Normen- & Versionsradar (Stand: 5. Dezember 2026)' : 'Standards & Version Radar (as of December 5, 2026)'}
          </h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b font-mono uppercase text-neutral-500">
                <tr>
                  <th className="py-2 pr-4">{de ? 'Norm / Standard' : 'Standard'}</th>
                  <th className="py-2 pr-4">{de ? 'Aktueller Stand' : 'Current version'}</th>
                  <th className="py-2 pr-4">{de ? 'OpenPO-Unterstützung' : 'OpenPO status'}</th>
                  <th className="py-2">{de ? 'Nachweis / Hinweis' : 'Evidence / Note'}</th>
                </tr>
              </thead>
              <tbody className="divide-y text-neutral-700">
                <tr>
                  <td className="py-3 pr-4 font-semibold">EN 16931-1 / XRechnung</td>
                  <td className="py-3 pr-4 font-mono">3.0.2 (KoSIT v2026-08-31)</td>
                  <td className="py-3 pr-4"><span className="rounded bg-emerald-100 px-2 py-0.5 font-mono font-semibold text-emerald-800">{de ? 'PRODUKTIV' : 'LIVE'}</span></td>
                  <td className="py-3">{de ? 'CII-Erzeugung (Typ 380/381/384, BT-113/115) & UBL/CII-Prüfung; Musterbelege extern mit KoSIT 1.6.3 & drafthorse 2025.2.0 geprüft.' : 'CII generation (Types 380/381/384, BT-113/115) & UBL/CII inspection; synthetic samples verified with KoSIT 1.6.3 & drafthorse 2025.2.0.'}</td>
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-semibold">ZUGFeRD / Factur-X</td>
                  <td className="py-3 pr-4 font-mono">2.4 / 2.5.2 (Factur-X 1.09.2)</td>
                  <td className="py-3 pr-4"><span className="rounded bg-emerald-100 px-2 py-0.5 font-mono font-semibold text-emerald-800">{de ? 'PRODUKTIV' : 'LIVE'}</span></td>
                  <td className="py-3">{de ? 'Hybrid-PDF-Erzeugung & Extraktion von eingebettetem factur-x.xml mit FlateDecode-Zip-Bomb-Schutz.' : 'Hybrid PDF generation & embedded factur-x.xml extraction with streaming FlateDecode zip-bomb guard.'}</td>
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-semibold">B2B-E-Rechnungspflicht (DE)</td>
                  <td className="py-3 pr-4 font-mono">01.01.2027 (&gt;800 T€) / 2028</td>
                  <td className="py-3 pr-4"><span className="rounded bg-emerald-100 px-2 py-0.5 font-mono font-semibold text-emerald-800">{de ? 'BEREIT' : 'READY'}</span></td>
                  <td className="py-3">{de ? 'Empfangsprüfung, Einzel- & Stapelprüfung sowie Ausgangserzeugung sofort ohne Installation nutzbar.' : 'Receipt checks, single & batch audits, and outgoing generation available immediately with zero install.'}</td>
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-semibold">XRechnung 4.0 / EN 16931:2026</td>
                  <td className="py-3 pr-4 font-mono">{de ? 'Vorversion (Sept. 2026)' : 'Preview (Sept 2026)'}</td>
                  <td className="py-3 pr-4"><span className="rounded bg-amber-100 px-2 py-0.5 font-mono font-semibold text-amber-900">{de ? 'BEOBACHTET' : 'TRACKED'}</span></td>
                  <td className="py-3">{de ? 'Produktivrelease von KoSIT für Frühjahr 2027 angekündigt; OpenPO-Regelsatz wird versioniert nachgeführt.' : 'Production KoSIT release expected Spring 2027; OpenPO rule engine is versioned for smooth upgrades.'}</td>
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-semibold">ISO 20022 SEPA XML</td>
                  <td className="py-3 pr-4 font-mono">pain.001.001.09</td>
                  <td className="py-3 pr-4"><span className="rounded bg-neutral-100 px-2 py-0.5 font-mono font-semibold text-neutral-700">{de ? 'DEMO / LOKAL' : 'DEMO / LOCAL'}</span></td>
                  <td className="py-3">{de ? 'In der Demo und im Open-Source-Kern aktiv (strikt BT-115 Zahlbetrag); gehosteter Live-Zahllauf bis zur Bankabnahme pausiert.' : 'Active in demo & open-source core (strictly BT-115 payable); hosted live payment runs paused pending bank acceptance.'}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* Free Self-Serve vs Managed / White-Label */}
        <section className="rounded-xl border bg-white p-6 shadow-sm">
          <h2 className="text-base font-bold text-neutral-950">
            {de ? 'Selbst kostenlos nutzen — oder automatisch betreiben lassen' : 'Do it yourself for free — or let OpenPO run it for you'}
          </h2>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-5">
              <div className="font-mono text-xs font-bold uppercase text-emerald-800">
                {de ? 'Kostenlos · Selbstbedienung (0 €)' : 'Free · Self-Serve (€0)'}
              </div>
              <ul className="mt-3 space-y-2 text-xs text-neutral-700">
                <li>✓ {de ? 'Unbegrenzte lokale Open-Source-CLI & Bibliothek (@openpo/einvoice)' : 'Unlimited local open-source CLI & library (@openpo/einvoice)'}</li>
                <li>✓ {de ? 'Live-Generator für XRechnung 3.0 XML & ZUGFeRD-Hybrid-PDF (/generate)' : 'Live XRechnung 3.0 XML & ZUGFeRD Hybrid PDF generator (/generate)'}</li>
                <li>✓ {de ? 'Live-Einzel-, Empfänger- und Stapelprüfung (/check, /verify)' : 'Live single, recipient, and multi-file batch checks (/check, /verify)'}</li>
                <li>✓ {de ? 'Trägt das goldene „Made with OpenPO“-Zeichen samt SHA-256-Prüfvermerk' : 'Carries the golden “Made with OpenPO” mark & SHA-256 verification stamp'}</li>
              </ul>
            </div>
            <div className="rounded-xl border border-emerald-700 bg-emerald-50/40 p-5">
              <div className="font-mono text-xs font-bold uppercase text-emerald-900">
                {de ? 'Verwaltet & White-Label (ab 139 € / 369 € mtl.)' : 'Managed & White-Label (from €139 / €369 mo)'}
              </div>
              <ul className="mt-3 space-y-2 text-xs text-neutral-800">
                <li>✓ {de ? 'Automatischer 3-Wege-Abgleich mit verschlüsseltem Lieferanten-IBAN-Tresor' : 'Automated 3-way matching with encrypted supplier IBAN vault'}</li>
                <li>✓ {de ? 'Team-Freigaben, Backup-Admin-Schlüssel & unveränderliches Audit-Protokoll' : 'Team approvals, backup admin keys & append-only audit journal'}</li>
                <li>✓ {de ? 'Wiederholbar abrufbare Buchhaltungs-CSV- & SEPA-Batches' : 'Re-downloadable accounting CSV & SEPA export batches'}</li>
                <li>✓ {de ? 'White-Label im Scale-Tarif (ohne OpenPO-Branding auf Portal & Belegen)' : 'White-label on Scale tier (removes OpenPO branding on portal & documents)'}</li>
              </ul>
              <p className="mt-3 text-[11px] text-neutral-600">
                {de
                  ? 'Hinweis: Das Stripe-Kundenportal für Selbstbedienung (Kündigung & Rechnungen) ist live. Bezahlte Neukäufe bleiben bis zur abschließenden Freigabe von AGB & AVV pausiert.'
                  : 'Note: The Stripe self-serve customer portal (cancellation & VAT invoices) is live. New paid subscriptions remain paused pending final Terms & DPA sign-off.'}{' '}
                <a href="/billing" className="font-semibold text-emerald-800 underline">
                  {de ? 'Tarife & Kundenportal →' : 'View plans & portal →'}
                </a>
              </p>
            </div>
          </div>
        </section>

        {/* Embeddable Golden Badge Gallery */}
        <section className="rounded-xl border bg-white p-6 shadow-sm">
          <h2 className="text-base font-bold text-neutral-950">
            {de ? '„Made with OpenPO“-Siegel für Website, ERP-Doku & GitHub einbetten' : 'Embed the “Made with OpenPO” seal on your site, ERP docs & GitHub'}
          </h2>
          <p className="mt-1 text-xs text-neutral-600">
            {de
              ? 'Verlinke direkt auf openpo.dev/trust, damit Kunden und Prüfer alle Prüfkriterien und Grenzen transparent einsehen können.'
              : 'Link directly to openpo.dev/trust so customers and auditors can inspect every automated check and scope boundary transparently.'}
          </p>
          <div className="mt-5 grid gap-5">
            {snippets.map((item) => (
              <div key={item.id} className="rounded-xl border border-neutral-200 bg-neutral-50 p-4">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-neutral-800">{item.title}</div>
                    <img src={item.src} alt={item.title} className="h-auto max-w-full" />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => copyText(`${item.id}-html`, item.html)}
                      className="rounded-md bg-neutral-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-neutral-700"
                    >
                      {copiedId === `${item.id}-html` ? (de ? 'HTML kopiert' : 'HTML copied') : 'HTML'}
                    </button>
                    <button
                      type="button"
                      onClick={() => copyText(`${item.id}-md`, item.md)}
                      className="rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-800 hover:bg-neutral-100"
                    >
                      {copiedId === `${item.id}-md` ? (de ? 'Markdown kopiert' : 'Markdown copied') : 'Markdown'}
                    </button>
                  </div>
                </div>
                <pre className="mt-3 overflow-x-auto rounded bg-neutral-950 p-2.5 font-mono text-[11px] text-neutral-200">
                  {item.html}
                </pre>
              </div>
            ))}
          </div>
        </section>
      </main>

      <SiteFooter locale={locale} />
    </div>
  );
}
