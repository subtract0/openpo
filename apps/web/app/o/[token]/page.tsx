'use client';

import { useEffect, useState, type ChangeEvent } from 'react';
import { useParams } from 'next/navigation';
import { buildXRechnungCiiXml } from '@openpo/einvoice/generator';

interface PoPortalPayload {
  buyer_name: string;
  vendor_name: string;
  po_number: string;
  currency: string;
  status: string;
  total_net_minor: string;
  powered_by: string | null;
  en16931_requirements: { bt13_order_reference: string; upload_endpoint: string };
  lines: Array<{
    line_number_bt132: number;
    sku: string | null;
    description: string;
    uom_code: string;
    qty_ordered_micro: string;
    unit_price_minor: string;
    line_net_minor: string;
    vat_rate_bps?: number;
  }>;
}

const fmtCents = (minorStr: string, currency: string) => {
  const n = BigInt(minorStr);
  const neg = n < 0n ? '-' : '';
  const abs = n < 0n ? -n : n;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  return `${neg}${whole}.${frac} ${currency}`;
};

const fmtMicroQty = (microStr: string) => {
  const n = BigInt(microStr);
  const whole = n / 1_000_000n;
  const rem = (n % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
  return rem ? `${whole}.${rem}` : `${whole}`;
};

export default function SupplierPoPortalPage() {
  const { token } = useParams<{ token: string }>();
  const apiBase = process.env.NEXT_PUBLIC_OPENPO_API_URL ?? 'http://localhost:8787';
  const [po, setPo] = useState<PoPortalPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [isDemoQuery, setIsDemoQuery] = useState(false);
  const [showPoFlip, setShowPoFlip] = useState(false);
  const [flipInvoiceNo, setFlipInvoiceNo] = useState('');
  const [flipVatId, setFlipVatId] = useState('');
  const [flipIban, setFlipIban] = useState('');
  const [flipBuyerRef, setFlipBuyerRef] = useState('');
  const [matchResult, setMatchResult] = useState<{
    outcome: string;
    fast_track_payment_approved: boolean;
    invoice_number?: string;
    exceptions?: Array<{ gate: number; code: string; invoice_line_id: string | null }>;
  } | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setIsDemoQuery(new URLSearchParams(window.location.search).get('demo') === '1');
    }
    fetch(`${apiBase}/portal/o/${token}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Invalid or expired PO link'))))
      .then((loaded: PoPortalPayload) => {
        setPo(loaded);
        const year = new Date().getUTCFullYear();
        const suffix = String(Math.floor(1000 + Math.random() * 9000));
        setFlipInvoiceNo(`INV-${year}-${suffix}`);
        setFlipBuyerRef(loaded.po_number);
        if (loaded.vendor_name === 'NordCloud Rechenzentrum GmbH') {
          setFlipVatId('DE298765432');
          setFlipIban('DE89370400440532013000');
        }
      })
      .catch((e: Error) => setError(e.message));
  }, [apiBase, token]);

  async function handleAcknowledge() {
    const res = await fetch(`${apiBase}/portal/o/${token}/acknowledge`, { method: 'POST' });
    if (res.ok && po) setPo({ ...po, status: 'acknowledged' });
  }

  async function submitInvoiceFile(file: File) {
    setUploading(true);
    setMatchResult(null);
    setError(null);
    const form = new FormData();
    form.append('invoice', file);
    try {
      const res = await fetch(`${apiBase}/portal/o/${token}/invoices`, {
        method: 'POST',
        body: form,
      });
      const data = await res.json();
      if (data.error) setError(`${data.error}: ${data.detail ?? ''}`.trim());
      else setMatchResult(data);
    } catch {
      setError('Upload failed — verify network connection.');
    } finally {
      setUploading(false);
    }
  }

  async function handleInvoiceUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    await submitInvoiceFile(file);
  }

  function buildPoFlipPayload(overrides?: {
    invoiceNumber?: string;
    sellerVatId?: string;
    sellerIban?: string;
  }) {
    if (!po) throw new Error('PO not loaded');
    return buildXRechnungCiiXml({
      invoiceNumber: overrides?.invoiceNumber ?? flipInvoiceNo,
      poNumber: po.po_number,
      buyerName: po.buyer_name,
      buyerReference: flipBuyerRef || po.po_number,
      sellerName: po.vendor_name,
      sellerVatId: overrides?.sellerVatId ?? flipVatId,
      sellerIban: overrides?.sellerIban ?? flipIban,
      currency: po.currency,
      lines: po.lines.map((l) => ({
        poLineNumber: l.line_number_bt132,
        sku: l.sku,
        description: l.description,
        uomCode: l.uom_code,
        qtyMicro: l.qty_ordered_micro,
        unitPriceMinor: l.unit_price_minor,
        vatRateBps: l.vat_rate_bps ?? 1900,
      })),
    });
  }

  async function handlePoFlipSubmit() {
    setError(null);
    try {
      const generated = buildPoFlipPayload();
      const file = new File([generated.xml], generated.filename, { type: 'application/xml' });
      await submitInvoiceFile(file);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Unable to generate XRechnung XML');
    }
  }

  function handlePoFlipDownload() {
    setError(null);
    try {
      const generated = buildPoFlipPayload();
      const blob = new Blob([generated.xml], { type: 'application/xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = generated.filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Unable to generate XRechnung XML');
    }
  }

  async function handleDemoSimulate(mode: 'valid' | 'iban_fraud') {
    if (!po) return;
    setError(null);
    const stamp = Date.now().toString().slice(-5);
    try {
      const generated = buildPoFlipPayload({
        invoiceNumber: mode === 'valid' ? `DEMO-OK-${stamp}` : `DEMO-FRAUD-${stamp}`,
        sellerVatId: 'DE298765432',
        sellerIban:
          mode === 'valid'
            ? 'DE89370400440532013000'
            : 'DE02120300000000202051', // Swapped attacker IBAN -> Gate 5 CRITICAL_IBAN_MISMATCH
      });
      const file = new File([generated.xml], generated.filename, { type: 'application/xml' });
      await submitInvoiceFile(file);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Demo simulation failed');
    }
  }

  if (error && !po) {
    return <main className="mx-auto max-w-2xl p-8 text-sm text-red-700">{error}</main>;
  }
  if (!po) {
    return (
      <main className="mx-auto max-w-2xl p-8 text-sm text-neutral-500">
        Loading Purchase Order…
      </main>
    );
  }

  const isDemoMode = isDemoQuery || po.vendor_name === 'NordCloud Rechenzentrum GmbH';

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-6 font-sans text-neutral-900">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
        <div>
          <p className="text-xs uppercase tracking-wider text-neutral-500">
            Purchase Order from {po.buyer_name}
          </p>
          <h1 className="text-2xl font-semibold">{po.po_number}</h1>
          <p className="text-sm text-neutral-600">Supplier: {po.vendor_name}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="rounded-full bg-neutral-100 px-3 py-1 text-xs font-medium uppercase">
            {po.status.replace('_', ' ')}
          </span>
          {po.status === 'issued' && (
            <button
              onClick={handleAcknowledge}
              className="rounded-md bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800"
            >
              Acknowledge PO
            </button>
          )}
        </div>
      </header>

      <section className="overflow-x-auto rounded-lg border">
        <table className="w-full text-left text-sm">
          <thead className="bg-neutral-50 text-xs uppercase text-neutral-500">
            <tr>
              <th className="px-4 py-2.5">BT-132 Line</th>
              <th className="px-4 py-2.5">Description</th>
              <th className="px-4 py-2.5 text-right">Qty</th>
              <th className="px-4 py-2.5 text-right">Unit Net</th>
              <th className="px-4 py-2.5 text-right">Line Net</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {po.lines.map((l) => (
              <tr key={l.line_number_bt132}>
                <td className="px-4 py-2.5 font-mono text-xs">{l.line_number_bt132}</td>
                <td className="px-4 py-2.5">
                  <div className="font-medium">{l.description}</div>
                  {l.sku && <div className="font-mono text-xs text-neutral-500">SKU: {l.sku}</div>}
                </td>
                <td className="px-4 py-2.5 text-right font-mono">
                  {fmtMicroQty(l.qty_ordered_micro)} {l.uom_code}
                </td>
                <td className="px-4 py-2.5 text-right font-mono">
                  {fmtCents(l.unit_price_minor, po.currency)}
                </td>
                <td className="px-4 py-2.5 text-right font-mono font-medium">
                  {fmtCents(l.line_net_minor, po.currency)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-neutral-50 font-semibold">
            <tr>
              <td colSpan={4} className="px-4 py-2.5 text-right">
                Total Net
              </td>
              <td className="px-4 py-2.5 text-right font-mono">
                {fmtCents(po.total_net_minor, po.currency)}
              </td>
            </tr>
          </tfoot>
        </table>
      </section>

      {isDemoMode && (
        <section className="space-y-3 rounded-lg border border-emerald-300 bg-emerald-50/80 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-mono text-[11px] font-bold uppercase text-emerald-800">
                1-Click Interactive Sandbox Simulator
              </div>
              <p className="text-xs text-emerald-950">
                No sample file needed — generate a live EN 16931 XRechnung 3.0 XML for{' '}
                <code className="rounded bg-white px-1 py-0.5 font-mono">{po.po_number}</code> and
                watch all 6 deterministic gates execute in real time.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={uploading}
              onClick={() => handleDemoSimulate('valid')}
              className="rounded-md bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              1-Click: Submit Valid XRechnung (Pass Match → Unlock SEPA/DATEV)
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={() => handleDemoSimulate('iban_fraud')}
              className="rounded-md border border-red-400 bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              1-Click: Simulate Hijacked IBAN Attack (Trigger Gate 5 Hold)
            </button>
          </div>
        </section>
      )}

      <section className="space-y-3 rounded-lg border bg-neutral-50 p-5">
        <h2 className="text-base font-semibold">Submit EN 16931 E-Invoice for Fast-Track Payment</h2>
        <p className="text-xs text-neutral-600">
          Upload XRechnung 3.0 (UBL/CII XML) or ZUGFeRD 2.4 / Factur-X PDF/A-3 referencing{' '}
          <code className="rounded bg-white px-1.5 py-0.5 font-mono">BT-13: {po.po_number}</code>.
          Invoices passing automated 3-way match enter the next payment batch immediately.
        </p>

        <input
          type="file"
          accept=".xml,.pdf,application/xml,application/pdf"
          disabled={uploading}
          onChange={handleInvoiceUpload}
          className="block w-full text-sm file:mr-4 file:rounded-md file:border-0 file:bg-neutral-900 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white hover:file:bg-neutral-800"
        />

        {/* Viral Self-Serve PO-Flip Generator (Zero Supplier Friction before Jan 1, 2027) */}
        <div className="rounded-md border border-neutral-200 bg-white p-3.5">
          <button
            type="button"
            onClick={() => setShowPoFlip((v) => !v)}
            className="flex w-full items-center justify-between text-left text-xs font-semibold text-neutral-900"
          >
            <span>
              No XRechnung software? 1-Click PO-Flip → Generate EN 16931 XRechnung 3.0 XML from this PO
            </span>
            <span className="font-mono text-neutral-500">{showPoFlip ? '− Hide' : '+ Open'}</span>
          </button>

          {showPoFlip && (
            <div className="mt-3 space-y-3 border-t pt-3 text-xs">
              <p className="text-neutral-600">
                Prefilled with all PO line items, exact BigInt totals, and{' '}
                <code className="font-mono">BT-13: {po.po_number}</code>. Generates a compliant
                XRechnung 3.0 CII XML directly in your browser.
              </p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="block font-medium text-neutral-700">Invoice Number (BT-1)</span>
                  <input
                    value={flipInvoiceNo}
                    onChange={(e) => setFlipInvoiceNo(e.target.value)}
                    placeholder="INV-2026-0001"
                    className="w-full rounded border px-2.5 py-1.5 font-mono text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block font-medium text-neutral-700">
                    Buyer Reference / Leitweg-ID (BT-10)
                  </span>
                  <input
                    value={flipBuyerRef}
                    onChange={(e) => setFlipBuyerRef(e.target.value)}
                    placeholder={po.po_number}
                    className="w-full rounded border px-2.5 py-1.5 font-mono text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block font-medium text-neutral-700">Seller VAT ID (USt-IdNr.)</span>
                  <input
                    value={flipVatId}
                    onChange={(e) => setFlipVatId(e.target.value)}
                    placeholder="DE298765432"
                    className="w-full rounded border px-2.5 py-1.5 font-mono text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block font-medium text-neutral-700">
                    Verified Payout IBAN (BT-84)
                  </span>
                  <input
                    value={flipIban}
                    onChange={(e) => setFlipIban(e.target.value)}
                    placeholder="DE89370400440532013000"
                    className="w-full rounded border px-2.5 py-1.5 font-mono text-xs"
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={uploading || !flipInvoiceNo.trim() || !flipIban.trim()}
                  onClick={handlePoFlipSubmit}
                  className="rounded-md bg-neutral-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-neutral-700 disabled:opacity-50"
                >
                  Generate &amp; Submit XRechnung Now
                </button>
                <button
                  type="button"
                  disabled={!flipInvoiceNo.trim() || !flipIban.trim()}
                  onClick={handlePoFlipDownload}
                  className="rounded-md border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-50"
                >
                  Download XRechnung 3.0 (.xml)
                </button>
              </div>
            </div>
          )}
        </div>

        {uploading && (
          <p className="text-xs text-neutral-600">Running 6-gate deterministic 3-way match…</p>
        )}
        {error && (
          <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            <p className="font-mono">{error}</p>
            <p className="mt-1 text-red-700">
              Need to inspect your XML/PDF math or BT-13 PO reference?{' '}
              <a
                href="https://openpo.dev/check"
                target="_blank"
                rel="noreferrer"
                className="font-semibold underline"
              >
                Run free stateless EN 16931 check →
              </a>
            </p>
          </div>
        )}

        {matchResult && (
          <div
            className={`rounded-md border p-4 text-xs ${
              matchResult.fast_track_payment_approved
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            <p className="font-semibold">
              {matchResult.fast_track_payment_approved
                ? `Matched (${matchResult.outcome}) — Fast-tracked for payment${matchResult.invoice_number ? ` (${matchResult.invoice_number})` : ''}`
                : `Exception Hold — Finance Review Required${matchResult.invoice_number ? ` (${matchResult.invoice_number})` : ''}`}
            </p>
            {matchResult.exceptions && matchResult.exceptions.length > 0 && (
              <ul className="mt-2 list-disc pl-4 font-mono">
                {matchResult.exceptions.map((ex, i) => (
                  <li key={i}>
                    Gate {ex.gate}: {ex.code}{' '}
                    {ex.invoice_line_id ? `(Line ${ex.invoice_line_id})` : ''}
                  </li>
                ))}
              </ul>
            )}
            {isDemoMode && (
              <p className="mt-2.5">
                <a
                  href="/dashboard"
                  className="inline-block rounded bg-neutral-900 px-3 py-1 font-semibold text-white hover:bg-neutral-700"
                >
                  {matchResult.fast_track_payment_approved
                    ? 'Open Dashboard → Export SEPA XML & DATEV CSV →'
                    : 'Open Dashboard → Inspect Fraud Hold Queue →'}
                </a>
              </p>
            )}
            {!matchResult.fast_track_payment_approved && (
              <p className="mt-2 text-[11px]">
                Validate your corrected XRechnung/ZUGFeRD file before re-uploading:{' '}
                <a
                  href="https://openpo.dev/check"
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold underline"
                >
                  openpo.dev/check →
                </a>
              </p>
            )}
          </div>
        )}

        <div className="pt-2 text-xs text-neutral-500">
          Using a billing agent? Machine-readable endpoint:{' '}
          <a
            href={`${apiBase}/portal/o/${token}?format=json`}
            className="font-mono underline"
            target="_blank"
            rel="noreferrer"
          >
            GET /portal/o/{token}?format=json
          </a>
        </div>
      </section>

      {po.powered_by && (
        <footer className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-center text-xs text-neutral-700">
          <div className="font-semibold text-neutral-900">
            Powered by{' '}
            <a
              href="https://openpo.dev"
              className="text-emerald-800 underline"
              target="_blank"
              rel="noreferrer"
            >
              OpenPO
            </a>{' '}
            — Free XRechnung 3.0 PO-Flip, Automated 3-Way Match &amp; IBAN-Fraud Guard
          </div>
          <div className="mt-1.5 flex flex-wrap items-center justify-center gap-4">
            <a
              href="https://openpo.dev/check"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-emerald-800 underline"
            >
              Free E-Invoice Checker
            </a>
            <a
              href="https://openpo.dev/dashboard?autostart=demo"
              target="_blank"
              rel="noreferrer"
              className="rounded bg-emerald-700 px-3 py-1 font-semibold text-white hover:bg-emerald-800"
            >
              Try 1-Click Live Demo / Get Your Own Portal Free →
            </a>
          </div>
        </footer>
      )}
    </main>
  );
}
