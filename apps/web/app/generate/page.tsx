'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { SiteNav } from '../_components/SiteNav';
import { SiteFooter } from '../_components/SiteFooter';

interface FieldIssue {
  field: string;
  code: string;
  btCode: string;
  rule: string;
  message: string;
  messageDe: string;
}

interface GeneratedResponse {
  ok: true;
  filename: string;
  invoiceTypeCode: '380' | '381' | '384';
  xml: string;
  totals: {
    netFormatted: string;
    vatFormatted: string;
    grossFormatted: string;
    prepaidFormatted: string;
    duePayableFormatted: string;
  };
  inspection: {
    verdict: string;
    invoiceNumber: string;
    sourceFormat: string;
    checks: Array<{ code: string; title: string; status: string; detail: string }>;
  };
}

interface FormState {
  invoiceNumber: string;
  docType: '380' | '381' | '384';
  creditNoteFor: string;
  issueDateIso: string;
  paymentTermsDays: string;
  poNumber: string;
  buyerReference: string;
  currency: string;
  prepaidEur: string;
  sellerName: string;
  sellerVatId: string;
  sellerIban: string;
  sellerContactName: string;
  sellerContactPhone: string;
  sellerEmail: string;
  sellerStreet: string;
  sellerPostalCode: string;
  sellerCity: string;
  sellerCountry: string;
  buyerName: string;
  buyerEmail: string;
  buyerStreet: string;
  buyerPostalCode: string;
  buyerCity: string;
  buyerCountry: string;
  lineDescription: string;
  lineQty: string;
  lineUnitPriceEur: string;
  lineVatPct: string;
}

const PRESETS: Record<'standard' | 'prepaid' | 'credit' | 'correction', FormState> = {
  standard: {
    invoiceNumber: 'MUSTER-001',
    docType: '380',
    creditNoteFor: '',
    issueDateIso: '2027-01-15',
    paymentTermsDays: '30',
    poNumber: 'PO-2027-001',
    buyerReference: 'PO-2027-001',
    currency: 'EUR',
    prepaidEur: '0.00',
    sellerName: 'Müller & Söhne GmbH & Co. KG',
    sellerVatId: 'DE298765432',
    sellerIban: 'DE89370400440532013000',
    sellerContactName: 'Buchhaltung',
    sellerContactPhone: '+49 30 000000',
    sellerEmail: 'rechnung@example.test',
    sellerStreet: 'Musterweg 1',
    sellerPostalCode: '10115',
    sellerCity: 'Berlin',
    sellerCountry: 'DE',
    buyerName: 'Nordlicht Handel GmbH',
    buyerEmail: 'einkauf@example.test',
    buyerStreet: 'Friedrichstr. 100',
    buyerPostalCode: '10117',
    buyerCity: 'Berlin',
    buyerCountry: 'DE',
    lineDescription: 'Wartung & Einrichtung (Standardposition)',
    lineQty: '1',
    lineUnitPriceEur: '100.00',
    lineVatPct: '19',
  },
  prepaid: {
    invoiceNumber: 'MUSTER-002',
    docType: '380',
    creditNoteFor: '',
    issueDateIso: '2027-01-18',
    paymentTermsDays: '14',
    poNumber: 'PO-2027-002',
    buyerReference: 'PO-2027-002',
    currency: 'EUR',
    prepaidEur: '100.00',
    sellerName: 'Müller & Söhne GmbH & Co. KG',
    sellerVatId: 'DE298765432',
    sellerIban: 'DE89370400440532013000',
    sellerContactName: 'Buchhaltung',
    sellerContactPhone: '+49 30 000000',
    sellerEmail: 'rechnung@example.test',
    sellerStreet: 'Musterweg 1',
    sellerPostalCode: '10115',
    sellerCity: 'Berlin',
    sellerCountry: 'DE',
    buyerName: 'Nordlicht Handel GmbH',
    buyerEmail: 'einkauf@example.test',
    buyerStreet: 'Friedrichstr. 100',
    buyerPostalCode: '10117',
    buyerCity: 'Berlin',
    buyerCountry: 'DE',
    lineDescription: 'Schlussrechnung nach Anzahlung (119 € − 100 € = 19 € offen)',
    lineQty: '1',
    lineUnitPriceEur: '100.00',
    lineVatPct: '19',
  },
  credit: {
    invoiceNumber: 'GS-001',
    docType: '381',
    creditNoteFor: 'MUSTER-001',
    issueDateIso: '2027-01-20',
    paymentTermsDays: '14',
    poNumber: 'PO-2027-001',
    buyerReference: 'PO-2027-001',
    currency: 'EUR',
    prepaidEur: '0.00',
    sellerName: 'Müller & Söhne GmbH & Co. KG',
    sellerVatId: 'DE298765432',
    sellerIban: 'DE89370400440532013000',
    sellerContactName: 'Buchhaltung',
    sellerContactPhone: '+49 30 000000',
    sellerEmail: 'rechnung@example.test',
    sellerStreet: 'Musterweg 1',
    sellerPostalCode: '10115',
    sellerCity: 'Berlin',
    sellerCountry: 'DE',
    buyerName: 'Nordlicht Handel GmbH',
    buyerEmail: 'einkauf@example.test',
    buyerStreet: 'Friedrichstr. 100',
    buyerPostalCode: '10117',
    buyerCity: 'Berlin',
    buyerCountry: 'DE',
    lineDescription: 'Gutschrift / Korrektur zu Rechnung MUSTER-001',
    lineQty: '1',
    lineUnitPriceEur: '20.00',
    lineVatPct: '19',
  },
  correction: {
    invoiceNumber: 'KORR-001',
    docType: '384',
    creditNoteFor: 'MUSTER-001',
    issueDateIso: '2027-01-22',
    paymentTermsDays: '14',
    poNumber: 'PO-2027-001',
    buyerReference: 'PO-2027-001',
    currency: 'EUR',
    prepaidEur: '0.00',
    sellerName: 'Müller & Söhne GmbH & Co. KG',
    sellerVatId: 'DE298765432',
    sellerIban: 'DE89370400440532013000',
    sellerContactName: 'Buchhaltung',
    sellerContactPhone: '+49 30 000000',
    sellerEmail: 'rechnung@example.test',
    sellerStreet: 'Musterweg 1',
    sellerPostalCode: '10115',
    sellerCity: 'Berlin',
    sellerCountry: 'DE',
    buyerName: 'Nordlicht Handel GmbH',
    buyerEmail: 'einkauf@example.test',
    buyerStreet: 'Friedrichstr. 100',
    buyerPostalCode: '10117',
    buyerCity: 'Berlin',
    buyerCountry: 'DE',
    lineDescription: 'Rechnungskorrektur (Typ 384) zu MUSTER-001',
    lineQty: '1',
    lineUnitPriceEur: '80.00',
    lineVatPct: '19',
  },
};

function decimalToScaledString(raw: string, decimals: number): string {
  const cleaned = raw.trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return cleaned;
  const [whole, frac = ''] = cleaned.split('.');
  const padded = frac.slice(0, decimals).padEnd(decimals, '0');
  return BigInt(whole + padded).toString();
}

export default function GenerateXRechnungPage() {
  const [locale, setLocale] = useState<'en' | 'de'>('de');
  const [form, setForm] = useState<FormState>(PRESETS.prepaid);
  const [loading, setLoading] = useState(false);
  const [issues, setIssues] = useState<FieldIssue[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<GeneratedResponse | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const lang = new URLSearchParams(window.location.search).get('lang');
      if (lang === 'en') setLocale('en');
      else if (lang === 'de') setLocale('de');
    }
  }, []);

  const de = locale === 'de';

  function updateField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function buildPayload(state: FormState) {
    return {
      invoiceNumber: state.invoiceNumber,
      documentType: state.docType,
      issueDateIso: state.issueDateIso,
      paymentTermsDays: Number(state.paymentTermsDays) || 30,
      poNumber: state.poNumber.trim() || undefined,
      buyerReference: state.buyerReference.trim() || undefined,
      currency: state.currency.trim().toUpperCase() || 'EUR',
      prepaidMinor: state.docType === '381' ? '0' : decimalToScaledString(state.prepaidEur || '0', 2),
      precedingInvoiceNumber: state.docType === '381' || state.docType === '384' ? state.creditNoteFor : undefined,
      sellerName: state.sellerName,
      sellerVatId: state.sellerVatId,
      sellerIban: state.sellerIban,
      sellerContactName: state.sellerContactName,
      sellerContactPhone: state.sellerContactPhone,
      sellerEmail: state.sellerEmail,
      sellerAddress: {
        street: state.sellerStreet,
        postalCode: state.sellerPostalCode,
        city: state.sellerCity,
        countryCode: state.sellerCountry,
      },
      buyerName: state.buyerName,
      buyerEmail: state.buyerEmail,
      buyerAddress: {
        street: state.buyerStreet,
        postalCode: state.buyerPostalCode,
        city: state.buyerCity,
        countryCode: state.buyerCountry,
      },
      lines: [
        {
          poLineNumber: state.poNumber.trim() ? 1 : undefined,
          description: state.lineDescription,
          qtyMicro: decimalToScaledString(state.lineQty || '0', 6),
          unitPriceMinor: decimalToScaledString(state.lineUnitPriceEur || '0', 2),
          vatRateBps: Math.round((Number(state.lineVatPct.replace(',', '.')) || 0) * 100),
        },
      ],
    };
  }

  async function submitForm(state: FormState) {
    setLoading(true);
    setIssues([]);
    setErrorMsg(null);
    setResult(null);
    setCopied(false);

    const payload = buildPayload(state);

    try {
      const res = await fetch('/api/generate-xrechnung', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        if (Array.isArray(data.issues)) setIssues(data.issues as FieldIssue[]);
        else setErrorMsg(data.code || data.error || 'GENERATION_FAILED');
      } else {
        setResult(data as GeneratedResponse);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  }

  function handlePreset(kind: 'standard' | 'prepaid' | 'credit' | 'correction') {
    const next = PRESETS[kind];
    setForm(next);
    void submitForm(next);
  }

  async function downloadZugferdPdf() {
    setLoading(true);
    setErrorMsg(null);
    setIssues([]);
    try {
      const res = await fetch('/api/generate-xrechnung', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...buildPayload(form), format: 'zugferd_pdf', locale }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (Array.isArray(data.issues)) setIssues(data.issues as FieldIssue[]);
        else setErrorMsg(data.code || data.error || 'PDF_GENERATION_FAILED');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${form.invoiceNumber.trim().replace(/[^A-Za-z0-9._-]+/g, '_') || 'invoice'}-zugferd.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void submitForm(form);
  }

  function downloadXml() {
    if (!result) return;
    const blob = new Blob([result.xml], { type: 'application/xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = result.filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copyXml() {
    if (!result) return;
    await navigator.clipboard.writeText(result.xml);
    setCopied(true);
  }

  return (
    <div lang={locale} className="min-h-screen bg-neutral-50 text-neutral-900">
      <SiteNav locale={locale} />
      <main className="mx-auto max-w-5xl space-y-8 px-5 py-10 sm:px-8">
        <header className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-3xl font-bold tracking-tight text-neutral-950">
              {de ? 'XRechnung 3.0 erstellen & prüfen' : 'Create & verify an XRechnung 3.0'}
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
              ? 'Erzeuge eine strukturierte XRechnung 3.0 (CII-XML) oder ein lesbares ZUGFeRD-Hybrid-PDF für Standardrechnungen (380), Schlussrechnungen mit Anzahlung (BT-113/BT-115), Gutschriften (381) oder Rechnungskorrekturen (384). Fehlende Pflichtfelder werden direkt auf das Eingabefeld zurückgeführt. Nichts wird gespeichert.'
              : 'Generate structured XRechnung 3.0 CII XML or a readable ZUGFeRD Hybrid PDF for standard invoices (380), final invoices after prepayment (BT-113/BT-115), credit notes (381), or corrected invoices (384). Missing mandatory fields map directly back to the exact input field. Nothing is stored.'}
          </p>
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-amber-300/80 bg-amber-50/60 px-4 py-3 text-xs text-neutral-800">
            <a href={de ? '/trust?lang=de' : '/trust'} className="shrink-0">
              <img
                src={`/api/badge?style=pill&lang=${locale}`}
                alt="Made with OpenPO — EN 16931 / XRechnung 3.0.2 & ZUGFeRD"
                width={255}
                height={39}
              />
            </a>
            <p className="flex-1 leading-relaxed">
              {de
                ? 'Kostenlose ZUGFeRD-PDFs tragen das goldene „Made with OpenPO“-Zeichen samt XML-SHA-256-Prüfsumme für die Empfängerprüfung unter openpo.dev/verify. '
                : 'Free ZUGFeRD PDFs carry the golden “Made with OpenPO” mark and XML SHA-256 fingerprint for instant recipient verification at openpo.dev/verify. '}
              <a href={de ? '/trust?lang=de' : '/trust'} className="font-semibold text-emerald-800 underline">
                {de ? 'Prüfkriterien & White-Label →' : 'Criteria & white-label →'}
              </a>
            </p>
          </div>
        </header>

        {/* 1-Click Presets */}
        <section className="rounded-xl border bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-800">
              {de ? 'Fertige Musterfälle (1 Klick)' : '1-click presets'}
            </h2>
            <span className="font-mono text-xs text-neutral-500">
              {de ? 'Fiktive Musterdaten · sofort herunterladbar' : 'Fictional sample records · instant XML download'}
            </span>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <button
              type="button"
              disabled={loading}
              onClick={() => handlePreset('standard')}
              className="rounded-lg border border-neutral-200 bg-neutral-50 p-4 text-left transition hover:border-emerald-800 hover:bg-white"
            >
              <div className="text-sm font-semibold text-neutral-900">
                {de ? 'Standardrechnung (380)' : 'Standard invoice (380)'}
              </div>
              <div className="mt-1 text-xs text-neutral-600">
                {de ? 'MUSTER-001 · 100,00 € netto · 119,00 € offen' : 'MUSTER-001 · €100.00 net · €119.00 due'}
              </div>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => handlePreset('prepaid')}
              className="rounded-lg border border-neutral-200 bg-neutral-50 p-4 text-left transition hover:border-emerald-800 hover:bg-white"
            >
              <div className="text-sm font-semibold text-neutral-900">
                {de ? 'Mit Anzahlung (BT-113/115)' : 'After prepayment (BT-113/115)'}
              </div>
              <div className="mt-1 text-xs text-neutral-600">
                {de ? 'MUSTER-002 · 119 € brutto − 100 € bezahlt = 19 € offen' : 'MUSTER-002 · €119 gross − €100 paid = €19 due'}
              </div>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => handlePreset('credit')}
              className="rounded-lg border border-neutral-200 bg-neutral-50 p-4 text-left transition hover:border-emerald-800 hover:bg-white"
            >
              <div className="text-sm font-semibold text-neutral-900">
                {de ? 'Gutschrift (381)' : 'Credit note (381)'}
              </div>
              <div className="mt-1 text-xs text-neutral-600">
                {de ? 'GS-001 · 23,80 € · Bezug MUSTER-001 (BT-25)' : 'GS-001 · €23.80 · Ref MUSTER-001 (BT-25)'}
              </div>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => handlePreset('correction')}
              className="rounded-lg border border-neutral-200 bg-neutral-50 p-4 text-left transition hover:border-emerald-800 hover:bg-white"
            >
              <div className="text-sm font-semibold text-neutral-900">
                {de ? 'Rechnungskorrektur (384)' : 'Corrected invoice (384)'}
              </div>
              <div className="mt-1 text-xs text-neutral-600">
                {de ? 'KORR-001 · 95,20 € · Bezug MUSTER-001 (BT-25)' : 'KORR-001 · €95.20 · Ref MUSTER-001 (BT-25)'}
              </div>
            </button>
          </div>
        </section>

        {/* Validation Issues */}
        {issues.length > 0 && (
          <section className="rounded-xl border border-red-300 bg-red-50 p-5">
            <h2 className="text-sm font-semibold text-red-900">
              {de ? `${issues.length} Pflichtfeld(er) prüfen:` : `Fix ${issues.length} field issue(s):`}
            </h2>
            <ul className="mt-3 space-y-2 text-xs text-red-950">
              {issues.map((issue, i) => (
                <li key={`${issue.field}-${i}`} className="flex flex-wrap items-baseline justify-between gap-2 border-t border-red-200 pt-2">
                  <span>
                    <strong className="font-mono">{issue.field}</strong> — {de ? issue.messageDe : issue.message}
                  </span>
                  <span className="font-mono text-[11px] text-red-700">
                    {issue.btCode} · {issue.rule}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-red-300 bg-red-50 p-4 font-mono text-xs text-red-900">
            {errorMsg}
          </div>
        )}

        {/* Result Card */}
        {result && (
          <section className="space-y-4 rounded-xl border border-emerald-300 bg-emerald-50/70 p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="font-mono text-xs uppercase text-emerald-800">
                  {result.filename} · BT-3 {result.invoiceTypeCode} · {result.inspection.verdict}
                </div>
                <h2 className="mt-1 text-xl font-bold text-emerald-950">
                  {de
                    ? `XRechnung 3.0 erzeugt · Zahlbetrag ${result.totals.duePayableFormatted} ${form.currency}`
                    : `XRechnung 3.0 ready · Amount due ${result.totals.duePayableFormatted} ${form.currency}`}
                </h2>
                <p className="mt-1 text-xs text-emerald-900">
                  {de
                    ? `Netto ${result.totals.netFormatted} · USt ${result.totals.vatFormatted} · Brutto ${result.totals.grossFormatted} · Anzahlung ${result.totals.prepaidFormatted}`
                    : `Net ${result.totals.netFormatted} · VAT ${result.totals.vatFormatted} · Gross ${result.totals.grossFormatted} · Prepaid ${result.totals.prepaidFormatted}`}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={downloadXml}
                  className="rounded-lg bg-emerald-800 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-900"
                >
                  {de ? 'XML herunterladen' : 'Download XML'}
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={downloadZugferdPdf}
                  className="rounded-lg bg-neutral-900 px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-700 disabled:opacity-60"
                >
                  {de ? 'ZUGFeRD-PDF herunterladen' : 'Download ZUGFeRD PDF'}
                </button>
                <button
                  type="button"
                  onClick={copyXml}
                  className="rounded-lg border border-emerald-800 bg-white px-4 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-50"
                >
                  {copied ? (de ? 'Kopiert' : 'Copied') : de ? 'XML kopieren' : 'Copy XML'}
                </button>
              </div>
            </div>
            <p className="text-xs text-emerald-900/80">
              {de
                ? 'Direkt über den OpenPO-Eingangsparser rückgeprüft (Syntax, Adresspflichtfelder und BigInt-Summen). Für verbindliche Freigaben zusätzlich mit dem offiziellen KoSIT-Validator und im Empfängersystem testen.'
                : 'Round-trip verified by OpenPO parser (syntax, mandatory postal fields, and exact BigInt math). Run the official KoSIT validator and receiver import test before production use.'}
            </p>
            <details className="rounded-lg border border-emerald-200 bg-white p-3">
              <summary className="cursor-pointer font-mono text-xs font-semibold text-neutral-700">
                {de ? 'Erzeugtes CII-XML anzeigen' : 'Inspect generated CII XML'}
              </summary>
              <pre className="mt-3 max-h-80 overflow-auto rounded bg-neutral-950 p-3 font-mono text-[11px] text-neutral-100">
                {result.xml}
              </pre>
            </details>
          </section>
        )}

        {/* Editable Form */}
        <form onSubmit={handleSubmit} className="space-y-6 rounded-xl border bg-white p-6 shadow-sm">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-800">
            {de ? 'Rechnungsdaten anpassen' : 'Edit invoice fields'}
          </h2>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-700">{de ? 'Rechnungsnummer (BT-1)' : 'Invoice # (BT-1)'}</span>
              <input value={form.invoiceNumber} onChange={(e) => updateField('invoiceNumber', e.target.value)} className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-700">{de ? 'Belegart (BT-3)' : 'Document type (BT-3)'}</span>
              <select value={form.docType} onChange={(e) => updateField('docType', e.target.value as '380' | '381' | '384')} className="w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-xs">
                <option value="380">{de ? '380 · Rechnung' : '380 · Commercial invoice'}</option>
                <option value="381">{de ? '381 · Gutschrift' : '381 · Credit note'}</option>
                <option value="384">{de ? '384 · Rechnungskorrektur' : '384 · Corrected invoice'}</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-700">{de ? 'Datum (BT-2)' : 'Issue date (BT-2)'}</span>
              <input value={form.issueDateIso} onChange={(e) => updateField('issueDateIso', e.target.value)} placeholder="2027-01-15" className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-700">
                {form.docType === '381' || form.docType === '384'
                  ? de ? 'Bezugsrechnung (BT-25)' : 'Original invoice (BT-25)'
                  : de ? 'Anzahlung in EUR (BT-113)' : 'Prepaid EUR (BT-113)'}
              </span>
              {form.docType === '381' || form.docType === '384' ? (
                <input value={form.creditNoteFor} onChange={(e) => updateField('creditNoteFor', e.target.value)} placeholder="MUSTER-001" className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
              ) : (
                <input value={form.prepaidEur} onChange={(e) => updateField('prepaidEur', e.target.value)} placeholder="0.00" className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
              )}
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-700">{de ? 'Käuferreferenz / Leitweg-ID (BT-10)' : 'Buyer reference / Leitweg-ID (BT-10)'}</span>
              <input value={form.buyerReference} onChange={(e) => updateField('buyerReference', e.target.value)} className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-700">{de ? 'Bestellnummer (BT-13, optional)' : 'Purchase order (BT-13, optional)'}</span>
              <input value={form.poNumber} onChange={(e) => updateField('poNumber', e.target.value)} className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-700">{de ? 'Zahlungsziel (Tage)' : 'Payment terms (days)'}</span>
              <input value={form.paymentTermsDays} onChange={(e) => updateField('paymentTermsDays', e.target.value)} className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
            </label>
          </div>

          <div className="grid gap-6 border-t pt-5 md:grid-cols-2">
            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-600">
                {de ? 'Verkäufer (BG-4 / BR-DE-2)' : 'Seller (BG-4 / BR-DE-2)'}
              </h3>
              <input value={form.sellerName} onChange={(e) => updateField('sellerName', e.target.value)} placeholder={de ? 'Firmenname' : 'Company name'} className="w-full rounded-md border border-neutral-300 px-3 py-2 text-xs" />
              <div className="grid grid-cols-2 gap-2">
                <input value={form.sellerVatId} onChange={(e) => updateField('sellerVatId', e.target.value)} placeholder="USt-IdNr. (DE…)" className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
                <input value={form.sellerIban} onChange={(e) => updateField('sellerIban', e.target.value)} placeholder="IBAN" className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input value={form.sellerContactName} onChange={(e) => updateField('sellerContactName', e.target.value)} placeholder={de ? 'Kontaktname' : 'Contact name'} className="rounded-md border border-neutral-300 px-3 py-2 text-xs" />
                <input value={form.sellerContactPhone} onChange={(e) => updateField('sellerContactPhone', e.target.value)} placeholder={de ? 'Telefon' : 'Phone'} className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
              </div>
              <input value={form.sellerEmail} onChange={(e) => updateField('sellerEmail', e.target.value)} placeholder="E-Mail (BT-34)" className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
              <input value={form.sellerStreet} onChange={(e) => updateField('sellerStreet', e.target.value)} placeholder={de ? 'Straße' : 'Street'} className="w-full rounded-md border border-neutral-300 px-3 py-2 text-xs" />
              <div className="grid grid-cols-3 gap-2">
                <input value={form.sellerPostalCode} onChange={(e) => updateField('sellerPostalCode', e.target.value)} placeholder="PLZ" className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
                <input value={form.sellerCity} onChange={(e) => updateField('sellerCity', e.target.value)} placeholder={de ? 'Ort' : 'City'} className="rounded-md border border-neutral-300 px-3 py-2 text-xs" />
                <input value={form.sellerCountry} onChange={(e) => updateField('sellerCountry', e.target.value)} placeholder="DE" className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-600">
                {de ? 'Käufer (BG-7)' : 'Buyer (BG-7)'}
              </h3>
              <input value={form.buyerName} onChange={(e) => updateField('buyerName', e.target.value)} placeholder={de ? 'Firmenname' : 'Company name'} className="w-full rounded-md border border-neutral-300 px-3 py-2 text-xs" />
              <input value={form.buyerEmail} onChange={(e) => updateField('buyerEmail', e.target.value)} placeholder="E-Mail (BT-49)" className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
              <input value={form.buyerStreet} onChange={(e) => updateField('buyerStreet', e.target.value)} placeholder={de ? 'Straße' : 'Street'} className="w-full rounded-md border border-neutral-300 px-3 py-2 text-xs" />
              <div className="grid grid-cols-3 gap-2">
                <input value={form.buyerPostalCode} onChange={(e) => updateField('buyerPostalCode', e.target.value)} placeholder="PLZ" className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
                <input value={form.buyerCity} onChange={(e) => updateField('buyerCity', e.target.value)} placeholder={de ? 'Ort' : 'City'} className="rounded-md border border-neutral-300 px-3 py-2 text-xs" />
                <input value={form.buyerCountry} onChange={(e) => updateField('buyerCountry', e.target.value)} placeholder="DE" className="rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
              </div>

              <h3 className="pt-2 text-xs font-semibold uppercase tracking-wide text-neutral-600">
                {de ? 'Rechnungsposition (BG-25)' : 'Line item (BG-25)'}
              </h3>
              <input value={form.lineDescription} onChange={(e) => updateField('lineDescription', e.target.value)} placeholder={de ? 'Beschreibung' : 'Description'} className="w-full rounded-md border border-neutral-300 px-3 py-2 text-xs" />
              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-neutral-500">{de ? 'Menge' : 'Qty'}</span>
                  <input value={form.lineQty} onChange={(e) => updateField('lineQty', e.target.value)} className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-neutral-500">{de ? 'Einzelpreis €' : 'Unit price €'}</span>
                  <input value={form.lineUnitPriceEur} onChange={(e) => updateField('lineUnitPriceEur', e.target.value)} className="w-full rounded-md border border-neutral-300 px-3 py-2 font-mono text-xs" />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-neutral-500">{de ? 'USt %' : 'VAT %'}</span>
                  <select value={form.lineVatPct} onChange={(e) => updateField('lineVatPct', e.target.value)} className="w-full rounded-md border border-neutral-300 bg-white px-3 py-2 font-mono text-xs">
                    <option value="19">19 %</option>
                    <option value="7">7 %</option>
                    <option value="0">0 %</option>
                  </select>
                </label>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-4">
            <button
              type="submit"
              disabled={loading}
              className="rounded-lg bg-emerald-800 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-900 disabled:opacity-60"
            >
              {loading
                ? de ? 'Erzeuge & prüfe…' : 'Generating & checking…'
                : de ? 'XRechnung 3.0 erzeugen' : 'Generate XRechnung 3.0'}
            </button>
            <div className="flex flex-wrap gap-4 text-xs text-neutral-600">
              <a href={de ? '/check?lang=de' : '/check'} className="font-semibold text-emerald-800 underline">
                {de ? 'Vorhandene Rechnung prüfen →' : 'Check an existing invoice →'}
              </a>
              <a href="/developers" className="font-semibold text-neutral-800 underline">
                {de ? 'Lokale Bibliothek & CLI →' : 'Local library & CLI →'}
              </a>
            </div>
          </div>
        </form>
      </main>
      <SiteFooter locale={locale} />
    </div>
  );
}
