'use client';

import { useEffect, useState, type ChangeEvent } from 'react';
import { useParams } from 'next/navigation';
import { buildXRechnungCiiXml } from '@openpo/einvoice/generator';

interface PoPortalPayload {
  is_demo: boolean;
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
  const [matchResult, setMatchResult] = useState<{
    status: string;
    invoice_number: string;
    reference_id?: string;
    is_demo?: boolean;
    exceptions?: Array<{ gate: number; code: string; invoice_line_id: string | null }>;
  } | null>(null);

  useEffect(() => {
    setPo(null);
    setError(null);
    setMatchResult(null);
    let ignored = false;
    fetch(`${apiBase}/portal/o/${token}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Invalid or expired PO link'))))
      .then((loaded: PoPortalPayload) => {
        if (!ignored) setPo(loaded);
      })
      .catch((e: Error) => { if (!ignored) setError(e.message); });
    return () => { ignored = true; };
  }, [apiBase, token]);

  async function handleAcknowledge() {
    try {
      const res = await fetch(`${apiBase}/portal/o/${token}/acknowledge`, { method: 'POST' });
      if (!res.ok) throw new Error('The purchase order changed. Refresh the page to see its current status.');
      const result = await res.json();
      if (po) setPo({ ...po, status: result.status });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Acknowledgement failed.');
    }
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
      if (data.status && (res.ok || (po?.is_demo && data.is_demo && res.status === 422))) setMatchResult(data);
      else setError(data.detail ?? data.error ?? `Upload failed (HTTP ${res.status}).`);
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

  async function handleDemoSimulate(mode: 'valid' | 'iban_fraud') {
    if (!po?.is_demo) return;
    setError(null);
    const stamp = crypto.randomUUID();
    try {
      const generated = buildXRechnungCiiXml({
        poNumber: po.po_number,
        buyerReference: po.po_number,
        buyerName: po.buyer_name,
        sellerName: po.vendor_name,
        sellerAddress: { street: 'Example Street 1', postalCode: '10115', city: 'Berlin', countryCode: 'DE' },
        buyerAddress: { street: 'Example Street 2', postalCode: '10117', city: 'Berlin', countryCode: 'DE' },
        buyerEmail: 'ap@buyer.example',
        sellerEmail: 'ar@supplier.example',
        sellerContactName: 'Demo Finance',
        sellerContactPhone: '+49 30 00000000',
        currency: po.currency,
        lines: po.lines.map((l) => ({
          poLineNumber: l.line_number_bt132,
          sku: l.sku,
          description: l.description,
          uomCode: l.uom_code,
          qtyMicro: l.qty_ordered_micro,
          unitPriceMinor: l.unit_price_minor,
          vatRateBps: l.vat_rate_bps,
        })),
        invoiceNumber: mode === 'valid' ? `DEMO-OK-${stamp}` : `DEMO-FRAUD-${stamp}`,
        sellerVatId: 'DE298765432',
        sellerIban:
          mode === 'valid'
            ? 'DE89370400440532013000'
            : 'DE02120300000000202051', // Swapped attacker IBAN -> Gate 2 CRITICAL_IBAN_MISMATCH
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

  const isDemoMode = po.is_demo;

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
                Sample invoices
              </div>
              <p className="text-xs text-emerald-950">
                Generate a sample invoice with fictional contact details for{' '}
                <code className="rounded bg-white px-1 py-0.5 font-mono">{po.po_number}</code> and see how the buyer reviews it.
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
              Submit matching sample
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={() => handleDemoSimulate('iban_fraud')}
              className="rounded-md border border-red-400 bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              Submit sample with a different IBAN
            </button>
          </div>
        </section>
      )}

      <section className="space-y-3 rounded-lg border bg-neutral-50 p-5">
        <h2 className="text-base font-semibold">Submit your invoice</h2>
        <p className="text-xs text-neutral-600">
          Upload XRechnung 3.0 (UBL/CII XML) or ZUGFeRD 2.4 / Factur-X PDF/A-3 referencing{' '}
          <code className="rounded bg-white px-1.5 py-0.5 font-mono">BT-13: {po.po_number}</code>.
          Use your accounting system to issue the invoice. The buyer reviews submitted invoices and controls payment.
        </p>

        <input
          type="file"
          accept=".xml,.pdf,application/xml,application/pdf"
          disabled={uploading}
          onChange={handleInvoiceUpload}
          className="block w-full text-sm file:mr-4 file:rounded-md file:border-0 file:bg-neutral-900 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white hover:file:bg-neutral-800"
        />

        {uploading && (
          <p className="text-xs text-neutral-600">Submitting invoice…</p>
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
                Open invoice checker →
              </a>
            </p>
          </div>
        )}

        {matchResult && (
          <section aria-live="polite" className="space-y-2 rounded-md border bg-white p-4 text-sm">
            <h2 className="font-semibold">
              {isDemoMode && matchResult.is_demo
                ? (matchResult.status === 'received_verified' ? 'Sample matched' : 'Sample held for review')
                : 'Invoice received'}
            </h2>
            <p>{matchResult.invoice_number} · {po.po_number}</p>
            {matchResult.reference_id && <p className="break-all font-mono text-xs">Reference: {matchResult.reference_id}</p>}
            {isDemoMode && matchResult.is_demo ? (
              <>
                {matchResult.exceptions?.map((e) => <p key={`${e.gate}-${e.code}-${e.invoice_line_id}`} className="text-xs">Check {e.gate}: {e.code}</p>)}
                <a href="/dashboard?autostart=demo" className="font-medium text-emerald-800 underline">Return to demo workspace</a>
              </>
            ) : <p className="text-xs text-neutral-600">Keep this reference for questions about the invoice. Contact the buyer for its payment status.</p>}
          </section>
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
            · Supplier invoice portal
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
              Explore a sample workspace →
            </a>
          </div>
        </footer>
      )}
    </main>
  );
}
