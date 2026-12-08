'use client';

import { statedPayable } from './stated-payable';
import { useEffect, useState, type FormEvent } from 'react';
import { SiteNav } from '../_components/SiteNav';
import { SiteFooter } from '../_components/SiteFooter';

interface InspectionCheck {
  code: string;
  title: string;
  status: 'pass' | 'warn' | 'fail' | 'skipped';
  detail: string;
}

interface SignedReceipt {
  schema: 'openbeleg.receipt.v1';
  receiptId: string;
  issuedAt: string;
  brand: 'openbeleg' | 'openpo';
  issuer: string;
  issuerName: string;
  jwksUrl: string;
  verdict: string;
  legalNotice: string;
  signature: {
    alg: 'Ed25519';
    kid: string;
    payloadSha256: string;
    value: string;
  };
  [key: string]: unknown;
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
  sellerTaxNumber?: string | null;
  buyerVatId?: string | null;
  sellerIbanSha256Prefix: string | null;
  rawXmlSha256: string;
  vatBreakdown?: Array<{
    categoryCode: string;
    ratePercent: string | null;
    taxableAmountMinor: string;
    taxableAmountFormatted: string;
    taxAmountMinor: string;
    taxAmountFormatted: string;
    exemptionReason: string | null;
    exemptionReasonCode: string | null;
  }>;
  skontoTerms?: Array<{
    days: number;
    percent: string;
    basisMinor: string;
    basisFormatted: string;
    discountMinor: string;
    discountFormatted: string;
    payableWithSkontoMinor: string;
    payableWithSkontoFormatted: string;
  }>;
  receipt?: SignedReceipt;
  totals: {
    netMinor: string;
    netFormatted: string;
    vatMinor: string;
    vatFormatted: string;
    grossMinor: string;
    grossFormatted: string;
    prepaidMinor?: string;
    prepaidFormatted?: string;
    duePayableMinor?: string | null;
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
    lineAllowancesFormatted?: string;
    lineChargesFormatted?: string;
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
    labelEn: 'Matching XML invoice',
    labelDe: 'Passende XRechnung (XML)',
    hintEn: 'IBAN and order reference match the sample records.',
    hintDe: 'IBAN und Bestellreferenz stimmen mit den Musterdaten überein.',
    expectedIban: 'DE89370400440532013000',
    expectedPoNumber: 'PO-2027-00042',
    expectedNetEur: '2000.00',
    fileTag: '.xml',
  },
  {
    id: 'prepaid-xrechnung',
    labelEn: 'Prepaid invoice (€19 due)',
    labelDe: 'Mit Anzahlung (19 € offen)',
    hintEn: '€119 gross minus €100 prepaid leaves €19.00 due (BT-115).',
    hintDe: '119 € brutto minus 100 € Anzahlung ergeben 19,00 € Zahlbetrag (BT-115).',
    expectedIban: 'DE89370400440532013000',
    expectedPoNumber: 'PO-2027-00119',
    expectedNetEur: '100.00',
    fileTag: '.xml',
  },
  {
    id: 'zugferd-pdf',
    labelEn: 'Hybrid PDF invoice',
    labelDe: 'ZUGFeRD-PDF (Hybrid)',
    hintEn: 'Read the invoice XML embedded in a sample PDF.',
    hintDe: 'Liest das eingebettete Rechnungs-XML aus einem Muster-PDF.',
    expectedIban: 'DE89370400440532013000',
    expectedPoNumber: 'PO-2027-00077',
    expectedNetEur: '2000.00',
    fileTag: '.pdf',
  },
  {
    id: 'fraud-iban-swap',
    labelEn: 'Changed bank details',
    labelDe: 'Geänderte IBAN (Stopp)',
    hintEn: 'Compare a changed IBAN and a €600 price increase.',
    hintDe: 'Erkennt eine abweichende IBAN und 600 € Preisaufschlag.',
    expectedIban: 'DE89370400440532013000',
    expectedPoNumber: 'PO-2027-00042',
    expectedNetEur: '2000.00',
    fileTag: '.xml',
  },
  {
    id: 'math-tampered-cii',
    labelEn: 'Incorrect invoice total',
    labelDe: 'Fehlerhafte Summe',
    hintEn: 'The stated gross differs from net plus VAT.',
    hintDe: 'Angegebenes Brutto weicht von Netto plus Umsatzsteuer ab.',
    expectedIban: 'DE89370400440532013000',
    expectedPoNumber: 'PO-2027-00099',
    expectedNetEur: '1000.00',
    fileTag: '.xml',
  },
] as const;

export function CheckClient({ initialBrand }: { initialBrand: 'openbeleg' | 'openpo' }) {
  const [brand, setBrand] = useState<'openbeleg' | 'openpo'>(initialBrand);
  const [locale, setLocale] = useState<'en' | 'de'>(initialBrand === 'openbeleg' ? 'de' : 'en');
  const [file, setFile] = useState<File | null>(null);
  const [expectedIban, setExpectedIban] = useState('');
  const [expectedPoNumber, setExpectedPoNumber] = useState('');
  const [expectedNetEur, setExpectedNetEur] = useState('');
  const [loading, setLoading] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<InspectionReport | null>(null);
  const [activeLabel, setActiveLabel] = useState<string | null>(null);

  // Pass 19: Multi-file live batch verification state
  const [batchFiles, setBatchFiles] = useState<File[]>([]);
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [batchResult, setBatchResult] = useState<{
    batch: {
      totals: {
        fileCount: number;
        approvedCount: number;
        holdCount: number;
        fraudCount: number;
        complianceFailCount: number;
        parseErrorCount: number;
        approvedPayableByCurrency: Record<string, { formatted: string }>;
      };
      items: Array<{
        filename: string;
        ok: boolean;
        parseError?: string;
        result?: {
          decision: string;
          payableFormatted: string;
          currency: string;
          invoice: {
            invoiceNumber: string;
            invoiceTypeCode: string;
            sellerTaxNumber?: string | null;
            vatBreakdown?: Array<{ categoryCode: string; exemptionReasonCode: string | null }>;
            skontoTerms?: Array<{ days: number; percent: string; payableWithSkontoFormatted: string }>;
          };
        };
      }>;
    };
    htmlReport: string;
  } | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const h = window.location.hostname.toLowerCase();
      if (h === 'openbeleg.de' || h.endsWith('.openbeleg.de')) {
        setBrand('openbeleg');
      }
      const lang = new URLSearchParams(window.location.search).get('lang');
      if (lang === 'de') setLocale('de');
      else if (lang === 'en') setLocale('en');
    }
  }, []);

  const de = locale === 'de';
  const isBeleg = brand === 'openbeleg';
  const brandName = isBeleg ? 'OpenBeleg' : 'OpenPO';
  const inspectCurlUrl = isBeleg
    ? 'https://openbeleg.de/api/inspect-einvoice'
    : 'https://api.openpo.dev/api/v1/public/inspect-einvoice';

  function downloadReceiptJson() {
    if (!report?.receipt) return;
    const blob = new Blob([JSON.stringify(report.receipt, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${report.receipt.receiptId}.openbeleg.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function downloadReceiptPdf() {
    if (!report?.receipt) return;
    setDownloadingPdf(true);
    setPdfError(null);
    try {
      const res = await fetch('/api/receipt-pdf', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          receipt: report.receipt,
          checks: report.checks,
          locale,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setPdfError(`${data.error ?? 'PDF_FAILED'}${data.reason ? `: ${data.reason}` : ''}`);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${report.receipt.receiptId}-pruefbericht.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setDownloadingPdf(false);
    }
  }

  async function runSample(sample: (typeof SAMPLES)[number]) {
    setLoading(true);
    setReport(null);
    setError(null);
    setPdfError(null);
    setActiveLabel(de ? sample.labelDe : sample.labelEn);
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
      setError(
        de
          ? 'Wähle zuerst eine XRechnung (.xml) oder ein ZUGFeRD-/Factur-X-PDF (.pdf) aus oder starte ein Muster oben.'
          : 'Select an XRechnung (.xml) or ZUGFeRD / Factur-X (.pdf) file first, or click a live sample above.'
      );
      return;
    }
    setLoading(true);
    setReport(null);
    setError(null);
    setPdfError(null);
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

  async function handleBatchSubmit(e: FormEvent) {
    e.preventDefault();
    if (batchFiles.length === 0) {
      setBatchError(
        de ? 'Bitte mindestens eine XML- oder PDF-Rechnung für die Stapelprüfung wählen.' : 'Select at least one XML or PDF invoice for batch verification.'
      );
      return;
    }
    setBatchLoading(true);
    setBatchError(null);
    setBatchResult(null);
    try {
      const form = new FormData();
      for (const f of batchFiles.slice(0, 15)) form.append('files', f);
      if (expectedIban.trim()) form.append('expectedIban', expectedIban.trim());
      if (expectedPoNumber.trim()) form.append('expectedPoNumber', expectedPoNumber.trim());
      form.append('lang', locale);
      const res = await fetch('/api/verify-batch', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) {
        setBatchError(`${data.error ?? 'BATCH_FAILED'}${data.code ? `: ${data.code}` : ''}`);
      } else {
        setBatchResult(data);
      }
    } catch (err) {
      setBatchError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setBatchLoading(false);
    }
  }

  function downloadBatchHtml() {
    if (!batchResult) return;
    const blob = new Blob([batchResult.htmlReport], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${brandName}-Batch-Pruefbericht.html`;
    a.click();
    URL.revokeObjectURL(url);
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

  const payable = report ? statedPayable(report.totals.duePayableMinor, report.currency) : null;
  const verdict = report?.verdict === 'PASS' && !payable ? 'PASS_WITH_WARNINGS' : report?.verdict;
  const verdictLabels = de
    ? {
        PASS: 'Ausgewählte Prüfungen bestanden',
        PASS_WITH_WARNINGS: 'Hinweise prüfen',
        HALT_FRAUD_RISK: 'IBAN- oder Betragsabweichung prüfen',
        FAIL_COMPLIANCE: 'Rechnungsprüfung fehlgeschlagen',
      }
    : {
        PASS: 'Selected checks passed',
        PASS_WITH_WARNINGS: 'Review warnings',
        HALT_FRAUD_RISK: 'Review bank or order discrepancy',
        FAIL_COMPLIANCE: 'Invoice checks failed',
      };

  return (
    <div lang={locale} className="min-h-screen bg-neutral-50 text-neutral-900">
      <SiteNav locale={locale} brand={brand} />

      <main className="mx-auto max-w-5xl space-y-8 px-5 py-10 sm:px-8">
        <header className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-3xl font-bold tracking-tight text-neutral-950">
              {de ? 'E-Rechnung prüfen' : 'Check an invoice'}
            </h1>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setLocale('de')}
                className={`rounded border px-2.5 py-1 ${de ? 'border-emerald-800 bg-emerald-800 text-white' : 'bg-white text-neutral-700'}`}
              >
                DE
              </button>
              <button
                type="button"
                onClick={() => setLocale('en')}
                className={`rounded border px-2.5 py-1 ${!de ? 'border-emerald-800 bg-emerald-800 text-white' : 'bg-white text-neutral-700'}`}
              >
                EN
              </button>
            </div>
          </div>
          <p className="max-w-3xl text-sm leading-relaxed text-neutral-600">
            {de
              ? `Prüfe strukturierte XML-Rechnungen (XRechnung UBL/CII) oder hybride ZUGFeRD-PDFs. ${brandName} prüft Rechenregeln (inkl. Anzahlung BT-113/BT-115), Adresspflichtfelder, stellt einen Ed25519-Prüfnachweis samt PDF-Prüfbericht aus und vergleicht optional gegen bekannte Lieferanten-IBAN und Bestellung.`
              : `Inspect structured XML or a hybrid PDF. ${brandName} checks selected arithmetic (including prepayments BT-113/BT-115) and address fields, issues a signed Ed25519 receipt and printable PDF report, and compares against independently verified bank details or a purchase order.`}
          </p>
          <p className="text-xs text-neutral-600">
            <a href={de ? '/generate?lang=de' : '/generate'} className="font-semibold text-emerald-800 underline">
              {de ? 'Eigene XRechnung 3.0 erstellen →' : 'Need to create an XRechnung 3.0? →'}
            </a>
          </p>
        </header>

        {/* 1-Click Demo Scenarios */}
        <section className="rounded-xl border bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-800">
              {de ? 'Musterrechnung ausprobieren' : 'Try a sample invoice'}
            </h2>
            <span className="font-mono text-xs text-neutral-500">
              {de ? 'Fiktive Musterdaten' : 'Sample records are fictional'}
            </span>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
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
                  <div className="text-sm font-semibold text-neutral-900">{de ? s.labelDe : s.labelEn}</div>
                  <div className="mt-1 text-xs text-neutral-600">{de ? s.hintDe : s.hintEn}</div>
                </button>
                <div className="mt-3 flex items-center justify-between border-t pt-2 text-[11px]">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => runSample(s)}
                    className="font-semibold text-emerald-700 hover:underline"
                  >
                    {de ? 'Prüfen →' : 'Run Live →'}
                  </button>
                  <a
                    href={`/api/inspect-einvoice?download=${s.id}`}
                    className="font-mono text-neutral-500 underline hover:text-neutral-900"
                  >
                    {s.fileTag}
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
              {de ? 'Eigene Rechnung prüfen (.xml oder .pdf, max. 2 MB)' : 'Inspect Your Own Invoice (.xml or .pdf, max 2 MB)'}
            </h2>
            <span className="font-mono text-[11px] text-neutral-500">
              {de ? 'Nur im Arbeitsspeicher geprüft · nicht gespeichert' : 'Processed in memory · not saved'}
            </span>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-neutral-700">
                XRechnung XML / ZUGFeRD / Factur-X PDF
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
                {de ? 'Bekannte Lieferanten-IBAN (optional)' : 'Known supplier IBAN (optional)'}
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
                {de ? 'Erwartete Bestellnummer / BT-13 (optional)' : 'Expected PO Reference / BT-13 (optional)'}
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
                {de ? 'Erwartetes Netto (optional, ±2 % Toleranz)' : 'Expected net total (optional, ±2% tolerance)'}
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
              {loading
                ? de ? 'Prüfung läuft…' : 'Running Deterministic Inspection…'
                : de ? 'Rechnung prüfen' : 'Check invoice'}
            </button>
            <p className="text-xs text-neutral-500">
              {de ? 'Die hochgeladene Datei wird nicht gespeichert.' : 'Your original file is not saved by this checker.'}
            </p>
          </div>
        </form>

        {error && (
          <div className="rounded-xl border border-red-300 bg-red-50 p-4 font-mono text-xs text-red-900">
            <strong>{de ? 'Prüfung abgelehnt:' : 'Inspection Rejected:'}</strong> {error}
          </div>
        )}

        {report && verdict && (
          <section className="space-y-6">
            <div className={`rounded-xl border p-6 ${verdictBannerStyle(verdict)}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-mono text-xs uppercase tracking-wider opacity-80">
                    {activeLabel ?? 'Uploaded Invoice'} · {report.sourceFormat}
                  </div>
                  <h2 className="mt-1 text-2xl font-bold tracking-tight">
                    {verdictLabels[verdict]}
                  </h2>
                </div>
                <div className="text-right font-mono">
                  <div className="text-xs opacity-75">
                    {de ? 'Zahlbetrag (BT-115)' : 'Stated amount due (BT-115)'}
                  </div>
                  <div className="text-2xl font-bold">
                    {payable ?? (de ? 'Fehlt' : 'Unavailable')}
                  </div>
                  <div className="text-xs opacity-75">
                    {de ? 'Brutto' : 'Gross'} {report.totals.grossFormatted} · {de ? 'USt' : 'VAT'} {report.totals.vatFormatted}
                    {report.totals.prepaidMinor && report.totals.prepaidMinor !== '0'
                      ? ` · ${de ? 'Anzahlung' : 'Prepaid'} ${report.totals.prepaidFormatted}`
                      : ''}
                  </div>
                </div>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border bg-white p-4">
                <div className="font-mono text-[11px] uppercase text-neutral-500">
                  {de ? 'Belegnr. / Art' : 'Invoice # / Type'}
                </div>
                <div className="mt-1 font-mono text-sm font-semibold">{report.invoiceNumber}</div>
                <div className="text-xs text-neutral-600">
                  BT-3 {report.invoiceTypeCode} ({report.isCreditNote ? (de ? 'Gutschrift' : 'Credit Note') : de ? 'Rechnung' : 'Invoice'}) · {report.issueDate}
                </div>
              </div>
              <div className="rounded-lg border bg-white p-4">
                <div className="font-mono text-[11px] uppercase text-neutral-500">
                  {de ? 'Bestellreferenz (BT-13)' : 'PO Reference (BT-13)'}
                </div>
                <div className="mt-1 font-mono text-sm font-semibold">
                  {report.poReferenceRaw ?? (de ? 'Keine' : 'None')}
                </div>
                <div className="text-xs text-neutral-600">
                  BT-10: {report.buyerReference ?? '—'}
                </div>
              </div>
              <div className="rounded-lg border bg-white p-4">
                <div className="font-mono text-[11px] uppercase text-neutral-500">
                  {de ? 'Steuer-ID & IBAN-Hash' : 'Seller Tax ID & IBAN Hash'}
                </div>
                <div className="mt-1 font-mono text-sm font-semibold">
                  {report.sellerVatId
                    ? report.sellerVatId
                    : report.sellerTaxNumber
                      ? `BT-32 ${report.sellerTaxNumber}`
                      : de
                        ? 'Keine USt-IdNr./St.-Nr.'
                        : 'Missing VAT / Tax No.'}
                </div>
                {report.sellerVatId && report.sellerTaxNumber && (
                  <div className="font-mono text-[11px] text-neutral-600">
                    BT-32: {report.sellerTaxNumber}
                  </div>
                )}
                {report.buyerVatId && (
                  <div className="font-mono text-[11px] text-neutral-600">
                    {de ? 'Käufer BT-48:' : 'Buyer BT-48:'} {report.buyerVatId}
                  </div>
                )}
                <div className="font-mono text-[11px] text-neutral-600">
                  IBAN SHA-256: {report.sellerIbanSha256Prefix ? `${report.sellerIbanSha256Prefix}…` : 'None'}
                </div>
              </div>
              <div className="rounded-lg border bg-white p-4">
                <div className="font-mono text-[11px] uppercase text-neutral-500">
                  {de ? 'Prüfsumme' : 'Document fingerprint'}
                </div>
                <div className="mt-1 font-mono text-xs font-semibold break-all">
                  {report.gobdSummary.wormFingerprintSha256.slice(0, 24)}…
                </div>
                <div className="text-xs text-neutral-600">
                  SHA-256
                </div>
              </div>
            </div>

            {((report.vatBreakdown && report.vatBreakdown.length > 0) ||
              (report.skontoTerms && report.skontoTerms.length > 0)) && (
              <div className="grid gap-4 md:grid-cols-2">
                {report.vatBreakdown && report.vatBreakdown.length > 0 && (
                  <div className="rounded-xl border bg-white p-4 shadow-sm">
                    <div className="font-mono text-[11px] font-semibold uppercase text-neutral-500">
                      {de ? 'Steueraufschlüsselung (BG-23)' : 'VAT Breakdown (BG-23)'}
                    </div>
                    <ul className="mt-2 space-y-1.5 text-xs text-neutral-800">
                      {report.vatBreakdown.map((v, idx) => (
                        <li key={`${v.categoryCode}-${idx}`} className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2 font-mono">
                            <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[11px] font-bold text-neutral-900">
                              Kat. {v.categoryCode}
                            </span>
                            <span>
                              {v.taxableAmountFormatted} {report.currency} @ {v.ratePercent ?? '0'}% → {v.taxAmountFormatted} {report.currency}
                            </span>
                            {v.exemptionReasonCode && (
                              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-900">
                                {v.exemptionReasonCode}
                              </span>
                            )}
                          </div>
                          {v.exemptionReason && (
                            <div className="text-[11px] text-neutral-600">
                              BT-120: {v.exemptionReason}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {report.skontoTerms && report.skontoTerms.length > 0 && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-sm">
                    <div className="font-mono text-[11px] font-semibold uppercase text-emerald-900">
                      {de ? 'Maschinenlesbares Skonto (BR-DE-18)' : 'Structured Cash Discount (BR-DE-18 Skonto)'}
                    </div>
                    <ul className="mt-2 space-y-1.5 text-xs text-emerald-950">
                      {report.skontoTerms.map((s, idx) => (
                        <li key={`${s.days}-${s.percent}-${idx}`} className="font-mono">
                          <strong>{s.percent}%</strong>{' '}
                          {de ? `innerhalb von ${s.days} Tagen` : `within ${s.days} days`} (−{s.discountFormatted} {report.currency}) →{' '}
                          <strong>
                            {s.payableWithSkontoFormatted} {report.currency}
                          </strong>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {report.receipt && (
              <div className="space-y-3 rounded-xl border border-emerald-300 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-mono text-[11px] font-bold uppercase text-emerald-800">
                      Ed25519-PRÜFNACHWEIS · {report.receipt.receiptId}
                    </div>
                    <h3 className="text-sm font-bold text-neutral-950">
                      {de
                        ? 'Signierter Prüfnachweis & druckbarer PDF-Prüfbericht verfügbar'
                        : 'Signed verification receipt & printable PDF report ready'}
                    </h3>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={downloadingPdf}
                      onClick={() => void downloadReceiptPdf()}
                      className="rounded-lg bg-emerald-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-900 disabled:opacity-60"
                    >
                      {downloadingPdf
                        ? de ? 'PDF wird erzeugt…' : 'Generating PDF…'
                        : de ? 'Prüfbericht als PDF (mit QR-Code) ↓' : 'Verification Report PDF (QR) ↓'}
                    </button>
                    <button
                      type="button"
                      onClick={downloadReceiptJson}
                      className="rounded-lg border border-emerald-800 bg-white px-3.5 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-50"
                    >
                      {de ? 'Prüfnachweis (.json) ↓' : 'Receipt (.json) ↓'}
                    </button>
                    <a
                      href={de ? '/verify?lang=de' : '/verify'}
                      className="rounded-lg border border-neutral-300 bg-white px-3.5 py-2 text-xs font-semibold text-neutral-800 hover:bg-neutral-50"
                    >
                      {de ? 'Gegenprüfung / JWKS →' : 'Verify / JWKS →'}
                    </a>
                  </div>
                </div>
                {pdfError && <p className="font-mono text-xs text-red-700">{pdfError}</p>}
                <p className="text-[11px] text-neutral-600">
                  {de
                    ? `Schlüssel-ID (kid): ${report.receipt.signature.kid} · Aussteller: ${report.receipt.issuer} · `
                    : `Key ID (kid): ${report.receipt.signature.kid} · Issuer: ${report.receipt.issuer} · `}
                  <a href="/.well-known/openbeleg-jwks.json" className="font-mono text-emerald-800 underline">
                    /.well-known/openbeleg-jwks.json
                  </a>
                </p>
              </div>
            )}

            <div className="rounded-xl border bg-white p-6 shadow-sm">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-neutral-800">
                {de ? 'Durchgeführte Prüfungen' : 'Checks performed'}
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
                {de ? `Positionen (${report.lineCount})` : `Parsed Line Items (${report.lineCount})`}
              </h3>
              <table className="mt-3 w-full text-left text-xs">
                <thead className="border-b font-mono text-[11px] uppercase text-neutral-500">
                  <tr>
                    <th className="py-2 pr-3">{de ? 'Pos' : 'Line'}</th>
                    <th className="py-2 pr-3">{de ? 'Bestell-Pos' : 'PO Line'}</th>
                    <th className="py-2 pr-3">{de ? 'Beschreibung' : 'Description'}</th>
                    <th className="py-2 pr-3 text-right">{de ? 'Menge' : 'Qty'}</th>
                    <th className="py-2 pr-3 text-right">{de ? 'Einzelpreis' : 'Unit Price'}</th>
                    <th className="py-2 text-right">{de ? 'Netto' : 'Line Net'}</th>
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
                        {(l.lineAllowancesFormatted || l.lineChargesFormatted) && (
                          <div className="mt-0.5 flex flex-wrap gap-1.5 font-mono text-[10px]">
                            {l.lineAllowancesFormatted && (
                              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-800">
                                {de
                                  ? `BG-27 Rabatt −${l.lineAllowancesFormatted}`
                                  : `BG-27 Allowance −${l.lineAllowancesFormatted}`}
                              </span>
                            )}
                            {l.lineChargesFormatted && (
                              <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-900">
                                {de
                                  ? `BG-28 Zuschlag +${l.lineChargesFormatted}`
                                  : `BG-28 Charge +${l.lineChargesFormatted}`}
                              </span>
                            )}
                          </div>
                        )}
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
                    {de ? 'Vollständigen Einkaufs- und Freigabeablauf ansehen' : 'See how a buyer reviews an invoice'}
                  </h3>
                  <p className="text-xs text-neutral-300">
                    {de
                      ? 'Öffne einen Demo-Arbeitsbereich mit Bestellung, Wareneingang und Lieferantenportal.'
                      : 'Open a sample workspace with a purchase order and a recorded delivery.'}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-3">
                  <a
                    href={de ? '/generate?lang=de' : '/generate'}
                    className="rounded-md bg-amber-300 px-4 py-2 text-xs font-semibold text-neutral-950 hover:bg-amber-200"
                  >
                    {de ? 'Eigene ZUGFeRD-Rechnung erstellen →' : 'Create free ZUGFeRD invoice →'}
                  </a>
                  <a
                    href="/dashboard?autostart=demo"
                    className="rounded-md bg-emerald-500 px-4 py-2 text-xs font-semibold text-neutral-950 hover:bg-emerald-400"
                  >
                    {de ? 'Demo-Arbeitsbereich öffnen →' : 'Open demo workspace →'}
                  </a>
                  <a
                    href="/dashboard"
                    className="rounded-md border border-neutral-500 px-4 py-2 text-xs font-semibold text-white hover:border-white"
                  >
                    {de ? 'Kostenlosen Arbeitsbereich anlegen' : 'Create Free Workspace'}
                  </a>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Live Multi-File Batch Verification (Pass 19) */}
        <section className="space-y-4 rounded-xl border bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-800">
              {de ? 'Stapelprüfung: Mehrere Rechnungen gleichzeitig prüfen (bis 15 Dateien)' : 'Batch Audit: Check Multiple Invoices at Once (up to 15 files)'}
            </h2>
            <span className="font-mono text-[11px] text-neutral-500">
              {de ? 'Kein Login · HTML-Prüfbericht als Download' : 'No login · Downloadable HTML report'}
            </span>
          </div>
          <form onSubmit={handleBatchSubmit} className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="file"
                multiple
                accept=".xml,.pdf,application/xml,text/xml,application/pdf"
                onChange={(e) => setBatchFiles(Array.from(e.target.files ?? []))}
                className="block flex-1 rounded-md border border-neutral-300 bg-neutral-50 px-3 py-2 text-xs file:mr-3 file:rounded file:border-0 file:bg-emerald-900 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
              />
              <button
                type="submit"
                disabled={batchLoading}
                className="rounded-md bg-emerald-800 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-900 disabled:opacity-60"
              >
                {batchLoading
                  ? de ? 'Prüfe Stapel…' : 'Checking batch…'
                  : de ? `Stapel prüfen (${batchFiles.length})` : `Run batch (${batchFiles.length})`}
              </button>
            </div>
            <p className="text-xs text-neutral-500">
              {de
                ? 'Nutzt optional die oben eingetragene bekannte Lieferanten-IBAN und Bestellnummer als Vergleich. Dateien werden nicht gespeichert.'
                : 'Optionally compares against the supplier IBAN and PO number entered above. Files are never stored.'}
            </p>
          </form>

          {batchError && (
            <div className="rounded-lg border border-red-300 bg-red-50 p-3 font-mono text-xs text-red-900">
              {batchError}
            </div>
          )}

          {batchResult && (
            <div className="space-y-4 border-t pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-3 font-mono text-xs">
                  <span className="rounded bg-emerald-100 px-2.5 py-1 font-bold text-emerald-900">
                    {de ? 'Freigegeben' : 'Approved'}: {batchResult.batch.totals.approvedCount}
                  </span>
                  <span className="rounded bg-amber-100 px-2.5 py-1 font-bold text-amber-900">
                    {de ? 'Zur Klärung' : 'Hold'}: {batchResult.batch.totals.holdCount}
                  </span>
                  <span className="rounded bg-red-100 px-2.5 py-1 font-bold text-red-900">
                    {de ? 'Stopp/Fehler' : 'Fraud/Fail'}: {batchResult.batch.totals.fraudCount + batchResult.batch.totals.complianceFailCount + batchResult.batch.totals.parseErrorCount}
                  </span>
                  <span className="rounded bg-neutral-100 px-2.5 py-1 font-bold text-neutral-900">
                    {de ? 'Zahlbetrag (BT-115)' : 'Payable (BT-115)'}:{' '}
                    {Object.entries(batchResult.batch.totals.approvedPayableByCurrency)
                      .map(([cur, v]) => `${v.formatted} ${cur}`)
                      .join(' · ') || '0.00 EUR'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={downloadBatchHtml}
                    className="rounded-md bg-neutral-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-neutral-700"
                  >
                    {de ? 'HTML-Prüfbericht herunterladen' : 'Download HTML report'}
                  </button>
                  <a
                    href={de ? '/generate?lang=de' : '/generate'}
                    className="rounded-md border border-emerald-700 px-3 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-50"
                  >
                    {de ? 'Eigene E-Rechnung erstellen →' : 'Create e-invoice →'}
                  </a>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b font-mono text-[11px] uppercase text-neutral-500">
                    <tr>
                      <th className="py-2 pr-3">{de ? 'Datei' : 'File'}</th>
                      <th className="py-2 pr-3">{de ? 'Beleg' : 'Invoice'}</th>
                      <th className="py-2 pr-3">{de ? 'Entscheidung' : 'Decision'}</th>
                      <th className="py-2 text-right">{de ? 'Zahlbetrag' : 'Payable'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {batchResult.batch.items.map((item) => (
                      <tr key={item.filename}>
                        <td className="py-2 pr-3 font-mono">{item.filename}</td>
                        <td className="py-2 pr-3 font-mono">
                          {item.result ? (
                            <div>
                              <div>
                                {item.result.invoice.invoiceNumber} ({item.result.invoice.invoiceTypeCode})
                              </div>
                              {(item.result.invoice.vatBreakdown ?? []).some((v) =>
                                ['E', 'AE', 'K', 'G', 'O'].includes(v.categoryCode)
                              ) && (
                                <div className="text-[11px] text-emerald-800">
                                  {(item.result.invoice.vatBreakdown ?? [])
                                    .filter((v) => ['E', 'AE', 'K', 'G', 'O'].includes(v.categoryCode))
                                    .map((v) => `Kat. ${v.categoryCode}${v.exemptionReasonCode ? ` · ${v.exemptionReasonCode}` : ''}`)
                                    .join(', ')}
                                  {item.result.invoice.sellerTaxNumber ? ` · BT-32 ${item.result.invoice.sellerTaxNumber}` : ''}
                                </div>
                              )}
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-2 pr-3 font-mono font-semibold">
                          {item.result ? item.result.decision : `PARSE_ERROR: ${item.parseError}`}
                        </td>
                        <td className="py-2 text-right font-mono font-semibold">
                          {item.result ? (
                            <div>
                              <div>
                                {item.result.payableFormatted} {item.result.currency}
                              </div>
                              {(item.result.invoice.skontoTerms ?? []).length > 0 && (
                                <div className="text-[11px] font-normal text-emerald-800">
                                  Skonto {item.result.invoice.skontoTerms![0].percent}%/{item.result.invoice.skontoTerms![0].days}d →{' '}
                                  {item.result.invoice.skontoTerms![0].payableWithSkontoFormatted} {item.result.currency}
                                </div>
                              )}
                            </div>
                          ) : (
                            '0.00'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>

        {/* Zero-Setup Stateless API Snippet for CI / Scripts */}
        <section className="rounded-xl border bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-800">
              {de ? 'Zustandslose Prüf-API für Skripte & CI (ohne Anmeldung)' : 'Stateless CLI / CI Verification API (No Auth Required)'}
            </h2>
            <a href="/developers" className="font-mono text-xs text-emerald-700 underline">
              {de ? 'Lokale Bibliothek & CLI →' : 'Local Library & CLI →'}
            </a>
          </div>
          <pre className="mt-3 overflow-x-auto rounded-lg bg-neutral-950 p-4 font-mono text-xs text-neutral-100">
{`curl -sS -X POST ${inspectCurlUrl} \\
  -F "file=@invoice.xml" \\
  -F "expectedIban=DE89370400440532013000" \\
  -F "expectedPoNumber=PO-2027-00042" | jq '{verdict, fraudRisk, totals, receipt}'`}
          </pre>
        </section>
      </main>
      <SiteFooter locale={locale} brand={brand} />
    </div>
  );
}
