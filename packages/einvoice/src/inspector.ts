import { PDFDocument, StandardFonts } from 'pdf-lib';
import {
  parseEn16931Document,
  sha256Iban,
  decimalToScaledBigInt,
  type CanonicalInvoice,
  type En16931SourceFormat,
} from './parser';

export type InspectionCheckStatus = 'pass' | 'warn' | 'fail' | 'skipped';

export interface InspectionCheck {
  code: string;
  title: string;
  status: InspectionCheckStatus;
  detail: string;
}

export interface InspectInvoiceOptions {
  expectedIban?: string;
  expectedPoNumber?: string;
  expectedNetEur?: string;
  expectedGrossEur?: string;
  tolerancePct?: number;
}

export interface InvoiceInspectionReport {
  verdict: 'PASS' | 'PASS_WITH_WARNINGS' | 'HALT_FRAUD_RISK' | 'FAIL_COMPLIANCE';
  fraudRisk: boolean;
  sourceFormat: En16931SourceFormat;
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
  sellerTaxNumber: string | null;
  buyerVatId: string | null;
  sellerIbanSha256Prefix: string | null;
  rawXmlSha256: string;
  embeddedXmlSha256: string;
  vatBreakdown: Array<{
    categoryCode: string;
    ratePercent: string | null;
    taxableAmountMinor: string;
    taxableAmountFormatted: string;
    taxAmountMinor: string;
    taxAmountFormatted: string;
    exemptionReason: string | null;
    exemptionReasonCode: string | null;
  }>;
  skontoTerms: Array<{
    days: number;
    percent: string;
    basisMinor: string;
    basisFormatted: string;
    discountMinor: string;
    discountFormatted: string;
    payableWithSkontoMinor: string;
    payableWithSkontoFormatted: string;
  }>;
  totals: {
    netMinor: string;
    netFormatted: string;
    vatMinor: string;
    vatFormatted: string;
    grossMinor: string;
    grossFormatted: string;
    prepaidMinor: string;
    prepaidFormatted: string;
    roundingMinor: string;
    duePayableMinor: string | null;
    duePayableFormatted: string;
    allowancesMinor: string;
    chargesMinor: string;
  };
  unverifiedChecks: string[];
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

export function formatMinorUnits(minor: bigint): string {
  const neg = minor < 0n;
  const abs = neg ? -minor : minor;
  const whole = abs / 100n;
  const cents = (abs % 100n).toString().padStart(2, '0');
  return `${neg ? '-' : ''}${whole.toString()}.${cents}`;
}

export function formatMicroUnits(micro: bigint): string {
  const neg = micro < 0n;
  const abs = neg ? -micro : micro;
  const whole = abs / 1_000_000n;
  const frac = (abs % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
  return `${neg ? '-' : ''}${whole.toString()}${frac ? `.${frac}` : ''}`;
}

function roundHalfUpLineNet(qtyMicro: bigint, unitPriceMinor: bigint): bigint {
  const prod = qtyMicro * unitPriceMinor;
  const neg = prod < 0n;
  const abs = neg ? -prod : prod;
  const rounded = (abs + 500_000n) / 1_000_000n;
  return neg ? -rounded : rounded;
}

function evaluateChecks(
  inv: CanonicalInvoice,
  options: InspectInvoiceOptions
): { checks: InspectionCheck[]; fraudRisk: boolean; complianceFailed: boolean } {
  const checks: InspectionCheck[] = [];
  let fraudRisk = false;
  let complianceFailed = false;

  // 1. Structured XML / hybrid PDF syntax pre-check (does not substitute full KoSIT Schematron certification)
  checks.push({
    code: 'EN16931_FORMAT',
    title: 'Structured E-Invoice Syntax Pre-Check (UBL / CII / Hybrid PDF)',
    status: 'pass',
    detail: `Parsed ${inv.sourceFormat} (${inv.profileUrn ?? 'profile URN not declared'}) with ${inv.lines.length} line item(s) using deterministic BigInt math. Note: syntax & core arithmetic check (not a KoSIT Schematron certification).`,
  });

  // 1b. CEN EN 16931 BR-08..BR-11 mandatory seller & buyer postal address check
  if (inv.sellerPostalCountry && inv.buyerPostalCountry) {
    checks.push({
      code: 'BR_08_10_POSTAL_ADDRESSES',
      title: 'EN 16931 BR-08 / BR-10 Seller & Buyer Postal Addresses',
      status: 'pass',
      detail: `Seller (${inv.sellerPostalCountry}) and Buyer (${inv.buyerPostalCountry}) postal address country codes are present.`,
    });
  } else {
    complianceFailed = true;
    const missing: string[] = [];
    if (!inv.sellerPostalCountry) missing.push('Seller PostalAddress / Country (BR-08/BR-09)');
    if (!inv.buyerPostalCountry) missing.push('Buyer PostalAddress / Country (BR-10/BR-11)');
    checks.push({
      code: 'BR_08_10_POSTAL_ADDRESSES',
      title: 'EN 16931 BR-08 / BR-10 Seller & Buyer Postal Addresses',
      status: 'fail',
      detail: `Missing mandatory EN 16931 postal address fields: ${missing.join(' and ')}.`,
    });
  }

  // 2. BR-CO-10: Sum of line net amounts - allowances + charges == header net
  const lineSumMinor = inv.lines.reduce((acc, l) => acc + l.lineNetMinor, 0n);
  const expectedHeaderNet = lineSumMinor - inv.docAllowancesMinor + inv.docChargesMinor;
  const netDiff = inv.totalNetMinor - expectedHeaderNet;
  const absNetDiff = netDiff < 0n ? -netDiff : netDiff;

  if (absNetDiff <= 1n) {
    checks.push({
      code: 'BR_CO_10_13_NET_SUM',
      title: 'BR-CO-10 / BR-CO-13 Line Sum Reconciliation',
      status: 'pass',
      detail: `Line sum (${formatMinorUnits(lineSumMinor)}) - allowances (${formatMinorUnits(inv.docAllowancesMinor)}) + charges (${formatMinorUnits(inv.docChargesMinor)}) matches header net ${formatMinorUnits(inv.totalNetMinor)} ${inv.currency}.`,
    });
  } else {
    complianceFailed = true;
    checks.push({
      code: 'BR_CO_10_13_NET_SUM',
      title: 'BR-CO-10 / BR-CO-13 Line Sum Reconciliation',
      status: 'fail',
      detail: `Header net (${formatMinorUnits(inv.totalNetMinor)}) does not equal line sum net (${formatMinorUnits(expectedHeaderNet)}): variance of ${formatMinorUnits(netDiff)} ${inv.currency}.`,
    });
  }

  // 3. Per-line EN 16931 math: (qty × unitPrice) - BG-27 line allowances + BG-28 line charges == BT-131 line net
  const suspiciousLines: string[] = [];
  let linesWithAllowancesOrCharges = 0;
  for (const line of inv.lines) {
    const lineAllow = line.lineAllowancesMinor ?? 0n;
    const lineCharge = line.lineChargesMinor ?? 0n;
    if (lineAllow !== 0n || lineCharge !== 0n) linesWithAllowancesOrCharges += 1;
    const calc = roundHalfUpLineNet(line.qtyInvoicedMicro, line.unitPriceMinor) - lineAllow + lineCharge;
    const diff = line.lineNetMinor - calc;
    const absDiff = diff < 0n ? -diff : diff;
    if (absDiff > 2n) {
      const adj =
        lineAllow !== 0n || lineCharge !== 0n
          ? ` − ${formatMinorUnits(lineAllow)} + ${formatMinorUnits(lineCharge)}`
          : '';
      suspiciousLines.push(
        `Line ${line.invoiceLineId}: qty ${formatMicroUnits(line.qtyInvoicedMicro)} × ${formatMinorUnits(line.unitPriceMinor)}${adj} = ${formatMinorUnits(calc)}, stated ${formatMinorUnits(line.lineNetMinor)}`
      );
    }
  }
  if (suspiciousLines.length === 0) {
    checks.push({
      code: 'LINE_UNIT_MATH',
      title: 'Deterministic Line Quantity × Unit Price Check (incl. BG-27/28)',
      status: 'pass',
      detail:
        linesWithAllowancesOrCharges > 0
          ? `All ${inv.lines.length} invoice line(s) reconcile within €0.02 rounding tolerance (including ${linesWithAllowancesOrCharges} line(s) with BG-27/BG-28 allowances or charges).`
          : `All ${inv.lines.length} invoice line(s) reconcile within €0.02 rounding tolerance.`,
    });
  } else {
    checks.push({
      code: 'LINE_UNIT_MATH',
      title: 'Deterministic Line Quantity × Unit Price Check (incl. BG-27/28)',
      status: 'warn',
      detail: `Line-level arithmetic difference: ${suspiciousLines.slice(0, 3).join('; ')}.`,
    });
  }

  // 4. BR-CO-15: Header Net + VAT == Gross
  const expectedGross = inv.totalNetMinor + inv.totalVatMinor;
  if (expectedGross === inv.totalGrossMinor) {
    checks.push({
      code: 'BR_CO_15_GROSS_MATH',
      title: 'BR-CO-15 Gross Total = Net + VAT',
      status: 'pass',
      detail: `${formatMinorUnits(inv.totalNetMinor)} + ${formatMinorUnits(inv.totalVatMinor)} VAT = ${formatMinorUnits(inv.totalGrossMinor)} ${inv.currency}.`,
    });
  } else {
    complianceFailed = true;
    checks.push({
      code: 'BR_CO_15_GROSS_MATH',
      title: 'BR-CO-15 Gross Total = Net + VAT',
      status: 'fail',
      detail: `Tampered or malformed total: Net (${formatMinorUnits(inv.totalNetMinor)}) + VAT (${formatMinorUnits(inv.totalVatMinor)}) = ${formatMinorUnits(expectedGross)}, but stated gross is ${formatMinorUnits(inv.totalGrossMinor)} ${inv.currency}.`,
    });
  }

  // 4b. BR-CO-16: Due Payable (BT-115) = Gross (BT-112) - Prepaid (BT-113) + Rounding (BT-114)
  const expectedDue = inv.totalGrossMinor - inv.prepaidMinor + inv.roundingMinor;
  const payableMatches = inv.duePayableMinor === expectedDue;
  if (!payableMatches) complianceFailed = true;
  checks.push({
    code: 'BR_CO_16_DUE_PAYABLE',
    title: 'Amount due = gross − prepaid + rounding',
    status: payableMatches ? 'pass' : 'fail',
    detail: inv.duePayableMinor === null ? 'Amount due (BT-115) is missing.' :
      `Stated ${formatMinorUnits(inv.duePayableMinor)} ${inv.currency}. Calculated ${formatMinorUnits(expectedDue)} ${inv.currency}.`,
  });

  // 4c. BG-23 VAT breakdown sum reconciliation (BR-CO-14) + VAT exemption & regime rules (BR-E / BR-AE)
  const vatBreakdown = inv.vatBreakdown ?? [];
  if (vatBreakdown.length > 0) {
    const bg23TaxableSum = vatBreakdown.reduce((acc, v) => acc + v.taxableAmountMinor, 0n);
    const bg23VatSum = vatBreakdown.reduce((acc, v) => acc + v.taxAmountMinor, 0n);
    const taxableDiff = bg23TaxableSum - inv.totalNetMinor;
    const vatDiff = bg23VatSum - inv.totalVatMinor;
    const absTaxableDiff = taxableDiff < 0n ? -taxableDiff : taxableDiff;
    const absVatDiff = vatDiff < 0n ? -vatDiff : vatDiff;
    if (absTaxableDiff <= 1n && absVatDiff <= 1n) {
      checks.push({
        code: 'BR_CO_14_VAT_BREAKDOWN_SUM',
        title: 'BR-CO-14 BG-23 VAT Breakdown Reconciliation',
        status: 'pass',
        detail: `${vatBreakdown.length} BG-23 VAT bucket(s) sum to ${formatMinorUnits(bg23TaxableSum)} net and ${formatMinorUnits(bg23VatSum)} VAT (${inv.currency}), matching BT-109 / BT-110.`,
      });
    } else {
      complianceFailed = true;
      checks.push({
        code: 'BR_CO_14_VAT_BREAKDOWN_SUM',
        title: 'BR-CO-14 BG-23 VAT Breakdown Reconciliation',
        status: 'fail',
        detail: `BG-23 sum (${formatMinorUnits(bg23TaxableSum)} taxable / ${formatMinorUnits(bg23VatSum)} VAT) does not match header BT-109/BT-110 (${formatMinorUnits(inv.totalNetMinor)} net / ${formatMinorUnits(inv.totalVatMinor)} VAT ${inv.currency}).`,
      });
    }
  }
  const specialVatCategories = vatBreakdown.filter((v) =>
    ['E', 'AE', 'K', 'G', 'O'].includes(v.categoryCode)
  );
  if (specialVatCategories.length > 0) {
    const vatFailures: string[] = [];
    const vatSummaries: string[] = [];
    for (const entry of specialVatCategories) {
      const cat = entry.categoryCode;
      if (entry.taxAmountMinor !== 0n) {
        vatFailures.push(
          `Category ${cat} (${cat === 'E' ? 'BR-E-05' : cat === 'AE' ? 'BR-AE-05' : 'EN 16931'}) requires 0.00 VAT, found ${formatMinorUnits(entry.taxAmountMinor)} ${inv.currency}`
        );
      }
      if (!entry.exemptionReason && !entry.exemptionReasonCode) {
        vatFailures.push(
          `Category ${cat} (${cat === 'E' ? 'BR-E-10' : cat === 'AE' ? 'BR-AE-10' : 'EN 16931'}) requires VAT exemption reason (BT-120) or code (BT-121)`
        );
      }
      if (cat === 'AE' || cat === 'K') {
        const rule = cat === 'AE' ? 'BR-AE-02' : 'BR-IC-02';
        if (!inv.sellerVatId) {
          vatFailures.push(`Category ${cat} (${rule}) requires Seller VAT ID (BT-31)`);
        }
        if (!inv.buyerVatId) {
          vatFailures.push(`Category ${cat} (${rule}) requires Buyer VAT ID (BT-48)`);
        }
      }
      const tags = [
        `${formatMinorUnits(entry.taxableAmountMinor)} ${inv.currency} @ 0%`,
        entry.exemptionReasonCode ? entry.exemptionReasonCode : null,
        entry.exemptionReason ? 'BT-120 present' : null,
        cat === 'AE' && inv.buyerVatId ? `Buyer ${inv.buyerVatId}` : null,
      ].filter(Boolean);
      vatSummaries.push(`Cat ${cat} (${tags.join('; ')})`);
    }
    if (vatFailures.length > 0) {
      complianceFailed = true;
      checks.push({
        code: 'VAT_EXEMPTION_AND_REGIME',
        title: 'BG-23 VAT Exemption & Regime Rules (BR-E / BR-AE)',
        status: 'fail',
        detail: `${vatFailures.join('; ')}.`,
      });
    } else {
      checks.push({
        code: 'VAT_EXEMPTION_AND_REGIME',
        title: 'BG-23 VAT Exemption & Regime Rules (BR-E / BR-AE)',
        status: 'pass',
        detail: `Validated ${vatSummaries.join(' | ')}.`,
      });
    }
  }

  // 4d. XRechnung BR-DE-18 structured cash discount (Skonto)
  const skontoTerms = inv.skontoTerms ?? [];
  if (skontoTerms.length > 0) {
    const summary = skontoTerms
      .map(
        (t) =>
          `${t.percent}% within ${t.days}d (-${formatMinorUnits(t.discountMinor)} ${inv.currency} -> ${formatMinorUnits(t.payableWithSkontoMinor)} ${inv.currency})`
      )
      .join('; ');
    checks.push({
      code: 'BR_DE_18_SKONTO',
      title: 'XRechnung BR-DE-18 Cash Discount (Skonto)',
      status: 'pass',
      detail: `Machine-readable Skonto parsed: ${summary}.`,
    });
  }

  // 5. Mandatory German B2B tax & payment hygiene (BT-31 VAT ID or BT-32 Steuernummer + IBAN present)
  const sellerTaxIdParts: string[] = [];
  if (inv.sellerVatId) sellerTaxIdParts.push(`Seller VAT ID (${inv.sellerVatId})`);
  if (inv.sellerTaxNumber) sellerTaxIdParts.push(`Seller Tax No. BT-32 (${inv.sellerTaxNumber})`);
  const hasSellerTaxId = sellerTaxIdParts.length > 0;
  if (hasSellerTaxId && inv.sellerIbanHash) {
    checks.push({
      code: 'SELLER_IDENTITY_FIELDS',
      title: 'Seller Tax ID (BT-31 / BT-32) & Payment IBAN Presence',
      status: 'pass',
      detail: `${sellerTaxIdParts.join(' & ')} and SHA-256 IBAN fingerprint present.`,
    });
  } else {
    checks.push({
      code: 'SELLER_IDENTITY_FIELDS',
      title: 'Seller Tax ID (BT-31 / BT-32) & Payment IBAN Presence',
      status: 'warn',
      detail: `Missing ${!hasSellerTaxId ? 'Seller VAT ID / Tax No. (BT-31/BT-32)' : ''}${!hasSellerTaxId && !inv.sellerIbanHash ? ' and ' : ''}${!inv.sellerIbanHash ? 'Payment IBAN' : ''}.`,
    });
  }

  // 6. Optional IBAN-Swap BEC Fraud Gate
  const cleanExpectedIban = options.expectedIban?.replace(/\s+/g, '').toUpperCase() ?? '';
  if (cleanExpectedIban.length > 0) {
    if (!inv.sellerIbanHash) {
      fraudRisk = true;
      checks.push({
        code: 'CRITICAL_IBAN_MISSING',
        title: 'Vendor IBAN-Swap Fraud Gate',
        status: 'fail',
        detail: 'Expected verified vendor IBAN, but invoice contains no IBAN.',
      });
    } else {
      const expectedHash = sha256Iban(cleanExpectedIban);
      if (expectedHash === inv.sellerIbanHash) {
        checks.push({
          code: 'VENDOR_IBAN_VERIFIED',
          title: 'Vendor IBAN-Swap Fraud Gate',
          status: 'pass',
          detail: `Invoice IBAN SHA-256 (${inv.sellerIbanHash.slice(0, 12)}…) matches verified vendor master record.`,
        });
      } else {
        fraudRisk = true;
        checks.push({
          code: 'CRITICAL_IBAN_MISMATCH',
          title: 'Vendor IBAN-Swap Fraud Gate',
          status: 'fail',
          detail: `PAYMENT HALTED: Invoice IBAN fingerprint (${inv.sellerIbanHash.slice(0, 12)}…) does NOT match expected vendor IBAN (${expectedHash.slice(0, 12)}…). Possible BEC / invoice-hijack attack.`,
        });
      }
    }
  } else {
    checks.push({
      code: 'VENDOR_IBAN_VERIFIED',
      title: 'Vendor IBAN-Swap Fraud Gate',
      status: 'skipped',
      detail: 'Provide an expected vendor IBAN to test real-time BEC IBAN-swap detection.',
    });
  }

  // 7. Optional PO Reference (BT-13) check
  const cleanExpectedPo = options.expectedPoNumber?.trim() ?? '';
  if (cleanExpectedPo.length > 0) {
    if (inv.poReferenceRaw && inv.poReferenceRaw.trim().toUpperCase() === cleanExpectedPo.toUpperCase()) {
      checks.push({
        code: 'PO_REFERENCE_MATCH',
        title: 'BT-13 Purchase Order Binding',
        status: 'pass',
        detail: `Invoice BT-13 reference (${inv.poReferenceRaw}) matches expected PO ${cleanExpectedPo}.`,
      });
    } else {
      complianceFailed = true;
      checks.push({
        code: 'PO_REFERENCE_MISMATCH',
        title: 'BT-13 Purchase Order Binding',
        status: 'fail',
        detail: `Expected PO ${cleanExpectedPo}, found ${inv.poReferenceRaw ?? 'none'}.`,
      });
    }
  }

  // 8. Optional PO Net / Gross Variance check
  const tolPct = Math.min(Math.max(options.tolerancePct ?? 2, 0), 25);
  const tolBps = BigInt(Math.round(tolPct * 100));

  if (options.expectedNetEur && options.expectedNetEur.trim().length > 0) {
    const expNet = decimalToScaledBigInt(options.expectedNetEur, 2);
    const diff = inv.totalNetMinor - expNet;
    const absDiff = diff < 0n ? -diff : diff;
    const maxAllowed = (expNet < 0n ? -expNet : expNet) * tolBps / 10_000n;
    if (absDiff <= maxAllowed) {
      checks.push({
        code: 'PO_NET_TOLERANCE',
        title: `PO Net Total Check (±${tolPct}% tolerance)`,
        status: 'pass',
        detail: `Invoice net ${formatMinorUnits(inv.totalNetMinor)} is within ±${tolPct}% of expected PO net ${formatMinorUnits(expNet)} ${inv.currency}.`,
      });
    } else {
      fraudRisk = true;
      checks.push({
        code: 'HEADER_NET_VARIANCE',
        title: `PO Net Total Check (±${tolPct}% tolerance)`,
        status: 'fail',
        detail: `Invoice net ${formatMinorUnits(inv.totalNetMinor)} exceeds expected PO net ${formatMinorUnits(expNet)} by ${formatMinorUnits(diff)} ${inv.currency}.`,
      });
    }
  }

  if (options.expectedGrossEur && options.expectedGrossEur.trim().length > 0) {
    const expGross = decimalToScaledBigInt(options.expectedGrossEur, 2);
    const diff = inv.totalGrossMinor - expGross;
    const absDiff = diff < 0n ? -diff : diff;
    const maxAllowed = (expGross < 0n ? -expGross : expGross) * tolBps / 10_000n;
    if (absDiff <= maxAllowed) {
      checks.push({
        code: 'PO_GROSS_TOLERANCE',
        title: `PO Gross Total Check (±${tolPct}% tolerance)`,
        status: 'pass',
        detail: `Invoice gross ${formatMinorUnits(inv.totalGrossMinor)} is within ±${tolPct}% of expected ${formatMinorUnits(expGross)} ${inv.currency}.`,
      });
    } else {
      fraudRisk = true;
      checks.push({
        code: 'HEADER_GROSS_VARIANCE',
        title: `PO Gross Total Check (±${tolPct}% tolerance)`,
        status: 'fail',
        detail: `Invoice gross ${formatMinorUnits(inv.totalGrossMinor)} deviates from expected ${formatMinorUnits(expGross)} by ${formatMinorUnits(diff)} ${inv.currency}.`,
      });
    }
  }

  return { checks, fraudRisk, complianceFailed };
}

export async function inspectEn16931Invoice(
  bytes: Uint8Array,
  mimeType: string,
  options: InspectInvoiceOptions = {}
): Promise<InvoiceInspectionReport> {
  const inv = await parseEn16931Document(bytes, mimeType);
  const { checks, fraudRisk, complianceFailed } = evaluateChecks(inv, options);

  const hasWarn = checks.some((c) => c.status === 'warn');
  const unverifiedChecks = checks.filter((c) => c.status === 'skipped').map((c) => c.code);
  const verdict: InvoiceInspectionReport['verdict'] = fraudRisk
    ? 'HALT_FRAUD_RISK'
    : complianceFailed
      ? 'FAIL_COMPLIANCE'
      : hasWarn
        ? 'PASS_WITH_WARNINGS'
        : 'PASS';

  return {
    verdict,
    fraudRisk,
    sourceFormat: inv.sourceFormat,
    profileUrn: inv.profileUrn,
    invoiceNumber: inv.invoiceNumber,
    invoiceTypeCode: inv.invoiceTypeCode,
    isCreditNote: inv.invoiceTypeCode === '381',
    precedingInvoiceNumber: inv.precedingInvoiceNumber,
    issueDate: inv.issueDate,
    currency: inv.currency,
    buyerReference: inv.buyerReference,
    poReferenceRaw: inv.poReferenceRaw,
    sellerVatId: inv.sellerVatId,
    sellerTaxNumber: inv.sellerTaxNumber ?? null,
    buyerVatId: inv.buyerVatId ?? null,
    sellerIbanSha256Prefix: inv.sellerIbanHash ? inv.sellerIbanHash.slice(0, 16) : null,
    rawXmlSha256: inv.rawXmlSha256,
    embeddedXmlSha256: inv.embeddedXmlSha256,
    vatBreakdown: (inv.vatBreakdown ?? []).map((v) => ({
      categoryCode: v.categoryCode,
      ratePercent: v.ratePercent,
      taxableAmountMinor: v.taxableAmountMinor.toString(),
      taxableAmountFormatted: formatMinorUnits(v.taxableAmountMinor),
      taxAmountMinor: v.taxAmountMinor.toString(),
      taxAmountFormatted: formatMinorUnits(v.taxAmountMinor),
      exemptionReason: v.exemptionReason,
      exemptionReasonCode: v.exemptionReasonCode,
    })),
    skontoTerms: (inv.skontoTerms ?? []).map((s) => ({
      days: s.days,
      percent: s.percent,
      basisMinor: s.basisMinor.toString(),
      basisFormatted: formatMinorUnits(s.basisMinor),
      discountMinor: s.discountMinor.toString(),
      discountFormatted: formatMinorUnits(s.discountMinor),
      payableWithSkontoMinor: s.payableWithSkontoMinor.toString(),
      payableWithSkontoFormatted: formatMinorUnits(s.payableWithSkontoMinor),
    })),
    totals: {
      netMinor: inv.totalNetMinor.toString(),
      netFormatted: formatMinorUnits(inv.totalNetMinor),
      vatMinor: inv.totalVatMinor.toString(),
      vatFormatted: formatMinorUnits(inv.totalVatMinor),
      grossMinor: inv.totalGrossMinor.toString(),
      grossFormatted: formatMinorUnits(inv.totalGrossMinor),
      prepaidMinor: inv.prepaidMinor.toString(),
      prepaidFormatted: formatMinorUnits(inv.prepaidMinor),
      roundingMinor: inv.roundingMinor.toString(),
      duePayableMinor: inv.duePayableMinor?.toString() ?? null,
      duePayableFormatted: inv.duePayableMinor === null ? 'Missing' : formatMinorUnits(inv.duePayableMinor),
      allowancesMinor: inv.docAllowancesMinor.toString(),
      chargesMinor: inv.docChargesMinor.toString(),
    },
    unverifiedChecks,
    lineCount: inv.lines.length,
    lines: inv.lines.map((l) => ({
      invoiceLineId: l.invoiceLineId,
      poLineRef: l.poLineRef,
      sku: l.sku,
      description: l.description,
      uomCode: l.uomCode,
      qtyFormatted: formatMicroUnits(l.qtyInvoicedMicro),
      unitPriceFormatted: formatMinorUnits(l.unitPriceMinor),
      ...(l.lineAllowancesMinor && l.lineAllowancesMinor !== 0n
        ? { lineAllowancesFormatted: formatMinorUnits(l.lineAllowancesMinor) }
        : {}),
      ...(l.lineChargesMinor && l.lineChargesMinor !== 0n
        ? { lineChargesFormatted: formatMinorUnits(l.lineChargesMinor) }
        : {}),
      lineNetFormatted: formatMinorUnits(l.lineNetMinor),
    })),
    checks,
    gobdSummary: {
      structuredFormatCompliant: !complianceFailed,
      retentionYearsRequired: 8,
      wormFingerprintSha256: inv.rawXmlSha256,
    },
  };
}

export const DEMO_EN16931_SAMPLES = {
  cleanXrechnung: {
    id: 'clean-xrechnung',
    label: 'Clean XRechnung 3.0 (Pass)',
    expectedIban: 'DE89370400440532013000',
    expectedPoNumber: 'PO-2027-00042',
    expectedNetEur: '2000.00',
    filename: '01-clean-xrechnung-3.0.xml',
    mimeType: 'application/xml',
    xml: `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
  <cbc:ID>RE-2027-1042</cbc:ID>
  <cbc:IssueDate>2027-01-12</cbc:IssueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cbc:BuyerReference>991-00042-88</cbc:BuyerReference>
  <cac:OrderReference><cbc:ID>PO-2027-00042</cbc:ID></cac:OrderReference>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PostalAddress>
        <cbc:StreetName>Industriestr. 14</cbc:StreetName>
        <cbc:CityName>Dortmund</cbc:CityName>
        <cbc:PostalZone>44263</cbc:PostalZone>
        <cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>DE298765432</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PostalAddress>
        <cbc:StreetName>Friedrichstr. 100</cbc:StreetName>
        <cbc:CityName>Berlin</cbc:CityName>
        <cbc:PostalZone>10117</cbc:PostalZone>
        <cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>
    <cac:PayeeFinancialAccount><cbc:ID>DE89370400440532013000</cbc:ID></cac:PayeeFinancialAccount>
  </cac:PaymentMeans>
  <cac:TaxTotal><cbc:TaxAmount currencyID="EUR">380.00</cbc:TaxAmount></cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="EUR">2000.00</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="EUR">2000.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">2380.00</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">2380.00</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cbc:InvoicedQuantity unitCode="C62">10</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">2000.00</cbc:LineExtensionAmount>
    <cac:OrderLineReference><cbc:LineID>1</cbc:LineID></cac:OrderLineReference>
    <cac:Item>
      <cbc:Name>CNC Precision Enclosure Batch (EN 16931)</cbc:Name>
      <cac:SellersItemIdentification><cbc:ID>CNC-2027-A</cbc:ID></cac:SellersItemIdentification>
    </cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">200.00</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>
</Invoice>`,
  },
  fraudIbanSwap: {
    id: 'fraud-iban-swap',
    label: 'BEC IBAN-Swap Attack (Halted)',
    expectedIban: 'DE89370400440532013000',
    expectedPoNumber: 'PO-2027-00042',
    expectedNetEur: '2000.00',
    filename: '02-fraud-iban-swap.xml',
    mimeType: 'application/xml',
    xml: `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
  <cbc:ID>RE-2027-1042-REV</cbc:ID>
  <cbc:IssueDate>2027-01-12</cbc:IssueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cbc:BuyerReference>991-00042-88</cbc:BuyerReference>
  <cac:OrderReference><cbc:ID>PO-2027-00042</cbc:ID></cac:OrderReference>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PostalAddress>
        <cbc:StreetName>Industriestr. 14</cbc:StreetName>
        <cbc:CityName>Dortmund</cbc:CityName>
        <cbc:PostalZone>44263</cbc:PostalZone>
        <cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>DE298765432</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PostalAddress>
        <cbc:StreetName>Friedrichstr. 100</cbc:StreetName>
        <cbc:CityName>Berlin</cbc:CityName>
        <cbc:PostalZone>10117</cbc:PostalZone>
        <cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>
    <cac:PayeeFinancialAccount><cbc:ID>DE02500105170137075030</cbc:ID></cac:PayeeFinancialAccount>
  </cac:PaymentMeans>
  <cac:TaxTotal><cbc:TaxAmount currencyID="EUR">494.00</cbc:TaxAmount></cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="EUR">2600.00</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="EUR">2600.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">3094.00</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">3094.00</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cbc:InvoicedQuantity unitCode="C62">10</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">2600.00</cbc:LineExtensionAmount>
    <cac:OrderLineReference><cbc:LineID>1</cbc:LineID></cac:OrderLineReference>
    <cac:Item>
      <cbc:Name>CNC Precision Enclosure Batch (Updated Bank Details)</cbc:Name>
      <cac:SellersItemIdentification><cbc:ID>CNC-2027-A</cbc:ID></cac:SellersItemIdentification>
    </cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">260.00</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>
</Invoice>`,
  },
  mathTamperedCii: {
    id: 'math-tampered-cii',
    label: 'Tampered ZUGFeRD/CII Math (Failed)',
    expectedIban: 'DE89370400440532013000',
    expectedPoNumber: 'PO-2027-00099',
    expectedNetEur: '1000.00',
    filename: '03-tampered-cii-br-co-15.xml',
    mimeType: 'application/xml',
    xml: `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:cen.eu:en16931:2017#conformant#urn:factur-x.eu:1p0:extended</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>ZF-2027-9001</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">20270115</udt:DateTimeString></ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>1</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct><ram:Name>Cloud Security Retainer</ram:Name></ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement>
        <ram:BuyerOrderReferencedDocument><ram:LineID>1</ram:LineID></ram:BuyerOrderReferencedDocument>
        <ram:NetPriceProductTradePrice><ram:ChargeAmount>1000.00</ram:ChargeAmount></ram:NetPriceProductTradePrice>
      </ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">1</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>1000.00</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:SellerTradeParty>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>44263</ram:PostcodeCode>
          <ram:CityName>Dortmund</ram:CityName>
          <ram:CountryID>DE</ram:CountryID>
        </ram:PostalTradeAddress>
        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE298765432</ram:ID></ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>Buyer GmbH</ram:Name>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>10117</ram:PostcodeCode>
          <ram:CityName>Berlin</ram:CityName>
          <ram:CountryID>DE</ram:CountryID>
        </ram:PostalTradeAddress>
      </ram:BuyerTradeParty>
      <ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>PO-2027-00099</ram:IssuerAssignedID></ram:BuyerOrderReferencedDocument>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:PayeePartyCreditorFinancialAccount><ram:IBANID>DE89370400440532013000</ram:IBANID></ram:PayeePartyCreditorFinancialAccount>
      </ram:SpecifiedTradeSettlementPaymentMeans>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:TaxBasisTotalAmount>1000.00</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">190.00</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>1490.00</ram:GrandTotalAmount>
        <ram:DuePayableAmount>1490.00</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`,
  },
  prepaidXrechnung: {
    id: 'prepaid-xrechnung',
    label: 'Final invoice after prepayment (€19 due)',
    expectedIban: 'DE89370400440532013000',
    expectedPoNumber: 'PO-2027-00119',
    expectedNetEur: '100.00',
    filename: '05-prepaid-xrechnung-3.0.xml',
    mimeType: 'application/xml',
    xml: `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:BusinessProcessSpecifiedDocumentContextParameter>
      <ram:ID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</ram:ID>
    </ram:BusinessProcessSpecifiedDocumentContextParameter>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>RE-2027-2050</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">20270118</udt:DateTimeString></ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>1</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct>
        <ram:SellerAssignedID>SRV-SETUP-01</ram:SellerAssignedID>
        <ram:Name>Onboarding &amp; Installation (Final Settlement)</ram:Name>
      </ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement>
        <ram:BuyerOrderReferencedDocument><ram:LineID>1</ram:LineID></ram:BuyerOrderReferencedDocument>
        <ram:NetPriceProductTradePrice><ram:ChargeAmount>100.00</ram:ChargeAmount></ram:NetPriceProductTradePrice>
      </ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">1</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:ApplicableTradeTax>
          <ram:TypeCode>VAT</ram:TypeCode>
          <ram:CategoryCode>S</ram:CategoryCode>
          <ram:RateApplicablePercent>19.00</ram:RateApplicablePercent>
        </ram:ApplicableTradeTax>
        <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>100.00</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:BuyerReference>PO-2027-00119</ram:BuyerReference>
      <ram:SellerTradeParty>
        <ram:Name>Müller &amp; Söhne GmbH &amp; Co. KG</ram:Name>
        <ram:DefinedTradeContact>
          <ram:PersonName>Buchhaltung</ram:PersonName>
          <ram:TelephoneUniversalCommunication><ram:CompleteNumber>+49 30 000000</ram:CompleteNumber></ram:TelephoneUniversalCommunication>
          <ram:EmailURIUniversalCommunication><ram:URIID>billing@example.test</ram:URIID></ram:EmailURIUniversalCommunication>
        </ram:DefinedTradeContact>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>10115</ram:PostcodeCode>
          <ram:LineOne>Musterweg 1</ram:LineOne>
          <ram:CityName>Berlin</ram:CityName>
          <ram:CountryID>DE</ram:CountryID>
        </ram:PostalTradeAddress>
        <ram:URIUniversalCommunication><ram:URIID schemeID="EM">billing@example.test</ram:URIID></ram:URIUniversalCommunication>
        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE298765432</ram:ID></ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>Nordlicht Handel GmbH</ram:Name>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>10117</ram:PostcodeCode>
          <ram:LineOne>Friedrichstr. 100</ram:LineOne>
          <ram:CityName>Berlin</ram:CityName>
          <ram:CountryID>DE</ram:CountryID>
        </ram:PostalTradeAddress>
        <ram:URIUniversalCommunication><ram:URIID schemeID="EM">ap@example.test</ram:URIID></ram:URIUniversalCommunication>
      </ram:BuyerTradeParty>
      <ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>PO-2027-00119</ram:IssuerAssignedID></ram:BuyerOrderReferencedDocument>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeDelivery>
      <ram:ActualDeliverySupplyChainEvent>
        <ram:OccurrenceDateTime><udt:DateTimeString format="102">20270118</udt:DateTimeString></ram:OccurrenceDateTime>
      </ram:ActualDeliverySupplyChainEvent>
    </ram:ApplicableHeaderTradeDelivery>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount><ram:IBANID>DE89370400440532013000</ram:IBANID></ram:PayeePartyCreditorFinancialAccount>
      </ram:SpecifiedTradeSettlementPaymentMeans>
      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>19.00</ram:CalculatedAmount>
        <ram:TypeCode>VAT</ram:TypeCode>
        <ram:BasisAmount>100.00</ram:BasisAmount>
        <ram:CategoryCode>S</ram:CategoryCode>
        <ram:RateApplicablePercent>19.00</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>
      <ram:SpecifiedTradePaymentTerms>
        <ram:Description>Net 30 days</ram:Description>
        <ram:DueDateDateTime><udt:DateTimeString format="102">20270217</udt:DateTimeString></ram:DueDateDateTime>
      </ram:SpecifiedTradePaymentTerms>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>100.00</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>100.00</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">19.00</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>119.00</ram:GrandTotalAmount>
        <ram:TotalPrepaidAmount>100.00</ram:TotalPrepaidAmount>
        <ram:DuePayableAmount>19.00</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`,
  },
} as const;

export const DEMO_ZUGFERD_SAMPLE_META = {
  id: 'zugferd-pdf',
  label: 'ZUGFeRD 2.4 PDF/A-3 Hybrid (Pass)',
  expectedIban: 'DE89370400440532013000',
  expectedPoNumber: 'PO-2027-00077',
  expectedNetEur: '2000.00',
  filename: '04-zugferd-2.4-hybrid.pdf',
  mimeType: 'application/pdf',
} as const;

const DEMO_ZUGFERD_CII_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:cen.eu:en16931:2017#conformant#urn:factur-x.eu:1p0:extended</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>ZF-2027-4401</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">20270114</udt:DateTimeString></ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>1</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct>
        <ram:SellerAssignedID>SRV-EU-NVME</ram:SellerAssignedID>
        <ram:Name>Managed EU Bare-Metal Node Cluster (10x)</ram:Name>
      </ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement>
        <ram:BuyerOrderReferencedDocument><ram:LineID>1</ram:LineID></ram:BuyerOrderReferencedDocument>
        <ram:NetPriceProductTradePrice><ram:ChargeAmount>199.00</ram:ChargeAmount></ram:NetPriceProductTradePrice>
      </ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">10</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>1990.00</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:BuyerReference>991-00077-42</ram:BuyerReference>
      <ram:SellerTradeParty>
        <ram:Name>NordCloud Rechenzentrum GmbH</ram:Name>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>20457</ram:PostcodeCode>
          <ram:CityName>Hamburg</ram:CityName>
          <ram:CountryID>DE</ram:CountryID>
        </ram:PostalTradeAddress>
        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE298765432</ram:ID></ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>Nordlicht Sandbox GmbH</ram:Name>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>10117</ram:PostcodeCode>
          <ram:CityName>Berlin</ram:CityName>
          <ram:CountryID>DE</ram:CountryID>
        </ram:PostalTradeAddress>
      </ram:BuyerTradeParty>
      <ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>PO-2027-00077</ram:IssuerAssignedID></ram:BuyerOrderReferencedDocument>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:PayeePartyCreditorFinancialAccount><ram:IBANID>DE89370400440532013000</ram:IBANID></ram:PayeePartyCreditorFinancialAccount>
      </ram:SpecifiedTradeSettlementPaymentMeans>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:TaxBasisTotalAmount>1990.00</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">378.10</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>2368.10</ram:GrandTotalAmount>
        <ram:DuePayableAmount>2368.10</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

/** Builds a real ZUGFeRD 2.4 / Factur-X PDF/A-3 sample with embedded factur-x.xml on the fly. */
export async function buildDemoZugferdPdfBytes(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const font = await pdf.embedFont(StandardFonts.Helvetica);

  page.drawText('ZUGFeRD 2.4 / Factur-X Sample Invoice (openpo.dev)', {
    x: 48,
    y: 780,
    size: 15,
    font: fontBold,
  });
  page.drawText('Invoice #: ZF-2027-4401   |   Date: 2027-01-14   |   PO Ref: PO-2027-00077', {
    x: 48,
    y: 750,
    size: 10,
    font,
  });
  page.drawText('Seller: NordCloud Rechenzentrum GmbH (VAT DE298765432)', {
    x: 48,
    y: 730,
    size: 10,
    font,
  });
  page.drawText('10x Managed EU Bare-Metal Node Cluster @ 199.00 EUR = 1,990.00 EUR Net', {
    x: 48,
    y: 695,
    size: 11,
    font,
  });
  page.drawText('VAT 19%: 378.10 EUR   |   Gross Payable: 2,368.10 EUR', {
    x: 48,
    y: 675,
    size: 11,
    font: fontBold,
  });
  page.drawText('Embedded structured EN 16931 XML attachment: factur-x.xml', {
    x: 48,
    y: 635,
    size: 9,
    font,
  });

  await pdf.attach(Buffer.from(DEMO_ZUGFERD_CII_XML, 'utf8'), 'factur-x.xml', {
    mimeType: 'text/xml',
    description: 'Factur-X / ZUGFeRD 2.4 EN 16931 CII XML',
    creationDate: new Date('2027-01-14T08:00:00Z'),
    modificationDate: new Date('2027-01-14T08:00:00Z'),
  });

  return pdf.save();
}

