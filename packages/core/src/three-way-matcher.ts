import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';
import { computeExactLineNetMinor, type CanonicalInvoice } from '@openpo/einvoice';
import { computeLineNetMinor, getBudgetBalances } from './ledger-service';
import { computeLiquidationLegs } from './hardened-services';
import { applyCreditNoteReversal } from './reversals';
import { withDeadlockRetry } from './tx-guard';

export interface MatchException {
  gate: number;
  code: string;
  invoiceLineId?: string | null;
  expected?: string;
  actual?: string;
}

export interface ThreeWayMatchResult {
  outcome: 'pass' | 'pass_within_tolerance' | 'fail';
  invoiceId: string;
  exceptions: MatchException[];
  budgetBatchId: string | null;
}

const absBigInt = (v: bigint) => (v < 0n ? -v : v);

/**
 * Pass 35: Derives a single canonical EN 16931 BG-23 VAT category code (S, Z, E, AE, K, G, O, L, M)
 * when all VAT breakdown rows share one category. Returns null on split-rate/multi-category invoices
 * so DATEV EXTF falls back safely without misclassifying mixed tax rates.
 */
export function derivePrimaryTaxCategory(
  vatBreakdown?: CanonicalInvoice['vatBreakdown']
): string | null {
  if (!vatBreakdown || vatBreakdown.length === 0) return null;
  const distinct = new Set<string>();
  for (const row of vatBreakdown) {
    const code = row.categoryCode?.trim().toUpperCase();
    if (code) distinct.add(code);
  }
  return distinct.size === 1 ? [...distinct][0] : null;
}

/**
 * Pass 35: Returns the primary (earliest-tier) positive BR-DE-18 Skonto discount in minor units,
 * or 0n when no Skonto directive is present on the invoice.
 */
export function derivePrimarySkontoMinor(
  skontoTerms?: CanonicalInvoice['skontoTerms']
): bigint {
  const first = skontoTerms?.[0];
  if (!first || first.discountMinor <= 0n) return 0n;
  return first.discountMinor;
}

/**
 * Pass 7 Fix #1: Enforces EN 16931 internal document arithmetic invariants (BR-CO-13 & BR-CO-15).
 * Prevents gross-inflation SEPA attacks where TaxExclusiveAmount matches the PO while
 * TaxInclusiveAmount (wired via SEPA) is inflated beyond Net + VAT.
 */
export function validateEn16931Arithmetic(invoice: CanonicalInvoice): MatchException[] {
  const errors: MatchException[] = [];
  const isCreditNote = invoice.invoiceTypeCode === '381';

  if (!isCreditNote && invoice.totalVatMinor < 0n) {
    errors.push({
      gate: 5,
      code: 'NEGATIVE_VAT_ON_INVOICE',
      expected: '>=0',
      actual: invoice.totalVatMinor.toString(),
    });
  }

  if (invoice.docAllowancesMinor < 0n || invoice.docChargesMinor < 0n) {
    errors.push({
      gate: 5,
      code: 'NEGATIVE_ALLOWANCE_OR_CHARGE',
      expected: '>=0',
      actual: `allowances=${invoice.docAllowancesMinor},charges=${invoice.docChargesMinor}`,
    });
  }

  if (!isCreditNote && invoice.lines.length === 0) {
    errors.push({
      gate: 3,
      code: 'NO_INVOICE_LINES',
      expected: '>=1',
      actual: '0',
    });
  }

  // Pass 8 Fix: Enforce EN 16931 per-line arithmetic (BR-CO-10) and non-negative quantities/prices on commercial invoices
  for (const line of invoice.lines) {
    if (
      !isCreditNote &&
      (line.qtyInvoicedMicro < 0n || line.unitPriceMinor < 0n || (line.unitPriceMicro ?? 0n) < 0n)
    ) {
      errors.push({
        gate: 5,
        code: 'NEGATIVE_LINE_VALUE',
        invoiceLineId: line.invoiceLineId,
        expected: '>=0',
        actual: `qty=${line.qtyInvoicedMicro},price=${line.unitPriceMinor}`,
      });
      continue;
    }
    const lineAllow = line.lineAllowancesMinor ?? 0n;
    const lineCharge = line.lineChargesMinor ?? 0n;
    if (lineAllow < 0n || lineCharge < 0n) {
      errors.push({
        gate: 5,
        code: 'NEGATIVE_LINE_ALLOWANCE_OR_CHARGE',
        invoiceLineId: line.invoiceLineId,
        expected: '>=0',
        actual: `allowances=${lineAllow},charges=${lineCharge}`,
      });
      continue;
    }
    if (!isCreditNote) {
      const derivedLineNet =
        computeExactLineNetMinor(line.qtyInvoicedMicro, line.unitPriceMinor, line.unitPriceMicro) -
        lineAllow +
        lineCharge;
      if (absBigInt(derivedLineNet - line.lineNetMinor) > 1n) {
        errors.push({
          gate: 5,
          code: 'EN16931_LINE_MATH_MISMATCH',
          invoiceLineId: line.invoiceLineId,
          expected: derivedLineNet.toString(),
          actual: line.lineNetMinor.toString(),
        });
      }
    }
  }

  // BR-CO-13: SUM(lineNetMinor) + BG-21 charges - BG-20 allowances == BT-109 (totalNetMinor)
  if (invoice.lines.length > 0) {
    const sumLinesNet = invoice.lines.reduce((acc, l) => acc + l.lineNetMinor, 0n);
    const derivedNet = sumLinesNet + invoice.docChargesMinor - invoice.docAllowancesMinor;
    if (absBigInt(derivedNet - invoice.totalNetMinor) > 1n) {
      errors.push({
        gate: 5,
        code: 'EN16931_NET_MATH_MISMATCH',
        expected: derivedNet.toString(),
        actual: invoice.totalNetMinor.toString(),
      });
    }
  }

  // BR-CO-15: BT-109 (totalNetMinor) + BT-110 (totalVatMinor) == BT-112 (totalGrossMinor)
  const derivedGross = invoice.totalNetMinor + invoice.totalVatMinor;
  if (absBigInt(derivedGross - invoice.totalGrossMinor) > 1n) {
    errors.push({
      gate: 5,
      code: 'EN16931_GROSS_MATH_MISMATCH',
      expected: derivedGross.toString(),
      actual: invoice.totalGrossMinor.toString(),
    });
  }

  // Pass 16 BR-CO-16: BT-115 (duePayableMinor) == BT-112 (gross) - BT-113 (prepaid) + BT-114 (rounding)
  const prepaid = invoice.prepaidMinor ?? 0n;
  const rounding = invoice.roundingMinor ?? 0n;
  const duePayable = invoice.duePayableMinor;
  const derivedDue = invoice.totalGrossMinor - prepaid + rounding;
  if (duePayable !== derivedDue || (!isCreditNote && prepaid < 0n)) {
    errors.push({
      gate: 5,
      code: 'EN16931_DUE_PAYABLE_MATH_MISMATCH',
      expected: derivedDue.toString(),
      actual: duePayable?.toString() ?? 'missing',
    });
  }

  // Pass 33 BR-CO-14 BG-23 VAT breakdown sum reconciliation
  const vatBreakdown = invoice.vatBreakdown ?? [];
  if (vatBreakdown.length > 0) {
    const sumTaxable = vatBreakdown.reduce((acc, v) => acc + v.taxableAmountMinor, 0n);
    const sumVat = vatBreakdown.reduce((acc, v) => acc + v.taxAmountMinor, 0n);
    if (absBigInt(sumTaxable - invoice.totalNetMinor) > 1n) {
      errors.push({
        gate: 5,
        code: 'BG23_TAXABLE_SUM_MISMATCH',
        expected: invoice.totalNetMinor.toString(),
        actual: sumTaxable.toString(),
      });
    }
    if (absBigInt(sumVat - invoice.totalVatMinor) > 1n) {
      errors.push({
        gate: 5,
        code: 'BG23_VAT_SUM_MISMATCH',
        expected: invoice.totalVatMinor.toString(),
        actual: sumVat.toString(),
      });
    }
  }

  // Pass 32 BG-23 VAT exemption & regime parity (BR-E-05/10 Kleinunternehmer, BR-AE-02/05/10 Reverse Charge, K/G/O)
  for (const entry of vatBreakdown) {
    const cat = entry.categoryCode;
    if (!['E', 'AE', 'K', 'G', 'O'].includes(cat)) continue;
    if (entry.taxAmountMinor !== 0n) {
      errors.push({
        gate: 5,
        code: 'BG23_NONZERO_VAT_ON_EXEMPT_CATEGORY',
        expected: '0',
        actual: `${cat}:${entry.taxAmountMinor.toString()}`,
      });
    }
    if (!entry.exemptionReason && !entry.exemptionReasonCode) {
      errors.push({
        gate: 5,
        code: 'BG23_MISSING_VAT_EXEMPTION_REASON',
        expected: cat === 'E' ? 'BR-E-10:BT-120' : cat === 'AE' ? 'BR-AE-10:BT-120/BT-121' : 'BT-120/BT-121',
        actual: `${cat}:missing`,
      });
    }
    if (cat === 'AE' || cat === 'K') {
      if (!invoice.sellerVatId) {
        errors.push({
          gate: 5,
          code: 'BG23_MISSING_SELLER_VAT_ID',
          expected: cat === 'AE' ? 'BR-AE-02:BT-31' : 'BR-IC-02:BT-31',
          actual: 'missing',
        });
      }
      if (!invoice.buyerVatId) {
        errors.push({
          gate: 5,
          code: 'BG23_MISSING_BUYER_VAT_ID',
          expected: cat === 'AE' ? 'BR-AE-02:BT-48' : 'BR-IC-02:BT-48',
          actual: 'missing',
        });
      }
    }
  }

  return errors;
}

/**
 * Deterministic 6-Gate EN 16931 3-Way Match Engine (Zero LLM Math):
 *  - Routes BT-3 = 381 credit notes to applyCreditNoteReversal()
 *  - Gate 1: PO lookup, open status & currency match
 *  - Gate 2: Approved vendor VAT check + SHA-256 IBAN fraud check (CRITICAL_IBAN_MISMATCH)
 *  - Gate 3: Strict BT-132 line pairing (fallback to SKU / unitPrice, never seller BT-126)
 *  - Gate 4: Cumulative receipt quantity ceiling (never invoice above accepted goods receipts)
 *  - Gate 5: Pure BigInt unit-price tolerance + BG-20/BG-21 allowances/charges & header total check
 *  - Gate 6: Zero-sum budget liquidation via computeLiquidationLegs() + encumberedRemainingMinor update
 */
export async function ingestAndRunThreeWayMatch(
  db: PostgresJsDatabase<typeof schema>,
  params: {
    workspaceId: string;
    invoice: CanonicalInvoice;
    wormArchiveUri: string;
    poNumberHint?: string;
    closePoOnMatch?: boolean;
  }
): Promise<ThreeWayMatchResult> {
  const { workspaceId, invoice, wormArchiveUri } = params;
  const closePoOnMatch = Boolean(params.closePoOnMatch);

  return withDeadlockRetry(db, async (tx) => {
    const [workspace] = await tx
      .select()
      .from(schema.workspaces)
      .where(eq(schema.workspaces.id, workspaceId))
      .limit(1);
    if (!workspace) throw new Error('WORKSPACE_NOT_FOUND');

    // ── Credit Note Path (BT-3 = 381) ────────────────────────────────────────
    if (invoice.invoiceTypeCode === '381') {
      const [insertedCn] = await tx
        .insert(schema.inboundInvoices)
        .values({
          workspaceId,
          sourceFormat: invoice.sourceFormat,
          profileUrn: invoice.profileUrn,
          invoiceNumber: invoice.invoiceNumber,
          invoiceTypeCode: '381',
          precedingInvoiceNumber: invoice.precedingInvoiceNumber,
          issueDate: invoice.issueDate,
          currency: invoice.currency.trim().toUpperCase(),
          buyerReference: invoice.buyerReference,
          poReferenceRaw: invoice.poReferenceRaw ?? params.poNumberHint ?? null,
          sellerVatId: invoice.sellerVatId,
          sellerIbanHash: invoice.sellerIbanHash,
          docAllowancesMinor: invoice.docAllowancesMinor,
          docChargesMinor: invoice.docChargesMinor,
          totalNetMinor: invoice.totalNetMinor,
          totalVatMinor: invoice.totalVatMinor,
          totalGrossMinor: invoice.totalGrossMinor,
          prepaidMinor: invoice.prepaidMinor ?? 0n,
          roundingMinor: invoice.roundingMinor ?? 0n,
          duePayableMinor: invoice.duePayableMinor,
          primaryTaxCategory: derivePrimaryTaxCategory(invoice.vatBreakdown),
          skontoMinor: derivePrimarySkontoMinor(invoice.skontoTerms),
          rawXmlSha256: invoice.rawXmlSha256,
          wormArchiveUri,
          matchStatus: 'pending',
        })
        .returning();

      if (invoice.lines.length > 0) {
        await tx.insert(schema.inboundInvoiceLines).values(
          invoice.lines.map((l) => ({
            invoiceId: insertedCn.id,
            invoiceLineId: l.invoiceLineId,
            poLineRef: l.poLineRef,
            sku: l.sku,
            description: l.description,
            uomCode: l.uomCode,
            qtyInvoicedMicro: l.qtyInvoicedMicro,
            unitPriceMinor: l.unitPriceMinor,
            lineNetMinor: l.lineNetMinor,
          }))
        );
      }

      const creditMagnitude = absBigInt(invoice.totalNetMinor);
      if (!invoice.precedingInvoiceNumber || creditMagnitude <= 0n) {
        const exceptions: MatchException[] = [
          {
            gate: 1,
            code: 'CREDIT_NOTE_MISSING_PRECEDING_INVOICE_REF',
            expected: 'BT-25',
            actual: invoice.precedingInvoiceNumber ?? 'null',
          },
        ];
        await tx
          .update(schema.inboundInvoices)
          .set({ matchStatus: 'exception_hold' })
          .where(eq(schema.inboundInvoices.id, insertedCn.id));
        await tx.insert(schema.threeWayMatches).values({
          workspaceId,
          invoiceId: insertedCn.id,
          outcome: 'fail',
          exceptionsJson: exceptions,
        });
        return { outcome: 'fail', invoiceId: insertedCn.id, exceptions, budgetBatchId: null };
      }

      try {
        const rev = await applyCreditNoteReversal(tx, {
          workspaceId,
          creditNoteInvoiceId: insertedCn.id,
          precedingInvoiceNumber: invoice.precedingInvoiceNumber,
          sellerVatId: invoice.sellerVatId,
          creditNetMinor: creditMagnitude,
          currency: invoice.currency,
        });
        await tx.insert(schema.threeWayMatches).values({
          workspaceId,
          invoiceId: insertedCn.id,
          poId: rev.poId,
          outcome: 'pass',
          exceptionsJson: [],
          budgetBatchId: rev.batchId,
        });
        return {
          outcome: 'pass',
          invoiceId: insertedCn.id,
          exceptions: [],
          budgetBatchId: rev.batchId,
        };
      } catch (err) {
        const exceptions: MatchException[] = [
          {
            gate: 6,
            code: 'CREDIT_NOTE_REVERSAL_FAILED',
            actual: err instanceof Error ? err.message : String(err),
          },
        ];
        await tx
          .update(schema.inboundInvoices)
          .set({ matchStatus: 'exception_hold' })
          .where(eq(schema.inboundInvoices.id, insertedCn.id));
        await tx.insert(schema.threeWayMatches).values({
          workspaceId,
          invoiceId: insertedCn.id,
          outcome: 'fail',
          exceptionsJson: exceptions,
        });
        return { outcome: 'fail', invoiceId: insertedCn.id, exceptions, budgetBatchId: null };
      }
    }

    // ── Standard Positive Invoice Path (BT-3 = 380 etc.) ─────────────────────
    const exceptions: MatchException[] = [];
    let withinTolerance = false;
    let totalPriceVarianceMinor = 0n;
    let totalQtyVarianceMicro = 0n;

    if (invoice.totalNetMinor < 0n) {
      exceptions.push({
        gate: 1,
        code: 'NEGATIVE_NET_REQUIRES_CREDIT_NOTE_381',
        expected: '>=0',
        actual: invoice.totalNetMinor.toString(),
      });
    }

    // Pass 7 Fix #1: Enforce EN 16931 BR-CO-13 & BR-CO-15 arithmetic invariants before PO matching
    exceptions.push(...validateEn16931Arithmetic(invoice));

    // Gate 1: Unlocked PO hint -> Global Lock Order: budget_periods (2) -> purchase_orders (4)
    const poRef = invoice.poReferenceRaw ?? params.poNumberHint ?? null;
    const [poHint] = poRef
      ? await tx
          .select({ id: schema.purchaseOrders.id, budgetPeriodId: schema.purchaseOrders.budgetPeriodId })
          .from(schema.purchaseOrders)
          .where(
            and(
              eq(schema.purchaseOrders.workspaceId, workspaceId),
              eq(schema.purchaseOrders.poNumber, poRef)
            )
          )
          .limit(1)
      : [];

    if (poHint) {
      await tx
        .select({ id: schema.budgetPeriods.id })
        .from(schema.budgetPeriods)
        .where(eq(schema.budgetPeriods.id, poHint.budgetPeriodId))
        .for('update');
    }

    const [po] = poHint
      ? await tx
          .select()
          .from(schema.purchaseOrders)
          .where(eq(schema.purchaseOrders.id, poHint.id))
          .for('update')
      : [];

    if (!po) {
      exceptions.push({ gate: 1, code: 'PO_NOT_FOUND', actual: poRef ?? 'NONE' });
    } else {
      if (po.status === 'cancelled' || po.status === 'closed') {
        exceptions.push({ gate: 1, code: 'PO_NOT_OPEN', actual: po.status });
      }
      if (invoice.currency.trim().toUpperCase() !== po.currency.trim().toUpperCase()) {
        exceptions.push({
          gate: 1,
          code: 'CURRENCY_MISMATCH',
          expected: po.currency.trim(),
          actual: invoice.currency.trim(),
        });
      }
    }

    // Gate 2: Vendor VAT & SHA-256 IBAN Fraud Check
    const [vendor] = po
      ? await tx
          .select()
          .from(schema.vendors)
          .where(and(eq(schema.vendors.id, po.vendorId), eq(schema.vendors.workspaceId, workspaceId)))
          .limit(1)
      : [];

    if (po && !vendor) {
      exceptions.push({ gate: 2, code: 'VENDOR_NOT_FOUND' });
    } else if (vendor) {
      if (vendor.status !== 'approved') {
        exceptions.push({ gate: 2, code: 'VENDOR_NOT_APPROVED', actual: vendor.status });
      }
      const expectedVendorTax = vendor.vatId?.trim().toUpperCase() ?? '';
      const invVat = invoice.sellerVatId?.trim().toUpperCase() ?? '';
      const invTaxNo = invoice.sellerTaxNumber?.trim().toUpperCase() ?? '';
      const hasInvoiceTax = Boolean(invVat || invTaxNo);
      if (
        expectedVendorTax &&
        hasInvoiceTax &&
        invVat !== expectedVendorTax &&
        invTaxNo !== expectedVendorTax
      ) {
        exceptions.push({
          gate: 2,
          code: 'VENDOR_VAT_MISMATCH',
          expected: vendor.vatId ?? undefined,
          actual: invoice.sellerVatId ?? invoice.sellerTaxNumber ?? undefined,
        });
      }
      if (vendor.ibanHash) {
        if (!invoice.sellerIbanHash) {
          // Pass 16 Fail-Closed Security Fix: missing IBAN on an invoice for an IBAN-verified vendor MUST hold
          exceptions.push({
            gate: 2,
            code: 'MISSING_INVOICE_IBAN_HOLD',
            expected: vendor.ibanHash.slice(0, 12),
            actual: 'missing',
          });
        } else if (vendor.ibanHash !== invoice.sellerIbanHash) {
          exceptions.push({
            gate: 2,
            code: 'CRITICAL_IBAN_MISMATCH',
            expected: vendor.ibanHash.slice(0, 12),
            actual: invoice.sellerIbanHash.slice(0, 12),
          });
        }
      }
    }

    // Gate 3, 4, 5: Line Pairing, Cumulative Receipt Ceiling & BigInt Price/Header Tolerance
    const matchedPoLineByIdx = new Map<number, string>();
    let expectedInvoiceNetMinor = 0n;

    if (po) {
      const poLines = await tx
        .select()
        .from(schema.purchaseOrderLines)
        .where(eq(schema.purchaseOrderLines.poId, po.id));

      // Cumulative accepted receipts per PO line
      const receiptSums = await tx
        .select({
          poLineId: schema.receiptLines.poLineId,
          accepted: sql<string>`COALESCE(SUM(${schema.receiptLines.qtyAcceptedMicro}), 0)`,
        })
        .from(schema.receiptLines)
        .innerJoin(schema.receipts, eq(schema.receiptLines.receiptId, schema.receipts.id))
        .where(eq(schema.receipts.poId, po.id))
        .groupBy(schema.receiptLines.poLineId);
      const acceptedByPoLine = new Map(receiptSums.map((r) => [r.poLineId, BigInt(r.accepted)]));

      // Previously matched/exported invoice quantities per PO line
      const priorInvoicedSums = await tx
        .select({
          poLineId: schema.inboundInvoiceLines.matchedPoLineId,
          invoiced: sql<string>`COALESCE(SUM(${schema.inboundInvoiceLines.qtyInvoicedMicro}), 0)`,
        })
        .from(schema.inboundInvoiceLines)
        .innerJoin(
          schema.inboundInvoices,
          eq(schema.inboundInvoiceLines.invoiceId, schema.inboundInvoices.id)
        )
        .where(
          and(
            eq(schema.inboundInvoices.matchedPoId, po.id),
            ne(schema.inboundInvoices.invoiceTypeCode, '381'),
            inArray(schema.inboundInvoices.matchStatus, [
              'matched_auto',
              'matched_override',
              'exported',
            ])
          )
        )
        .groupBy(schema.inboundInvoiceLines.matchedPoLineId);

      const priorInvoicedByPoLine = new Map(
        priorInvoicedSums
          .filter((r): r is { poLineId: string; invoiced: string } => Boolean(r.poLineId))
          .map((r) => [r.poLineId, BigInt(r.invoiced)])
      );

      for (let i = 0; i < invoice.lines.length; i++) {
        const invLine = invoice.lines[i];
        // Gate 3: Pair strictly by BT-132 poLineRef first, else fallback to (sku, unitPrice) or unique sku
        let poLine =
          invLine.poLineRef !== null
            ? poLines.find((pl) => pl.lineNumber === invLine.poLineRef)
            : undefined;

        if (!poLine && invLine.sku) {
          const skuMatches = poLines.filter((pl) => pl.sku === invLine.sku);
          poLine =
            skuMatches.find((pl) => pl.unitPriceMinor === invLine.unitPriceMinor) ??
            (skuMatches.length === 1 ? skuMatches[0] : undefined);
        }
        if (!poLine && invLine.poLineRef === null && poLines.length === 1 && invoice.lines.length === 1) {
          poLine = poLines[0];
        }

        if (!poLine) {
          exceptions.push({
            gate: 3,
            code: 'UNMATCHED_INVOICE_LINE',
            invoiceLineId: invLine.invoiceLineId,
          });
          continue;
        }

        matchedPoLineByIdx.set(i, poLine.id);

        // Gate 4: Receipt quantity ceiling
        const acceptedMicro = acceptedByPoLine.get(poLine.id) ?? 0n;
        const alreadyInvoicedMicro = priorInvoicedByPoLine.get(poLine.id) ?? 0n;
        const nextTotalInvoiced = alreadyInvoicedMicro + invLine.qtyInvoicedMicro;
        const maxQtyAllowed =
          acceptedMicro + (acceptedMicro * BigInt(workspace.qtyTolBps)) / 10_000n;

        if (nextTotalInvoiced > maxQtyAllowed) {
          totalQtyVarianceMicro += nextTotalInvoiced - acceptedMicro;
          exceptions.push({
            gate: 4,
            code: 'QTY_EXCEEDS_RECEIPT',
            invoiceLineId: invLine.invoiceLineId,
            expected: acceptedMicro.toString(),
            actual: nextTotalInvoiced.toString(),
          });
        } else if (nextTotalInvoiced > acceptedMicro) {
          withinTolerance = true;
          totalQtyVarianceMicro += nextTotalInvoiced - acceptedMicro;
        }
        priorInvoicedByPoLine.set(poLine.id, nextTotalInvoiced);

        // Gate 5: Unit price & line net BigInt comparison
        const expectedLineNet = computeLineNetMinor(invLine.qtyInvoicedMicro, poLine.unitPriceMinor);
        expectedInvoiceNetMinor += expectedLineNet;

        const unitDiff = invLine.unitPriceMinor - poLine.unitPriceMinor;
        const absUnitDiff = absBigInt(unitDiff);
        const lineNetDiff = invLine.lineNetMinor - expectedLineNet;
        totalPriceVarianceMinor += lineNetDiff;

        if (absUnitDiff > 0n) {
          const maxUnitTol = (poLine.unitPriceMinor * BigInt(workspace.priceTolBps)) / 10_000n;
          const withinBps = absUnitDiff <= maxUnitTol;
          const withinAbs = absBigInt(lineNetDiff) <= workspace.absTolMinor;
          if (withinBps || withinAbs) {
            withinTolerance = true;
          } else {
            exceptions.push({
              gate: 5,
              code: 'UNIT_PRICE_VARIANCE',
              invoiceLineId: invLine.invoiceLineId,
              expected: poLine.unitPriceMinor.toString(),
              actual: invLine.unitPriceMinor.toString(),
            });
          }
        }
      }

      // Pass 2 Gate 5: BG-20/BG-21 document-level allowances & charges
      if (invoice.docChargesMinor > workspace.absTolMinor) {
        exceptions.push({
          gate: 5,
          code: 'UNAPPROVED_SURCHARGE',
          expected: workspace.absTolMinor.toString(),
          actual: invoice.docChargesMinor.toString(),
        });
      }

      const expectedHeaderNet =
        expectedInvoiceNetMinor + invoice.docChargesMinor - invoice.docAllowancesMinor;
      const headerDiff = absBigInt(invoice.totalNetMinor - expectedHeaderNet);
      const headerTolBpsAllowed =
        (expectedHeaderNet > 0n ? expectedHeaderNet : 0n) * BigInt(workspace.priceTolBps) / 10_000n;
      const effectiveHeaderTol =
        headerTolBpsAllowed > workspace.absTolMinor ? headerTolBpsAllowed : workspace.absTolMinor;

      if (headerDiff > 0n) {
        if (headerDiff <= effectiveHeaderTol) {
          withinTolerance = true;
        } else {
          exceptions.push({
            gate: 5,
            code: 'HEADER_TOTAL_VARIANCE',
            expected: expectedHeaderNet.toString(),
            actual: invoice.totalNetMinor.toString(),
          });
        }
      }
    }

    // Gate 6: Check tolerance-overrun budget buffer before finalizing outcome (budget_periods already locked at Gate 1)
    let pendingLiquidation: ReturnType<typeof computeLiquidationLegs> | null = null;
    if (exceptions.length === 0 && po) {
      const legs = computeLiquidationLegs({
        poEncumberedRemainingMinor: po.encumberedRemainingMinor,
        invoiceNetMinor: invoice.totalNetMinor,
        closePoOnMatch,
      });

      if (legs.availableDelta < 0n) {
        const balances = await getBudgetBalances(tx, po.budgetPeriodId);
        if (balances.availableMinor + legs.availableDelta < 0n) {
          exceptions.push({
            gate: 6,
            code: 'INSUFFICIENT_BUDGET_FOR_OVERRUN',
            expected: balances.availableMinor.toString(),
            actual: (-legs.availableDelta).toString(),
          });
        } else {
          pendingLiquidation = legs;
        }
      } else {
        pendingLiquidation = legs;
      }
    }

    // Persist invoice, lines, zero-sum liquidation & immutable audit record
    const outcome: 'pass' | 'pass_within_tolerance' | 'fail' =
      exceptions.length > 0 ? 'fail' : withinTolerance ? 'pass_within_tolerance' : 'pass';

    const [insertedInvoice] = await tx
      .insert(schema.inboundInvoices)
      .values({
        workspaceId,
        vendorId: vendor?.id ?? null,
        matchedPoId: po?.id ?? null,
        sourceFormat: invoice.sourceFormat,
        profileUrn: invoice.profileUrn,
        invoiceNumber: invoice.invoiceNumber,
        invoiceTypeCode: invoice.invoiceTypeCode,
        precedingInvoiceNumber: invoice.precedingInvoiceNumber,
        issueDate: invoice.issueDate,
        currency: invoice.currency.trim().toUpperCase(),
        buyerReference: invoice.buyerReference,
        poReferenceRaw: poRef,
        sellerVatId: invoice.sellerVatId,
        sellerIbanHash: invoice.sellerIbanHash,
        docAllowancesMinor: invoice.docAllowancesMinor,
        docChargesMinor: invoice.docChargesMinor,
        totalNetMinor: invoice.totalNetMinor,
        totalVatMinor: invoice.totalVatMinor,
        totalGrossMinor: invoice.totalGrossMinor,
        prepaidMinor: invoice.prepaidMinor ?? 0n,
        roundingMinor: invoice.roundingMinor ?? 0n,
        duePayableMinor: invoice.duePayableMinor,
        primaryTaxCategory: derivePrimaryTaxCategory(invoice.vatBreakdown),
        skontoMinor: derivePrimarySkontoMinor(invoice.skontoTerms),
        matchedVendorIbanHash: outcome !== 'fail' && vendor ? vendor.ibanHash : null,
        rawXmlSha256: invoice.rawXmlSha256,
        wormArchiveUri,
        matchStatus: outcome === 'fail' ? 'exception_hold' : 'matched_auto',
      })
      .returning();

    if (invoice.lines.length > 0) {
      await tx.insert(schema.inboundInvoiceLines).values(
        invoice.lines.map((l, idx) => ({
          invoiceId: insertedInvoice.id,
          invoiceLineId: l.invoiceLineId,
          poLineRef: l.poLineRef,
          matchedPoLineId: matchedPoLineByIdx.get(idx) ?? null,
          sku: l.sku,
          description: l.description,
          uomCode: l.uomCode,
          qtyInvoicedMicro: l.qtyInvoicedMicro,
          unitPriceMinor: l.unitPriceMinor,
          lineNetMinor: l.lineNetMinor,
        }))
      );
    }

    let budgetBatchId: string | null = null;
    if (outcome !== 'fail' && po && pendingLiquidation) {
      const legs = pendingLiquidation;

      const candidateLegs: Array<{
        bucket: 'encumbered' | 'actual' | 'available';
        deltaMinor: bigint;
      }> = [];

      if (legs.releaseFromEncumbered !== 0n) {
        candidateLegs.push({
          bucket: 'encumbered',
          deltaMinor: -legs.releaseFromEncumbered,
        });
      }
      if (legs.actualDelta !== 0n) {
        candidateLegs.push({
          bucket: 'actual',
          deltaMinor: legs.actualDelta,
        });
      }
      if (legs.availableDelta !== 0n) {
        candidateLegs.push({
          bucket: 'available',
          deltaMinor: legs.availableDelta,
        });
      }

      if (candidateLegs.length >= 2) {
        const [batch] = await tx
          .insert(schema.budgetJournalBatches)
          .values({
            workspaceId,
            budgetPeriodId: po.budgetPeriodId,
            eventType: 'liquidate_match',
            referenceType: 'invoice_match',
            referenceId: insertedInvoice.id,
            idempotencyKey: `match:${insertedInvoice.id}`,
          })
          .returning();

        await tx.insert(schema.budgetLedgerLines).values(
          candidateLegs.map((leg) => ({
            batchId: batch.id,
            budgetPeriodId: po.budgetPeriodId,
            bucket: leg.bucket,
            deltaMinor: leg.deltaMinor,
          }))
        );
        budgetBatchId = batch.id;
      }

      await tx
        .update(schema.purchaseOrders)
        .set({
          encumberedRemainingMinor: legs.nextEncumberedRemaining,
          ...(closePoOnMatch ? { status: 'closed' } : {}),
        })
        .where(eq(schema.purchaseOrders.id, po.id));
    }

    await tx.insert(schema.threeWayMatches).values({
      workspaceId,
      invoiceId: insertedInvoice.id,
      poId: po?.id ?? null,
      outcome,
      priceVarianceMinor: totalPriceVarianceMinor,
      qtyVarianceMicro: totalQtyVarianceMicro,
      exceptionsJson: exceptions,
      budgetBatchId,
    });

    return {
      outcome,
      invoiceId: insertedInvoice.id,
      exceptions,
      budgetBatchId,
    };
  });
}
