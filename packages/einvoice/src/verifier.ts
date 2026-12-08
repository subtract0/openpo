import {
  computeExactLineNetMinor,
  formatUnitPricePrecision,
  parseEn16931Document,
  sha256Iban,
  type CanonicalInvoice,
  type En16931SourceFormat,
} from './parser';
import { formatMicroUnits, formatMinorUnits } from './inspector';

export interface LocalVendorReference {
  status?: 'approved' | 'blocked' | 'pending';
  vatId?: string;
  iban?: string;
}

export interface LocalOrderLineReference {
  lineNumber: number; // Buyer PO line number (matches invoice BT-132)
  sku?: string | null;
  description?: string;
  qtyOrderedMicro: string | bigint;
  unitPriceMinor: string | bigint;
  qtyReceivedMicro?: string | bigint; // Cumulative accepted goods receipt
}

export interface LocalOrderReference {
  poNumber: string;
  currency?: string;
  lines?: LocalOrderLineReference[];
}

export interface LocalVerifyContext {
  approvedVendor?: LocalVendorReference;
  order?: LocalOrderReference;
  toleranceBps?: number; // Default 100 (= 1.00%)
}

export interface LocalVerificationFinding {
  gate: number;
  code: string;
  severity: 'pass' | 'warn' | 'fail';
  field: string;
  expected?: string;
  actual?: string;
  message: string;
  messageDe: string;
}

export interface LocalMatchedLine {
  invoiceLineId: string;
  matchedOrderLineNumber: number | null;
  matchMethod: 'bt132' | 'sku' | 'unmatched';
  qtyInvoiced: string;
  qtyReceived: string | null;
  unitPrice: string;
  expectedUnitPrice: string | null;
}

export interface LocalVerificationResult {
  ruleSetVersion: 'openpo-en16931-local-v1';
  decision: 'APPROVE_FOR_PAYMENT' | 'HOLD_FOR_REVIEW' | 'HALT_FRAUD_RISK' | 'REJECT_COMPLIANCE';
  payableMinor: string;
  payableFormatted: string;
  currency: string;
  invoice: {
    sourceFormat: En16931SourceFormat;
    profileUrn: string | null;
    invoiceNumber: string;
    invoiceTypeCode: string;
    isCreditNote: boolean;
    precedingInvoiceNumber: string | null;
    issueDate: string;
    poReferenceRaw: string | null;
    buyerReference: string | null;
    sellerVatId: string | null;
    sellerTaxNumber: string | null;
    buyerVatId: string | null;
    sellerIbanSha256Prefix: string | null;
    rawXmlSha256: string;
    netMinor: string;
    vatMinor: string;
    grossMinor: string;
    prepaidMinor: string;
    roundingMinor: string;
    duePayableMinor: string | null;
    vatBreakdown: Array<{
      categoryCode: string;
      ratePercent: string | null;
      taxableAmountFormatted: string;
      taxAmountFormatted: string;
      exemptionReason: string | null;
      exemptionReasonCode: string | null;
    }>;
    skontoTerms: Array<{
      days: number;
      percent: string;
      discountMinor: string;
      discountFormatted: string;
      payableWithSkontoMinor: string;
      payableWithSkontoFormatted: string;
    }>;
  };
  matchedLines: LocalMatchedLine[];
  findings: LocalVerificationFinding[];
}

const absBigInt = (v: bigint) => (v < 0n ? -v : v);

function toBigInt(raw: string | bigint): bigint {
  return typeof raw === 'bigint' ? raw : BigInt(raw);
}

function roundHalfUpLineNet(qtyMicro: bigint, unitPriceMinor: bigint): bigint {
  const prod = qtyMicro * unitPriceMinor;
  const neg = prod < 0n;
  const abs = neg ? -prod : prod;
  const rounded = (abs + 500_000n) / 1_000_000n;
  return neg ? -rounded : rounded;
}

/**
 * Stateless, zero-database EN 16931 3-way invoice & IBAN-fraud verifier.
 * Give it an invoice (XRechnung UBL/CII XML or ZUGFeRD PDF) plus optional approved vendor,
 * purchase order, and goods receipt data; get back the deterministic payout decision,
 * exact BT-115 due payable amount, line pairing, and bilingual findings.
 */
export async function verifyInvoiceLocally(
  bytes: Uint8Array,
  mimeType: string,
  context: LocalVerifyContext = {}
): Promise<LocalVerificationResult> {
  const inv = await parseEn16931Document(bytes, mimeType);
  return evaluateInvoiceLocally(inv, context);
}

export function evaluateInvoiceLocally(
  inv: CanonicalInvoice,
  context: LocalVerifyContext = {}
): LocalVerificationResult {
  const findings: LocalVerificationFinding[] = [];
  const matchedLines: LocalMatchedLine[] = [];
  const isCreditNote = inv.invoiceTypeCode === '381';
  const isCorrectedInvoice = inv.invoiceTypeCode === '384';
  const toleranceBps = BigInt(Math.max(0, Math.min(2500, Math.round(context.toleranceBps ?? 100))));

  let fraudRisk = false;
  let complianceFailed = false;
  let holdForReview = false;

  // ── Gate 0: EN 16931 mandatory addresses & BigInt arithmetic ───────────────
  if (inv.sellerPostalCountry && inv.buyerPostalCountry) {
    findings.push({
      gate: 0,
      code: 'BR_08_10_POSTAL_ADDRESSES',
      severity: 'pass',
      field: 'postalAddress',
      message: `Seller (${inv.sellerPostalCountry}) and buyer (${inv.buyerPostalCountry}) postal countries present.`,
      messageDe: `Verkäufer- (${inv.sellerPostalCountry}) und Käufer-Ländercode (${inv.buyerPostalCountry}) vorhanden.`,
    });
  } else {
    complianceFailed = true;
    findings.push({
      gate: 0,
      code: 'BR_08_10_POSTAL_ADDRESSES',
      severity: 'fail',
      field: !inv.sellerPostalCountry ? 'sellerAddress.countryCode' : 'buyerAddress.countryCode',
      message: 'Missing mandatory seller or buyer postal country code (BR-08 / BR-10).',
      messageDe: 'Pflichtangabe zur Postanschrift von Verkäufer oder Käufer fehlt (BR-08 / BR-10).',
    });
  }

  const lineSum = inv.lines.reduce((acc, l) => acc + l.lineNetMinor, 0n);
  const expectedNet = lineSum - inv.docAllowancesMinor + inv.docChargesMinor;
  if (absBigInt(inv.totalNetMinor - expectedNet) <= 1n) {
    findings.push({
      gate: 0,
      code: 'BR_CO_10_13_NET_SUM',
      severity: 'pass',
      field: 'totals.netMinor',
      message: `Header net (${formatMinorUnits(inv.totalNetMinor)} ${inv.currency}) reconciles with line sum.`,
      messageDe: `Nettosumme (${formatMinorUnits(inv.totalNetMinor)} ${inv.currency}) stimmt mit den Positionen überein.`,
    });
  } else {
    complianceFailed = true;
    findings.push({
      gate: 0,
      code: 'BR_CO_10_13_NET_SUM',
      severity: 'fail',
      field: 'totals.netMinor',
      expected: formatMinorUnits(expectedNet),
      actual: formatMinorUnits(inv.totalNetMinor),
      message: `Header net (${formatMinorUnits(inv.totalNetMinor)}) does not match line sum (${formatMinorUnits(expectedNet)}).`,
      messageDe: `Nettobetrag (${formatMinorUnits(inv.totalNetMinor)}) weicht von der Positionssumme (${formatMinorUnits(expectedNet)}) ab.`,
    });
  }

  // Pass 36 Gate 0b: Per-line EN 16931 arithmetic parity (including sub-cent BT-146/BT-149 & BG-27/BG-28)
  if (!isCreditNote && inv.lines.length > 0) {
    for (const line of inv.lines) {
      const lineAllow = line.lineAllowancesMinor ?? 0n;
      const lineCharge = line.lineChargesMinor ?? 0n;
      const calc =
        computeExactLineNetMinor(line.qtyInvoicedMicro, line.unitPriceMinor, line.unitPriceMicro) -
        lineAllow +
        lineCharge;
      if (absBigInt(line.lineNetMinor - calc) > 2n) {
        complianceFailed = true;
        findings.push({
          gate: 0,
          code: 'EN16931_LINE_MATH_MISMATCH',
          severity: 'fail',
          field: `lines[${line.invoiceLineId}].lineNetMinor`,
          expected: formatMinorUnits(calc),
          actual: formatMinorUnits(line.lineNetMinor),
          message: `Line ${line.invoiceLineId}: qty ${formatMicroUnits(line.qtyInvoicedMicro)} × ${formatUnitPricePrecision(line.unitPriceMinor, line.unitPriceMicro)} (adj. BG-27/28) = ${formatMinorUnits(calc)}, stated ${formatMinorUnits(line.lineNetMinor)}.`,
          messageDe: `Position ${line.invoiceLineId}: Menge ${formatMicroUnits(line.qtyInvoicedMicro)} × ${formatUnitPricePrecision(line.unitPriceMinor, line.unitPriceMicro)} (inkl. BG-27/28) = ${formatMinorUnits(calc)}, angegeben ${formatMinorUnits(line.lineNetMinor)}.`,
        });
      }
    }
  }

  const expectedGross = inv.totalNetMinor + inv.totalVatMinor;
  if (expectedGross === inv.totalGrossMinor) {
    findings.push({
      gate: 0,
      code: 'BR_CO_15_GROSS_MATH',
      severity: 'pass',
      field: 'totals.grossMinor',
      message: `Gross total (${formatMinorUnits(inv.totalGrossMinor)} ${inv.currency}) equals net + VAT.`,
      messageDe: `Bruttobetrag (${formatMinorUnits(inv.totalGrossMinor)} ${inv.currency}) entspricht Netto + USt.`,
    });
  } else {
    complianceFailed = true;
    findings.push({
      gate: 0,
      code: 'BR_CO_15_GROSS_MATH',
      severity: 'fail',
      field: 'totals.grossMinor',
      expected: formatMinorUnits(expectedGross),
      actual: formatMinorUnits(inv.totalGrossMinor),
      message: `Stated gross (${formatMinorUnits(inv.totalGrossMinor)}) differs from net + VAT (${formatMinorUnits(expectedGross)}).`,
      messageDe: `Angegebenes Brutto (${formatMinorUnits(inv.totalGrossMinor)}) weicht von Netto + USt (${formatMinorUnits(expectedGross)}) ab.`,
    });
  }

  const expectedDue = inv.totalGrossMinor - inv.prepaidMinor + inv.roundingMinor;
  if (inv.duePayableMinor !== null && inv.duePayableMinor === expectedDue && (isCreditNote || inv.prepaidMinor >= 0n)) {
    findings.push({
      gate: 0,
      code: 'BR_CO_16_DUE_PAYABLE',
      severity: 'pass',
      field: 'totals.duePayableMinor',
      message: `Due payable BT-115 (${formatMinorUnits(inv.duePayableMinor)} ${inv.currency}) matches gross − prepaid + rounding.`,
      messageDe: `Zahlbetrag BT-115 (${formatMinorUnits(inv.duePayableMinor)} ${inv.currency}) entspricht Brutto − Anzahlung + Rundung.`,
    });
  } else {
    complianceFailed = true;
    findings.push({
      gate: 0,
      code: 'BR_CO_16_DUE_PAYABLE',
      severity: 'fail',
      field: 'totals.duePayableMinor',
      expected: formatMinorUnits(expectedDue),
      actual: inv.duePayableMinor === null ? 'missing' : formatMinorUnits(inv.duePayableMinor),
      message: `Amount due (BT-115) is missing or does not equal gross − prepaid + rounding (${formatMinorUnits(expectedDue)}).`,
      messageDe: `Zahlbetrag (BT-115) fehlt oder weicht von Brutto − Anzahlung + Rundung (${formatMinorUnits(expectedDue)}) ab.`,
    });
  }

  // Gate 0b: BG-23 VAT breakdown sum reconciliation (BR-CO-14) + exemption & regime rules (BR-E / BR-AE)
  const vatBreakdown = inv.vatBreakdown ?? [];
  if (vatBreakdown.length > 0) {
    const bg23TaxableSum = vatBreakdown.reduce((acc, v) => acc + v.taxableAmountMinor, 0n);
    const bg23VatSum = vatBreakdown.reduce((acc, v) => acc + v.taxAmountMinor, 0n);
    if (absBigInt(bg23TaxableSum - inv.totalNetMinor) <= 1n && absBigInt(bg23VatSum - inv.totalVatMinor) <= 1n) {
      findings.push({
        gate: 0,
        code: 'BR_CO_14_VAT_BREAKDOWN_SUM',
        severity: 'pass',
        field: 'vatBreakdown',
        message: `${vatBreakdown.length} BG-23 VAT bucket(s) reconcile with header net (${formatMinorUnits(inv.totalNetMinor)}) and VAT (${formatMinorUnits(inv.totalVatMinor)} ${inv.currency}).`,
        messageDe: `${vatBreakdown.length} BG-23-Steueraufschlüsselung(en) stimmen mit Netto (${formatMinorUnits(inv.totalNetMinor)}) und USt. (${formatMinorUnits(inv.totalVatMinor)} ${inv.currency}) überein.`,
      });
    } else {
      complianceFailed = true;
      findings.push({
        gate: 0,
        code: 'BR_CO_14_VAT_BREAKDOWN_SUM',
        severity: 'fail',
        field: 'vatBreakdown',
        expected: `${formatMinorUnits(inv.totalNetMinor)} / ${formatMinorUnits(inv.totalVatMinor)}`,
        actual: `${formatMinorUnits(bg23TaxableSum)} / ${formatMinorUnits(bg23VatSum)}`,
        message: `BR-CO-14 mismatch: BG-23 sum (${formatMinorUnits(bg23TaxableSum)} net / ${formatMinorUnits(bg23VatSum)} VAT) differs from header BT-109/BT-110 (${formatMinorUnits(inv.totalNetMinor)} / ${formatMinorUnits(inv.totalVatMinor)} ${inv.currency}).`,
        messageDe: `BR-CO-14-Abweichung: BG-23-Summe (${formatMinorUnits(bg23TaxableSum)} Netto / ${formatMinorUnits(bg23VatSum)} USt.) weicht von Kopfsumme BT-109/BT-110 (${formatMinorUnits(inv.totalNetMinor)} / ${formatMinorUnits(inv.totalVatMinor)} ${inv.currency}) ab.`,
      });
    }
  }
  const specialVat = vatBreakdown.filter((v) => ['E', 'AE', 'K', 'G', 'O'].includes(v.categoryCode));
  if (specialVat.length > 0) {
    const failuresEn: string[] = [];
    const failuresDe: string[] = [];
    const summaryTags: string[] = [];
    for (const entry of specialVat) {
      const cat = entry.categoryCode;
      if (entry.taxAmountMinor !== 0n) {
        const rule = cat === 'E' ? 'BR-E-05' : cat === 'AE' ? 'BR-AE-05' : 'EN 16931';
        failuresEn.push(`Category ${cat} (${rule}) requires 0.00 VAT, found ${formatMinorUnits(entry.taxAmountMinor)} ${inv.currency}`);
        failuresDe.push(`Steuerkategorie ${cat} (${rule}) verlangt 0,00 USt., gefunden ${formatMinorUnits(entry.taxAmountMinor)} ${inv.currency}`);
      }
      if (!entry.exemptionReason && !entry.exemptionReasonCode) {
        const rule = cat === 'E' ? 'BR-E-10' : cat === 'AE' ? 'BR-AE-10' : 'EN 16931';
        failuresEn.push(`Category ${cat} (${rule}) requires VAT exemption reason (BT-120) or code (BT-121)`);
        failuresDe.push(`Steuerkategorie ${cat} (${rule}) verlangt Befreiungsgrund (BT-120) oder Code (BT-121)`);
      }
      if (cat === 'AE' || cat === 'K') {
        const rule = cat === 'AE' ? 'BR-AE-02' : 'BR-IC-02';
        if (!inv.sellerVatId) {
          failuresEn.push(`Category ${cat} (${rule}) requires Seller VAT ID (BT-31)`);
          failuresDe.push(`Steuerkategorie ${cat} (${rule}) verlangt Verkäufer-USt-IdNr. (BT-31)`);
        }
        if (!inv.buyerVatId) {
          failuresEn.push(`Category ${cat} (${rule}) requires Buyer VAT ID (BT-48)`);
          failuresDe.push(`Steuerkategorie ${cat} (${rule}) verlangt Käufer-USt-IdNr. (BT-48)`);
        }
      }
      summaryTags.push(
        `Kat. ${cat} (${formatMinorUnits(entry.taxableAmountMinor)} ${inv.currency} @ 0%${entry.exemptionReasonCode ? `, ${entry.exemptionReasonCode}` : ''})`
      );
    }
    if (failuresEn.length > 0) {
      complianceFailed = true;
      findings.push({
        gate: 0,
        code: 'VAT_EXEMPTION_AND_REGIME',
        severity: 'fail',
        field: 'vatBreakdown',
        message: `${failuresEn.join('; ')}.`,
        messageDe: `${failuresDe.join('; ')}.`,
      });
    } else {
      findings.push({
        gate: 0,
        code: 'VAT_EXEMPTION_AND_REGIME',
        severity: 'pass',
        field: 'vatBreakdown',
        message: `Validated BG-23 tax regime: ${summaryTags.join(' | ')}.`,
        messageDe: `BG-23 Steuerbefreiung geprüft: ${summaryTags.join(' | ')}.`,
      });
    }
  }

  // Gate 0c: XRechnung BR-DE-18 structured cash discount (Skonto)
  const skontoTerms = inv.skontoTerms ?? [];
  if (skontoTerms.length > 0) {
    const skontoSummaryEn = skontoTerms
      .map(
        (t) =>
          `${t.percent}% within ${t.days}d (-${formatMinorUnits(t.discountMinor)} ${inv.currency} -> ${formatMinorUnits(t.payableWithSkontoMinor)} ${inv.currency})`
      )
      .join('; ');
    const skontoSummaryDe = skontoTerms
      .map(
        (t) =>
          `${t.percent} % innerhalb von ${t.days} Tagen (-${formatMinorUnits(t.discountMinor)} ${inv.currency} -> ${formatMinorUnits(t.payableWithSkontoMinor)} ${inv.currency})`
      )
      .join('; ');
    findings.push({
      gate: 0,
      code: 'BR_DE_18_SKONTO',
      severity: 'pass',
      field: 'skontoTerms',
      message: `Machine-readable BR-DE-18 Skonto parsed: ${skontoSummaryEn}.`,
      messageDe: `Maschinenlesbares BR-DE-18-Skonto erkannt: ${skontoSummaryDe}.`,
    });
  }

  // ── Gate 1: Credit note (Type 381) & Corrected invoice (Type 384) handling ──
  if (isCreditNote || isCorrectedInvoice) {
    holdForReview = true;
    if (inv.precedingInvoiceNumber) {
      findings.push({
        gate: 1,
        code: isCreditNote ? 'CREDIT_NOTE_RECONCILIATION_REQUIRED' : 'CORRECTED_INVOICE_RECONCILIATION_REQUIRED',
        severity: 'warn',
        field: 'precedingInvoiceNumber',
        actual: inv.precedingInvoiceNumber,
        message: isCreditNote
          ? `Credit note (Type 381) references invoice ${inv.precedingInvoiceNumber}. Held for reconciliation; never wired as an outgoing payment.`
          : `Corrected invoice (Type 384) references invoice ${inv.precedingInvoiceNumber}. Held for reconciliation against the original booking.`,
        messageDe: isCreditNote
          ? `Gutschrift (Typ 381) bezieht sich auf Rechnung ${inv.precedingInvoiceNumber}. Zur Verrechnung zurückgehalten, keine automatische Auszahlung.`
          : `Rechnungskorrektur (Typ 384) bezieht sich auf Rechnung ${inv.precedingInvoiceNumber}. Zur Abstimmung gegen den Originalbeleg zurückgehalten.`,
      });
    } else {
      complianceFailed = true;
      findings.push({
        gate: 1,
        code: isCreditNote ? 'CREDIT_NOTE_MISSING_PRECEDING_INVOICE_REF' : 'CORRECTED_INVOICE_MISSING_PRECEDING_REF',
        severity: 'fail',
        field: 'precedingInvoiceNumber',
        expected: 'BT-25',
        actual: 'missing',
        message: `Document type ${inv.invoiceTypeCode} is missing the preceding invoice reference (BT-25).`,
        messageDe: `Belegart ${inv.invoiceTypeCode} enthält keinen Bezug zur Originalrechnung (BT-25).`,
      });
    }
  }

  // ── Gate 2: Approved vendor status, IBAN-swap BEC gate & VAT ID ────────────
  const vendor = context.approvedVendor;
  if (vendor) {
    if (vendor.status && vendor.status !== 'approved') {
      fraudRisk = true;
      findings.push({
        gate: 2,
        code: 'VENDOR_NOT_APPROVED',
        severity: 'fail',
        field: 'approvedVendor.status',
        expected: 'approved',
        actual: vendor.status,
        message: `Supplier status is "${vendor.status}". Payout halted until finance approves supplier master record.`,
        messageDe: `Lieferantenstatus ist „${vendor.status}“. Zahlung bis zur Freigabe der Stammdaten gestoppt.`,
      });
    }

    const expectedIbanClean = vendor.iban?.replace(/\s+/g, '').toUpperCase() ?? '';
    const isCreditTransfer = inv.paymentMeansCode === '58' || inv.paymentMeansCode === '30';
    if (expectedIbanClean) {
      if (!inv.sellerIbanHash) {
        fraudRisk = true;
        findings.push({
          gate: 2,
          code: 'CRITICAL_IBAN_MISSING',
          severity: 'fail',
          field: 'sellerIban',
          message: 'Invoice omits payment IBAN while an approved vendor IBAN is required (fail-closed).',
          messageDe: 'Rechnung enthält keine IBAN, obwohl eine freigegebene Lieferanten-IBAN erwartet wird.',
        });
      } else {
        const expectedHash = sha256Iban(expectedIbanClean);
        if (expectedHash === inv.sellerIbanHash) {
          findings.push({
            gate: 2,
            code: 'VENDOR_IBAN_VERIFIED',
            severity: 'pass',
            field: 'sellerIban',
            message: `Invoice IBAN fingerprint (${inv.sellerIbanHash.slice(0, 12)}…) matches approved vendor record.`,
            messageDe: `IBAN-Prüfsumme (${inv.sellerIbanHash.slice(0, 12)}…) stimmt mit freigegebener Lieferanten-IBAN überein.`,
          });
        } else {
          fraudRisk = true;
          findings.push({
            gate: 2,
            code: 'CRITICAL_IBAN_MISMATCH',
            severity: 'fail',
            field: 'sellerIban',
            expected: `${expectedHash.slice(0, 12)}…`,
            actual: `${inv.sellerIbanHash.slice(0, 12)}…`,
            message: 'PAYMENT HALTED: Invoice IBAN does not match approved vendor master record. Verify via known callback number.',
            messageDe: 'ZAHLUNG GESTOPPT: IBAN weicht von den freigegebenen Stammdaten ab. Rückruf über bekannte Nummer erforderlich.',
          });
        }
      }
    } else if (isCreditTransfer && !inv.sellerIbanHash) {
      fraudRisk = true;
      findings.push({
        gate: 2,
        code: 'CRITICAL_IBAN_MISSING',
        severity: 'fail',
        field: 'sellerIban',
        message: `SEPA/credit-transfer invoice (BT-81=${inv.paymentMeansCode}) contains no IBAN.`,
        messageDe: `Überweisungsrechnung (BT-81=${inv.paymentMeansCode}) enthält keine IBAN.`,
      });
    }

    const expectedVat = vendor.vatId?.replace(/\s+/g, '').toUpperCase() ?? '';
    if (expectedVat) {
      const actualVat = inv.sellerVatId?.replace(/\s+/g, '').toUpperCase() ?? '';
      const actualTaxNo = inv.sellerTaxNumber?.replace(/\s+/g, '').toUpperCase() ?? '';
      if (actualVat === expectedVat || (actualTaxNo && actualTaxNo === expectedVat)) {
        findings.push({
          gate: 2,
          code: 'VENDOR_VAT_VERIFIED',
          severity: 'pass',
          field: actualVat === expectedVat ? 'sellerVatId' : 'sellerTaxNumber',
          message: `Seller tax identifier (${expectedVat}) matches vendor record.`,
          messageDe: `Steuerkennung des Verkäufers (${expectedVat}) stimmt mit Stammdaten überein.`,
        });
      } else {
        holdForReview = true;
        findings.push({
          gate: 2,
          code: 'VENDOR_VAT_MISMATCH',
          severity: 'fail',
          field: 'sellerVatId',
          expected: expectedVat,
          actual: actualVat || actualTaxNo || 'missing',
          message: `Seller VAT/Tax ID (${actualVat || actualTaxNo || 'missing'}) does not match expected ${expectedVat}.`,
          messageDe: `USt-IdNr./Steuernummer (${actualVat || actualTaxNo || 'fehlt'}) weicht von ${expectedVat} ab.`,
        });
      }
    }
  }

  // ── Gate 3, 4 & 5: PO binding, strict BT-132 line match, goods receipt & price ──
  const order = context.order;
  if (order) {
    const expectedPo = order.poNumber.trim().toUpperCase();
    const actualPo = inv.poReferenceRaw?.trim().toUpperCase() ?? '';
    if (actualPo === expectedPo) {
      findings.push({
        gate: 3,
        code: 'PO_REFERENCE_MATCH',
        severity: 'pass',
        field: 'poReferenceRaw',
        message: `Invoice order reference (${inv.poReferenceRaw}) matches PO ${order.poNumber}.`,
        messageDe: `Bestellreferenz (${inv.poReferenceRaw}) stimmt mit Bestellung ${order.poNumber} überein.`,
      });
    } else {
      holdForReview = true;
      findings.push({
        gate: 3,
        code: 'PO_REFERENCE_MISMATCH',
        severity: 'fail',
        field: 'poReferenceRaw',
        expected: order.poNumber,
        actual: inv.poReferenceRaw ?? 'missing',
        message: `Expected PO ${order.poNumber}, invoice references ${inv.poReferenceRaw ?? 'none'}.`,
        messageDe: `Erwartete Bestellung ${order.poNumber}, Rechnung nennt ${inv.poReferenceRaw ?? 'keine'}.`,
      });
    }

    const expectedCurrency = (order.currency ?? inv.currency).trim().toUpperCase();
    if (inv.currency !== expectedCurrency) {
      holdForReview = true;
      findings.push({
        gate: 3,
        code: 'CURRENCY_MISMATCH',
        severity: 'fail',
        field: 'currency',
        expected: expectedCurrency,
        actual: inv.currency,
        message: `Invoice currency ${inv.currency} does not match order currency ${expectedCurrency}.`,
        messageDe: `Rechnungswährung ${inv.currency} weicht von Bestellwährung ${expectedCurrency} ab.`,
      });
    }

    if (order.lines && order.lines.length > 0 && !isCreditNote) {
      const byLineNo = new Map<number, LocalOrderLineReference>();
      const skuBuckets = new Map<string, LocalOrderLineReference[]>();
      for (const ol of order.lines) {
        byLineNo.set(ol.lineNumber, ol);
        const sku = ol.sku?.trim().toUpperCase();
        if (sku) {
          const list = skuBuckets.get(sku) ?? [];
          list.push(ol);
          skuBuckets.set(sku, list);
        }
      }

      let expectedMatchedNet = 0n;
      for (const line of inv.lines) {
        // Strict BT-132 pairing first; fallback ONLY to unique SKU; NEVER seller line ID (BT-126)
        let orderLine: LocalOrderLineReference | undefined;
        let matchMethod: LocalMatchedLine['matchMethod'] = 'unmatched';
        if (line.poLineRef !== null && byLineNo.has(line.poLineRef)) {
          orderLine = byLineNo.get(line.poLineRef);
          matchMethod = 'bt132';
        } else if (line.sku) {
          const candidates = skuBuckets.get(line.sku.trim().toUpperCase()) ?? [];
          if (candidates.length === 1) {
            orderLine = candidates[0];
            matchMethod = 'sku';
          }
        }

        if (!orderLine) {
          holdForReview = true;
          matchedLines.push({
            invoiceLineId: line.invoiceLineId,
            matchedOrderLineNumber: null,
            matchMethod: 'unmatched',
            qtyInvoiced: formatMicroUnits(line.qtyInvoicedMicro),
            qtyReceived: null,
            unitPrice: formatUnitPricePrecision(line.unitPriceMinor, line.unitPriceMicro),
            expectedUnitPrice: null,
          });
          findings.push({
            gate: 3,
            code: 'UNMATCHED_INVOICE_LINE',
            severity: 'fail',
            field: `lines[${line.invoiceLineId}]`,
            actual: `bt132=${line.poLineRef ?? 'null'}, sku=${line.sku ?? 'null'}`,
            message: `Invoice line ${line.invoiceLineId} could not be paired via BT-132 or unique SKU.`,
            messageDe: `Rechnungsposition ${line.invoiceLineId} konnte weder über BT-132 noch über eindeutige Artikelnummer zugeordnet werden.`,
          });
          continue;
        }

        const orderedMicro = toBigInt(orderLine.qtyOrderedMicro);
        const receivedMicro =
          orderLine.qtyReceivedMicro !== undefined ? toBigInt(orderLine.qtyReceivedMicro) : null;
        const expectedPriceMinor = toBigInt(orderLine.unitPriceMinor);

        matchedLines.push({
          invoiceLineId: line.invoiceLineId,
          matchedOrderLineNumber: orderLine.lineNumber,
          matchMethod,
          qtyInvoiced: formatMicroUnits(line.qtyInvoicedMicro),
          qtyReceived: receivedMicro !== null ? formatMicroUnits(receivedMicro) : null,
          unitPrice: formatUnitPricePrecision(line.unitPriceMinor, line.unitPriceMicro),
          expectedUnitPrice: formatMinorUnits(expectedPriceMinor),
        });

        // Gate 4: Goods receipt ceiling (or ordered quantity if no receipt provided)
        if (receivedMicro !== null && line.qtyInvoicedMicro > receivedMicro) {
          holdForReview = true;
          findings.push({
            gate: 4,
            code: 'QTY_EXCEEDS_RECEIPT',
            severity: 'fail',
            field: `lines[${line.invoiceLineId}].qty`,
            expected: `<= ${formatMicroUnits(receivedMicro)}`,
            actual: formatMicroUnits(line.qtyInvoicedMicro),
            message: `Line ${line.invoiceLineId}: invoiced quantity (${formatMicroUnits(line.qtyInvoicedMicro)}) exceeds accepted receipt (${formatMicroUnits(receivedMicro)}).`,
            messageDe: `Position ${line.invoiceLineId}: Berechnete Menge (${formatMicroUnits(line.qtyInvoicedMicro)}) übersteigt den Wareneingang (${formatMicroUnits(receivedMicro)}).`,
          });
        } else if (line.qtyInvoicedMicro > orderedMicro) {
          holdForReview = true;
          findings.push({
            gate: 4,
            code: 'QTY_EXCEEDS_ORDER',
            severity: 'fail',
            field: `lines[${line.invoiceLineId}].qty`,
            expected: `<= ${formatMicroUnits(orderedMicro)}`,
            actual: formatMicroUnits(line.qtyInvoicedMicro),
            message: `Line ${line.invoiceLineId}: invoiced quantity (${formatMicroUnits(line.qtyInvoicedMicro)}) exceeds ordered quantity (${formatMicroUnits(orderedMicro)}).`,
            messageDe: `Position ${line.invoiceLineId}: Berechnete Menge (${formatMicroUnits(line.qtyInvoicedMicro)}) übersteigt die Bestellmenge (${formatMicroUnits(orderedMicro)}).`,
          });
        } else {
          findings.push({
            gate: 4,
            code: 'LINE_QTY_VERIFIED',
            severity: 'pass',
            field: `lines[${line.invoiceLineId}].qty`,
            message: `Line ${line.invoiceLineId}: quantity (${formatMicroUnits(line.qtyInvoicedMicro)}) is within ${receivedMicro !== null ? 'receipt' : 'order'} limit.`,
            messageDe: `Position ${line.invoiceLineId}: Menge (${formatMicroUnits(line.qtyInvoicedMicro)}) liegt innerhalb des ${receivedMicro !== null ? 'Wareneingangs' : 'Bestellumfangs'}.`,
          });
        }

        // Gate 5: Unit price tolerance
        const priceDiff = line.unitPriceMinor - expectedPriceMinor;
        const maxPriceVariance = (absBigInt(expectedPriceMinor) * toleranceBps) / 10_000n;
        if (absBigInt(priceDiff) > maxPriceVariance) {
          holdForReview = true;
          findings.push({
            gate: 5,
            code: 'PRICE_VARIANCE',
            severity: 'fail',
            field: `lines[${line.invoiceLineId}].unitPrice`,
            expected: formatMinorUnits(expectedPriceMinor),
            actual: formatMinorUnits(line.unitPriceMinor),
            message: `Line ${line.invoiceLineId}: unit price (${formatMinorUnits(line.unitPriceMinor)}) exceeds tolerance vs PO price (${formatMinorUnits(expectedPriceMinor)}).`,
            messageDe: `Position ${line.invoiceLineId}: Einzelpreis (${formatMinorUnits(line.unitPriceMinor)}) überschreitet Toleranz gegenüber Bestellpreis (${formatMinorUnits(expectedPriceMinor)}).`,
          });
        } else {
          findings.push({
            gate: 5,
            code: 'LINE_PRICE_VERIFIED',
            severity: 'pass',
            field: `lines[${line.invoiceLineId}].unitPrice`,
            message: `Line ${line.invoiceLineId}: unit price (${formatMinorUnits(line.unitPriceMinor)}) matches PO within tolerance.`,
            messageDe: `Position ${line.invoiceLineId}: Einzelpreis (${formatMinorUnits(line.unitPriceMinor)}) liegt innerhalb der Toleranz.`,
          });
        }

        expectedMatchedNet += roundHalfUpLineNet(line.qtyInvoicedMicro, expectedPriceMinor);
      }

      if (matchedLines.every((m) => m.matchedOrderLineNumber !== null)) {
        const netDiff = inv.totalNetMinor - expectedMatchedNet;
        const maxNetVariance = (absBigInt(expectedMatchedNet) * toleranceBps) / 10_000n + 1n;
        if (absBigInt(netDiff) > maxNetVariance) {
          holdForReview = true;
          findings.push({
            gate: 5,
            code: 'HEADER_NET_VARIANCE',
            severity: 'fail',
            field: 'totals.netMinor',
            expected: formatMinorUnits(expectedMatchedNet),
            actual: formatMinorUnits(inv.totalNetMinor),
            message: `Header net (${formatMinorUnits(inv.totalNetMinor)}) deviates from matched PO net (${formatMinorUnits(expectedMatchedNet)}).`,
            messageDe: `Gesamtnetto (${formatMinorUnits(inv.totalNetMinor)}) weicht vom Bestellnetto (${formatMinorUnits(expectedMatchedNet)}) ab.`,
          });
        }
      }
    }
  }

  const decision: LocalVerificationResult['decision'] = fraudRisk
    ? 'HALT_FRAUD_RISK'
    : complianceFailed
      ? 'REJECT_COMPLIANCE'
      : holdForReview
        ? 'HOLD_FOR_REVIEW'
        : 'APPROVE_FOR_PAYMENT';

  const approvedPayable =
    decision === 'APPROVE_FOR_PAYMENT' && !isCreditNote && inv.duePayableMinor !== null && inv.duePayableMinor > 0n
      ? inv.duePayableMinor
      : 0n;

  return {
    ruleSetVersion: 'openpo-en16931-local-v1',
    decision,
    payableMinor: approvedPayable.toString(),
    payableFormatted: formatMinorUnits(approvedPayable),
    currency: inv.currency,
    invoice: {
      sourceFormat: inv.sourceFormat,
      profileUrn: inv.profileUrn,
      invoiceNumber: inv.invoiceNumber,
      invoiceTypeCode: inv.invoiceTypeCode,
      isCreditNote,
      precedingInvoiceNumber: inv.precedingInvoiceNumber,
      issueDate: inv.issueDate,
      poReferenceRaw: inv.poReferenceRaw,
      buyerReference: inv.buyerReference,
      sellerVatId: inv.sellerVatId,
      sellerTaxNumber: inv.sellerTaxNumber ?? null,
      buyerVatId: inv.buyerVatId ?? null,
      sellerIbanSha256Prefix: inv.sellerIbanHash ? inv.sellerIbanHash.slice(0, 16) : null,
      rawXmlSha256: inv.rawXmlSha256,
      netMinor: inv.totalNetMinor.toString(),
      vatMinor: inv.totalVatMinor.toString(),
      grossMinor: inv.totalGrossMinor.toString(),
      prepaidMinor: inv.prepaidMinor.toString(),
      roundingMinor: inv.roundingMinor.toString(),
      duePayableMinor: inv.duePayableMinor?.toString() ?? null,
      vatBreakdown: vatBreakdown.map((v) => ({
        categoryCode: v.categoryCode,
        ratePercent: v.ratePercent,
        taxableAmountFormatted: formatMinorUnits(v.taxableAmountMinor),
        taxAmountFormatted: formatMinorUnits(v.taxAmountMinor),
        exemptionReason: v.exemptionReason,
        exemptionReasonCode: v.exemptionReasonCode,
      })),
      skontoTerms: skontoTerms.map((s) => ({
        days: s.days,
        percent: s.percent,
        discountMinor: s.discountMinor.toString(),
        discountFormatted: formatMinorUnits(s.discountMinor),
        payableWithSkontoMinor: s.payableWithSkontoMinor.toString(),
        payableWithSkontoFormatted: formatMinorUnits(s.payableWithSkontoMinor),
      })),
    },
    matchedLines,
    findings,
  };
}
