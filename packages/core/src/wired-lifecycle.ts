import crypto from 'node:crypto';
import { and, asc, desc, eq, gt, inArray, ne } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';
import { sha256Iban, type CanonicalInvoice } from '@openpo/einvoice';
import { assertPoQuotaAvailable } from './billing-entitlements';
import { computeLiquidationLegs, formatMinorBigInt, assertTenantOwnership } from './hardened-services';
import { getBudgetBalances } from './ledger-service';
import { applyCreditNoteReversal } from './reversals';
import { decryptSensitiveField, buildSepaPain001v09Xml } from './iban-vault';
import { withDeadlockRetry, getWorkspaceFiscalYear, sha256Hex, type CoreDbTx } from './tx-guard';

export type CanonicalInvoiceV2 = CanonicalInvoice;

const absBigInt = (v: bigint) => (v < 0n ? -v : v);

/**
 * Issues a gapless PO inside an active transaction following Global Lock Hierarchy:
 *   1. workspaces (via assertPoQuotaAvailable) -> 2. budget_periods -> 5. requisitions -> 7. po_sequences
 * Persists ONLY SHA-256 `supplierPortalTokenHash` in Postgres and returns `supplierPortalToken` once.
 */
async function issuePurchaseOrderInTx(
  tx: CoreDbTx,
  params: {
    workspaceId: string;
    requisitionId: string;
    approveWithUserId?: string;
  }
) {
  // Unlocked hint lookup so locks are acquired strictly in ascending global hierarchy order
  const [reqHint] = await tx
    .select({
      id: schema.requisitions.id,
      budgetPeriodId: schema.requisitions.budgetPeriodId,
    })
    .from(schema.requisitions)
    .where(
      and(
        eq(schema.requisitions.id, params.requisitionId),
        eq(schema.requisitions.workspaceId, params.workspaceId)
      )
    )
    .limit(1);

  if (!reqHint) {
    throw new Error(
      params.approveWithUserId
        ? 'REQUISITION_ALREADY_RESOLVED_OR_NOT_FOUND'
        : 'FORBIDDEN_OR_NOT_FOUND:requisition'
    );
  }

  // Lock #1: workspaces (inside assertPoQuotaAvailable) + read workspace IANA timezone
  await assertPoQuotaAvailable(tx, params.workspaceId);
  const [ws] = await tx
    .select({ timezone: schema.workspaces.timezone })
    .from(schema.workspaces)
    .where(eq(schema.workspaces.id, params.workspaceId))
    .limit(1);

  // Lock #2: budget_periods
  await tx
    .select({ id: schema.budgetPeriods.id })
    .from(schema.budgetPeriods)
    .where(eq(schema.budgetPeriods.id, reqHint.budgetPeriodId))
    .for('update');

  // Lock #5: requisitions
  const [req] = await tx
    .select()
    .from(schema.requisitions)
    .where(
      and(
        eq(schema.requisitions.id, params.requisitionId),
        eq(schema.requisitions.workspaceId, params.workspaceId)
      )
    )
    .for('update');

  if (!req) {
    throw new Error(
      params.approveWithUserId
        ? 'REQUISITION_ALREADY_RESOLVED_OR_NOT_FOUND'
        : 'FORBIDDEN_OR_NOT_FOUND:requisition'
    );
  }

  if (params.approveWithUserId) {
    if (req.status !== 'pending_approval') {
      throw new Error('REQUISITION_ALREADY_RESOLVED_OR_NOT_FOUND');
    }
    await tx
      .update(schema.requisitions)
      .set({
        status: 'approved',
        approvedByUserId: params.approveWithUserId,
        approvedAt: new Date(),
      })
      .where(eq(schema.requisitions.id, req.id));
  } else if (req.status !== 'approved') {
    throw new Error(`REQUISITION_NOT_APPROVED:${req.status}`);
  }

  const balances = await getBudgetBalances(tx, req.budgetPeriodId);
  if (req.totalNetMinor > balances.availableMinor) {
    throw new Error(`INSUFFICIENT_BUDGET:available=${balances.availableMinor}`);
  }

  // Pass 10 Fix #6: Derive fiscalYear in workspace-local IANA timezone (default Europe/Berlin)
  const fiscalYear = getWorkspaceFiscalYear(ws?.timezone ?? 'Europe/Berlin');
  await tx
    .insert(schema.poSequences)
    .values({ workspaceId: params.workspaceId, fiscalYear, lastNumber: 0 })
    .onConflictDoNothing();

  // Lock #7: po_sequences
  const [seq] = await tx
    .select()
    .from(schema.poSequences)
    .where(
      and(
        eq(schema.poSequences.workspaceId, params.workspaceId),
        eq(schema.poSequences.fiscalYear, fiscalYear)
      )
    )
    .for('update');

  const nextNum = seq.lastNumber + 1;
  await tx
    .update(schema.poSequences)
    .set({ lastNumber: nextNum })
    .where(
      and(
        eq(schema.poSequences.workspaceId, params.workspaceId),
        eq(schema.poSequences.fiscalYear, fiscalYear)
      )
    );

  const poNumber = `PO-${fiscalYear}-${String(nextNum).padStart(5, '0')}`;

  // Pass 10 Fix #7: Generate raw bearer token once; persist ONLY SHA-256 hash in Postgres
  const rawPortalToken = crypto.randomBytes(24).toString('base64url');
  const supplierPortalTokenHash = sha256Hex(rawPortalToken);

  const [po] = await tx
    .insert(schema.purchaseOrders)
    .values({
      workspaceId: params.workspaceId,
      requisitionId: req.id,
      budgetPeriodId: req.budgetPeriodId,
      vendorId: req.vendorId,
      poNumber,
      currency: req.currency.trim(),
      totalNetMinor: req.totalNetMinor,
      encumberedRemainingMinor: req.totalNetMinor,
      status: 'issued',
      supplierPortalTokenHash,
    })
    .returning();

  const parsedLines = req.linesJson as Array<{
    lineNumber: number;
    sku: string | null;
    description: string;
    uomCode: string;
    qtyMicro: string;
    unitPriceMinor: string;
    lineNetMinor: string;
    vatRateBps: number;
  }>;

  await tx.insert(schema.purchaseOrderLines).values(
    parsedLines.map((l) => ({
      poId: po.id,
      lineNumber: l.lineNumber,
      sku: l.sku,
      description: l.description,
      uomCode: l.uomCode,
      qtyOrderedMicro: BigInt(l.qtyMicro),
      unitPriceMinor: BigInt(l.unitPriceMinor),
      lineNetMinor: BigInt(l.lineNetMinor),
      vatRateBps: l.vatRateBps,
    }))
  );

  const [batch] = await tx
    .insert(schema.budgetJournalBatches)
    .values({
      workspaceId: params.workspaceId,
      budgetPeriodId: req.budgetPeriodId,
      eventType: 'encumber_po',
      referenceType: 'po',
      referenceId: po.id,
      idempotencyKey: `encumber:${po.id}`,
    })
    .returning();

  await tx.insert(schema.budgetLedgerLines).values([
    {
      batchId: batch.id,
      budgetPeriodId: req.budgetPeriodId,
      bucket: 'available',
      deltaMinor: -req.totalNetMinor,
    },
    {
      batchId: batch.id,
      budgetPeriodId: req.budgetPeriodId,
      bucket: 'encumbered',
      deltaMinor: req.totalNetMinor,
    },
  ]);

  await tx
    .update(schema.requisitions)
    .set({ status: 'converted_to_po' })
    .where(eq(schema.requisitions.id, req.id));

  return { ...po, supplierPortalToken: rawPortalToken };
}

/**
 * Hardened PO Issuer (Passes 4–10):
 * - Global lock hierarchy + 40P01 deadlock retry
 * - Enforces tenant ownership & plan PO quota
 * - Timezone-accurate fiscal year sequencing & hash-only portal token persistence
 */
export async function issuePurchaseOrderV2(
  db: PostgresJsDatabase<typeof schema>,
  params: { workspaceId: string; requisitionId: string }
) {
  return withDeadlockRetry(db, (tx) => issuePurchaseOrderInTx(tx, params));
}

/**
 * Atomic single-transaction Requisition Approval + PO Issuance under Global Lock Hierarchy.
 * If quota or budget checks fail, approval rolls back cleanly so requisition stays `pending_approval`.
 */
export async function approveAndIssueRequisitionV2(
  db: PostgresJsDatabase<typeof schema>,
  params: { workspaceId: string; requisitionId: string; approverUserId: string }
) {
  return withDeadlockRetry(db, (tx) =>
    issuePurchaseOrderInTx(tx, {
      workspaceId: params.workspaceId,
      requisitionId: params.requisitionId,
      approveWithUserId: params.approverUserId,
    })
  );
}

/**
 * Audited Human Exception Override:
 * Resolves an `exception_hold` invoice into `matched_override`, posts exact zero-sum liquidation,
 * and HARD-BLOCKS override on CRITICAL_IBAN_MISMATCH unless `confirmIbanVerifiedOutOfBand: true`.
 */
export async function overrideHeldInvoiceMatch(
  db: PostgresJsDatabase<typeof schema>,
  params: {
    workspaceId: string;
    invoiceId: string;
    approverUserId: string;
    overrideReason: string;
    closePoOnMatch: boolean;
    confirmIbanVerifiedOutOfBand?: boolean;
  }
) {
  if (params.overrideReason.trim().length < 8) {
    throw new Error('OVERRIDE_REASON_TOO_SHORT:minimum_8_chars_for_audit_trail');
  }

  return withDeadlockRetry(db, async (tx) => {
    // Unlocked hint lookup -> Global Lock Order: budget_periods (2) -> purchase_orders (4) -> inbound_invoices (6)
    const [invHint] = await tx
      .select({
        id: schema.inboundInvoices.id,
        matchedPoId: schema.inboundInvoices.matchedPoId,
      })
      .from(schema.inboundInvoices)
      .where(
        and(
          eq(schema.inboundInvoices.id, params.invoiceId),
          eq(schema.inboundInvoices.workspaceId, params.workspaceId)
        )
      )
      .limit(1);

    if (!invHint) throw new Error('FORBIDDEN_OR_NOT_FOUND:invoice');
    if (!invHint.matchedPoId) throw new Error('CANNOT_OVERRIDE_WITHOUT_LINKED_PO');

    const [poHint] = await tx
      .select({ id: schema.purchaseOrders.id, budgetPeriodId: schema.purchaseOrders.budgetPeriodId })
      .from(schema.purchaseOrders)
      .where(
        and(
          eq(schema.purchaseOrders.id, invHint.matchedPoId),
          eq(schema.purchaseOrders.workspaceId, params.workspaceId)
        )
      )
      .limit(1);

    if (!poHint) throw new Error('FORBIDDEN_OR_NOT_FOUND:po');

    // Lock #2: budget_periods
    await tx
      .select({ id: schema.budgetPeriods.id })
      .from(schema.budgetPeriods)
      .where(eq(schema.budgetPeriods.id, poHint.budgetPeriodId))
      .for('update');

    // Lock #4: purchase_orders
    const [poRow] = await tx
      .select({
        id: schema.purchaseOrders.id,
        budgetPeriodId: schema.purchaseOrders.budgetPeriodId,
        encumberedRemainingMinor: schema.purchaseOrders.encumberedRemainingMinor,
      })
      .from(schema.purchaseOrders)
      .where(
        and(
          eq(schema.purchaseOrders.id, poHint.id),
          eq(schema.purchaseOrders.workspaceId, params.workspaceId)
        )
      )
      .for('update');

    if (!poRow) throw new Error('FORBIDDEN_OR_NOT_FOUND:po');

    // Lock #6: inbound_invoices
    const [inv] = await tx
      .select()
      .from(schema.inboundInvoices)
      .where(
        and(
          eq(schema.inboundInvoices.id, params.invoiceId),
          eq(schema.inboundInvoices.workspaceId, params.workspaceId)
        )
      )
      .for('update');

    if (!inv) throw new Error('FORBIDDEN_OR_NOT_FOUND:invoice');
    if (inv.matchStatus !== 'exception_hold') {
      throw new Error(`INVOICE_NOT_ON_HOLD:${inv.matchStatus}`);
    }
    if (!inv.matchedPoId) throw new Error('CANNOT_OVERRIDE_WITHOUT_LINKED_PO');

    const [latestMatch] = await tx
      .select()
      .from(schema.threeWayMatches)
      .where(eq(schema.threeWayMatches.invoiceId, inv.id))
      .orderBy(desc(schema.threeWayMatches.evaluatedAt))
      .limit(1);

    const exceptions = (latestMatch?.exceptionsJson ?? []) as Array<{ code: string }>;
    const hasIbanFraudFlag = exceptions.some((e) => e.code === 'CRITICAL_IBAN_MISMATCH');
    if (hasIbanFraudFlag && !params.confirmIbanVerifiedOutOfBand) {
      throw new Error('IBAN_FRAUD_HOLD:explicit_out_of_band_callback_verification_required');
    }

    const legs = computeLiquidationLegs({
      poEncumberedRemainingMinor: poRow.encumberedRemainingMinor,
      invoiceNetMinor: inv.totalNetMinor,
      closePoOnMatch: params.closePoOnMatch,
    });

    if (legs.availableDelta < 0n) {
      const balances = await getBudgetBalances(tx, poRow.budgetPeriodId);
      if (balances.availableMinor + legs.availableDelta < 0n) {
        throw new Error(
          `INSUFFICIENT_BUDGET_FOR_OVERRUN:available=${balances.availableMinor}:overrun=${-legs.availableDelta}`
        );
      }
    }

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

    let batchId: string | null = null;
    if (candidateLegs.length >= 2) {
      const [batch] = await tx
        .insert(schema.budgetJournalBatches)
        .values({
          workspaceId: params.workspaceId,
          budgetPeriodId: poRow.budgetPeriodId,
          eventType: 'liquidate_match',
          referenceType: 'invoice_match',
          referenceId: inv.id,
          idempotencyKey: `override:${inv.id}`,
        })
        .returning();

      await tx.insert(schema.budgetLedgerLines).values(
        candidateLegs.map((leg) => ({
          batchId: batch.id,
          budgetPeriodId: poRow.budgetPeriodId,
          bucket: leg.bucket,
          deltaMinor: leg.deltaMinor,
        }))
      );
      batchId = batch.id;
    }

    await tx
      .update(schema.purchaseOrders)
      .set({
        encumberedRemainingMinor: legs.nextEncumberedRemaining,
        ...(params.closePoOnMatch ? { status: 'closed' } : {}),
      })
      .where(eq(schema.purchaseOrders.id, poRow.id));

    await tx
      .update(schema.inboundInvoices)
      .set({ matchStatus: 'matched_override' })
      .where(eq(schema.inboundInvoices.id, inv.id));

    return {
      invoiceId: inv.id,
      status: 'matched_override' as const,
      batchId,
      approverUserId: params.approverUserId,
      overrideReason: params.overrideReason,
    };
  });
}

/**
 * Pass 4 Fix #4: EUR-only SEPA pain.001.001.09 batch exporter with live AAD IBAN decryption
 * and pre-export SHA-256 tamper verification against vendors.iban_hash.
 */
export async function exportSepaBatchVerified(
  db: PostgresJsDatabase<typeof schema>,
  params: {
    workspaceId: string;
    masterKeyHex: string;
    debtorName: string;
    debtorIban: string;
    debtorBic?: string;
    limit?: number;
  }
) {
  return db.transaction(async (tx) => {
    const locked = await tx
      .select()
      .from(schema.inboundInvoices)
      .where(
        and(
          eq(schema.inboundInvoices.workspaceId, params.workspaceId),
          eq(schema.inboundInvoices.currency, 'EUR'), // Strictly EUR only for SEPA
          ne(schema.inboundInvoices.invoiceTypeCode, '381'), // Never wire outbound SEPA for credit notes
          gt(schema.inboundInvoices.totalGrossMinor, 0n),
          inArray(schema.inboundInvoices.matchStatus, ['matched_auto', 'matched_override'])
        )
      )
      .orderBy(asc(schema.inboundInvoices.createdAt))
      .limit(params.limit ?? 100)
      .for('update', { skipLocked: true });

    if (locked.length === 0) return { count: 0, xml: '' };

    const ids = locked.map((i) => i.id);
    const poIds = locked.map((i) => i.matchedPoId).filter((x): x is string => Boolean(x));
    const vendorIds = locked.map((i) => i.vendorId).filter((x): x is string => Boolean(x));

    const [pos, vendorRows] = await Promise.all([
      poIds.length > 0
        ? tx.select().from(schema.purchaseOrders).where(inArray(schema.purchaseOrders.id, poIds))
        : [],
      vendorIds.length > 0
        ? tx
            .select({
              id: schema.vendors.id,
              legalName: schema.vendors.legalName,
              ibanHash: schema.vendors.ibanHash,
              ibanEncrypted: schema.vendors.ibanEncrypted,
            })
            .from(schema.vendors)
            .where(
              and(
                eq(schema.vendors.workspaceId, params.workspaceId),
                inArray(schema.vendors.id, vendorIds)
              )
            )
        : [],
    ]);

    const poMap = new Map(pos.map((p) => [p.id, p]));
    const vendorMap = new Map(vendorRows.map((v) => [v.id, v]));

    const transfers = locked.map((inv) => {
      const vendor = inv.vendorId ? vendorMap.get(inv.vendorId) : undefined;
      if (!vendor?.ibanEncrypted || !vendor.ibanHash) {
        throw new Error(`MISSING_VERIFIED_VENDOR_IBAN:invoice=${inv.invoiceNumber}`);
      }
      const decryptedIban = decryptSensitiveField(
        Buffer.from(vendor.ibanEncrypted),
        params.masterKeyHex,
        params.workspaceId
      );
      // Pre-wire integrity check: ciphertext must still match stored SHA-256 fingerprint
      if (sha256Iban(decryptedIban) !== vendor.ibanHash) {
        throw new Error(`CRITICAL_IBAN_HASH_TAMPER_DETECTED:vendor=${vendor.id}`);
      }
      const po = inv.matchedPoId ? poMap.get(inv.matchedPoId) : undefined;
      return {
        endToEndId: po?.poNumber ?? inv.invoiceNumber,
        amountMinor: inv.totalGrossMinor,
        currency: 'EUR' as const,
        creditorName: vendor.legalName,
        creditorIban: decryptedIban,
        remittanceText: `${inv.invoiceNumber} / ${po?.poNumber ?? ''}`.trim(),
      };
    });

    const xml = buildSepaPain001v09Xml({
      messageId: `OPENPO-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      executionDateIso: new Date().toISOString().slice(0, 10),
      debtorName: params.debtorName,
      debtorIban: params.debtorIban,
      debtorBic: params.debtorBic,
      transfers,
    });

    await tx
      .update(schema.inboundInvoices)
      .set({ matchStatus: 'exported' })
      .where(inArray(schema.inboundInvoices.id, ids));

    return { count: locked.length, xml };
  });
}

export { assertTenantOwnership, applyCreditNoteReversal, formatMinorBigInt, absBigInt };
