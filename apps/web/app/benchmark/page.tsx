import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { OPENPO_BENCHMARK_ARTIFACT } from '@openpo/einvoice';
import { SiteNav } from '../_components/SiteNav';
import { SiteFooter } from '../_components/SiteFooter';
import { detectBrandFromHost, getHeaderHost } from '../_lib/brand';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const brand = detectBrandFromHost(getHeaderHost(await headers()));
  const isBeleg = brand === 'openbeleg';
  return {
    title: isBeleg
      ? 'EN-16931-Regel- & Zahlungsbetrugs-Benchmark (reproduzierbar) | OpenBeleg'
      : 'Reproducible EN 16931 Compliance & Payment-Fraud Trap Benchmark | OpenPO',
    description: isBeleg
      ? 'Reproduzierbarer Open-Source-Benchmark ohne Kundendaten: 8 saubere EN-16931-Regime, 10 deterministische Regel- & Zahlungsbetrugs-Fallen (inkl. IBAN-Tausch), lokale Latenz in ms und Ed25519-Signatur.'
      : 'Reproducible zero-customer-data EN 16931 benchmark: 8 clean invoice regimes, 10 deterministic compliance & payment-fraud traps (incl. IBAN swap), local latency in ms, and Ed25519-signed JSON.',
  };
}

export default async function BenchmarkPage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const host = getHeaderHost(await headers());
  const brand = detectBrandFromHost(host);
  const sp = await searchParams;
  const isBeleg = brand === 'openbeleg';
  const locale: 'de' | 'en' =
    sp.lang === 'de' ? 'de' : sp.lang === 'en' ? 'en' : isBeleg ? 'de' : 'en';
  const de = locale === 'de';
  const bm = OPENPO_BENCHMARK_ARTIFACT;
  const cleanCases = bm.cases.filter((c) => c.corpus === 'clean');
  const trapCases = bm.cases.filter((c) => c.corpus === 'trap');

  return (
    <div lang={locale} className="min-h-screen bg-neutral-50 text-neutral-900">
      <SiteNav locale={locale} brand={brand} />

      <main className="mx-auto max-w-5xl space-y-10 px-5 py-10 sm:px-8">
        <header className="space-y-4 border-b pb-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="inline-block rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 font-mono text-xs font-semibold text-emerald-900">
              {bm.schema} · ENGINE v{bm.engineVersion} · {bm.generatedAt}
            </span>
            <div className="flex items-center gap-2 text-xs">
              <a
                href={de ? '/benchmark?lang=en' : '/benchmark?lang=de'}
                className="rounded border bg-white px-2.5 py-1 font-medium text-neutral-700 hover:bg-neutral-50"
              >
                {de ? 'English' : 'Deutsch'}
              </a>
              <a
                href="/api/benchmark"
                className="rounded bg-neutral-900 px-3 py-1 font-mono font-semibold text-white hover:bg-neutral-700"
              >
                JSON + Ed25519 ↓
              </a>
            </div>
          </div>

          <h1 className="text-3xl font-bold tracking-tight text-neutral-950">
            {de
              ? 'Reproduzierbarer EN-16931-Regel- & Zahlungsbetrugs-Benchmark'
              : 'Reproducible EN 16931 Compliance & Payment-Fraud Trap Benchmark'}
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-neutral-700">
            {de
              ? 'Diese Seite rendert das eingecheckte, deterministische Benchmark-Artefakt der OpenPO-/OpenBeleg-Engine ohne Kundendaten und ohne Wettbewerbsvergleich. Jeder kann die Zahlen lokal mit einem Befehl nachprüfen und die Ed25519-Signatur gegen unseren öffentlichen JWKS-Schlüssel verifizieren.'
              : 'This page renders the committed deterministic benchmark artifact of the OpenPO/OpenBeleg engine with zero customer data and zero competitor comparisons. Anyone can reproduce these exact numbers locally in one command and verify the Ed25519 signature against our public JWKS.'}
          </p>
        </header>

        {/* KPI Cards */}
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border bg-white p-5 shadow-sm">
            <div className="font-mono text-[11px] uppercase text-neutral-500">
              {de ? 'Fallen-Erkennung (Recall)' : 'Trap Detection Recall'}
            </div>
            <div className="mt-1 text-2xl font-bold text-emerald-800">
              {bm.summary.trapsDetected} / {bm.summary.trapCases} ({bm.summary.trapRecallPct} %)
            </div>
            <div className="mt-1 text-xs text-neutral-600">
              {de ? 'IBAN-Tausch, BT-115, BR-CO-10/14/15, BG-23, Sub-Cent, XXE' : 'IBAN swap, BT-115, BR-CO-10/14/15, BG-23, sub-cent, XXE'}
            </div>
          </div>

          <div className="rounded-xl border bg-white p-5 shadow-sm">
            <div className="font-mono text-[11px] uppercase text-neutral-500">
              {de ? 'Fehlalarme (Sauberer Korpus)' : 'False Positives (Clean Corpus)'}
            </div>
            <div className="mt-1 text-2xl font-bold text-emerald-800">
              {bm.summary.falsePositives} / {bm.summary.cleanCases} ({bm.summary.falsePositiveRatePct} %)
            </div>
            <div className="mt-1 text-xs text-neutral-600">
              {de ? 'XRechnung UBL/CII, ZUGFeRD PDF, § 19/§ 13b/Kat. K, Skonto' : 'XRechnung UBL/CII, ZUGFeRD PDF, § 19/§ 13b/Cat K, Skonto'}
            </div>
          </div>

          <div className="rounded-xl border bg-white p-5 shadow-sm">
            <div className="font-mono text-[11px] uppercase text-neutral-500">
              {de ? 'Lokale Latenz (p50 Median · p95 über alle Fälle)' : 'Local Latency (p50 median · p95 across cases)'}
            </div>
            <div className="mt-1 text-2xl font-bold text-neutral-950">
              {bm.summary.medianCaseP50Ms} ms / {bm.summary.medianCaseP95Ms} ms
            </div>
            <div className="mt-1 font-mono text-[11px] text-neutral-600">
              {bm.environment.cpuModel} · {bm.environment.nodeVersion}
            </div>
          </div>

          <div className="rounded-xl border bg-white p-5 shadow-sm">
            <div className="font-mono text-[11px] uppercase text-neutral-500">
              {de ? 'Korpus-Integrität (SHA-256)' : 'Corpus Integrity (SHA-256)'}
            </div>
            <div className="mt-1 break-all font-mono text-xs font-bold text-neutral-900">
              {bm.corpusSha256.slice(0, 24)}…
            </div>
            <div className="mt-1 text-xs text-neutral-600">
              {bm.environment.iterationsPerCase} {de ? 'Durchläufe je Fall (lokal)' : 'warmed runs per case'}
            </div>
          </div>
        </section>

        {/* Adversarial Trap Corpus B */}
        <section className="space-y-3 rounded-xl border bg-white p-6 shadow-sm">
          <h2 className="text-lg font-bold text-neutral-950">
            {de
              ? `Korpus B · Deterministische Finanz- & Compliance-Fallen (${bm.summary.trapsDetected}/${bm.summary.trapCases})`
              : `Corpus B · Deterministic Financial & Compliance Traps (${bm.summary.trapsDetected}/${bm.summary.trapCases})`}
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-neutral-50 uppercase text-neutral-500">
                <tr>
                  <th className="px-3 py-2">{de ? 'Fallenklasse' : 'Trap Class'}</th>
                  <th className="px-3 py-2">{de ? 'Szenario' : 'Scenario'}</th>
                  <th className="px-3 py-2">{de ? 'Ergebnis' : 'Outcome'}</th>
                  <th className="px-3 py-2">{de ? 'Erkannte Regelcodes' : 'Detected Rule Codes'}</th>
                  <th className="px-3 py-2 text-right">p50 / p95</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {trapCases.map((c) => (
                  <tr key={c.id}>
                    <td className="px-3 py-2.5 font-semibold text-neutral-900">{c.category}</td>
                    <td className="px-3 py-2.5 text-neutral-700">{de ? c.labelDe : c.labelEn}</td>
                    <td className="px-3 py-2.5">
                      <span className="inline-block rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-900">
                        {c.actualOutcome}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-neutral-600">
                      {c.detectedCodes.join(', ') || '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-[11px] text-neutral-600">
                      {c.p50Ms} / {c.p95Ms} ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Clean Corpus A */}
        <section className="space-y-3 rounded-xl border bg-white p-6 shadow-sm">
          <h2 className="text-lg font-bold text-neutral-950">
            {de
              ? `Korpus A · Gültige deutsche & EU-E-Rechnungsregime (${bm.summary.cleanPassed}/${bm.summary.cleanCases} PASS)`
              : `Corpus A · Valid German & EU E-Invoice Regimes (${bm.summary.cleanPassed}/${bm.summary.cleanCases} PASS)`}
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-neutral-50 uppercase text-neutral-500">
                <tr>
                  <th className="px-3 py-2">{de ? 'Regime' : 'Regime'}</th>
                  <th className="px-3 py-2">{de ? 'Testfall' : 'Test Case'}</th>
                  <th className="px-3 py-2">{de ? 'Ergebnis' : 'Outcome'}</th>
                  <th className="px-3 py-2 text-right">p50 / p95</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {cleanCases.map((c) => (
                  <tr key={c.id}>
                    <td className="px-3 py-2.5 font-semibold text-neutral-900">{c.category}</td>
                    <td className="px-3 py-2.5 text-neutral-700">{de ? c.labelDe : c.labelEn}</td>
                    <td className="px-3 py-2.5">
                      <span className="inline-block rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-900">
                        {c.actualOutcome}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-[11px] text-neutral-600">
                      {c.p50Ms} / {c.p95Ms} ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Reproduction & Hardware Disclosure */}
        <section className="space-y-3 rounded-xl border border-neutral-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-bold text-neutral-950">
            {de ? 'Lokal reproduzieren & kryptografisch prüfen' : 'Reproduce locally & verify cryptographically'}
          </h2>
          <pre className="overflow-x-auto rounded-lg bg-neutral-950 p-4 font-mono text-xs text-emerald-100">
            <code>{`git clone https://github.com/subtract0/openpo.git
cd openpo && pnpm install --frozen-lockfile
pnpm --filter @openpo/einvoice build
pnpm benchmark --check

# Fetch signed benchmark artifact + Ed25519 JWKS
curl -sS https://${isBeleg ? 'openbeleg.de' : 'openpo.dev'}/api/benchmark | jq '{summary, corpusSha256, signature}'
curl -sS https://${isBeleg ? 'openbeleg.de' : 'openpo.dev'}/.well-known/openbeleg-jwks.json`}</code>
          </pre>
          <p className="font-mono text-[11px] text-neutral-600">
            Hardware: {bm.environment.cpuModel} · {bm.environment.platform} · {bm.environment.nodeVersion} ·
            resultSha256: {bm.resultSha256}
          </p>
          <p className="text-xs text-neutral-600">
            {de
              ? 'Hinweis: Latenzwerte variieren je nach Hardware. Deterministische Recall-, Fehlalarm- und Korpus-Hash-Werte sind in CI als Regressions-Gate hinterlegt. Automatisierte technische Prüfung — kein amtliches KoSIT-/DAkkS-Drittzertifikat (§ 5a UWG).'
              : 'Note: Latency varies by host hardware. Deterministic recall, false-positive count, and corpus SHA-256 are enforced as a CI regression gate. Automated technical check — not an accredited KoSIT/DAkkS third-party certification (§ 5a UWG).'}
          </p>
        </section>
      </main>

      <SiteFooter locale={locale} brand={brand} />
    </div>
  );
}
