import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'OpenPO — E-Rechnung 3-Wege-Abgleich, IBAN-Betrugsschutz, GoBD WORM & DATEV/SEPA',
  description:
    'Quelloffene EN-16931-Engine (XRechnung 3.0 & ZUGFeRD 2.4 PDF/A-3) für den 1. Januar 2027: deterministischer 3-Wege-Abgleich, IBAN-Swap-Stopp, 8-Jahres-GoBD-WORM, DATEV-CSV, SEPA XML & KI-Agenten-Budgetschutz. 100 % Self-Serve ab 0 €.',
};

const DE_JSON_LD = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'SoftwareApplication',
      name: 'OpenPO',
      inLanguage: 'de',
      url: 'https://openpo.dev/de',
      applicationCategory: 'BusinessApplication',
      description:
        'Quelloffene EN-16931-Engine für XRechnung 3.0 & ZUGFeRD 2.4 PDF/A-3: deterministischer 3-Wege-Abgleich, PO-Flip XRechnung-Generator, IBAN-Betrugsstopp, 8-Jahres-GoBD-WORM, DATEV-CSV & SEPA pain.001.001.09.',
      offers: [
        { '@type': 'Offer', name: 'Free', price: '0', priceCurrency: 'EUR' },
        { '@type': 'Offer', name: 'Growth', price: '139', priceCurrency: 'EUR' },
        { '@type': 'Offer', name: 'Scale', price: '369', priceCurrency: 'EUR' },
        { '@type': 'Offer', name: 'Enterprise Commercial + 4h EU SLA', price: '2490', priceCurrency: 'EUR' },
      ],
    },
    {
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'Was gilt ab dem 1. Januar 2027 für die B2B-E-Rechnungspflicht in Deutschland?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Ab dem 1. Januar 2027 müssen inländische B2B-Unternehmen mit über 800.000 € Vorjahresumsatz strukturierte EN-16931-Rechnungen (XRechnung oder ZUGFeRD) ausstellen und alle strukturierten XML-Belege 8 Jahre revisionssicher nach GoBD aufbewahren.',
          },
        },
        {
          '@type': 'Question',
          name: 'Können kleine Lieferanten ohne eigene XRechnung-Software direkt über OpenPO abrechnen?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Ja. Das OpenPO-Lieferantenportal enthält 1-Klick-PO-Flip: Lieferanten erzeugen direkt aus der Bestellung eine gültige EN-16931-XRechnung-3.0-XML-Datei im Browser und übermitteln sie sofort für den 3-Wege-Abgleich.',
          },
        },
      ],
    },
  ],
};

export default function GermanLandingPage() {
  return (
    <div className="min-h-screen bg-white text-neutral-900">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(DE_JSON_LD) }}
      />
      <nav className="sticky top-0 z-20 border-b bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <a href="/de" className="font-mono text-base font-bold tracking-tight text-neutral-950">
              openpo.dev
            </a>
            <span className="hidden rounded border border-neutral-200 bg-neutral-50 px-2 py-0.5 font-mono text-[11px] text-neutral-600 sm:inline">
              E-Rechnung 2027 · EU-First
            </span>
          </div>
          <div className="flex items-center gap-4 text-xs font-medium text-neutral-600">
            <a href="/check" className="font-semibold text-emerald-700 hover:text-emerald-900">
              Gratis E-Rechnungs-Prüfer
            </a>
            <a href="/docs" className="hidden hover:text-neutral-950 sm:inline">
              Doku
            </a>
            <a href="/" className="font-mono text-neutral-500 hover:text-neutral-950">
              EN
            </a>
            <a
              href="/dashboard"
              className="rounded-md bg-emerald-600 px-3.5 py-2 font-semibold text-white hover:bg-emerald-700"
            >
              Kostenlos starten →
            </a>
          </div>
        </div>
      </nav>

      <section className="border-b bg-gradient-to-b from-neutral-50 to-white">
        <div className="mx-auto max-w-6xl px-6 py-16">
          <div className="max-w-3xl space-y-6">
            <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 font-mono text-xs text-emerald-900">
              <span>E-Rechnungspflicht ab 1.1.2027 (&gt;800.000 € Umsatz)</span>
              <span className="text-emerald-400">·</span>
              <span>Unbegrenzte Nutzer · 0 % FX</span>
            </div>

            <h1 className="text-4xl font-bold tracking-tight text-neutral-950 sm:text-5xl">
              IBAN-Betrug sofort stoppen &amp; XRechnung/ZUGFeRD automatisch prüfen — ohne 75.000 €/Jahr Einkaufssoftware.
            </h1>

            <p className="text-base leading-relaxed text-neutral-600 sm:text-lg">
              OpenPO ist die quelloffene Self-Serve-Engine für Bestellungen, doppelte
              PostgreSQL-Budgetbuchführung, deterministischen EN-16931-3-Wege-Abgleich (XRechnung
              3.0 &amp; ZUGFeRD 2.4 PDF/A-3, null KI-Rechenfehler), revisionssichere 8-Jahres-GoBD-WORM-Archivierung,
              DATEV-CSV, SEPA <code className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-sm">pain.001.001.09</code>{' '}
              und KI-Agenten-Budgetschutz via MCP.
            </p>

            <div className="flex flex-wrap gap-3 pt-2">
              <a
                href="/dashboard?autostart=demo"
                className="rounded-lg bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700"
              >
                1-Klick Live-Demo starten (ohne Formular) →
              </a>
              <a
                href="/check"
                className="rounded-lg bg-neutral-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-neutral-800"
              >
                XRechnung / ZUGFeRD &amp; IBAN gratis prüfen
              </a>
              <a
                href="/dashboard"
                className="rounded-lg border border-neutral-300 bg-white px-5 py-3 text-sm font-semibold text-neutral-900 transition hover:border-neutral-950"
              >
                Eigenen Workspace anlegen (0 €)
              </a>
            </div>
          </div>

          <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border bg-white p-5">
              <div className="font-mono text-xs font-semibold text-emerald-700">01 · GoBD-Fest</div>
              <h2 className="mt-2 text-sm font-semibold">Null Gleitkommafehler</h2>
              <p className="mt-1.5 text-xs text-neutral-600">
                Alle Beträge in PostgreSQL-BIGINT-Cent, Nullsummen-Trigger, unveränderliches
                Append-Only-Journal und 8-Jahres-EU-WORM-Archiv.
              </p>
            </div>
            <div className="rounded-xl border bg-white p-5">
              <div className="font-mono text-xs font-semibold text-emerald-700">02 · BEC-Schutz</div>
              <h2 className="mt-2 text-sm font-semibold">Sofortiger IBAN-Swap-Stopp</h2>
              <p className="mt-1.5 text-xs text-neutral-600">
                Vergleicht jede eingehende XRechnung/ZUGFeRD deterministisch gegen Bestellmenge,
                Wareneingang, BR-CO-10/13/15 und verifizierte Lieferanten-IBAN.
              </p>
            </div>
            <div className="rounded-xl border bg-white p-5">
              <div className="font-mono text-xs font-semibold text-emerald-700">03 · Steuerbüro</div>
              <h2 className="mt-2 text-sm font-semibold">DATEV CSV &amp; SEPA XML</h2>
              <p className="mt-1.5 text-xs text-neutral-600">
                Freigegebene Rechnungen gehen mit 1 Klick als geprüfte SEPA-Sammelüberweisung
                (pain.001.001.09) und DATEV-Buchungsstapel raus.
              </p>
            </div>
            <div className="rounded-xl border bg-white p-5">
              <div className="font-mono text-xs font-semibold text-emerald-700">04 · KI-Schutz</div>
              <h2 className="mt-2 text-sm font-semibold">MCP Anti-Smurfing-Limits</h2>
              <p className="mt-1.5 text-xs text-neutral-600">
                Stoppt KI-Agenten bei gestückelten Bestellungen über 24h/7d-Limits, vergibt
                einmalige Ed25519-Spend-Leases und 10 granulare Rechte.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-16">
        <h2 className="text-2xl font-bold tracking-tight">
          100 % Self-Serve-Preise — keine Vertriebstermine, unbegrenzte Nutzer
        </h2>
        <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
          <div className="flex flex-col justify-between rounded-xl border p-6">
            <div>
              <div className="font-mono text-xs uppercase text-neutral-500">Free · Self-Serve</div>
              <div className="mt-2 text-3xl font-bold">0 €</div>
              <p className="mt-1 text-xs text-neutral-600">Ohne Kreditkarte · oder Self-Host (AGPLv3)</p>
              <ul className="mt-4 space-y-1.5 text-xs text-neutral-700">
                <li>• Bis 15 Bestellungen / Monat</li>
                <li>• 1 Kostenstellen-Budget</li>
                <li>• Voller XRechnung &amp; ZUGFeRD 3-Wege-Abgleich</li>
                <li>• Lieferantenportal &amp; MIT MCP-CLI</li>
              </ul>
            </div>
            <a
              href="/dashboard"
              className="mt-6 block rounded-md border border-neutral-900 py-2 text-center text-xs font-semibold hover:bg-neutral-900 hover:text-white"
            >
              Kostenlos starten
            </a>
          </div>

          <div className="flex flex-col justify-between rounded-xl border p-6">
            <div>
              <div className="font-mono text-xs uppercase text-emerald-700">Growth · Self-Serve</div>
              <div className="mt-2 text-3xl font-bold">
                139 €<span className="text-sm font-normal text-neutral-500">/Mo.</span>
              </div>
              <p className="mt-1 text-xs text-neutral-600">1.390 €/Jahr (2 Mo. gratis) · Unbegrenzte Nutzer</p>
              <ul className="mt-4 space-y-1.5 text-xs text-neutral-700">
                <li>• Bis 150 Bestellungen / Monat &amp; 10 Budgets</li>
                <li>• Eigene Portal-Domain (po.ihrefirma.de)</li>
                <li>• 8-Jahres-EU-GoBD-WORM-Archiv</li>
                <li>• DATEV CSV &amp; SEPA pain.001.001.09</li>
              </ul>
            </div>
            <a
              href="/billing?plan=growth&currency=eur"
              className="mt-6 block rounded-md bg-neutral-950 py-2 text-center text-xs font-semibold text-white hover:bg-neutral-700"
            >
              Growth buchen
            </a>
          </div>

          <div className="flex flex-col justify-between rounded-xl border-2 border-emerald-600 p-6">
            <div>
              <div className="font-mono text-xs font-semibold uppercase text-emerald-700">
                Scale · Self-Serve
              </div>
              <div className="mt-2 text-3xl font-bold">
                369 €<span className="text-sm font-normal text-neutral-500">/Mo.</span>
              </div>
              <p className="mt-1 text-xs text-neutral-600">3.690 €/Jahr (2 Mo. gratis) · Alles unbegrenzt</p>
              <ul className="mt-4 space-y-1.5 text-xs text-neutral-700">
                <li>• Unbegrenzte Bestellungen, Budgets &amp; Agent-Keys</li>
                <li>• Slack- &amp; Telegram-Freigaben (verschlüsselt)</li>
                <li>• 60-Tage-Kündigungsfrist-Watchdog</li>
                <li>• White-Label-Lieferantenportal ohne Badge</li>
              </ul>
            </div>
            <a
              href="/billing?plan=scale&currency=eur"
              className="mt-6 block rounded-md bg-emerald-600 py-2 text-center text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Scale buchen
            </a>
          </div>

          <div className="flex flex-col justify-between rounded-xl border bg-neutral-950 p-6 text-white">
            <div>
              <div className="font-mono text-xs uppercase text-emerald-400">
                Enterprise Commercial + SLA
              </div>
              <div className="mt-2 text-3xl font-bold">
                2.490 €<span className="text-sm font-normal text-neutral-400">/Mo.</span>
              </div>
              <p className="mt-1 text-xs text-neutral-300">24.900 €/Jahr · Online direkt buchbar</p>
              <ul className="mt-4 space-y-1.5 text-xs text-neutral-200">
                <li>• Kommerzielle Non-AGPL / OEM-Lizenz</li>
                <li>• Kommerzielle ee/-Module (SIEM, ERP-Sync)</li>
                <li>• Dediziertes 4h-EU-Support-SLA</li>
                <li>• AVV (DSGVO) &amp; Reverse-Charge-Rechnung</li>
              </ul>
            </div>
            <a
              href="/billing?plan=enterprise&currency=eur"
              className="mt-6 block rounded-md bg-emerald-500 py-2 text-center text-xs font-semibold text-neutral-950 hover:bg-emerald-400"
            >
              Direkt buchen →
            </a>
          </div>
        </div>
      </section>

      <footer className="border-t bg-neutral-50 py-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 font-mono text-xs text-neutral-500">
          <span>openpo.dev · AGPLv3 Core · MIT MCP CLI &amp; SDK</span>
          <div className="flex flex-wrap gap-4">
            <a href="/" className="underline">English</a>
            <a href="/check" className="underline">Prüfer</a>
            <a href="/docs" className="underline">Doku</a>
            <a href="/privacy" className="underline">Datenschutz</a>
            <a href="/impressum" className="underline">Impressum</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
