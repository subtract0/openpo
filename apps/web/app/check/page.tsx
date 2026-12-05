'use client';

import { useState, type FormEvent } from 'react';

interface InspectionCheck {
  code: string;
  title: string;
  status: 'pass' | 'warn' | 'fail' | 'skipped';
  detail: string;
}

interface InspectionReport {
  verdict: 'PASS' | 'PASS_WITH_WARNINGS' | 'HALT_FRAUD_RISK' | 'FAIL_COMPLIANCE';
  fraudRisk: boolean;
  sourceFormat: string;
  profileUrn: string | null;
  invoiceNumber: string;
  invoiceTypeCode: string;
  isCreditNote: boolean;
  precedingInvoiceNumber: string | null;
  issueDate: string;
  currency: string;
  buyerReference: string | null;
  poReferenceRaw: string | null;
  sellerVatId: string | null;
  sellerIbanSha256Prefix: string | null;
  rawXmlSha256: string;
  totals: {
    netMinor: string;
    netFormatted: string;
    vatMinor: string;
    vatFormatted: string;
    grossMinor: string;
    grossFormatted: string;
  };
  lineCount: number;
  lines: Array<{
    invoiceLineId: string;
    poLineRef: number | null;
    sku: string | null;
    description: string;
    uomCode: string | null;
    qtyFormatted: string;
    unitPriceFormatted: string;
    lineNetFormatted: string;
  }>;
  checks: InspectionCheck[];
  gobdSummary: {
    structuredFormatCompliant: boolean;
    retentionYearsRequired: number;
    wormFingerprintSha256: string;
  };
}

const SAMPLES = [
  {
    id: 'clean-xrechnung',
    label: '1. Clean XRechnung 3.0 (XML)',
    hint: 'Valid UBL 2.1 · IBAN matches · PO-2027-00042 · €2,000.00 net',
    expectedIban: 'DE89370400440532013000',
    expectedPoNumber: 'PO-2027-00042',
    expectedNetEur: '2000.00',
    fileTag: '.xml',
  },
  {
    id: 'zugferd-pdf',
    label: '2. ZUGFeRD 2.4 PDF/A-3 (Hybrid)',
    hint: 'Real PDF with embedded factur-x.xml · -0.5% tolerance pass',
    expectedIban: 'DE89370400440532013000',
    expectedPoNumber: 'PO-2027-00077',
    expectedNetEur: '2000.00',
    fileTag: '.pdf',
  },
  {
    id: 'fraud-iban-swap',
    label: '3. BEC IBAN-Swap Attack (Halted)',
    hint: 'Attacker swapped IBAN & inflated price by €600 -> instant halt',
    expectedIban: 'DE89370400440532013000',
    expectedPoNumber: 'PO-2027-00042',
    expectedNetEur: '2000.00',
    fileTag: '.xml',
  },
  {
    id: 'math-tampered-cii',
    label: '4. Tampered CII Math (Failed)',
    hint: 'Header gross €1,490 != €1,000 + €190 VAT -> BR-CO-15 catch',
    expectedIban: 'DE89370400440532013000',
    expectedPoNumber: 'PO-2027-00099',
    expectedNetEur: '1000.00',
    fileTag: '.xml',
  },
] as const;

export default function EinvoiceCheckerPage() {
  const [file, setFile] = useState<File | null>(null);
  const [expectedIban, setExpectedIban] = useState('DE89370400440532013000');
  const [expectedPoNumber, setExpectedPoNumber] = useState('PO-2027-00042');
  const [expectedNetEur, setExpectedNetEur] = useState('2000.00');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<InspectionReport | null>(null);
  const [activeLabel, setActiveLabel] = useState<string | null>(null);

  async function runSample(sample: (typeof SAMPLES)[number]) {
    setLoading(true);
    setError(null);
    setActiveLabel(sample.label);
    setExpectedIban(sample.expectedIban);
    setExpectedPoNumber(sample.expectedPoNumber);
    setExpectedNetEur(sample.expectedNetEur);
    try {
      const res = await fetch('/api/inspect-einvoice', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sampleId: sample.id,
          expectedIban: sample.expectedIban,
          expectedPoNumber: sample.expectedPoNumber,
          expectedNetEur: sample.expectedNetEur,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setReport(null);
        setError(`${data.error ?? 'INSPECTION_FAILED'}${data.code ? `: ${data.code}` : ''}`);
      } else {
        setReport(data as InspectionReport);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  }

  async function handleFileSubmit(e: FormEvent) {
    e.preventDefault();
    if (!file) {
      setError('Select an XRechnung (.xml) or ZUGFeRD / Factur-X (.pdf) file first, or click a live sample above.');
      return;
    }
    setLoading(true);
    setError(null);
    setActiveLabel(file.name);
    try {
      const form = new FormData();
      form.append('file', file);
      if (expectedIban.trim()) form.append('expectedIban', expectedIban.trim());
      if (expectedPoNumber.trim()) form.append('expectedPoNumber', expectedPoNumber.trim());
      if (expectedNetEur.trim()) form.append('expectedNetEur', expectedNetEur.trim());

      const res = await fetch('/api/inspect-einvoice', {
        method: 'POST',
        body: form,
      });
      const data = await res.json();
      if (!res.ok) {
        setReport(null);
        setError(`${data.error ?? 'INSPECTION_FAILED'}${data.code ? `: ${data.code}` : ''}`);
      } else {
        setReport(data as InspectionReport);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  }

  const verdictBannerStyle = (verdict: InspectionReport['verdict']) => {
    switch (verdict) {
      case 'PASS':
        return 'border-emerald-300 bg-emerald-50 text-emerald-950';
      case 'PASS_WITH_WARNINGS':
        return 'border-amber-300 bg-amber-50 text-amber-950';
      case 'HALT_FRAUD_RISK':
        return 'border-red-400 bg-red-50 text-red-950';
      case 'FAIL_COMPLIANCE':
        return 'border-rose-300 bg-rose-50 text-rose-950';
    }
  };

  const badgeStyle = (status: InspectionCheck['status']) => {
    switch (status) {
      case 'pass':
        return 'bg-emerald-100 text-emerald-800';
      case 'warn':
        return 'bg-amber-100 text-amber-800';
      case 'fail':
        return 'bg-red-100 text-red-800';
      case 'skipped':
        return 'bg-neutral-100 text-neutral-600';
    }
  };

  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900">
      <nav className="border-b bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <a href="/" className="font-mono text-sm font-bold tracking-tight text-neutral-900">
            openpo.dev
          </a>
          <div className="flex items-center gap-5 text-xs font-medium text-neutral-600">
            <a href="/" className="hover:text-neutral-950">
              Overview
            </a>
            <a href="/dashboard" className="hover:text-neutral-950">
              Control Plane
            </a>
            <a href="/billing" className="hover:text-neutral-950">
              Pricing
            </a>
            <a
              href="https://github.com/subtract0/openpo"
              target="_blank"
              rel="noreferrer"
              className="rounded-md bg-neutral-900 px-3 py-1.5 text-white hover:bg-neutral-700"
            >
              GitHub
            </a>
          </div>
        </div>
      </nav>

      <main className="mx-auto max-w-5xl space-y-8 px-6 py-10">
        <header className="space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 font-mono text-[11px] font-medium text-emerald-900">
            Zero-LLM BigInt Math · Zero Storage · Germany Jan 1, 2027 E-Rechnung Ready
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-neutral-950">
            Free EN 16931 XRechnung / ZUGFeRD &amp; IBAN-Fraud Inspector
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-neutral-600">
            Drop any structured German or EU B2B e-invoice (XRechnung UBL/CII XML or ZUGFeRD 2.4 /
            Factur-X PDF/A-3) to verify EN 16931 BR-CO-10/13/15 math, extract GoBD WORM SHA-256
            fingerprints, and detect BEC IBAN-swap fraud before SEPA payout. Uploaded files are
            inspected strictly in memory and never stored.
          </p>
        </header>

        {/* 1-Click Demo Scenarios */}
        <section className="rounded-xl border bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-800">
              Try Instant Live Scenarios (1 Click)
            </h2>
            <span className="font-mono text-xs text-neutral-500">
              Runs live @openpo/einvoice parser on server
            </span>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {SAMPLES.map((s) => (
              <div
                key={s.id}
                className="flex flex-col justify-between rounded-lg border border-neutral-200 bg-neutral-50 p-4 transition hover:border-neutral-900 hover:bg-white"
              >
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => runSample(s)}
                  className="text-left disabled:opacity-60"
                >
                  <div className="text-sm font-semibold text-neutral-900">{s.label}</div>
                  <div className="mt-1 text-xs text-neutral-600">{s.hint}</div>
                </button>
                <div className="mt-3 flex items-center justify-between border-t pt-2 text-[11px]">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => runSample(s)}
                    className="font-semibold text-emerald-700 hover:underline"
                  >
                    Run Live →
                  </button>
                  <a
                    href={`/api/inspect-einvoice?download=${s.id}`}
                    className="font-mono text-neutral-500 underline hover:text-neutral-900"
                  >
                    Download {s.fileTag}
                  </a>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Upload Own File + Expected PO/IBAN Comparison */}
        <form
          onSubmit={handleFileSubmit}
          className="space-y-5 rounded-xl border bg-white p-6 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-800">
              Inspect Your Own Invoice (.xml or .pdf, max 2 MB)
            </h2>
            <span className="font-mono text-[11px] text-neutral-500">
              XXE-hardened · 5 MB FlateDecode bomb abort · 500-line cap
            </span>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-neutral-700">
                XRechnung XML or ZUGFeRD / Factur-X PDF/A-3
              </span>
              <input
                type="file"
                accept=".xml,.pdf,application/xml,text/xml,application/pdf"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="block w-full rounded-md border border-neutral-300 bg-neutral-50 px-3 py-2 text-xs file:mr-3 file:rounded file:border-0 file:bg-neutral-900 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-neutral-700">
                Expected Verified Vendor IBAN (optional — tests BEC fraud halt)
              </span>
              <input
                type="text"
                value={expectedIban}
                onChange={(e) => setExpectedIban(e.target.value)}
                placeholder="DE89370400440532013000"
                className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-neutral-700">
                Expected PO Reference / BT-13 (optional)
              </span>
              <input
                type="text"
                value={expectedPoNumber}
                onChange={(e) => setExpectedPoNumber(e.target.value)}
                placeholder="PO-2027-00042"
                className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-neutral-700">
                Expected PO Net Total in EUR (optional, ±2% tolerance)
              </span>
              <input
                type="text"
                value={expectedNetEur}
                onChange={(e) => setExpectedNetEur(e.target.value)}
                placeholder="2000.00"
                className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <button
              type="submit"
              disabled={loading}
              className="rounded-md bg-neutral-900 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-neutral-700 disabled:opacity-60"
            >
              {loading ? 'Running Deterministic Inspection…' : 'Run EN 16931 & Fraud Check'}
            </button>
            <p className="text-xs text-neutral-500">
              In-memory only · Raw IBAN is SHA-256 hashed and never echoed or logged.
            </p>
          </div>
        </form>

        {error && (
          <div className="rounded-xl border border-red-300 bg-red-50 p-4 font-mono text-xs text-red-900">
            <strong>Inspection Rejected:</strong> {error}
          </div>
        )}

        {report && (
          <section className="space-y-6">
            <div className={`rounded-xl border p-6 ${verdictBannerStyle(report.verdict)}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-mono text-xs uppercase tracking-wider opacity-80">
                    {activeLabel ?? 'Uploaded Invoice'} · {report.sourceFormat}
                  </div>
                  <h2 className="mt-1 text-2xl font-bold tracking-tight">
                    Verdict: {report.verdict.replace(/_/g, ' ')}
                  </h2>
                </div>
                <div className="text-right font-mono">
                  <div className="text-xs opacity-75">Gross Payable</div>
                  <div className="text-2xl font-bold">
                    {report.totals.grossFormatted} {report.currency}
                  </div>
                  <div className="text-xs opacity-75">
                    Net {report.totals.netFormatted} + VAT {report.totals.vatFormatted}
                  </div>
                </div>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border bg-white p-4">
                <div className="font-mono text-[11px] uppercase text-neutral-500">Invoice # / Type</div>
                <div className="mt-1 font-mono text-sm font-semibold">{report.invoiceNumber}</div>
                <div className="text-xs text-neutral-600">
                  BT-3 Code {report.invoiceTypeCode} ({report.isCreditNote ? 'Credit Note' : 'Invoice'}) · {report.issueDate}
                </div>
              </div>
              <div className="rounded-lg border bg-white p-4">
                <div className="font-mono text-[11px] uppercase text-neutral-500">PO Reference (BT-13)</div>
                <div className="mt-1 font-mono text-sm font-semibold">
                  {report.poReferenceRaw ?? 'None'}
                </div>
                <div className="text-xs text-neutral-600">
                  Buyer Ref: {report.buyerReference ?? '—'}
                </div>
              </div>
              <div className="rounded-lg border bg-white p-4">
                <div className="font-mono text-[11px] uppercase text-neutral-500">Seller VAT &amp; IBAN Hash</div>
                <div className="mt-1 font-mono text-sm font-semibold">
                  {report.sellerVatId ?? 'Missing VAT'}
                </div>
                <div className="font-mono text-[11px] text-neutral-600">
                  IBAN SHA-256: {report.sellerIbanSha256Prefix ? `${report.sellerIbanSha256Prefix}…` : 'None'}
                </div>
              </div>
              <div className="rounded-lg border bg-white p-4">
                <div className="font-mono text-[11px] uppercase text-neutral-500">GoBD 8-Year WORM Hash</div>
                <div className="mt-1 font-mono text-xs font-semibold break-all">
                  {report.gobdSummary.wormFingerprintSha256.slice(0, 24)}…
                </div>
                <div className="text-xs text-neutral-600">
                  Retention: {report.gobdSummary.retentionYearsRequired} yrs required
                </div>
              </div>
            </div>

            <div className="rounded-xl border bg-white p-6 shadow-sm">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-neutral-800">
                Deterministic Compliance &amp; Fraud Checks
              </h3>
              <ul className="mt-4 divide-y">
                {report.checks.map((c) => (
                  <li key={c.code} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${badgeStyle(c.status)}`}
                        >
                          {c.status}
                        </span>
                        <span className="text-sm font-semibold text-neutral-900">{c.title}</span>
                      </div>
                      <p className="text-xs text-neutral-600">{c.detail}</p>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-neutral-400">{c.code}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="overflow-x-auto rounded-xl border bg-white p-6 shadow-sm">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-neutral-800">
                Parsed Line Items ({report.lineCount})
              </h3>
              <table className="mt-3 w-full text-left text-xs">
                <thead className="border-b font-mono text-[11px] uppercase text-neutral-500">
                  <tr>
                    <th className="py-2 pr-3">Line</th>
                    <th className="py-2 pr-3">PO Line</th>
                    <th className="py-2 pr-3">Description</th>
                    <th className="py-2 pr-3 text-right">Qty</th>
                    <th className="py-2 pr-3 text-right">Unit Price</th>
                    <th className="py-2 text-right">Line Net</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {report.lines.map((l) => (
                    <tr key={l.invoiceLineId}>
                      <td className="py-2 pr-3 font-mono">{l.invoiceLineId}</td>
                      <td className="py-2 pr-3 font-mono">{l.poLineRef ?? '—'}</td>
                      <td className="py-2 pr-3">
                        <div className="font-medium text-neutral-900">{l.description}</div>
                        {l.sku && <div className="font-mono text-[11px] text-neutral-500">SKU: {l.sku}</div>}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono">
                        {l.qtyFormatted} {l.uomCode ?? ''}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono">{l.unitPriceFormatted}</td>
                      <td className="py-2 text-right font-mono font-semibold">{l.lineNetFormatted}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Conversion CTA */}
            <div className="rounded-xl border border-neutral-900 bg-neutral-900 p-6 text-white">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div className="space-y-1">
                  <h3 className="text-base font-semibold">
                    Automate this on every incoming vendor invoice + 8-year GoBD WORM + DATEV &amp; SEPA XML
                  </h3>
                  <p className="text-xs text-neutral-300">
                    100% self-serve in 10 seconds — Free tier (15 POs/mo), €139/mo Growth, €369/mo
                    Scale (unlimited seats, 0% FX), or Enterprise Commercial SLA (€2,490/mo).
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-3">
                  <a
                    href="/dashboard?autostart=demo"
                    className="rounded-md bg-emerald-500 px-4 py-2 text-xs font-semibold text-neutral-950 hover:bg-emerald-400"
                  >
                    Launch 1-Click Live Demo →
                  </a>
                  <a
                    href="/dashboard"
                    className="rounded-md border border-neutral-500 px-4 py-2 text-xs font-semibold text-white hover:border-white"
                  >
                    Create Free Workspace
                  </a>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Zero-Setup Stateless API Snippet for CI / Scripts */}
        <section className="rounded-xl border bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-800">
              Stateless CLI / CI Verification API (No Auth Required)
            </h2>
            <a href="/docs" className="font-mono text-xs text-emerald-700 underline">
              Full API &amp; Error Diagnostics →
            </a>
          </div>
          <pre className="mt-3 overflow-x-auto rounded-lg bg-neutral-950 p-4 font-mono text-xs text-neutral-100">
{`curl -sS -X POST https://api.openpo.dev/api/v1/public/inspect-einvoice \\
  -F "file=@invoice.xml" \\
  -F "expectedIban=DE89370400440532013000" \\
  -F "expectedPoNumber=PO-2027-00042" | jq '{verdict, fraudRisk, totals, checks}'`}
          </pre>
        </section>
      </main>
    </div>
  );
}
