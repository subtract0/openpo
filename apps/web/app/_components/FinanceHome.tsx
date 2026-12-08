import { LEGAL_EFFECTIVE, PLAN_MATRIX_TIERS } from '@openpo/einvoice';
import { SiteNav } from './SiteNav';
import { SiteFooter } from './SiteFooter';
import { SampleInvoice } from './SampleInvoice';
import { EngineCodeTabs } from './EngineCodeTabs';

export function FinanceHome({ locale = 'en' }: { locale?: 'en' | 'de' }) {
  const de = locale === 'de';

  const community = PLAN_MATRIX_TIERS[0];
  const growth = PLAN_MATRIX_TIERS[1];
  const scale = PLAN_MATRIX_TIERS[2];
  const enterprise = PLAN_MATRIX_TIERS[3];

  return (
    <div lang={locale} className="min-h-screen bg-white text-neutral-950">
      <SiteNav locale={locale} brand="openpo" />
      <main>
        {/* Engine Hero */}
        <div className="border-b bg-emerald-50/50">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-10 sm:px-8 lg:grid-cols-[1.08fr_1fr] lg:items-center lg:gap-12 lg:py-16">
            <div>
              <p className="font-mono text-xs font-semibold tracking-wide text-emerald-800">
                OPEN SOURCE · EN 16931 · XRECHNUNG 3.0.2 · ZUGFeRD
              </p>
              <h1 className="mt-3 text-3xl font-semibold leading-tight tracking-tight text-neutral-950 sm:text-4xl lg:text-[2.65rem]">
                {de
                  ? 'Die offene E-Rechnungs- und Beschaffungs-Engine für Software und KI-Agenten.'
                  : 'The open e-invoice & procurement engine for software and AI agents.'}
              </h1>
              <p className="mt-4 max-w-xl text-base leading-relaxed text-neutral-700 sm:text-lg">
                {de
                  ? 'OpenPO prüft, erzeugt und gleicht EN-16931-E-Rechnungen mit deterministischen Regeln ab — und gibt Agenten Ausgabegrenzen, denen die Buchhaltung vertrauen kann. Öffentliche API ohne Schlüssel, MCP-Server zum Einstecken oder den AGPLv3-Kern selbst betreiben.'
                  : 'OpenPO checks, generates and three-way-matches EN 16931 e-invoices with deterministic rules — and gives agents spend limits a finance team can trust. Call the keyless public API, plug in the MCP server, or self-host the AGPLv3 core.'}
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-4">
                <a
                  className="rounded-lg bg-emerald-800 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-900"
                  href={de ? '/developers?lang=de' : '/developers'}
                >
                  {de ? 'API- & MCP-Doku lesen' : 'Read the API & MCP docs'}
                </a>
                <a
                  className="rounded-lg border border-emerald-800 bg-white px-5 py-2.5 text-sm font-semibold text-emerald-900 hover:bg-emerald-50"
                  href={de ? '/check?lang=de' : '/check'}
                >
                  {de ? 'Rechnung jetzt prüfen' : 'Check an invoice now'}
                </a>
                <a
                  className="text-sm font-semibold text-emerald-900 underline underline-offset-4"
                  href={de ? '/billing?lang=de' : '/billing'}
                >
                  {de ? 'Preise & kommerzielle Lizenz' : 'Pricing & commercial licence'}
                </a>
              </div>
              {!LEGAL_EFFECTIVE && (
                <p className="mt-4 text-xs text-neutral-600">
                  {de
                    ? 'Bezahlte Tarife öffnen nach der finalen AGB-Freigabe. Alles Kostenlose funktioniert schon jetzt, ohne Anmeldung.'
                    : 'Paid plans open after final terms release. Everything free works now, no sign-up.'}
                </p>
              )}
            </div>
            <EngineCodeTabs de={de} />
          </div>
        </div>

        {/* Three ways to use the engine */}
        <section data-name="engine-pillars" className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
          <h2 className="text-2xl font-semibold tracking-tight">
            {de ? 'Drei Wege, die Engine zu nutzen' : 'Three ways to use the engine'}
          </h2>
          <div className="mt-7 grid gap-8 sm:grid-cols-3">
            {(de
              ? [
                  [
                    'Prüfen',
                    'EN-16931-Rechenregeln, XRechnung 3.0.2 und ZUGFeRD-Hybrid-PDFs. Jede Prüfung kann einen Ed25519-signierten Prüfnachweis liefern, den jeder offline gegen unseren öffentlichen Schlüssel verifizieren kann.',
                  ],
                  [
                    'Erzeugen',
                    'XRechnung (CII) und ZUGFeRD-Hybrid-PDFs aus strukturierten Daten, inkl. Skonto (BR-DE-18). Gleiche Engine, gleiche Regeln — per API oder MCP.',
                  ],
                  [
                    'Ausgaben absichern',
                    'Bestellungen, Budgets, Wareneingänge und 3-Wege-Abgleich mit Sperre bei IBAN-Änderung. Agenten bekommen begrenzte Schlüssel und Ed25519-Spend-Leases statt offenem Zahlungszugriff.',
                  ],
                ]
              : [
                  [
                    'Validate',
                    'EN 16931 calculation rules, XRechnung 3.0.2 and ZUGFeRD hybrid PDFs. Each check can return an Ed25519-signed receipt anyone can verify offline against our public key.',
                  ],
                  [
                    'Generate',
                    'Create XRechnung (CII) and ZUGFeRD hybrid PDFs from structured data, including Skonto (BR-DE-18). Same engine, same rules, via API or MCP.',
                  ],
                  [
                    'Guard spend',
                    'Purchase orders, budgets, goods receipts and three-way matching with an IBAN-change hold. Agents get scoped keys and Ed25519 spend leases instead of open-ended payment access.',
                  ],
                ]
            ).map(([title, copy]) => (
              <div key={title} className="border-t-2 border-emerald-800 pt-4">
                <h3 className="text-lg font-semibold">{title}</h3>
                <p className="mt-2 leading-relaxed text-neutral-700">{copy}</p>
              </div>
            ))}
          </div>
          <div className="mt-8 flex flex-wrap items-center gap-6 text-sm">
            <a
              href={de ? '/benchmark?lang=de' : '/benchmark'}
              className="font-semibold text-emerald-800 underline underline-offset-4"
            >
              {de
                ? 'Reproduzierbarer 18-Fälle-Benchmark (inkl. Ed25519-JSON) →'
                : 'Reproducible 18-case benchmark (with Ed25519 JSON) →'}
            </a>
            <a
              href={de ? '/docs?lang=de' : '/docs'}
              className="font-medium text-neutral-700 underline underline-offset-4"
            >
              {de ? 'Prüfumfang und Exportformate ansehen' : 'See what the checker and exports cover'}
            </a>
          </div>
        </section>

        {/* Open by default */}
        <section className="border-y bg-neutral-50">
          <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
            <h2 className="text-xl font-semibold tracking-tight">
              {de ? 'Offen als Standard' : 'Open by default'}
            </h2>
            <ul className="mt-5 grid gap-4 text-sm text-neutral-800 sm:grid-cols-2">
              {(de
                ? [
                    'Kern, API & Web-App: GNU AGPLv3 — lesen, betreiben, selbst hosten.',
                    'SDK & MCP-Client: MIT — frei einbetten.',
                    'Kommerzielle Lizenz (Enterprise): OpenPO in Closed-Source-Produkte einbetten, ohne AGPL-Pflichten.',
                    'Nur Self-Service: öffentliche Doku, kein Vertriebsgespräch, kein Supportvertrag.',
                  ]
                : [
                    'Core, API & web app: GNU AGPLv3 — read it, run it, self-host it.',
                    'SDK & MCP client: MIT — embed freely.',
                    'Commercial licence (Enterprise): embed OpenPO in closed-source products, no AGPL obligations.',
                    'Self-service only: public docs, no sales call, no support contract.',
                  ]
              ).map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2.5 rounded-lg border border-neutral-200 bg-white px-4 py-3"
                >
                  <span className="font-mono font-bold text-emerald-700">✓</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* For finance teams */}
        <section className="mx-auto max-w-6xl px-5 py-12 sm:px-8">
          <div className="grid gap-10 lg:grid-cols-[1.05fr_1fr] lg:items-center">
            <div>
              <p className="font-mono text-xs font-semibold uppercase tracking-wide text-emerald-800">
                {de ? 'Für Finanzteams' : 'For finance teams'}
              </p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                {de ? 'Lieber einen fertigen Arbeitsbereich?' : 'Prefer a ready-made workspace?'}
              </h2>
              <p className="mt-4 text-base leading-relaxed text-neutral-700">
                {de
                  ? 'Dieselbe Engine als gehosteter Workspace: Rechnungen mit Bestellung und Wareneingang abgleichen, verdächtige IBAN-Änderungen anhalten, DATEV-Export (EXTF v700).'
                  : 'Run the same engine as a hosted workspace: compare invoices with purchase orders and receipts, hold suspicious IBAN changes, export to DATEV (EXTF v700).'}
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-4">
                <a
                  className="rounded-lg bg-neutral-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-neutral-800"
                  href="/dashboard?autostart=demo"
                >
                  {de ? 'Demo öffnen' : 'Open demo workspace'}
                </a>
                <a
                  className="rounded-lg border border-neutral-300 bg-white px-5 py-2.5 text-sm font-semibold text-neutral-900 hover:bg-neutral-50"
                  href="/dashboard"
                >
                  {de ? 'Kostenlosen Workspace anlegen' : 'Create free workspace'}
                </a>
              </div>
              <div className="mt-8 grid gap-5 sm:grid-cols-3">
                {(de
                  ? [
                      [
                        'Rechnung einlesen',
                        'Musterbelege oder eigene XML-/ZUGFeRD-PDFs prüfen — deterministisch nach EN 16931.',
                      ],
                      [
                        'Abweichung klären',
                        'Bestellpositionen, bestätigte Mengen und Lieferanten-IBAN abgleichen; gesperrte Belege prüfen.',
                      ],
                      [
                        'DATEV & SEPA-Test',
                        'DATEV EXTF v700 Buchungsstapel exportieren. SEPA-XML in der Demo testen — für reale Rechnungen im gehosteten Dienst pausiert.',
                      ],
                    ]
                  : [
                      [
                        'Read the invoice',
                        'Start with a sample or real XML/ZUGFeRD PDF using deterministic EN 16931 rules.',
                      ],
                      [
                        'Resolve differences',
                        'Compare order lines, quantities received and approved supplier bank details; review holds.',
                      ],
                      [
                        'Prepare the handoff',
                        'Export a DATEV EXTF v700 batch. Try SEPA XML in the demo — hosted payment files for real invoices are paused.',
                      ],
                    ]
                ).map(([title, copy]) => (
                  <div key={title} className="border-t border-neutral-200 pt-3">
                    <h3 className="text-sm font-semibold text-neutral-950">{title}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">{copy}</p>
                  </div>
                ))}
              </div>
            </div>
            <SampleInvoice de={de} />
          </div>
        </section>

        {/* Plan teaser */}
        <section className="border-t bg-neutral-50">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-5 py-8 sm:flex-row sm:items-center sm:px-8">
            <p className="max-w-4xl text-sm leading-relaxed text-neutral-800">
              {de
                ? `${community.name.de} ${community.monthlyEur} € · ${growth.name.de} ${growth.monthlyEur} €/Monat · ${scale.name.de} ${scale.monthlyEur} €/Monat · Enterprise (kommerzielle Lizenz) ${enterprise.monthlyEur.toLocaleString('de-DE')} €/Monat — Nettopreise zzgl. USt. Alle Engine-Funktionen in jedem Tarif; die Tarife unterscheiden sich nach Volumen, White-Label-Portal und Lizenz.`
                : `${community.name.en} €${community.monthlyEur} · ${growth.name.en} €${growth.monthlyEur}/mo · ${scale.name.en} €${scale.monthlyEur}/mo · Enterprise (commercial licence) €${enterprise.monthlyEur.toLocaleString('en-US')}/mo — all prices net, plus VAT. All engine features in every plan; plans differ by volume, white-label portal and licence.`}
            </p>
            <a
              href={de ? '/billing?lang=de' : '/billing'}
              className="shrink-0 rounded-lg border border-emerald-800 bg-white px-4 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-50"
            >
              {de ? 'Tarife vergleichen →' : 'Compare plans →'}
            </a>
          </div>
        </section>

        {/* Origin & self-check band */}
        <section className="border-t bg-emerald-950 text-white">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-5 py-10 sm:flex-row sm:items-center sm:px-8">
            <div className="flex items-center gap-5">
              <a href={de ? '/trust?lang=de' : '/trust'} className="shrink-0">
                <img
                  src={`/api/badge?style=seal&lang=${locale}`}
                  alt="Made with OpenPO — EN 16931 / XRechnung 3.0 & ZUGFeRD"
                  width={92}
                  height={92}
                />
              </a>
              <div className="space-y-1.5">
                <h2 className="text-lg font-semibold text-amber-200">
                  {de
                    ? '„Made with OpenPO“ — offen nachprüfbare E-Rechnungen'
                    : '“Made with OpenPO” — openly verifiable e-invoices'}
                </h2>
                <p className="max-w-2xl text-sm text-emerald-100/90">
                  {de
                    ? 'Kostenlose XRechnung-3.0.2- und ZUGFeRD-PDF-Erzeugung mit Herkunfts- und Eigenprüfzeichen samt SHA-256-Prüfsumme und Ed25519-Prüfnachweis. Alle Prüfkriterien und Grenzen sind öffentlich dokumentiert.'
                    : 'Free XRechnung 3.0.2 and ZUGFeRD Hybrid PDF generation with origin mark, self-check stamp, XML SHA-256 fingerprint, and Ed25519 receipt. Every check and boundary is publicly documented.'}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap gap-3">
              <a
                href={de ? '/trust?lang=de' : '/trust'}
                className="rounded-lg bg-amber-300 px-4 py-2 text-xs font-bold text-neutral-950 hover:bg-amber-200"
              >
                {de ? 'Prüfkriterien & Siegel →' : 'Criteria & stamp →'}
              </a>
              <a
                href={de ? '/verify?lang=de' : '/verify'}
                className="rounded-lg border border-white/30 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10"
              >
                {de ? 'Beleg verifizieren' : 'Verify invoice'}
              </a>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter locale={locale} />
    </div>
  );
}
