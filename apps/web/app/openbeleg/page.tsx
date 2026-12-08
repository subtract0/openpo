import type { Metadata } from 'next';
import { SiteNav } from '../_components/SiteNav';
import { SiteFooter } from '../_components/SiteFooter';
import { buildBrandJsonLd, serializeJsonLd } from '../_lib/brand';

export const metadata: Metadata = {
  title: 'OpenBeleg · Offene technische Prüfstelle für E-Rechnungen (EN 16931)',
  description:
    'XRechnung 3.0.2 & ZUGFeRD 2.4/2.5 kostenlos prüfen, erstellen und mit kryptografischem Ed25519-Prüfnachweis sowie Goldsiegel versehen. Für 99 % dauerhaft gratis — nur hohes API-Volumen & Enterprise zahlen.',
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
                E-Rechnungen kostenlos prüfen &amp; kryptografisch nachweisen — nur die Großen zahlen.
              </h1>
              <p className="text-sm leading-relaxed text-emerald-100/90">
                OpenBeleg prüft XRechnung 3.0.2 und ZUGFeRD-Hybrid-PDFs deterministisch auf EN-16931-Rechenregeln,
                Pflichtfelder und IBAN-Abweichungen — ohne Login und ohne Dateispeicherung. Zu jeder Prüfung
                erhalten Sie einen <strong>Ed25519-signierten Prüfnachweis</strong>, den Empfänger und Steuerberater
                unter <code>openbeleg.de/verify</code> (oder offline über unseren öffentlichen Schlüssel) sofort
                verifizieren können.
              </p>
              <div className="flex flex-wrap gap-3 pt-1">
                <a
                  href="/verify?lang=de"
                  className="rounded-lg bg-amber-300 px-5 py-2.5 text-xs font-bold text-neutral-950 hover:bg-amber-200"
                >
                  Beleg prüfen &amp; Ed25519-Nachweis erhalten →
                </a>
                <a
                  href="/generate?lang=de"
                  className="rounded-lg border border-white/35 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/20"
                >
                  Kostenlose ZUGFeRD-PDF mit Goldsiegel erstellen
                </a>
                <a
                  href="/check?lang=de"
                  className="rounded-lg border border-white/25 px-4 py-2.5 text-xs font-medium text-emerald-100 hover:bg-white/10"
                >
                  Stapelprüfung (bis 15 Belege)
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

        {/* How it works: Let's Encrypt model */}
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
              Jede Prüfung erzeugt ein fälschungssicheres <code>openbeleg.receipt.v1</code>-JSON sowie einen
              druckbaren PDF-Prüfbericht mit QR-Code und eingebettetem JSON — verifizierbar gegen{' '}
              <a href="/.well-known/openbeleg-jwks.json" className="font-mono underline text-emerald-800">
                /.well-known/openbeleg-jwks.json
              </a>
              .
            </p>
          </div>
          <div className="rounded-xl border bg-white p-5 shadow-sm">
            <div className="font-mono text-xs font-bold text-emerald-800">3 · SKALIEREN WENN NÖTIG</div>
            <h2 className="mt-1 text-base font-bold text-neutral-950">API, White-Label &amp; AP-Schutz</h2>
            <p className="mt-2 text-xs leading-relaxed text-neutral-600">
              Hohe Volumina, eigenes White-Label-Siegel, 4-Augen-IBAN-Schutz, 3-Wege-PO-Abgleich und DATEV EXTF v700
              laufen nahtlos über den darunterliegenden{' '}
              <a href="https://openpo.dev" className="font-semibold underline text-emerald-800">
                OpenPO-Motor
              </a>
              .
            </p>
          </div>
        </section>

        {/* Free for 99% vs Enterprise tiers */}
        <section className="space-y-4 rounded-2xl border bg-white p-6 shadow-sm sm:p-8">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-neutral-950">
                Großzügig gratis für Kleinbetriebe — bezahlt erst bei Volumen &amp; Automatisierung
              </h2>
              <p className="mt-1 text-xs text-neutral-600">
                Vollautomatisches Self-Serve ohne Vertriebsgespräch und ohne persönlichen Support-Overhead.
              </p>
            </div>
            <a href="/billing" className="text-xs font-semibold text-emerald-800 underline">
              Alle Tarife &amp; Kundenportal →
            </a>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
              <div className="font-mono text-[11px] font-bold text-emerald-800">COMMUNITY · FÜR 99 %</div>
              <div className="mt-1 text-2xl font-bold text-neutral-950">0 €</div>
              <ul className="mt-3 space-y-1.5 text-xs text-neutral-700">
                <li>✓ Unbegrenzte Browser-Prüfung &amp; Erstellung</li>
                <li>✓ Signierter Ed25519-Prüfnachweis &amp; PDF-Bericht</li>
                <li>✓ Rundes „Made with OpenBeleg“-Goldsiegel</li>
                <li>✓ Offener Quellcode (AGPLv3)</li>
              </ul>
            </div>

            <div className="rounded-xl border p-4">
              <div className="font-mono text-[11px] font-bold text-neutral-600">GROWTH · KMU &amp; KANZLEIEN</div>
              <div className="mt-1 text-2xl font-bold text-neutral-950">139 € / Mon.</div>
              <ul className="mt-3 space-y-1.5 text-xs text-neutral-700">
                <li>✓ API-Zugang &amp; Webhooks</li>
                <li>✓ White-Label (ohne OpenBeleg-Stempel)</li>
                <li>✓ DATEV EXTF v700 (SKR03/SKR04)</li>
                <li>✓ Self-Serve über Stripe-Kundenportal</li>
              </ul>
            </div>

            <div className="rounded-xl border-2 border-amber-400 bg-amber-50/30 p-4">
              <div className="font-mono text-[11px] font-bold text-amber-900">SCALE · ERPs &amp; PLATTFORMEN</div>
              <div className="mt-1 text-2xl font-bold text-neutral-950">369 € / Mon.</div>
              <ul className="mt-3 space-y-1.5 text-xs text-neutral-700">
                <li>✓ Hohe API-Kontingente für Massenprüfung</li>
                <li>✓ 4-Augen-IBAN-Schutz &amp; 3-Wege-PO-Abgleich</li>
                <li>✓ Lieferanten-Portal &amp; Audit-Journal</li>
                <li>✓ AI-Agenten-Anbindung per MCP &amp; SDK</li>
              </ul>
            </div>

            <div className="rounded-xl border p-4">
              <div className="font-mono text-[11px] font-bold text-neutral-600">ENTERPRISE · KONZERNE</div>
              <div className="mt-1 text-2xl font-bold text-neutral-950">2.490 € / Mon.</div>
              <ul className="mt-3 space-y-1.5 text-xs text-neutral-700">
                <li>✓ Unbegrenzte Prüf- &amp; Belegvolumina</li>
                <li>✓ Dedizierte Keys &amp; Einkaufs-Richtlinien</li>
                <li>✓ SIEM-Export &amp; WORM-Archiv-Anbindung</li>
                <li>✓ Optionales Drittanbieter-eIDAS-Add-on</li>
              </ul>
            </div>
          </div>
        </section>

        {/* Practical German SEO Guides & Error Reference */}
        <section className="space-y-4">
          <h2 className="text-lg font-bold text-neutral-950">
            Praxis-Leitfäden &amp; EN-16931-Fehlercodes
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
              <h3 className="mt-1 text-sm font-bold text-neutral-950">Prüfregeln, Normenradar &amp; Goldsiegel</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">
                Alle EN-16931-Regeln, §-5a-UWG-Abgrenzung, öffentlicher Ed25519-JWKS-Schlüssel &amp; einbettbare Siegel.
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
