import { Hono } from 'hono';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';
import {
  getBudgetBalances,
  cancelPurchaseOrder,
  exportApprovedVouchersAtomic,
  scanUpcomingRenewalTraps,
  approveAndIssueRequisitionV2,
  overrideHeldInvoiceMatch,
  exportSepaBatchVerified,
} from '@openpo/core';
import { generateAgentApiKey } from '../middleware/auth';

export interface HumanAdminPrincipal {
  workspaceId: string;
  userId: string;
  role: 'owner' | 'finance_admin';
}

const jsonSafe = (data: unknown) =>
  JSON.parse(JSON.stringify(data, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));

export function createFinanceAdminRouter(deps: {
  db: PostgresJsDatabase<typeof schema>;
  masterKeyHex: string;
  authenticateHuman: (authHeader: string) => Promise<HumanAdminPrincipal | null>;
}) {
  const { db } = deps;
  const router = new Hono<{ Variables: { admin: HumanAdminPrincipal } }>();

  router.use('/api/v1/finance/*', async (c, next) => {
    const admin = await deps.authenticateHuman(c.req.header('authorization') ?? '');
    if (!admin) return c.json({ error: 'UNAUTHORIZED_FINANCE_SESSION' }, 401);
    c.set('admin', admin);
    return next();
  });

  // ── GET /api/v1/finance/overview (Single hydrated snapshot for dashboard) ──
  router.get('/api/v1/finance/overview', async (c) => {
    const { workspaceId } = c.get('admin');

    const [workspace, periods, pendingReqs, openPos, heldInvoices, renewals] = await Promise.all([
      db.query.workspaces.findFirst({ where: eq(schema.workspaces.id, workspaceId) }),
      db
        .select()
        .from(schema.budgetPeriods)
        .where(eq(schema.budgetPeriods.workspaceId, workspaceId)),
      db
        .select()
        .from(schema.requisitions)
        .where(
          and(
            eq(schema.requisitions.workspaceId, workspaceId),
            eq(schema.requisitions.status, 'pending_approval')
          )
        )
        .orderBy(desc(schema.requisitions.createdAt))
        .limit(50),
      db
        .select()
        .from(schema.purchaseOrders)
        .where(
          and(
            eq(schema.purchaseOrders.workspaceId, workspaceId),
            inArray(schema.purchaseOrders.status, [
              'issued',
              'acknowledged',
              'partially_received',
              'received',
            ])
          )
        )
        .orderBy(desc(schema.purchaseOrders.issuedAt))
        .limit(50),
      db
        .select({
          invoice: schema.inboundInvoices,
          match: schema.threeWayMatches,
        })
        .from(schema.inboundInvoices)
        .leftJoin(schema.threeWayMatches, eq(schema.threeWayMatches.invoiceId, schema.inboundInvoices.id))
        .where(
          and(
            eq(schema.inboundInvoices.workspaceId, workspaceId),
            eq(schema.inboundInvoices.matchStatus, 'exception_hold')
          )
        )
        .orderBy(desc(schema.inboundInvoices.createdAt))
        .limit(50),
      scanUpcomingRenewalTraps(db, workspaceId, 60, { markAlerted: false }),
    ]);

    const budgets = await db.transaction(async (tx) =>
      Promise.all(
        periods.map(async (p) => ({
          id: p.id,
          costCenterCode: p.costCenterCode,
          name: p.name,
          currency: p.currency.trim(),
          allocatedMinor: p.allocatedMinor,
          ...(await getBudgetBalances(tx, p.id)),
        }))
      )
    );

    return c.json(
      jsonSafe({
        workspace: {
          name: workspace?.name ?? 'OpenPO Workspace',
          planTier: workspace?.planTier ?? 'free',
          baseCurrency: workspace?.baseCurrency?.trim() ?? 'EUR',
        },
        budgets,
        pendingRequisitions: pendingReqs,
        openPurchaseOrders: openPos,
        heldInvoices,
        upcomingRenewals: renewals,
      })
    );
  });

  // ── POST /api/v1/finance/requisitions/:id/decide ──────────────────────────
  router.post('/api/v1/finance/requisitions/:id/decide', async (c) => {
    const { workspaceId, userId } = c.get('admin');
    const id = c.req.param('id');
    const body = z.object({ decision: z.enum(['approve', 'reject']) }).parse(await c.req.json());

    if (body.decision === 'approve') {
      try {
        // Pass 7 Fix #2: Atomic approval + PO issuance inside a single transaction
        const po = await approveAndIssueRequisitionV2(db, {
          workspaceId,
          requisitionId: id,
          approverUserId: userId,
        });
        return c.json(jsonSafe({ status: 'approved', poNumber: po.poNumber, poId: po.id }));
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : 'PO_ISSUE_FAILED' }, 409);
      }
    }

    const [updated] = await db
      .update(schema.requisitions)
      .set({
        status: 'rejected',
        approvedByUserId: userId,
        approvedAt: new Date(),
      })
      .where(
        and(
          eq(schema.requisitions.id, id),
          eq(schema.requisitions.workspaceId, workspaceId),
          eq(schema.requisitions.status, 'pending_approval')
        )
      )
      .returning();

    if (!updated) return c.json({ error: 'REQUISITION_ALREADY_RESOLVED_OR_NOT_FOUND' }, 409);
    return c.json({ status: 'rejected' });
  });

  // ── POST /api/v1/finance/pos/:id/cancel ───────────────────────────────────
  router.post('/api/v1/finance/pos/:id/cancel', async (c) => {
    const { workspaceId } = c.get('admin');
    const poId = c.req.param('id');
    const body = z.object({ reason: z.string().min(4).max(240) }).parse(await c.req.json());
    try {
      const result = await cancelPurchaseOrder(db, { workspaceId, poId, reason: body.reason });
      return c.json(jsonSafe(result));
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'CANCEL_FAILED' }, 409);
    }
  });

  // ── POST /api/v1/finance/invoices/:id/override ────────────────────────────
  router.post('/api/v1/finance/invoices/:id/override', async (c) => {
    const { workspaceId, userId } = c.get('admin');
    const invoiceId = c.req.param('id');
    const body = z
      .object({
        overrideReason: z.string().min(8).max(300),
        closePoOnMatch: z.boolean().default(true),
        confirmIbanVerifiedOutOfBand: z.boolean().default(false),
      })
      .parse(await c.req.json());

    try {
      const res = await overrideHeldInvoiceMatch(db, {
        workspaceId,
        invoiceId,
        approverUserId: userId,
        ...body,
      });
      return c.json(jsonSafe(res));
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'OVERRIDE_FAILED' }, 409);
    }
  });

  // ── POST /api/v1/finance/exports/sepa & /datev ────────────────────────────
  router.post('/api/v1/finance/exports/sepa', async (c) => {
    const { workspaceId } = c.get('admin');
    const body = z
      .object({
        debtorName: z.string().min(2),
        debtorIban: z.string().min(15),
        debtorBic: z.string().optional(),
      })
      .parse(await c.req.json());

    try {
      const batch = await exportSepaBatchVerified(db, {
        workspaceId,
        masterKeyHex: deps.masterKeyHex,
        ...body,
      });
      return c.json(batch);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'SEPA_EXPORT_FAILED' }, 422);
    }
  });

  router.post('/api/v1/finance/exports/datev', async (c) => {
    const { workspaceId } = c.get('admin');
    const batch = await exportApprovedVouchersAtomic(db, { workspaceId, format: 'datev_csv' });
    return c.json(batch);
  });

  // ── GET /api/v1/finance/agent-keys (List workspace keys without hashes) ───
  router.get('/api/v1/finance/agent-keys', async (c) => {
    const { workspaceId } = c.get('admin');
    const keys = await db
      .select({
        id: schema.apiKeys.id,
        keyPrefix: schema.apiKeys.keyPrefix,
        agentId: schema.apiKeys.agentId,
        requesterType: schema.apiKeys.requesterType,
        role: schema.apiKeys.role,
        scopes: schema.apiKeys.scopes,
        revokedAt: schema.apiKeys.revokedAt,
        lastUsedAt: schema.apiKeys.lastUsedAt,
        createdAt: schema.apiKeys.createdAt,
      })
      .from(schema.apiKeys)
      .where(eq(schema.apiKeys.workspaceId, workspaceId))
      .orderBy(desc(schema.apiKeys.createdAt))
      .limit(100);
    return c.json({ keys });
  });

  // ── POST /api/v1/finance/agent-keys (Mint scoped opo_live_... token) ──────
  router.post('/api/v1/finance/agent-keys', async (c) => {
    const { workspaceId } = c.get('admin');
    const body = z
      .object({
        agentId: z.string().min(2).max(64),
        scopes: z
          .array(z.enum(['mcp:read', 'mcp:write']))
          .min(1)
          .default(['mcp:read', 'mcp:write']),
      })
      .parse(await c.req.json());
    const generated = generateAgentApiKey();
    const [created] = await db
      .insert(schema.apiKeys)
      .values({
        workspaceId,
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
        agentId: body.agentId,
        requesterType: 'agent',
        role: 'agent',
        scopes: body.scopes,
      })
      .returning({ id: schema.apiKeys.id });
    // Raw key returned ONCE; only SHA-256 hash is persisted
    return c.json(
      {
        id: created.id,
        agentId: body.agentId,
        apiKey: generated.rawKey,
        keyPrefix: generated.keyPrefix,
        scopes: body.scopes,
      },
      201
    );
  });

  // ── POST /api/v1/finance/agent-keys/:id/revoke ────────────────────────────
  router.post('/api/v1/finance/agent-keys/:id/revoke', async (c) => {
    const { workspaceId } = c.get('admin');
    const keyId = c.req.param('id');
    const [revoked] = await db
      .update(schema.apiKeys)
      .set({ revokedAt: new Date() })
      .where(and(eq(schema.apiKeys.id, keyId), eq(schema.apiKeys.workspaceId, workspaceId)))
      .returning({ id: schema.apiKeys.id, agentId: schema.apiKeys.agentId, revokedAt: schema.apiKeys.revokedAt });
    if (!revoked) return c.json({ error: 'API_KEY_NOT_FOUND' }, 404);
    return c.json({ revoked: true, ...revoked });
  });

  return router;
}
