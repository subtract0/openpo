import { and, desc, eq, gte, lte, ne, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';
import { withDeadlockRetry } from './tx-guard';

export interface RequisitionLineInput {
  sku?: string;
  description: string;
  uomCode?: string;
  qtyMicro: bigint;
  unitPriceMinor: bigint;
  vatRateBps?: number;
}

export interface CreateRequisitionInput {
  workspaceId: string;
  costCenterCode: string;
  vendorId: string;
  requesterType: 'agent' | 'human';
  requesterId: string;
  justification: string;
  currency: string;
  idempotencyKey: string;
  lines: RequisitionLineInput[];
}

export interface BudgetBalances {
  availableMinor: bigint;
  encumberedMinor: bigint;
  actualMinor: bigint;
}

type DbOrTx =
  | PostgresJsDatabase<typeof schema>
  | Parameters<Parameters<PostgresJsDatabase<typeof schema>['transaction']>[0]>[0];

/**
 * Pure BigInt half-up line net calculation from micro-units (1e6) and integer minor currency units.
 * Example: 10_000_000n (10 units) * 2000n (€20.00) -> 20_000n (€200.00).
 */
export function computeLineNetMinor(qtyMicro: bigint, unitPriceMinor: bigint): bigint {
  if (qtyMicro < 0n || unitPriceMinor < 0n) {
    throw new Error('NEGATIVE_LINE_QUANTITY_OR_PRICE');
  }
  return (qtyMicro * unitPriceMinor + 500_000n) / 1_000_000n;
}

/**
 * Aggregates live double-entry balances directly from immutable budget_ledger_lines.
 */
export async function getBudgetBalances(
  tx: DbOrTx,
  budgetPeriodId: string
): Promise<BudgetBalances> {
  const rows = await tx
    .select({
      bucket: schema.budgetLedgerLines.bucket,
      total: sql<string>`COALESCE(SUM(${schema.budgetLedgerLines.deltaMinor}), 0)`,
    })
    .from(schema.budgetLedgerLines)
    .where(eq(schema.budgetLedgerLines.budgetPeriodId, budgetPeriodId))
    .groupBy(schema.budgetLedgerLines.bucket);

  let availableMinor = 0n;
  let encumberedMinor = 0n;
  let actualMinor = 0n;

  for (const r of rows) {
    const val = BigInt(r.total);
    if (r.bucket === 'available') availableMinor = val;
    else if (r.bucket === 'encumbered') encumberedMinor = val;
    else if (r.bucket === 'actual') actualMinor = val;
  }

  return { availableMinor, encumberedMinor, actualMinor };
}

/**
 * Funds a cost-center budget period via a balanced 2-leg zero-sum ledger batch.
 */
export async function fundBudgetPeriod(
  db: PostgresJsDatabase<typeof schema>,
  params: {
    workspaceId: string;
    budgetPeriodId: string;
    amountMinor: bigint;
    idempotencyKey: string;
  }
) {
  if (params.amountMinor <= 0n) {
    throw new Error('ALLOCATION_AMOUNT_MUST_BE_POSITIVE');
  }

  return withDeadlockRetry(db, async (tx) => {
    const [existing] = await tx
      .select()
      .from(schema.budgetJournalBatches)
      .where(
        and(
          eq(schema.budgetJournalBatches.workspaceId, params.workspaceId),
          eq(schema.budgetJournalBatches.idempotencyKey, params.idempotencyKey)
        )
      )
      .limit(1);

    if (existing) {
      return { batchId: existing.id, alreadyFunded: true };
    }

    const [period] = await tx
      .select()
      .from(schema.budgetPeriods)
      .where(
        and(
          eq(schema.budgetPeriods.id, params.budgetPeriodId),
          eq(schema.budgetPeriods.workspaceId, params.workspaceId)
        )
      )
      .for('update');

    if (!period) {
      throw new Error(`FORBIDDEN_OR_NOT_FOUND:budget_period:${params.budgetPeriodId}`);
    }

    const [batch] = await tx
      .insert(schema.budgetJournalBatches)
      .values({
        workspaceId: params.workspaceId,
        budgetPeriodId: params.budgetPeriodId,
        eventType: 'allocation',
        referenceType: 'budget',
        referenceId: params.budgetPeriodId,
        idempotencyKey: params.idempotencyKey,
      })
      .returning();

    await tx.insert(schema.budgetLedgerLines).values([
      {
        batchId: batch.id,
        budgetPeriodId: params.budgetPeriodId,
        bucket: 'funding_source',
        deltaMinor: -params.amountMinor,
      },
      {
        batchId: batch.id,
        budgetPeriodId: params.budgetPeriodId,
        bucket: 'available',
        deltaMinor: params.amountMinor,
      },
    ]);

    return { batchId: batch.id, alreadyFunded: false };
  });
}

/**
 * Idempotent requisition intake with rolling 24h & 7d same-vendor anti-smurfing velocity checks.
 * Auto-approves strictly within active policy/workspace caps; escalates everything else to human approval.
 */
export async function submitRequisitionWithAntiSmurfing(
  db: PostgresJsDatabase<typeof schema>,
  input: CreateRequisitionInput
) {
  if (input.lines.length === 0) {
    throw new Error('REQUISITION_REQUIRES_AT_LEAST_ONE_LINE');
  }

  return withDeadlockRetry(db, async (tx) => {
    const [existing] = await tx
      .select()
      .from(schema.requisitions)
      .where(
        and(
          eq(schema.requisitions.workspaceId, input.workspaceId),
          eq(schema.requisitions.idempotencyKey, input.idempotencyKey)
        )
      )
      .limit(1);

    if (existing) return existing;

    const [workspace] = await tx
      .select()
      .from(schema.workspaces)
      .where(eq(schema.workspaces.id, input.workspaceId))
      .limit(1);
    if (!workspace) throw new Error('WORKSPACE_NOT_FOUND');

    const todayIso = new Date().toISOString().slice(0, 10);
    const [period] = await tx
      .select()
      .from(schema.budgetPeriods)
      .where(
        and(
          eq(schema.budgetPeriods.workspaceId, input.workspaceId),
          eq(schema.budgetPeriods.costCenterCode, input.costCenterCode),
          lte(schema.budgetPeriods.periodStart, todayIso),
          gte(schema.budgetPeriods.periodEnd, todayIso)
        )
      )
      .orderBy(desc(schema.budgetPeriods.periodStart))
      .limit(1)
      .for('update');
    if (!period) throw new Error(`COST_CENTER_NOT_FOUND:${input.costCenterCode}`);
    if (period.currency.trim().toUpperCase() !== input.currency.trim().toUpperCase()) {
      throw new Error(`CURRENCY_MISMATCH:budget=${period.currency}:req=${input.currency}`);
    }

    const [vendor] = await tx
      .select()
      .from(schema.vendors)
      .where(
        and(
          eq(schema.vendors.id, input.vendorId),
          eq(schema.vendors.workspaceId, input.workspaceId)
        )
      )
      .limit(1);
    if (!vendor) throw new Error(`FORBIDDEN_OR_NOT_FOUND:vendor:${input.vendorId}`);
    if (vendor.status !== 'approved') {
      throw new Error(`VENDOR_NOT_APPROVED:${vendor.status}`);
    }

    let totalNetMinor = 0n;
    const serializedLines = input.lines.map((l, idx) => {
      const lineNetMinor = computeLineNetMinor(l.qtyMicro, l.unitPriceMinor);
      totalNetMinor += lineNetMinor;
      return {
        lineNumber: idx + 1,
        sku: l.sku ?? null,
        description: l.description.trim().slice(0, 240),
        uomCode: l.uomCode ?? 'C62',
        qtyMicro: l.qtyMicro.toString(),
        unitPriceMinor: l.unitPriceMinor.toString(),
        lineNetMinor: lineNetMinor.toString(),
        vatRateBps: l.vatRateBps ?? 1900,
      };
    });

    if (totalNetMinor <= 0n) {
      throw new Error('REQUISITION_TOTAL_MUST_BE_POSITIVE');
    }

    const balances = await getBudgetBalances(tx, period.id);
    if (totalNetMinor > balances.availableMinor) {
      throw new Error(`INSUFFICIENT_BUDGET:available=${balances.availableMinor}:requested=${totalNetMinor}`);
    }

    const escalationReasons: string[] = [];

    if (input.requesterType === 'agent') {
      const [policy] = await tx
        .select()
        .from(schema.agentSpendPolicies)
        .where(
          and(
            eq(schema.agentSpendPolicies.workspaceId, input.workspaceId),
            eq(schema.agentSpendPolicies.agentId, input.requesterId),
            eq(schema.agentSpendPolicies.active, true)
          )
        )
        .limit(1)
        .for('update');

      if (!policy) {
        escalationReasons.push('NO_ACTIVE_AGENT_POLICY');
      } else {
        if (!policy.allowedCostCenters.includes(input.costCenterCode)) {
          escalationReasons.push(`COST_CENTER_NOT_ALLOWED:${input.costCenterCode}`);
        }
        const effectiveSingleCap =
          policy.maxSinglePoMinor < workspace.autoApproveMaxMinor
            ? policy.maxSinglePoMinor
            : workspace.autoApproveMaxMinor;
        if (totalNetMinor > effectiveSingleCap) {
          escalationReasons.push(`EXCEEDS_SINGLE_PO_CAP:${effectiveSingleCap}`);
        }

        // Anti-smurfing check #1: rolling 24h velocity across all non-rejected requisitions
        const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const [vel24h] = await tx
          .select({
            total: sql<string>`COALESCE(SUM(${schema.requisitions.totalNetMinor}), 0)`,
          })
          .from(schema.requisitions)
          .where(
            and(
              eq(schema.requisitions.workspaceId, input.workspaceId),
              eq(schema.requisitions.requesterId, input.requesterId),
              ne(schema.requisitions.status, 'rejected'),
              gte(schema.requisitions.createdAt, since24h)
            )
          );
        const rolling24h = BigInt(vel24h?.total ?? '0') + totalNetMinor;
        if (rolling24h > policy.maxRolling24hMinor) {
          escalationReasons.push(
            `ANTI_SMURF_24H_VELOCITY:${rolling24h}>${policy.maxRolling24hMinor}`
          );
        }

        // Anti-smurfing check #2: rolling 7d same-vendor cumulative velocity
        const since7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        const [vel7d] = await tx
          .select({
            total: sql<string>`COALESCE(SUM(${schema.requisitions.totalNetMinor}), 0)`,
          })
          .from(schema.requisitions)
          .where(
            and(
              eq(schema.requisitions.workspaceId, input.workspaceId),
              eq(schema.requisitions.requesterId, input.requesterId),
              eq(schema.requisitions.vendorId, input.vendorId),
              ne(schema.requisitions.status, 'rejected'),
              gte(schema.requisitions.createdAt, since7d)
            )
          );
        const rolling7d = BigInt(vel7d?.total ?? '0') + totalNetMinor;
        if (rolling7d > policy.maxSameVendor7dMinor) {
          escalationReasons.push(
            `ANTI_SMURF_7D_VENDOR_CAP:${rolling7d}>${policy.maxSameVendor7dMinor}`
          );
        }
      }
    } else if (totalNetMinor > workspace.autoApproveMaxMinor) {
      escalationReasons.push(`EXCEEDS_WORKSPACE_AUTO_APPROVE:${workspace.autoApproveMaxMinor}`);
    }

    const autoApproved = escalationReasons.length === 0;
    const [created] = await tx
      .insert(schema.requisitions)
      .values({
        workspaceId: input.workspaceId,
        budgetPeriodId: period.id,
        vendorId: vendor.id,
        requesterType: input.requesterType,
        requesterId: input.requesterId,
        justification: input.justification.trim().slice(0, 500),
        currency: input.currency.trim().toUpperCase(),
        totalNetMinor,
        linesJson: serializedLines,
        escalationReasons,
        status: autoApproved ? 'approved' : 'pending_approval',
        idempotencyKey: input.idempotencyKey,
        approvedAt: autoApproved ? new Date() : null,
      })
      .returning();

    return created;
  });
}
