'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { SiteNav } from '../_components/SiteNav';
import { SiteFooter } from '../_components/SiteFooter';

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

interface VerifyReport {
  verdict: 'PASS' | 'PASS_WITH_WARNINGS' | 'HALT_FRAUD_RISK' | 'FAIL_COMPLIANCE';
  fraudRisk: boolean;
  sourceFormat: string;
  invoiceNumber: string;
  invoiceTypeCode: string;
  issueDate: string;
  currency: string;
  sellerVatId: string | null;
  sellerTaxNumber?: string | null;
  buyerVatId?: string | null;
  sellerIbanSha256Prefix: string | null;
  rawXmlSha256: string;
  embeddedXmlSha256?: string;
  vatBreakdown?: Array<{
    categoryCode: string;
    ratePercent: string | null;
    taxableAmountFormatted: string;
    taxAmountFormatted: string;
    exemptionReason: string | null;
    exemptionReasonCode: string | null;
  }>;
  skontoTerms?: Array<{
    days: number;
    percent: string;
    discountFormatted: string;
    payableWithSkontoFormatted: string;
  }>;
  receipt?: SignedReceipt;
  totals: {
    netFormatted: string;
    vatFormatted: string;
    grossFormatted: string;
    prepaidFormatted?: string;
    duePayableFormatted?: string;
  };
  checks: Array<{ code: string; title: string; status: string; detail: string }>;
}

interface ReceiptCheckResult {
  valid: boolean;
  reason?: string;
  kid?: string;
  receiptId?: string;
  verdict?: string;
  invoiceNumber?: string;
  source?: string;
}

export function VerifyClient({ initialBrand }: { initialBrand: 'openbeleg' | 'openpo' }) {
  const [locale, setLocale] = useState<'de' | 'en'>('de');
  const [brand, setBrand] = useState<'openbeleg' | 'openpo'>(initialBrand);
  const [file, setFile] = useState<File | null>(null);
  const [expectedHashPrefix, setExpectedHashPrefix] = useState('');
  const [qrReceiptId, setQrReceiptId] = useState('');
  const [expectedIban, setExpectedIban] = useState('');
  const [loading, setLoading] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<VerifyReport | null>(null);
  const [receiptVerifyResult, setReceiptVerifyResult] = useState<ReceiptCheckResult | null>(null);
  const [pastedReceipt, setPastedReceipt] = useState('');
  const [pastedCheckResult, setPastedCheckResult] = useState<ReceiptCheckResult | null>(null);
  const [verifyingReceipt, setVerifyingReceipt] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const h = window.location.hostname.toLowerCase();
      if (h === 'openbeleg.de' || h.endsWith('.openbeleg.de')) {
        setBrand('openbeleg');
      }
      const params = new URLSearchParams(window.location.search);
      const lang = params.get('lang');
      if (lang === 'en') setLocale('en');
      else if (lang === 'de') setLocale('de');
      // Invoice links use a full digest in the fragment. Older receipt QR codes carry a prefix.
      const rcpt = params.get('receipt');
      if (rcpt) setQrReceiptId(rcpt.trim());
      const readHash = () => {
        const fragment = new URLSearchParams(window.location.hash.slice(1));
        const sha = fragment.get('sha256') ?? params.get('sha256') ?? '';
        setExpectedHashPrefix(sha.trim());
      };
      readHash();
      window.addEventListener('hashchange', readHash);
      return () => window.removeEventListener('hashchange', readHash);
    }
  }, []);

  const de = locale === 'de';
  const isBeleg = brand === 'openbeleg';
  const brandName = isBeleg ? 'OpenBeleg' : 'OpenPO';
  const criteriaHref = isBeleg ? '/kriterien' : de ? '/trust?lang=de' : '/trust';

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!file) {
      setError(de ? 'Bitte eine ZUGFeRD-PDF- oder XRechnung-XML-Datei auswählen.' : 'Select a ZUGFeRD PDF or XRechnung XML file first.');
      return;
    }
    setLoading(true);
    setError(null);
    setPdfError(null);
    setReport(null);
    setReceiptVerifyResult(null);

    try {
      const form = new FormData();
      form.append('file', file);
      if (expectedIban.trim()) form.append('expectedIban', expectedIban.trim());

      const res = await fetch('/api/inspect-einvoice', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) {
        setError(`${data.error ?? 'VERIFY_FAILED'}${data.code ? `: ${data.code}` : ''}`);
      } else {
        setReport(data as VerifyReport);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  }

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

  async function verifySignedReceipt(candidate: unknown, isPasted = false) {
    setVerifyingReceipt(true);
    try {
      const res = await fetch('/api/verify-receipt', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ receipt: candidate }),
      });
      const data = await res.json();
      if (isPasted) setPastedCheckResult(data);
      else setReceiptVerifyResult(data);
    } catch {
      const errObj = { valid: false, reason: 'NETWORK_ERROR' };
      if (isPasted) setPastedCheckResult(errObj);
      else setReceiptVerifyResult(errObj);
    } finally {
      setVerifyingReceipt(false);
    }
  }

  async function verifyReceiptFileUpload(selectedFile: File | null) {
    if (!selectedFile) return;
    setVerifyingReceipt(true);
    setPastedCheckResult(null);
    try {
      const form = new FormData();
      form.append('file', selectedFile);
      const res = await fetch('/api/verify-receipt', { method: 'POST', body: form });
      const data = await res.json();
      setPastedCheckResult(data);
    } catch {
      setPastedCheckResult({ valid: false, reason: 'NETWORK_ERROR' });
    } finally {
      setVerifyingReceipt(false);
    }
  }

  // A copied legacy imprint can include the ellipsis after its 16 hex characters.
  const cleanPrefix = expectedHashPrefix
    .replace(/\s/g, '')
    .toLowerCase()
    .replace(/^([a-f0-9]{16})(?:\.{3}|…)$/, '$1');
  const hashChecked = Boolean(cleanPrefix && report);
  const separateXml = report?.embeddedXmlSha256 && report.embeddedXmlSha256 !== report.rawXmlSha256;
  const hashMatches = Boolean(
    report && /^[a-f0-9]{1,64}$/.test(cleanPrefix) &&
      (report.embeddedXmlSha256?.toLowerCase().startsWith(cleanPrefix) ||
        report.rawXmlSha256.toLowerCase().startsWith(cleanPrefix))
  );

  return (
    <div lang={locale} className="min-h-screen bg-neutral-50 text-neutral-900">
      <SiteNav locale={locale} brand={brand} />

      <main className="mx-auto max-w-4xl space-y-8 px-5 py-10 sm:px-8">
        <header className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <h1 className="text-3xl font-bold tracking-tight text-neutral-950">
              {de ? 'Empfangene E-Rechnung verifizieren' : 'Verify a received e-invoice'}
            </h1>
            <p className="max-w-2xl text-sm text-neutral-600">
              {de
                ? `Vergleichen Sie die Prüfsumme neben dem ${brandName}-Siegel mit der eingebetteten XML-Datei. Sie können auch eine XRechnung hochladen, die Beträge prüfen und die IBAN mit der Ihres Lieferanten abgleichen.`
                : `Compare the hash next to the ${brandName} seal with the embedded XML. You can also upload an XRechnung, check the totals and compare the IBAN with your supplier’s details.`}
            </p>
          </div>
          <img
            src={`/api/badge?style=seal&v=2&lang=${locale}&brand=${brand}`}
            alt={`${brandName} · EN 16931`}
            width={108}
            height={108}
            className="shrink-0"
          />
        </header>

        {qrReceiptId && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950">
            <span className="font-mono font-bold">{qrReceiptId}</span>{' '}
            {de
              ? '— Prüfdaten übernommen. Laden Sie die Originalrechnung hoch oder prüfen Sie den PDF-Prüfbericht direkt im Abschnitt unten.'
              : '— Verification reference loaded. Upload the original invoice or verify the PDF report in the section below.'}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5 rounded-xl border bg-white p-6 shadow-sm">
          <div className="grid gap-4 md:grid-cols-2">
            <label className="block space-y-1.5 md:col-span-2">
              <span className="text-xs font-medium text-neutral-700">
                {de ? 'Empfangene Rechnung (.pdf mit factur-x.xml oder .xml)' : 'Received invoice (.pdf with factur-x.xml or .xml)'}
              </span>
              <input
                type="file"
                accept=".pdf,.xml,application/pdf,application/xml,text/xml"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="block w-full rounded-md border border-neutral-300 bg-neutral-50 px-3 py-2 text-xs file:mr-3 file:rounded file:border-0 file:bg-emerald-900 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-neutral-700">
                {de ? 'Bekannte Lieferanten-IBAN (optional, empfohlen)' : 'Known supplier IBAN (optional, recommended)'}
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
                {de ? 'SHA-256-Prüfsumme aus dem Beleg (optional)' : 'SHA-256 from the invoice (optional)'}
              </span>
              <textarea
                rows={2}
                spellCheck={false}
                value={expectedHashPrefix}
                onChange={(e) => setExpectedHashPrefix(e.target.value)}
                placeholder={de ? '64 Zeichen oder früheres Präfix' : '64 characters or legacy prefix'}
                className="min-h-[4.5rem] w-full break-all rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs min-[370px]:min-h-0"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="submit"
              disabled={loading}
              className="rounded-lg bg-emerald-800 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-900 disabled:opacity-60"
            >
              {loading ? (de ? 'Prüfung läuft…' : 'Verifying…') : de ? 'Rechnung jetzt verifizieren' : 'Verify invoice now'}
            </button>
            <span className="text-xs text-neutral-500">
              {de ? 'Nur im Arbeitsspeicher · nichts wird gespeichert' : 'Processed in memory · never stored'}
            </span>
          </div>
        </form>

        {error && (
          <div className="rounded-xl border border-red-300 bg-red-50 p-4 font-mono text-xs text-red-900">
            {error}
          </div>
        )}

        {report && (
          <section className="space-y-4">
            <div
              className={`rounded-xl border p-6 ${
                report.fraudRisk || (hashChecked && !hashMatches)
                  ? 'border-red-400 bg-red-50 text-red-950'
                  : report.verdict === 'PASS'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                    : 'border-amber-300 bg-amber-50 text-amber-950'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-mono text-xs uppercase opacity-75">
                    {report.invoiceNumber} · BT-3 {report.invoiceTypeCode} · {report.sourceFormat}
                  </div>
                  <h2 className="mt-1 text-xl font-bold">
                    {report.fraudRisk
                      ? de ? 'WARNUNG: IBAN- oder Betragsabweichung erkannt' : 'WARNING: IBAN or amount discrepancy detected'
                      : hashChecked && !hashMatches
                        ? de ? 'WARNUNG: Prüfsumme weicht ab' : 'WARNING: Fingerprint mismatch'
                        : report.verdict === 'PASS'
                          ? de ? 'Technische Prüfung bestanden' : 'Technical verification passed'
                          : de ? 'Prüfhinweise beachten' : 'Review verification findings'}
                  </h2>
                </div>
                <div className="text-right font-mono">
                  <div className="text-xs opacity-75">{de ? 'Zahlbetrag (BT-115)' : 'Amount due (BT-115)'}</div>
                  <div className="text-2xl font-bold">
                    {report.totals.duePayableFormatted ?? report.totals.grossFormatted} {report.currency}
                  </div>
                </div>
              </div>
              <div className="mt-4 rounded bg-white/70 p-3 font-mono text-[11px] text-neutral-800 space-y-1">
                <div>
                  XML SHA-256{separateXml ? ' (factur-x.xml)' : ''}:{' '}
                  <span className="select-all break-all">{report.embeddedXmlSha256 ?? report.rawXmlSha256}</span>
                </div>
                {separateXml && (
                  <div>
                    SHA-256 ({de ? 'Datei' : 'File'}):{' '}
                    <span className="select-all break-all">{report.rawXmlSha256}</span>
                  </div>
                )}
                {hashChecked && (
                  !hashMatches ? (
                    <div className="font-bold text-red-800">
                      {de ? '✗ Prüfsumme weicht vom angegebenen Fingerabdruck ab' : '✗ Fingerprint mismatch'}
                    </div>
                  ) : cleanPrefix.length === 64 ? (
                    <div className="font-bold text-emerald-800">
                      {de ? '✓ Alle 64 Zeichen der Prüfsumme stimmen überein' : '✓ All 64 characters of the hash match'}
                    </div>
                  ) : (
                    <div className="font-bold text-amber-900">
                      {de
                        ? `Verglichenes Präfix stimmt überein (${cleanPrefix.length} von 64 Zeichen)`
                        : `Prefix matches (${cleanPrefix.length} of 64 characters compared)`}
                    </div>
                  )
                )}
                {report.sellerVatId && (
                  <div>{de ? 'Verkäufer USt-IdNr. (BT-31):' : 'Seller VAT ID (BT-31):'} {report.sellerVatId}</div>
                )}
                {report.sellerTaxNumber && (
                  <div>{de ? 'Verkäufer Steuernummer (BT-32):' : 'Seller Tax No. (BT-32):'} {report.sellerTaxNumber}</div>
                )}
                {report.buyerVatId && (
                  <div>{de ? 'Käufer USt-IdNr. (BT-48):' : 'Buyer VAT ID (BT-48):'} {report.buyerVatId}</div>
                )}
                {report.sellerIbanSha256Prefix && (
                  <div>IBAN SHA-256: {report.sellerIbanSha256Prefix}…</div>
                )}
                {report.vatBreakdown && report.vatBreakdown.some((v) => ['E', 'AE', 'K', 'G', 'O'].includes(v.categoryCode)) && (
                  <div>
                    BG-23:{' '}
                    {report.vatBreakdown
                      .map(
                        (v) =>
                          `Kat. ${v.categoryCode} (${v.taxableAmountFormatted} ${report.currency} @ ${v.ratePercent ?? '0'}%${v.exemptionReasonCode ? `, ${v.exemptionReasonCode}` : ''})`
                      )
                      .join(' · ')}
                  </div>
                )}
                {report.skontoTerms && report.skontoTerms.length > 0 && (
                  <div className="font-semibold text-emerald-900">
                    {de ? 'Skonto (BR-DE-18):' : 'Skonto (BR-DE-18):'}{' '}
                    {report.skontoTerms
                      .map(
                        (s) =>
                          `${s.percent}% / ${s.days}d (−${s.discountFormatted} ${report.currency} → ${s.payableWithSkontoFormatted} ${report.currency})`
                      )
                      .join(' · ')}
                  </div>
                )}
              </div>
            </div>

            {report.verdict === 'PASS' && !report.fraudRisk && (!hashChecked || hashMatches) && (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-300 bg-amber-50/80 p-5 text-xs text-neutral-900">
                <div className="space-y-0.5">
                  <div className="font-semibold text-neutral-950">
                    {de
                      ? 'Beleg geprüft — eigene kostenlose ZUGFeRD-Rechnung in 30 Sekunden erstellen'
                      : 'Invoice verified — create your own free ZUGFeRD invoice in 30 seconds'}
                  </div>
                  <p className="text-neutral-700">
                    {de
                      ? 'Inklusive XRechnung 3.0 XML, Skonto (BR-DE-18), goldenem Prüfsiegel und SHA-256-Nachweis — ohne Login, ohne Speicherung.'
                      : 'Includes XRechnung 3.0 XML, BR-DE-18 Skonto, golden verification seal, and SHA-256 fingerprint — no login, zero storage.'}
                  </p>
                </div>
                <a
                  href={de ? '/generate?lang=de' : '/generate'}
                  className="shrink-0 rounded-lg bg-emerald-800 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-900"
                >
                  {de ? 'Kostenlos erstellen →' : 'Create free invoice →'}
                </a>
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
                      {de ? 'Kryptografisch signierter Prüfnachweis ausgestellt' : 'Cryptographically signed verification receipt issued'}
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
                    <button
                      type="button"
                      disabled={verifyingReceipt}
                      onClick={() => void verifySignedReceipt(report.receipt, false)}
                      className="rounded-lg border border-neutral-300 bg-white px-3.5 py-2 text-xs font-semibold text-neutral-800 hover:bg-neutral-50"
                    >
                      {de ? 'Ed25519-Signatur prüfen' : 'Verify Ed25519 signature'}
                    </button>
                  </div>
                </div>
                {pdfError && (
                  <p className="font-mono text-xs text-red-700">{pdfError}</p>
                )}
                <div className="rounded bg-neutral-950 p-3 font-mono text-[11px] text-emerald-100 space-y-1 overflow-x-auto">
                  <div>Issuer: {report.receipt.issuer} | kid: {report.receipt.signature.kid} | Alg: Ed25519</div>
                  <div>Payload SHA-256: {report.receipt.signature.payloadSha256}</div>
                  <div>
                    JWKS:{' '}
                    <a href="/.well-known/openbeleg-jwks.json" className="text-amber-300 underline">
                      {report.receipt.jwksUrl}
                    </a>
                  </div>
                </div>
                {receiptVerifyResult && (
                  <p className={`text-xs font-semibold ${receiptVerifyResult.valid ? 'text-emerald-800' : 'text-red-700'}`}>
                    {receiptVerifyResult.valid
                      ? de
                        ? `✓ Ed25519-Signatur gültig (Schlüssel ${receiptVerifyResult.kid}) — Prüfnachweis unverändert.`
                        : `✓ Ed25519 signature valid (key ${receiptVerifyResult.kid}) — receipt intact.`
                      : `✗ Ungültig: ${receiptVerifyResult.reason}`}
                  </p>
                )}
              </div>
            )}

            <div className="rounded-xl border bg-white p-5 shadow-sm">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-700">
                {de ? 'Einzelprüfungen' : 'Individual checks'}
              </h3>
              <ul className="mt-3 divide-y text-xs">
                {report.checks.map((c) => (
                  <li key={c.code} className="flex flex-wrap items-baseline justify-between gap-2 py-2.5">
                    <span>
                      <strong className="uppercase">{c.status}</strong> · {c.title} — <span className="text-neutral-600">{c.detail}</span>
                    </span>
                    <span className="font-mono text-[11px] text-neutral-400">{c.code}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-neutral-200 bg-white p-4 text-xs text-neutral-700">
              {de ? 'Prüfregeln, Grenzen und White-Label-Optionen offen einsehen:' : 'Inspect open verification criteria, scope limits, and white-label options:'}{' '}
              <a href={criteriaHref} className="font-semibold text-emerald-800 underline">
                {de ? 'Prüfkriterien & Siegel →' : 'Criteria & Seal →'}
              </a>{' '}
              ·{' '}
              <a href={de ? '/generate?lang=de' : '/generate'} className="font-semibold text-emerald-800 underline">
                {de ? 'Eigene E-Rechnung erstellen →' : 'Generate e-invoice →'}
              </a>
            </div>
          </section>
        )}

        <details open={Boolean(qrReceiptId)} className="rounded-xl border bg-white p-5 shadow-sm">
          <summary className="cursor-pointer text-xs font-semibold text-neutral-800">
            {de
              ? 'Vorhandenen Ed25519-Prüfnachweis (.pdf-Prüfbericht oder .json) gegenprüfen'
              : 'Verify an existing Ed25519 receipt (.pdf report or .json)'}
          </summary>
          <div className="mt-4 space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-neutral-700">
                {de
                  ? 'Prüfbericht-PDF (mit eingebettetem openbeleg-receipt.json) oder .json-Datei hochladen'
                  : 'Upload a PDF verification report (with embedded openbeleg-receipt.json) or .json file'}
              </span>
              <input
                type="file"
                accept=".pdf,.json,application/pdf,application/json"
                onChange={(e) => void verifyReceiptFileUpload(e.target.files?.[0] ?? null)}
                className="block w-full rounded-md border border-neutral-300 bg-neutral-50 px-3 py-2 text-xs file:mr-3 file:rounded file:border-0 file:bg-neutral-900 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
              />
            </label>

            <textarea
              rows={4}
              value={pastedReceipt}
              onChange={(e) => setPastedReceipt(e.target.value)}
              placeholder='{"schema":"openbeleg.receipt.v1", ...}'
              className="w-full rounded-md border border-neutral-300 p-3 font-mono text-[11px]"
            />
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={verifyingReceipt || !pastedReceipt.trim()}
                onClick={() => {
                  try {
                    const parsed = JSON.parse(pastedReceipt);
                    void verifySignedReceipt(parsed, true);
                  } catch {
                    setPastedCheckResult({ valid: false, reason: 'INVALID_JSON_SYNTAX' });
                  }
                }}
                className="rounded-lg bg-neutral-900 px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-700 disabled:opacity-60"
              >
                {de ? 'JSON-Signatur prüfen' : 'Verify JSON signature'}
              </button>
              <a href="/.well-known/openbeleg-jwks.json" className="font-mono text-xs text-emerald-800 underline">
                /.well-known/openbeleg-jwks.json →
              </a>
            </div>
            {pastedCheckResult && (
              <div className={`rounded-lg border p-3 text-xs font-semibold ${pastedCheckResult.valid ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-red-300 bg-red-50 text-red-900'}`}>
                {pastedCheckResult.valid
                  ? `✓ Gültiger Ed25519-Prüfnachweis (${pastedCheckResult.receiptId} · Urteil: ${pastedCheckResult.verdict} · Beleg: ${pastedCheckResult.invoiceNumber} · kid: ${pastedCheckResult.kid}${pastedCheckResult.source === 'pdf_attachment' ? ' · aus PDF-Anhang' : ''})`
                  : `✗ Prüfung fehlgeschlagen: ${pastedCheckResult.reason}`}
              </div>
            )}
          </div>
        </details>
      </main>

      <SiteFooter locale={locale} brand={brand} />
    </div>
  );
}
