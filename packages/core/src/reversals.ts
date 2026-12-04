import { and, eq, isNull } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';

/**
 * Cancels an open PO, zeroes encumbered_remaining_minor (Pass 3 Fix #2), releases remaining
 * encumbrance back to `available`, and revokes any active Ed25519 Spend Lease atomically.
 */
export async function cancelPurchaseOrder(
  db: PostgresJsDatabase<typeof schema>,
  params: { workspaceId: string; poId: string; reason: string }
) {
  return db.transaction(async (tx) => {
    const [po] = await tx
      .select()
      .from(schema.purchaseOrders)
      .where(
        and(
          eq(schema.purchaseOrders.id, params.poId),
          eq(schema.purchaseOrders.workspaceId, params.workspaceId)
        )
      )
      .for('update');

    if (!po) throw new Error('FORBIDDEN_OR_NOT_FOUND:po');
    if (po.status === 'closed' || po.status === 'cancelled') {
      throw new Error(`PO_ALREADY_TERMINAL:${po.status}`);
    }

    // Block cancellation if goods were already received
    const [existingReceipt] = await tx
      .select({ id: schema.receipts.id })
      .from(schema.receipts)
      .where(eq(schema.receipts.poId, po.id))
      .limit(1);

    if (existingReceipt) {
      throw new Error('CANNOT_CANCEL_PO_WITH_RECEIPTS:use_partial_close_instead');
    }

    const releaseMinor = po.encumberedRemainingMinor;

    // 1. Revoke any unredeemed Ed25519 spend lease bound to this PO
    await tx
      .update(schema.spendLeases)
      .set({ status: 'revoked' })
      .where(and(eq(schema.spendLeases.poId, po.id), eq(schema.spendLeases.status, 'active')));

    // 2. Reverse remaining encumbrance back into `available` (zero-sum double-entry)
    if (releaseMinor > 0n) {
      await tx
        .select({ id: schema.budgetPeriods.id })
        .from(schema.budgetPeriods)
        .where(eq(schema.budgetPeriods.id, po.budgetPeriodId))
        .for('update');

      const [batch] = await tx
        .insert(schema.budgetJournalBatches)
        .values({
          workspaceId: params.workspaceId,
          budgetPeriodId: po.budgetPeriodId,
          eventType: 'release_cancel',
          referenceType: 'po',
          referenceId: po.id,
          idempotencyKey: `cancel:${po.id}`,
        })
        .returning();

      await tx.insert(schema.budgetLedgerLines).values([
        {
          batchId: batch.id,
          budgetPeriodId: po.budgetPeriodId,
          bucket: 'encumbered',
          deltaMinor: -releaseMinor,
        },
        {
          batchId: batch.id,
          budgetPeriodId: po.budgetPeriodId,
          bucket: 'available',
          deltaMinor: releaseMinor,
        },
      ]);
    }

    // Pass 3 Fix #2: Always zero encumberedRemainingMinor on cancellation
    const [updated] = await tx
      .update(schema.purchaseOrders)
      .set({ status: 'cancelled', encumberedRemainingMinor: 0n })
      .where(eq(schema.purchaseOrders.id, po.id))
      .returning();

    return {
      poNumber: updated.poNumber,
      status: updated.status,
      releasedMinor: releaseMinor,
      reason: params.reason,
    };
  });
}

type DbOrTx =
  | PostgresJsDatabase<typeof schema>
  | Parameters<Parameters<PostgresJsDatabase<typeof schema>['transaction']>[0]>[0];

/**
 * Processes an EN 16931 Credit Note (BT-3 = 381) linked to a previously matched invoice (BT-25),
 * returning credited net funds from `actual` back to `available`.
 */
export async function applyCreditNoteReversal(
  dbOrTx: DbOrTx,
  params: {
    workspaceId: string;
    creditNoteInvoiceId: string;
    precedingInvoiceNumber: string;
    sellerVatId: string | null;
    creditNetMinor: bigint; // Positive magnitude of credit being reversed
  }
) {
  if (params.creditNetMinor <= 0n) {
    throw new Error('Credit note reversal amount must be positive');
  }

  const execute = async (tx: DbOrTx) => {
    const [parent] = await tx
      .select()
      .from(schema.inboundInvoices)
      .where(
        and(
          eq(schema.inboundInvoices.workspaceId, params.workspaceId),
          params.sellerVatId
            ? eq(schema.inboundInvoices.sellerVatId, params.sellerVatId)
            : isNull(schema.inboundInvoices.sellerVatId),
          eq(schema.inboundInvoices.invoiceNumber, params.precedingInvoiceNumber)
        )
      )
      .for('update');

    if (!parent || !parent.matchedPoId) {
      throw new Error(`PRECEDING_INVOICE_NOT_FOUND:${params.precedingInvoiceNumber}`);
    }
    if (params.creditNetMinor > parent.totalNetMinor) {
      throw new Error(
        `CREDIT_EXCEEDS_PARENT_INVOICE:${params.creditNetMinor}>${parent.totalNetMinor}`
      );
    }

    const [po] = await tx
      .select()
      .from(schema.purchaseOrders)
      .where(eq(schema.purchaseOrders.id, parent.matchedPoId))
      .limit(1);

    if (!po) {
      throw new Error(`PARENT_PO_NOT_FOUND:${parent.matchedPoId}`);
    }

    const [batch] = await tx
      .insert(schema.budgetJournalBatches)
      .values({
        workspaceId: params.workspaceId,
        budgetPeriodId: po.budgetPeriodId,
        eventType: 'liquidate_match',
        referenceType: 'invoice_match',
        referenceId: params.creditNoteInvoiceId,
        idempotencyKey: `credit_note:${params.creditNoteInvoiceId}`,
      })
      .returning();

    await tx.insert(schema.budgetLedgerLines).values([
      {
        batchId: batch.id,
        budgetPeriodId: po.budgetPeriodId,
        bucket: 'actual',
        deltaMinor: -params.creditNetMinor,
      },
      {
        batchId: batch.id,
        budgetPeriodId: po.budgetPeriodId,
        bucket: 'available',
        deltaMinor: params.creditNetMinor,
      },
    ]);

    await tx
      .update(schema.inboundInvoices)
      .set({ matchStatus: 'matched_auto', matchedPoId: po.id })
      .where(eq(schema.inboundInvoices.id, params.creditNoteInvoiceId));

    return {
      reversedMinor: params.creditNetMinor,
      parentInvoiceId: parent.id,
      poId: po.id,
      batchId: batch.id,
    };
  };

  if ('transaction' in dbOrTx && typeof dbOrTx.transaction === 'function') {
    return (dbOrTx as PostgresJsDatabase<typeof schema>).transaction((tx) => execute(tx));
  }
  return execute(dbOrTx);
}
