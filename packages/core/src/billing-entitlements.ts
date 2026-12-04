import { and, eq, gte, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';

export type PlanTier = 'free' | 'growth' | 'scale' | 'enterprise';

export interface PlanLimits {
  maxPosPerMonth: number | null; // null = unlimited
  maxBudgets: number | null;
  customPortalDomain: boolean;
  removePoweredByBadge: boolean;
  multiStageApprovals: boolean;
}

export const PLAN_ENTITLEMENTS: Record<PlanTier, PlanLimits> = {
  free: {
    maxPosPerMonth: 15,
    maxBudgets: 1,
    customPortalDomain: false,
    removePoweredByBadge: false,
    multiStageApprovals: false,
  },
  growth: {
    maxPosPerMonth: 150,
    maxBudgets: 10,
    customPortalDomain: true,
    removePoweredByBadge: true,
    multiStageApprovals: false,
  },
  scale: {
    maxPosPerMonth: null,
    maxBudgets: null,
    customPortalDomain: true,
    removePoweredByBadge: true,
    multiStageApprovals: true,
  },
  enterprise: {
    maxPosPerMonth: null,
    maxBudgets: null,
    customPortalDomain: true,
    removePoweredByBadge: true,
    multiStageApprovals: true,
  },
};

type DbTransaction = Parameters<Parameters<PostgresJsDatabase<typeof schema>['transaction']>[0]>[0];

export async function assertPoQuotaAvailable(
  tx: DbTransaction,
  workspaceId: string
): Promise<void> {
  const [ws] = await tx
    .select({ planTier: schema.workspaces.planTier })
    .from(schema.workspaces)
    .where(eq(schema.workspaces.id, workspaceId))
    .for('update');

  const tier = (ws?.planTier ?? 'free') as PlanTier;
  const limits = PLAN_ENTITLEMENTS[tier] ?? PLAN_ENTITLEMENTS.free;
  if (limits.maxPosPerMonth === null) return;

  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);

  const [row] = await tx
    .select({ cnt: sql<number>`COUNT(*)::int` })
    .from(schema.purchaseOrders)
    .where(
      and(
        eq(schema.purchaseOrders.workspaceId, workspaceId),
        gte(schema.purchaseOrders.issuedAt, monthStart)
      )
    );

  if ((row?.cnt ?? 0) >= limits.maxPosPerMonth) {
    const appBase = (process.env.OPENPO_APP_BASE_URL ?? 'https://app.openpo.dev').replace(/\/+$/, '');
    throw new Error(
      `PLAN_QUOTA_EXCEEDED: tier=${tier} limit=${limits.maxPosPerMonth}_pos_per_month upgrade_url=${appBase}/billing`
    );
  }
}

export async function assertBudgetQuotaAvailable(
  tx: DbTransaction,
  workspaceId: string
): Promise<void> {
  const [ws] = await tx
    .select({ planTier: schema.workspaces.planTier })
    .from(schema.workspaces)
    .where(eq(schema.workspaces.id, workspaceId))
    .for('update');

  const tier = (ws?.planTier ?? 'free') as PlanTier;
  const limits = PLAN_ENTITLEMENTS[tier] ?? PLAN_ENTITLEMENTS.free;
  if (limits.maxBudgets === null) return;

  const [row] = await tx
    .select({ cnt: sql<number>`COUNT(*)::int` })
    .from(schema.budgetPeriods)
    .where(eq(schema.budgetPeriods.workspaceId, workspaceId));

  if ((row?.cnt ?? 0) >= limits.maxBudgets) {
    const appBase = (process.env.OPENPO_APP_BASE_URL ?? 'https://app.openpo.dev').replace(/\/+$/, '');
    throw new Error(
      `PLAN_BUDGET_QUOTA_EXCEEDED: tier=${tier} limit=${limits.maxBudgets}_budgets upgrade_url=${appBase}/billing`
    );
  }
}
