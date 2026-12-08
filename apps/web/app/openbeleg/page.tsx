import type { Metadata } from 'next';
import { PLAN_MATRIX_TIERS } from '@openpo/einvoice';
import { SiteNav } from '../_components/SiteNav';
import { SiteFooter } from '../_components/SiteFooter';
import { buildBrandJsonLd, serializeJsonLd } from '../_lib/brand';

export const metadata: Metadata = {
  title: 'OpenBeleg · Offene technische Prüfstelle für E-Rechnungen (EN 16931)',
  description:
    'E-Rechnungen kostenlos prüfen und erzeugen, mit Ed25519-Prüfnachweis. Bezahlte Tarife nur für Workspace-Volumen, White-Label-Portal und kommerzielle Lizenz.',
};

export default function OpenBelegHomePage() {
  const jsonLd = serializeJsonLd(buildBrandJsonLd('openbeleg', 'de'));
  return (
    <div lang="de" className="min-h-screen bg-neutral-50 text-neutral-900">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      <SiteNav locale="de" brand="openbeleg" />

      <main className="mx-auto max-w-5xl space-y-12 px-5 py-10 sm:px-8">
        {/* Hero */}
        <section className="rounded-2xl border border-amber-300/80 bg-gradient-to-br from-emerald-950 via-emerald-900 to-neutral-950 p-8 text-white shadow-sm sm:p-10">
          <div className="flex flex-col items-start justify-between gap-8 md:flex-row md:items-center">
            <div className="max-w-2xl space-y-4">
              <span className="inline-block rounded-full border border-amber-300/60 bg-amber-400/15 px-3 py-1 font-mono text-xs font-semibold text-amber-200">
                OPENBELEG.DE · OFFENE TECHNISCHE PRÜFSTELLE (EN 16931)
              </span>
              <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
                E-Rechnungen kostenlos prüfen &amp; kryptografisch nachweisen.
              </h1>
              <p className="text-sm leading-relaxed text-emerald-100/90">
                OpenBeleg prüft XRechnung 3.0.2 und ZUGFeRD-Hybrid-PDFs deterministisch auf EN-16931-Rechenregeln,
                Pflichtfelder und IBAN-Abweichungen — ohne Login und ohne Dateispeicherung. Zu jeder Prüfung
                erhalten Sie einen <strong>Ed25519-signierten Prüfnachweis</strong>, den Empfänger und Steuerberater
                unter <code>openbeleg.de/verify</code> (oder offline über unseren öffentlichen Schlüssel) sofort
                verifizieren können.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <a
                  href="/verify?lang=de"
                  className="rounded-lg bg-amber-300 px-5 py-2.5 text-xs font-bold text-neutral-950 hover:bg-amber-200"
                >
                  Beleg prüfen &amp; Nachweis →
                </a>
                <a
                  href="/generate?lang=de"
                  className="rounded-lg border border-white/35 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/20"
                >
                  ZUGFeRD-/XRechnung erstellen
                </a>
                <a
                  href="/check?lang=de"
                  className="text-xs font-medium text-emerald-100 underline underline-offset-4 hover:text-white"
                >
                  Stapelprüfung (bis 15 Dateien)
                </a>
              </div>
            </div>

            <div className="shrink-0 self-center text-center">
              <img
                src="/api/badge?style=seal&lang=de&brand=openbeleg"
                alt="Made with OpenBeleg — EN 16931, XRechnung 3.0 & ZUGFeRD"
                width={176}
                height={176}
                className="mx-auto drop-shadow-[0_12px_28px_rgba(212,167,56,0.35)]"
              />
              <div className="mt-2 font-mono text-[11px] text-amber-200/90">
                openbeleg.de/verify
              </div>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section className="grid gap-4 md:grid-cols-3">
          <div className="rounded-xl border bg-white p-5 shadow-sm">
            <div className="font-mono text-xs font-bold text-emerald-800">1 · PRÜFEN ODER ERSTELLEN</div>
            <h2 className="mt-1 text-base font-bold text-neutral-950">Sofort im Browser — 0 €</h2>
            <p className="mt-2 text-xs leading-relaxed text-neutral-600">
              Laden Sie XRechnung-XML oder ZUGFeRD-PDF hoch oder erzeugen Sie mehrzeilige E-Rechnungen inkl.
              Skonto (BR-DE-18) direkt im Browser. Keine Registrierung, keine Datenspeicherung.
            </p>
          </div>
          <div className="rounded-xl border bg-white p-5 shadow-sm">
            <div className="font-mono text-xs font-bold text-emerald-800">2 · KRYPTOGRAFISCH SIGNIERT</div>
            <h2 className="mt-1 text-base font-bold text-neutral-950">Ed25519-Prüfnachweis &amp; PDF-Prüfbericht</h2>
            <p className="mt-2 text-xs leading-relaxed text-neutral-600">
              Jede Prüfung erzeugt ein manipulationserkennbares <code>openbeleg.receipt.v1</code>-JSON sowie einen
              druckbaren PDF-Prüfbericht mit QR-Code und eingebettetem JSON — verifizierbar gegen{' '}
              <a href="/.well-known/openbeleg-jwks.json" className="font-mono underline text-emerald-800">
                /.well-known/openbeleg-jwks.json
              </a>
              .
            </p>
          </div>
          <div className="rounded-xl border bg-white p-5 shadow-sm">
            <div className="font-mono text-xs font-bold text-emerald-800">3 · IN EIGENE SOFTWARE EINBAUEN</div>
            <h2 className="mt-1 text-base font-bold text-neutral-950">API, MCP, SDK &amp; OpenPO-Engine</h2>
            <p className="mt-2 text-xs leading-relaxed text-neutral-600">
              Öffentlicher MCP-Endpunkt ohne Schlüssel, lokale Zero-DB-CLI, MIT-SDK und gehostete Workspaces mit
              3-Wege-Abgleich und DATEV EXTF v700 laufen auf der{' '}
              <a href="https://openpo.dev/developers" className="font-semibold underline text-emerald-800">
                OpenPO-Engine →
              </a>
            </p>
          </div>
        </section>

        {/* Single-source pricing matrix preview */}
        <section className="space-y-4 rounded-2xl border bg-white p-6 shadow-sm sm:p-8">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-neutral-950">
                Prüfen und Erstellen kostenlos — Tarife nur für Volumen, White-Label und Lizenz
              </h2>
              <p className="mt-1 text-xs text-neutral-600">
                Alle Engine-Funktionen in jedem Tarif (Self-Service mit öffentlicher Doku, kein Support, kein SLA).
              </p>
            </div>
            <a href="/billing?lang=de" className="text-xs font-semibold text-emerald-800 underline">
              Vollständige Tarifmatrix &amp; Kundenportal →
            </a>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PLAN_MATRIX_TIERS.map((tier) => {
              const isCommunity = tier.id === 'free';
              const isScale = tier.id === 'scale';
              return (
                <div
                  key={tier.id}
                  className={`rounded-xl p-4 ${
                    isCommunity
                      ? 'border border-emerald-200 bg-emerald-50/50'
                      : isScale
                        ? 'border-2 border-amber-400 bg-amber-50/30'
                        : 'border border-neutral-200 bg-white'
                  }`}
                >
                  <div
                    className={`font-mono text-[11px] font-bold uppercase ${
                      isCommunity
                        ? 'text-emerald-800'
                        : isScale
                          ? 'text-amber-900'
                          : 'text-neutral-600'
                    }`}
                  >
                    {tier.name.de}
                  </div>
                  <div className="mt-1 text-2xl font-bold text-neutral-950">
                    {tier.monthlyEur === 0
                      ? '0 €'
                      : `${tier.monthlyEur.toLocaleString('de-DE')} € / Mon.`}
                  </div>
                  <p className="mt-1 text-[11px] text-neutral-600">{tier.tagline.de}</p>
                  <ul className="mt-3 space-y-1.5 text-xs text-neutral-700">
                    {tier.highlights.map((h) => (
                      <li key={h.de}>✓ {h.de}</li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-neutral-500">
            ¹ Unbegrenzt = keine feste Obergrenze; faire Nutzung nach AGB § 6. Nur für Unternehmer (§ 14 BGB). Alle
            Preise netto zzgl. gesetzlicher USt.
          </p>
        </section>

        {/* Practical German Guides, Error Reference & Reproducible Benchmark (balanced 8-card 2x4 grid) */}
        <section className="space-y-4">
          <h2 className="text-lg font-bold text-neutral-950">
            Praxis-Leitfäden, Fehlercodes &amp; Benchmark
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <a
              href="/zugferd-pruefen"
              className="rounded-xl border bg-white p-5 shadow-sm transition hover:border-emerald-700"
            >
              <div className="font-mono text-[11px] font-bold text-emerald-800">ZUGFERD / FACTUR-X</div>
              <h3 className="mt-1 text-sm font-bold text-neutral-950">ZUGFeRD PDF kostenlos prüfen</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">
                Hybrid-PDF/A-3, verlorenes <code>factur-x.xml</code> nach PDF-Druck, BT-115-Anzahlung &amp; IBAN-Abgleich.
              </p>
            </a>
            <a
              href="/xrechnung-pruefen"
              className="rounded-xl border bg-white p-5 shadow-sm transition hover:border-emerald-700"
            >
              <div className="font-mono text-[11px] font-bold text-emerald-800">XRECHNUNG 3.0.2</div>
              <h3 className="mt-1 text-sm font-bold text-neutral-950">XRechnung (UBL &amp; CII) prüfen</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">
                Leitweg-ID (<code>BT-10</code>), <code>BR-DE-2</code>, Skonto (<code>BR-DE-18</code>) und ehrliche KoSIT-B2G-Abgrenzung.
              </p>
            </a>
            <a
              href="/kleinunternehmer-erechnung"
              className="rounded-xl border bg-white p-5 shadow-sm transition hover:border-emerald-700"
            >
              <div className="font-mono text-[11px] font-bold text-emerald-800">§ 19 USTG · KLEINUNTERNEHMER</div>
              <h3 className="mt-1 text-sm font-bold text-neutral-950">Kleinunternehmer-E-Rechnung</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">
                Empfangspflicht 2025 vs. § 34a UStDV, Kategorie <code>E</code>, <code>BT-120</code> &amp; Steuernummer (<code>BT-32</code>).
              </p>
            </a>
            <a
              href="/reverse-charge-erechnung"
              className="rounded-xl border bg-white p-5 shadow-sm transition hover:border-emerald-700"
            >
              <div className="font-mono text-[11px] font-bold text-emerald-800">§ 13B USTG · REVERSE CHARGE</div>
              <h3 className="mt-1 text-sm font-bold text-neutral-950">Reverse-Charge-E-Rechnung (EU-B2B)</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">
                Kategorie <code>AE</code>, <code>VATEX-EU-AE</code>, Pflicht-USt-IdNr. (<code>BT-31</code> &amp; <code>BT-48</code>) und <code>BR-AE-02/10</code>-Prüfung.
              </p>
            </a>
            <a
              href="/innergemeinschaftliche-lieferung-erechnung"
              className="rounded-xl border bg-white p-5 shadow-sm transition hover:border-emerald-700"
            >
              <div className="font-mono text-[11px] font-bold text-emerald-800">§ 4 NR. 1B USTG · EU-WAREN</div>
              <h3 className="mt-1 text-sm font-bold text-neutral-950">Innergemeinschaftliche Lieferung (Kat. K)</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">
                Kategorie <code>K</code>, <code>VATEX-EU-IC</code>, <code>BR-IC-02/05/10</code>-Schutz &amp; vorbefüllte DE→NL-Vorlage.
              </p>
            </a>
            <a
              href="/en16931-fehlercodes"
              className="rounded-xl border bg-white p-5 shadow-sm transition hover:border-emerald-700"
            >
              <div className="font-mono text-[11px] font-bold text-emerald-800">FEHLERCODE-REFERENZ</div>
              <h3 className="mt-1 text-sm font-bold text-neutral-950">EN 16931 Fehlercodes lösen</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">
                Konkrete Behebung für <code>BR-CO-10/13/15/16</code>, <code>BT-115</code>, <code>BR-E-10</code>, <code>BR-AE-02</code> &amp; <code>BT-25</code>.
              </p>
            </a>
            <a
              href="/kriterien"
              className="rounded-xl border bg-white p-5 shadow-sm transition hover:border-emerald-700"
            >
              <div className="font-mono text-[11px] font-bold text-emerald-800">OFFENE PRÜFKRITERIEN</div>
              <h3 className="mt-1 text-sm font-bold text-neutral-950">Prüfregeln, Normenradar &amp; Siegel</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">
                Alle EN-16931-Regeln, §-5a-UWG-Abgrenzung, öffentlicher Ed25519-JWKS-Schlüssel &amp; einbettbare Siegel.
              </p>
            </a>
            <a
              href="/benchmark?lang=de"
              className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-5 shadow-sm transition hover:border-emerald-700"
            >
              <div className="font-mono text-[11px] font-bold text-emerald-800">BENCHMARK · 18 FÄLLE</div>
              <h3 className="mt-1 text-sm font-bold text-neutral-950">Reproduzierbarer EN-16931-Korpus</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">
                8 saubere Belege &amp; 10 Fallen (BT-115, IBAN-Swap, Sub-Cent, XXE) — lokal mit <code>pnpm benchmark</code> reproduzierbar.
              </p>
            </a>
          </div>
        </section>

        {/* Honest UWG / Legal Transparency */}
        <section className="rounded-xl border border-emerald-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-bold text-neutral-950">
            Offene Abgrenzung &amp; kryptografische Transparenz (§ 5a UWG)
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-neutral-700">
            OpenBeleg ist eine <strong>offene technische Prüfstelle</strong> auf Basis quelloffener,
            deterministischer EN-16931-/XRechnung-Prüfregeln. Ein OpenBeleg-Prüfnachweis dokumentiert exakt die
            technisch bestandenen Rechen-, Struktur- und IBAN-Prüfungen zum Prüfzeitpunkt — er ist ausdrücklich{' '}
            <strong>kein amtliches Gütesiegel, keine DAkkS-Akkreditierung und kein qualifiziertes eIDAS-Siegel</strong>.
            Alle Kriterien liegen offen unter{' '}
            <a href="/kriterien" className="font-semibold text-emerald-800 underline">
              openbeleg.de/kriterien
            </a>
            , der öffentliche Ed25519-Verifikationsschlüssel unter{' '}
            <a href="/.well-known/openbeleg-jwks.json" className="font-mono text-emerald-800 underline">
              /.well-known/openbeleg-jwks.json
            </a>
            .
          </p>
        </section>
      </main>

      <SiteFooter locale="de" brand="openbeleg" />
    </div>
  );
}
