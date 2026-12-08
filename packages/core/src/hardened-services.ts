import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, lte, or, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';
import {
  buildDatevExtfV700Buchungsstapel,
  encodeWindows1252,
  type DatevExtfOptions,
} from './datev-extf';

type AuditExecutor = Pick<PostgresJsDatabase<typeof schema>, 'insert'>;

/** Append-only audit journal recorder (GoBD-hardened by BEFORE UPDATE OR DELETE trigger). */
export async function recordAuditEvent(
  dbOrTx: AuditExecutor,
  params: {
    workspaceId: string;
    actorType: 'human' | 'agent' | 'system' | 'webhook';
    actorId: string;
    action: string;
    targetType: string;
    targetId: string;
    reason?: string | null;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await dbOrTx.insert(schema.auditEvents).values({
    workspaceId: params.workspaceId,
    actorType: params.actorType,
    actorId: params.actorId,
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
    reason: params.reason ?? null,
    metadataJson: params.metadata ?? {},
  });
}

/** Exact integer-cent formatter without IEEE-754 floats: 398005n -> "3980.05" (or "3980,05") */
export function formatMinorBigInt(minor: bigint, decimalSep: '.' | ',' = '.'): string {
  const neg = minor < 0n ? '-' : '';
  const abs = minor < 0n ? -minor : minor;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  return `${neg}${whole}${decimalSep}${frac}`;
}

/**
 * Pass 1 Fix #2: Exact double-entry liquidation for partial invoices, final close, and +1% tolerance overruns.
 * Guarantees SUM(legs) === 0n and encumberedRemainingMinor >= 0n on every transition.
 */
export function computeLiquidationLegs(params: {
  poEncumberedRemainingMinor: bigint;
  invoiceNetMinor: bigint;
  closePoOnMatch: boolean;
}) {
  const { poEncumberedRemainingMinor, invoiceNetMinor, closePoOnMatch } = params;
  if (invoiceNetMinor < 0n) {
    throw new Error('Credit notes (BT-3=381) must route to creditNoteReverse()');
  }
  const releaseFromEncumbered = closePoOnMatch
    ? poEncumberedRemainingMinor
    : invoiceNetMinor <= poEncumberedRemainingMinor
      ? invoiceNetMinor
      : poEncumberedRemainingMinor;

  // Positive = unused budget released back to available; Negative = +1% tolerance overrun drawn from available
  const availableDelta = releaseFromEncumbered - invoiceNetMinor;
  const nextEncumberedRemaining = poEncumberedRemainingMinor - releaseFromEncumbered;

  return {
    releaseFromEncumbered,
    actualDelta: invoiceNetMinor,
    availableDelta,
    nextEncumberedRemaining,
  };
}

/**
 * Pass 1 Fix #1: Strictly tenant-scoped ownership assertion before PO issuance or Spend Lease minting.
 */
export async function assertTenantOwnership(
  db: PostgresJsDatabase<typeof schema>,
  table: 'requisitions' | 'purchaseOrders',
  id: string,
  workspaceId: string
): Promise<void> {
  const target = table === 'requisitions' ? schema.requisitions : schema.purchaseOrders;
  const [row] = await db
    .select({ id: target.id })
    .from(target)
    .where(and(eq(target.id, id), eq(target.workspaceId, workspaceId)))
    .limit(1);
  if (!row) throw new Error(`FORBIDDEN_OR_NOT_FOUND:${table}:${id}`);
}

/**
 * Pass 1 Fix #5: Receipt logging with cumulative over-receipt guard and deterministic partial vs full PO status.
 */
export async function logValidatedReceipt(
  db: PostgresJsDatabase<typeof schema>,
  params: {
    workspaceId: string;
    poNumber: string;
    recordedByType: 'agent' | 'human' | 'webhook';
    recordedById: string;
    deliveryNoteRef?: string;
    lines: Array<{ lineNumber: number; qtyAcceptedMicro: bigint; qtyRejectedMicro: bigint }>;
  }
) {
  if (params.lines.length === 0) {
    throw new Error('RECEIPT_REQUIRES_AT_LEAST_ONE_LINE');
  }
  return db.transaction(async (tx) => {
    const [po] = await tx
      .select()
      .from(schema.purchaseOrders)
      .where(
        and(
          eq(schema.purchaseOrders.workspaceId, params.workspaceId),
          eq(schema.purchaseOrders.poNumber, params.poNumber)
        )
      )
      .for('update');

    if (!po) throw new Error(`PO_NOT_FOUND:${params.poNumber}`);
    if (po.status === 'closed' || po.status === 'cancelled') {
      throw new Error(`PO_NOT_RECEIVABLE:${po.status}`);
    }

    const poLines = await tx
      .select()
      .from(schema.purchaseOrderLines)
      .where(eq(schema.purchaseOrderLines.poId, po.id));

    const priorRows = await tx
      .select({
        poLineId: schema.receiptLines.poLineId,
        accepted: sql<string>`COALESCE(SUM(${schema.receiptLines.qtyAcceptedMicro}), 0)`,
      })
      .from(schema.receiptLines)
      .innerJoin(schema.receipts, eq(schema.receiptLines.receiptId, schema.receipts.id))
      .where(eq(schema.receipts.poId, po.id))
      .groupBy(schema.receiptLines.poLineId);

    const cumulativeByLine = new Map(priorRows.map((r) => [r.poLineId, BigInt(r.accepted)]));

    const [receipt] = await tx
      .insert(schema.receipts)
      .values({
        workspaceId: params.workspaceId,
        poId: po.id,
        recordedByType: params.recordedByType,
        recordedById: params.recordedById,
        deliveryNoteRef: params.deliveryNoteRef ?? null,
      })
      .returning();

    for (const inputLine of params.lines) {
      const poLine = poLines.find((pl) => pl.lineNumber === inputLine.lineNumber);
      if (!poLine) throw new Error(`PO_LINE_NOT_FOUND:${inputLine.lineNumber}`);
      if (inputLine.qtyAcceptedMicro < 0n || inputLine.qtyRejectedMicro < 0n) {
        throw new Error(`NEGATIVE_RECEIPT_QTY:line=${inputLine.lineNumber}`);
      }
      const alreadyAccepted = cumulativeByLine.get(poLine.id) ?? 0n;
      const nextAccepted = alreadyAccepted + inputLine.qtyAcceptedMicro;
      if (nextAccepted > poLine.qtyOrderedMicro) {
        throw new Error(
          `OVER_RECEIPT_BLOCKED: line=${inputLine.lineNumber} ordered=${poLine.qtyOrderedMicro} attempted=${nextAccepted}`
        );
      }
      cumulativeByLine.set(poLine.id, nextAccepted);
      await tx.insert(schema.receiptLines).values({
        receiptId: receipt.id,
        poLineId: poLine.id,
        qtyAcceptedMicro: inputLine.qtyAcceptedMicro,
        qtyRejectedMicro: inputLine.qtyRejectedMicro,
      });
    }

    const allLinesFullyReceived = poLines.every(
      (pl) => (cumulativeByLine.get(pl.id) ?? 0n) === pl.qtyOrderedMicro
    );
    const nextStatus = allLinesFullyReceived ? 'received' : 'partially_received';

    await tx
      .update(schema.purchaseOrders)
      .set({ status: nextStatus })
      .where(eq(schema.purchaseOrders.id, po.id));

    return { receiptId: receipt.id, poNumber: po.poNumber, status: nextStatus };
  });
}

/**
 * Pass 1 Fix #3 & Pass 4 Fix #4: Race-free DATEV CSV / JSON voucher exporter using FOR UPDATE SKIP LOCKED
 * and pure BigInt string math. (Use exportSepaBatchVerified for verified EUR-only SEPA pain.001.001.09 XML.)
 */
export async function exportApprovedVouchersAtomic(
  db: PostgresJsDatabase<typeof schema>,
  params: {
    workspaceId: string;
    format: 'datev_csv' | 'datev_extf_v700' | 'json';
    limit?: number;
    createdById?: string;
    datevOptions?: DatevExtfOptions;
  }
) {
  return db.transaction(async (tx) => {
    const candidates = await tx
      .select()
      .from(schema.inboundInvoices)
      .where(
        and(
          eq(schema.inboundInvoices.workspaceId, params.workspaceId),
          inArray(schema.inboundInvoices.matchStatus, ['matched_auto', 'matched_override']),
          isNull(schema.inboundInvoices.accountingExportedAt)
        )
      )
      .orderBy(asc(schema.inboundInvoices.createdAt))
      .limit(params.limit ?? 50)
      .for('update', { skipLocked: true });

    if (candidates.length === 0) {
      return {
        batchId: null,
        count: 0,
        payload: params.format === 'json' ? [] : '',
        filename: '',
        sha256: '',
      };
    }

    // A batch has one currency. Other currencies remain eligible for the next export.
    const lockedInvoices = candidates.filter((row) => row.currency === candidates[0].currency);
    const ids = lockedInvoices.map((i) => i.id);
    const poIds = lockedInvoices.map((i) => i.matchedPoId).filter((x): x is string => Boolean(x));
    const vendorIds = lockedInvoices.map((i) => i.vendorId).filter((x): x is string => Boolean(x));

    const [pos, vends] = await Promise.all([
      poIds.length > 0
        ? tx.select().from(schema.purchaseOrders).where(inArray(schema.purchaseOrders.id, poIds))
        : [],
      vendorIds.length > 0
        ? tx.select().from(schema.vendors).where(inArray(schema.vendors.id, vendorIds))
        : [],
    ]);

    const poMap = new Map(pos.map((p) => [p.id, p]));
    const vendorMap = new Map(vends.map((v) => [v.id, v]));

    let totalGrossMinor = 0n;
    const records = lockedInvoices.map((inv) => {
      const po = inv.matchedPoId ? poMap.get(inv.matchedPoId) : undefined;
      const vendor = inv.vendorId ? vendorMap.get(inv.vendorId) : undefined;
      const gross = inv.totalGrossMinor;
      totalGrossMinor += inv.invoiceTypeCode === '381' && gross > 0n ? -gross : gross;
      return {
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        invoiceTypeCode: inv.invoiceTypeCode,
        issueDate: inv.issueDate, // YYYY-MM-DD
        currency: inv.currency.trim(),
        totalNetMinor: inv.totalNetMinor,
        totalVatMinor: inv.totalVatMinor,
        totalGrossMinor: inv.totalGrossMinor,
        prepaidMinor: inv.prepaidMinor,
        duePayableMinor: inv.duePayableMinor,
        primaryTaxCategory: inv.primaryTaxCategory ?? null,
        skontoMinor: inv.skontoMinor ?? 0n,
        poNumber: po?.poNumber ?? '',
        vendorName: vendor?.legalName ?? 'UNKNOWN',
        vendorVatId: vendor?.vatId ?? '',
        wormArchiveUri: inv.wormArchiveUri,
      };
    });

    const isCsv = params.format === 'datev_csv';
    const isExtf = params.format === 'datev_extf_v700';
    let payloadText: string;
    if (isExtf) {
      payloadText = buildDatevExtfV700Buchungsstapel(
        records.map((r, idx) => ({
          invoiceNumber: r.invoiceNumber,
          invoiceTypeCode: r.invoiceTypeCode,
          issueDate: r.issueDate,
          currency: r.currency,
          totalNetMinor: r.totalNetMinor,
          totalVatMinor: r.totalVatMinor,
          totalGrossMinor: r.totalGrossMinor,
          poNumber: r.poNumber,
          vendorName: r.vendorName,
          vendorVatId: r.vendorVatId,
          taxCategory: r.primaryTaxCategory ?? undefined,
          skontoMinor: r.skontoMinor > 0n ? r.skontoMinor : undefined,
          rawXmlSha256: lockedInvoices[idx].rawXmlSha256,
        })),
        params.datevOptions
      );
    } else if (isCsv) {
      // Honest general-purpose Accounting Voucher CSV (NOT claiming DATEV EXTF v700 Buchungsstapel)
      const header =
        'Brutto;Zahlbetrag;Soll/Haben;WKZ;Belegdatum;Belegfeld1;Belegfeld2;Buchungstext;Beleg_SHA256';
      const cleanCsv = (v: string) => {
        const value = v.replace(/[;"\r\n]+/g, ' ').trim();
        return /^[=+@-]/.test(value) ? `'${value}` : value;
      };
      const lines = records.map((r, idx) => {
        const [, mm, dd] = r.issueDate.split('-');
        const datevDate = `${dd}${mm}`; // DDMM
        const isCreditNote = r.invoiceTypeCode === '381';
        const grossMagnitude = r.totalGrossMinor < 0n ? -r.totalGrossMinor : r.totalGrossMinor;
        const dueMagnitude = r.duePayableMinor !== null && r.duePayableMinor < 0n ? -r.duePayableMinor : r.duePayableMinor;
        return [
          formatMinorBigInt(grossMagnitude, ','),
          dueMagnitude === null ? '' : formatMinorBigInt(dueMagnitude, ','),
          isCreditNote ? 'S' : 'H',
          r.currency,
          datevDate,
          cleanCsv(r.invoiceNumber).slice(0, 36),
          cleanCsv(r.poNumber).slice(0, 36),
          cleanCsv(`${r.vendorName} (${r.vendorVatId})`).slice(0, 60),
          cleanCsv(lockedInvoices[idx].rawXmlSha256),
        ].join(';');
      });
      payloadText = [header, ...lines].join('\n');
    } else {
      payloadText = JSON.stringify(
        records.map((r) => ({
          ...r,
          totalNetMinor: r.totalNetMinor.toString(),
          totalVatMinor: r.totalVatMinor.toString(),
          totalGrossMinor: r.totalGrossMinor.toString(),
          prepaidMinor: r.prepaidMinor.toString(),
          duePayableMinor: r.duePayableMinor?.toString() ?? null,
          skontoMinor: r.skontoMinor.toString(),
        })),
        null,
        2
      );
    }

    const exportKind = isExtf
      ? 'datev_extf_v700'
      : isCsv
        ? 'accounting_csv'
        : 'accounting_json';
    const payloadSha256 = isExtf
      ? crypto.createHash('sha256').update(encodeWindows1252(payloadText)).digest('hex')
      : crypto.createHash('sha256').update(payloadText, 'utf8').digest('hex');
    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename = isExtf
      ? `EXTF_OpenPO_Buchungsstapel_${dateStamp}_${payloadSha256.slice(0, 8)}.csv`
      : isCsv
        ? `openpo-accounting-${dateStamp}-${payloadSha256.slice(0, 8)}.csv`
        : `openpo-accounting-${dateStamp}-${payloadSha256.slice(0, 8)}.json`;

    const [batch] = await tx
      .insert(schema.exportBatches)
      .values({
        workspaceId: params.workspaceId,
        exportKind,
        itemCount: records.length,
        totalAmountMinor: totalGrossMinor,
        currency: records[0]?.currency ?? 'EUR',
        payloadSha256,
        filename,
        payloadText,
        createdById: params.createdById ?? null,
      })
      .returning({ id: schema.exportBatches.id });

    await tx.insert(schema.exportBatchItems).values(
      lockedInvoices.map((inv) => ({
        batchId: batch.id,
        workspaceId: params.workspaceId,
        invoiceId: inv.id,
        exportKind,
        amountMinor: inv.invoiceTypeCode === '381' && inv.totalGrossMinor > 0n ? -inv.totalGrossMinor : inv.totalGrossMinor,
      }))
    );

    // Pass 16: Stamp ONLY accountingExportedAt/RunId — never clobber matchStatus or steal invoices from SEPA!
    await tx
      .update(schema.inboundInvoices)
      .set({
        accountingExportedAt: new Date(),
        accountingExportRunId: batch.id,
      })
      .where(inArray(schema.inboundInvoices.id, ids));

    await recordAuditEvent(tx, {
      workspaceId: params.workspaceId,
      actorType: params.createdById ? 'human' : 'system',
      actorId: params.createdById ?? 'system',
      action: `export.${exportKind}`,
      targetType: 'export_batch',
      targetId: batch.id,
      metadata: {
        itemCount: records.length,
        totalAmountMinor: totalGrossMinor.toString(),
        sha256: payloadSha256,
      },
    });

    return {
      batchId: batch.id,
      count: records.length,
      payload: isCsv || isExtf ? payloadText : records,
      filename,
      sha256: payloadSha256,
    };
  });
}

/**
 * Pass 1 Fix #6 & Pass 3 Fix #5: Verify human Slack/Telegram approver authorization and amount limit.
 */
export async function verifyAuthorizedApprover(
  db: PostgresJsDatabase<typeof schema>,
  params: {
    workspaceId: string;
    channel: 'slack' | 'telegram';
    externalUserId: string;
    reqTotalMinor: bigint;
  }
): Promise<{ authorized: boolean; userId?: string; reason?: string }> {
  const [approver] = await db
    .select()
    .from(schema.workspaceApprovers)
    .where(
      and(
        eq(schema.workspaceApprovers.workspaceId, params.workspaceId),
        eq(schema.workspaceApprovers.channel, params.channel),
        eq(schema.workspaceApprovers.externalUserId, params.externalUserId),
        eq(schema.workspaceApprovers.active, true)
      )
    )
    .limit(1);

  if (!approver) return { authorized: false, reason: 'USER_NOT_IN_APPROVER_MATRIX' };
  if (approver.maxApproveMinor !== null && params.reqTotalMinor > approver.maxApproveMinor) {
    return {
      authorized: false,
      reason: `EXCEEDS_APPROVER_LIMIT:${approver.maxApproveMinor.toString()}`,
    };
  }
  return { authorized: true, userId: approver.userId };
}

export async function markRenewalContractsAlerted(
  db: PostgresJsDatabase<typeof schema>,
  workspaceId: string,
  contractIds: string[]
): Promise<void> {
  if (contractIds.length === 0) return;
  await db
    .update(schema.vendorContracts)
    .set({ lastAlertedAt: new Date() })
    .where(
      and(
        eq(schema.vendorContracts.workspaceId, workspaceId),
        inArray(schema.vendorContracts.id, contractIds)
      )
    );
}

/**
 * Pass 1 Fix #7 & Pass 6/8 Watchdog: Daily Renewal-Trap scanner.
 * Scans active auto-renewing contracts whose cancellation deadline (renewal_date - notice_period_days)
 * falls within `lookaheadDays` (default 60) and whose renewal date is today or in the future.
 * Pass `markAlerted: false` from read-only dashboard views or before alert dispatch succeeds.
 */
export async function scanUpcomingRenewalTraps(
  db: PostgresJsDatabase<typeof schema>,
  workspaceId: string,
  lookaheadDays = 60,
  options?: { markAlerted?: boolean; respectCooldown?: boolean }
) {
  const markAlerted = options?.markAlerted ?? true;
  // Pass 16 Fix: 7-day cooldown filter is controlled independently of markAlerted so cron jobs that
  // defer markAlerted until dispatch succeeds NEVER disable deduplication and spam daily!
  const respectCooldown = options?.respectCooldown ?? true;
  const todayIso = new Date().toISOString().slice(0, 10);
  const cutoffDate = new Date(Date.now() + lookaheadDays * 86_400_000).toISOString().slice(0, 10);
  const sevenDaysAgo = new Date(Date.now() - 7 * 86_400_000);

  const due = await db
    .select({
      contract: schema.vendorContracts,
      vendorName: schema.vendors.legalName,
    })
    .from(schema.vendorContracts)
    .innerJoin(schema.vendors, eq(schema.vendorContracts.vendorId, schema.vendors.id))
    .where(
      and(
        eq(schema.vendorContracts.workspaceId, workspaceId),
        eq(schema.vendorContracts.autoRenews, true),
        gte(schema.vendorContracts.renewalDate, todayIso),
        sql`(${schema.vendorContracts.renewalDate} - (${schema.vendorContracts.noticePeriodDays} * INTERVAL '1 day')) <= ${cutoffDate}::date`,
        respectCooldown
          ? or(
              isNull(schema.vendorContracts.lastAlertedAt),
              lte(schema.vendorContracts.lastAlertedAt, sevenDaysAgo)
            )
          : sql`TRUE`
      )
    );

  if (markAlerted && due.length > 0) {
    await markRenewalContractsAlerted(
      db,
      workspaceId,
      due.map((d) => d.contract.id)
    );
  }

  return due.map((d) => {
    const renewalMs = new Date(d.contract.renewalDate).getTime();
    const cancelDeadlineIso = new Date(renewalMs - d.contract.noticePeriodDays * 86_400_000)
      .toISOString()
      .slice(0, 10);
    return {
      contractId: d.contract.id,
      vendorName: d.vendorName,
      annualValueFormatted: formatMinorBigInt(d.contract.annualValueMinor, '.'),
      renewalDate: d.contract.renewalDate,
      cancelByDate: cancelDeadlineIso,
    };
  });
}

async function eraseWorkspaceRecordsTx(
  tx: Parameters<Parameters<PostgresJsDatabase<typeof schema>['transaction']>[0]>[0],
  workspaceId: string
): Promise<void> {
  const periods = await tx
    .select({ id: schema.budgetPeriods.id })
    .from(schema.budgetPeriods)
    .where(eq(schema.budgetPeriods.workspaceId, workspaceId));
  const periodIds = periods.map((p) => p.id);

  await tx.delete(schema.billingConsents).where(eq(schema.billingConsents.workspaceId, workspaceId));
  await tx.delete(schema.auditEvents).where(eq(schema.auditEvents.workspaceId, workspaceId));
  await tx.delete(schema.threeWayMatches).where(eq(schema.threeWayMatches.workspaceId, workspaceId));
  await tx.delete(schema.exportBatchItems).where(eq(schema.exportBatchItems.workspaceId, workspaceId));
  await tx.delete(schema.exportBatches).where(eq(schema.exportBatches.workspaceId, workspaceId));
  await tx.delete(schema.inboundInvoices).where(eq(schema.inboundInvoices.workspaceId, workspaceId));
  await tx.delete(schema.receipts).where(eq(schema.receipts.workspaceId, workspaceId));
  await tx.delete(schema.spendLeases).where(eq(schema.spendLeases.workspaceId, workspaceId));
  await tx.delete(schema.purchaseOrders).where(eq(schema.purchaseOrders.workspaceId, workspaceId));
  await tx.delete(schema.requisitions).where(eq(schema.requisitions.workspaceId, workspaceId));
  if (periodIds.length > 0) {
    await tx
      .delete(schema.budgetLedgerLines)
      .where(inArray(schema.budgetLedgerLines.budgetPeriodId, periodIds));
  }
  await tx
    .delete(schema.budgetJournalBatches)
    .where(eq(schema.budgetJournalBatches.workspaceId, workspaceId));
  await tx.delete(schema.budgetPeriods).where(eq(schema.budgetPeriods.workspaceId, workspaceId));
  await tx.delete(schema.vendorContracts).where(eq(schema.vendorContracts.workspaceId, workspaceId));
  await tx.delete(schema.vendors).where(eq(schema.vendors.workspaceId, workspaceId));
  await tx.delete(schema.workspaces).where(eq(schema.workspaces.id, workspaceId));
}

/**
 * Owner-initiated self-service workspace erasure (AGB § 7(4) / AVV § 7(2)).
 * Marks deletion_requested_at inside an atomic transaction so trigger guards allow full erasure
 * without ever unlocking deletions on active workspaces. Refuses deletion while any Stripe
 * subscription is not terminally canceled/expired so customers are never billed for a deleted workspace.
 * Also removes local_fs original invoice files strictly confined inside WORM_LOCAL_DIR.
 */
export async function deleteWorkspaceSelfServe(
  db: PostgresJsDatabase<typeof schema>,
  workspaceId: string
): Promise<{ deleted: true; workspaceName: string; deletedLocalFiles: number }> {
  const result = await db.transaction(async (tx) => {
    const [ws] = await tx
      .select({
        id: schema.workspaces.id,
        name: schema.workspaces.name,
        stripeSubscriptionId: schema.workspaces.stripeSubscriptionId,
        subscriptionStatus: schema.workspaces.subscriptionStatus,
      })
      .from(schema.workspaces)
      .where(eq(schema.workspaces.id, workspaceId))
      .for('update');

    if (!ws) {
      throw new Error('WORKSPACE_NOT_FOUND');
    }

    const terminalSubStatuses = new Set(['canceled', 'incomplete_expired']);
    if (ws.stripeSubscriptionId && !terminalSubStatuses.has(ws.subscriptionStatus)) {
      throw new Error('ACTIVE_SUBSCRIPTION_CANCEL_FIRST');
    }

    const invoiceUris = await tx
      .select({ uri: schema.inboundInvoices.wormArchiveUri })
      .from(schema.inboundInvoices)
      .where(eq(schema.inboundInvoices.workspaceId, workspaceId));

    await tx
      .update(schema.workspaces)
      .set({ deletionRequestedAt: new Date() })
      .where(eq(schema.workspaces.id, workspaceId));

    await eraseWorkspaceRecordsTx(tx, workspaceId);
    return { workspaceName: ws.name, uris: invoiceUris.map((r) => r.uri) };
  });

  // Best-effort cleanup of local_fs original files confined strictly inside WORM_LOCAL_DIR
  let deletedLocalFiles = 0;
  if ((process.env.WORM_PROVIDER ?? 'local_fs') === 'local_fs') {
    const wormRoot = path.resolve(process.env.WORM_LOCAL_DIR || '/var/lib/openpo-worm');
    for (const uri of result.uris) {
      if (!uri.startsWith('file://')) continue;
      const target = path.resolve(uri.slice('file://'.length));
      if (!target.startsWith(`${wormRoot}${path.sep}`)) continue;
      try {
        await fs.chmod(target, 0o600).catch(() => {});
        await fs.rm(target, { force: true });
        deletedLocalFiles += 1;
      } catch {
        // Non-fatal: file already absent or read-only mount
      }
    }
  }

  return { deleted: true, workspaceName: result.workspaceName, deletedLocalFiles };
}

/** GDPR retention cleanup: purges Enterprise licence inquiries older than retentionDays (default 180). */
export async function purgeExpiredEnterpriseInquiries(
  db: PostgresJsDatabase<typeof schema>,
  retentionDays = 180
): Promise<number> {
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
  const deleted = await db
    .delete(schema.enterpriseInquiries)
    .where(lt(schema.enterpriseInquiries.createdAt, cutoff))
    .returning({ id: schema.enterpriseInquiries.id });
  return deleted.length;
}

/** Safely purges expired demo sandbox workspaces (is_demo = true AND expires_at < NOW()). Never touches real tenants. */
export async function purgeExpiredDemoWorkspaces(
  db: PostgresJsDatabase<typeof schema>,
  limit = 25
): Promise<number> {
  const expired = await db
    .select({ id: schema.workspaces.id })
    .from(schema.workspaces)
    .where(
      and(
        eq(schema.workspaces.isDemo, true),
        isNotNull(schema.workspaces.expiresAt),
        lt(schema.workspaces.expiresAt, new Date())
      )
    )
    .limit(limit);

  if (expired.length === 0) return 0;

  let purged = 0;
  for (const ws of expired) {
    try {
      const removed = await db.transaction(async (tx) => {
        const [eligible] = await tx.select({ id: schema.workspaces.id }).from(schema.workspaces)
          .where(and(eq(schema.workspaces.id, ws.id), eq(schema.workspaces.isDemo, true), lt(schema.workspaces.expiresAt, new Date())))
          .for('update', { skipLocked: true });
        if (!eligible) return false;
        // Explicit FK-safe teardown for expired demo sandboxes (production workspaces remain trigger-locked)
        await eraseWorkspaceRecordsTx(tx, ws.id);
        return true;
      });
      if (removed) purged += 1;
    } catch (err) {
      console.error(`[demo-purge] failed to purge expired demo workspace ${ws.id}:`, err);
    }
  }
  return purged;
}
