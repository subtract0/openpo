import { parseEn16931Document } from './parser';
import { formatMinorUnits } from './inspector';
import type { VerificationBrand } from './receipt';
import {
  evaluateInvoiceLocally,
  type LocalOrderReference,
  type LocalVendorReference,
  type LocalVerificationResult,
} from './verifier';

export interface LocalBatchInvoiceInput {
  filename: string;
  bytes: Uint8Array;
  mimeType: string;
}

export interface LocalBatchVerifyContext {
  vendorsByVatId?: Record<string, LocalVendorReference>;
  ordersByPoNumber?: Record<string, LocalOrderReference>;
  defaultVendor?: LocalVendorReference;
  toleranceBps?: number;
}

export interface LocalBatchItemOutcome {
  filename: string;
  ok: boolean;
  parseError?: string;
  result?: LocalVerificationResult;
}

export interface LocalBatchVerificationResult {
  ruleSetVersion: 'openpo-en16931-local-v1';
  generatedAtIso: string;
  totals: {
    fileCount: number;
    approvedCount: number;
    holdCount: number;
    fraudCount: number;
    complianceFailCount: number;
    parseErrorCount: number;
    approvedPayableByCurrency: Record<string, { minor: string; formatted: string }>;
  };
  items: LocalBatchItemOutcome[];
}

function normalizeKey(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, '').toUpperCase();
}

/**
 * Verifies a batch of XRechnung XML / ZUGFeRD PDF invoices locally (zero database)
 * against a reference map of approved vendors (keyed by VAT ID) and purchase orders (keyed by PO #).
 */
export async function verifyInvoiceBatchLocally(
  files: LocalBatchInvoiceInput[],
  context: LocalBatchVerifyContext = {}
): Promise<LocalBatchVerificationResult> {
  const vendorsMap = new Map<string, LocalVendorReference>();
  for (const [k, v] of Object.entries(context.vendorsByVatId ?? {})) {
    vendorsMap.set(normalizeKey(k), v);
  }
  const ordersMap = new Map<string, LocalOrderReference>();
  for (const [k, v] of Object.entries(context.ordersByPoNumber ?? {})) {
    ordersMap.set(k.trim().toUpperCase(), v);
  }

  let approvedCount = 0;
  let holdCount = 0;
  let fraudCount = 0;
  let complianceFailCount = 0;
  let parseErrorCount = 0;
  const approvedByCurrency = new Map<string, bigint>();
  const items: LocalBatchItemOutcome[] = [];

  for (const file of files) {
    try {
      const parsed = await parseEn16931Document(file.bytes, file.mimeType);
      const vendor =
        (parsed.sellerVatId ? vendorsMap.get(normalizeKey(parsed.sellerVatId)) : undefined) ??
        (parsed.sellerTaxNumber ? vendorsMap.get(normalizeKey(parsed.sellerTaxNumber)) : undefined) ??
        context.defaultVendor;
      const order = parsed.poReferenceRaw
        ? ordersMap.get(parsed.poReferenceRaw.trim().toUpperCase())
        : undefined;

      const result = evaluateInvoiceLocally(parsed, {
        approvedVendor: vendor,
        order,
        toleranceBps: context.toleranceBps,
      });

      if (result.decision === 'APPROVE_FOR_PAYMENT') {
        approvedCount += 1;
        const cur = result.currency || 'EUR';
        approvedByCurrency.set(cur, (approvedByCurrency.get(cur) ?? 0n) + BigInt(result.payableMinor));
      } else if (result.decision === 'HALT_FRAUD_RISK') {
        fraudCount += 1;
      } else if (result.decision === 'REJECT_COMPLIANCE') {
        complianceFailCount += 1;
      } else {
        holdCount += 1;
      }

      items.push({ filename: file.filename, ok: true, result });
    } catch (err) {
      parseErrorCount += 1;
      items.push({
        filename: file.filename,
        ok: false,
        parseError: err instanceof Error ? err.message : 'PARSE_ERROR',
      });
    }
  }

  const approvedPayableByCurrency: Record<string, { minor: string; formatted: string }> = {};
  for (const [cur, minor] of approvedByCurrency.entries()) {
    approvedPayableByCurrency[cur] = {
      minor: minor.toString(),
      formatted: formatMinorUnits(minor),
    };
  }

  return {
    ruleSetVersion: 'openpo-en16931-local-v1',
    generatedAtIso: new Date().toISOString(),
    totals: {
      fileCount: files.length,
      approvedCount,
      holdCount,
      fraudCount,
      complianceFailCount,
      parseErrorCount,
      approvedPayableByCurrency,
    },
    items,
  };
}

function escHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Renders a standalone, zero-external-asset HTML verification report for finance review.
 */
export function renderBatchHtmlReport(
  batch: LocalBatchVerificationResult,
  locale: 'de' | 'en' = 'de',
  brand: VerificationBrand = 'openpo'
): string {
  const de = locale === 'de';
  const brandName = brand === 'openbeleg' ? 'OpenBeleg' : 'OpenPO';
  const brandUrl = brand === 'openbeleg' ? 'https://openbeleg.de/kriterien' : 'https://openpo.dev/trust';
  const currencySummary = Object.entries(batch.totals.approvedPayableByCurrency)
    .map(([cur, v]) => `${v.formatted} ${cur}`)
    .join(' · ') || '0.00 EUR';

  const rows = batch.items
    .map((item) => {
      if (!item.ok || !item.result) {
        return `<tr>
          <td><code>${escHtml(item.filename)}</code></td>
          <td><span class="badge fail">${de ? 'LESEFEHLER' : 'PARSE ERROR'}</span></td>
          <td>—</td>
          <td class="num">0.00</td>
          <td>${escHtml(item.parseError ?? 'Unknown error')}</td>
        </tr>`;
      }
      const r = item.result;
      const cls =
        r.decision === 'APPROVE_FOR_PAYMENT'
          ? 'ok'
          : r.decision === 'HALT_FRAUD_RISK'
            ? 'fraud'
            : r.decision === 'REJECT_COMPLIANCE'
              ? 'fail'
              : 'hold';
      const issueSummary = r.findings
        .filter((f) => f.severity !== 'pass')
        .map((f) => `<code>${escHtml(f.code)}</code>: ${escHtml(de ? f.messageDe : f.message)}`)
        .join('<br>') || (de ? 'Alle geprüften Regeln bestanden.' : 'All evaluated rules passed.');

      const taxMetaParts: string[] = [];
      if (r.invoice.sellerVatId) taxMetaParts.push(`BT-31 ${r.invoice.sellerVatId}`);
      if (r.invoice.sellerTaxNumber) taxMetaParts.push(`BT-32 ${r.invoice.sellerTaxNumber}`);
      if (r.invoice.buyerVatId) taxMetaParts.push(`BT-48 ${r.invoice.buyerVatId}`);
      const specialCats = (r.invoice.vatBreakdown ?? [])
        .filter((v) => ['E', 'AE', 'K', 'G', 'O'].includes(v.categoryCode))
        .map((v) => `<span class="tag">Kat. ${escHtml(v.categoryCode)}${v.exemptionReasonCode ? ` · ${escHtml(v.exemptionReasonCode)}` : ''}</span>`)
        .join(' ');
      const taxMetaHtml =
        taxMetaParts.length > 0 || specialCats
          ? `<br><small>${escHtml(taxMetaParts.join(' · '))}${taxMetaParts.length > 0 && specialCats ? ' ' : ''}${specialCats}</small>`
          : '';

      const skontoHtml =
        (r.invoice.skontoTerms ?? []).length > 0
          ? `<br><small class="skonto">${r.invoice.skontoTerms
              .map(
                (s) =>
                  `Skonto ${escHtml(s.percent)}%/${s.days}d → ${escHtml(s.payableWithSkontoFormatted)} ${escHtml(r.currency)}`
              )
              .join('<br>')}</small>`
          : '';

      return `<tr>
        <td><code>${escHtml(item.filename)}</code><br><small>${escHtml(r.invoice.invoiceNumber)} · BT-3 ${escHtml(r.invoice.invoiceTypeCode)}</small>${taxMetaHtml}</td>
        <td><span class="badge ${cls}">${escHtml(r.decision)}</span></td>
        <td>${escHtml(r.invoice.poReferenceRaw ?? '—')}</td>
        <td class="num"><strong>${escHtml(r.payableFormatted)} ${escHtml(r.currency)}</strong>${skontoHtml}</td>
        <td>${issueSummary}</td>
      </tr>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="${de ? 'de' : 'en'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escHtml(brandName)} · ${de ? 'Lokaler Rechnungsprüfbericht' : 'Local Invoice Batch Report'}</title>
<style>
body{margin:0 auto;max-width:1020px;padding:28px 20px 64px;font:15px/1.5 system-ui,sans-serif;color:#142620;background:#fff}
h1{font-size:1.9rem;margin:.2em 0}
small{color:#4d625a}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:18px 0 24px}
.kpi{border:1px solid #d4e0db;border-radius:10px;padding:12px 14px;background:#f8fbf9}
.kpi b{display:block;font-size:1.35rem;margin-top:4px}
table{width:100%;border-collapse:collapse;font-size:13.5px}
th,td{padding:10px 8px;border-bottom:1px solid #dce6e1;text-align:left;vertical-align:top}
th{font-size:11px;text-transform:uppercase;color:#4d625a;background:#f6faf8}
.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
code{font-size:12px;background:#eef3f1;padding:1px 4px;border-radius:3px}
.badge{display:inline-block;padding:2px 7px;border-radius:999px;font:700 11px/1.4 monospace}
.badge.ok{background:#d1fae5;color:#065f46}
.badge.hold{background:#fef3c7;color:#92400e}
.badge.fraud,.badge.fail{background:#fee2e2;color:#991b1b}
.tag{display:inline-block;padding:1px 5px;border-radius:4px;background:#e6f4ee;color:#0b5d44;font:600 11px/1.3 monospace}
.skonto{display:inline-block;margin-top:2px;color:#0b5d44;font-weight:600}
footer{margin-top:28px;padding-top:14px;border-top:1px solid #dce6e1;font-size:12px;color:#4d625a}
</style>
</head>
<body>
<small>${escHtml(brandName)} · ${escHtml(batch.ruleSetVersion)} · ${escHtml(batch.generatedAtIso)}</small>
<h1>${de ? 'Lokaler Rechnungsprüfbericht' : 'Local Invoice Batch Verification Report'}</h1>
<div class="kpis">
  <div class="kpi"><small>${de ? 'Belege geprüft' : 'Files checked'}</small><b>${batch.totals.fileCount}</b></div>
  <div class="kpi"><small>${de ? 'Freigegeben (BT-115)' : 'Approved (BT-115)'}</small><b>${batch.totals.approvedCount}</b></div>
  <div class="kpi"><small>${de ? 'Zur Klärung' : 'Hold for review'}</small><b>${batch.totals.holdCount}</b></div>
  <div class="kpi"><small>${de ? 'Compliance-Fehler' : 'Compliance fail'}</small><b>${batch.totals.complianceFailCount}</b></div>
  <div class="kpi"><small>${de ? 'Betrugs-/IBAN-Stopp' : 'Fraud / IBAN halt'}</small><b>${batch.totals.fraudCount}</b></div>
  <div class="kpi"><small>${de ? 'Freigegebener Zahlbetrag' : 'Approved payable'}</small><b>${escHtml(currencySummary)}</b></div>
</div>
<table>
  <thead>
    <tr>
      <th>${de ? 'Datei / Beleg' : 'File / Invoice'}</th>
      <th>${de ? 'Entscheidung' : 'Decision'}</th>
      <th>PO (BT-13)</th>
      <th class="num">${de ? 'Zahlbetrag' : 'Payable'}</th>
      <th>${de ? 'Befunde' : 'Findings'}</th>
    </tr>
  </thead>
  <tbody>
    ${rows}
  </tbody>
</table>
<footer>${
    de
      ? `Automatisierte technische EN-16931-Eigenprüfung (inkl. BG-23 Steuerbefreiung & BR-DE-18 Skonto) — kein amtliches oder akkreditiertes DAkkS-/eIDAS-/KoSIT-Drittzertifikat (§ 5a UWG). Offene Prüfkriterien: ${escHtml(brandUrl)}`
      : `Automated technical EN 16931 self-check (incl. BG-23 tax exemptions & BR-DE-18 Skonto) — not an accredited DAkkS/eIDAS/KoSIT third-party certification. Open criteria: ${escHtml(brandUrl)}`
  }</footer>
</body>
</html>`;
}
