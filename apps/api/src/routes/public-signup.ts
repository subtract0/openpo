import { Hono } from 'hono';
import { z } from 'zod';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';
import { isValidIanaTimezone, withDeadlockRetry } from '@openpo/core';
import { generateAdminApiKey, generateAgentApiKey } from '../middleware/auth';
import { createPortalRateLimit } from '../middleware/portal-guard';

const signupSchema = z.object({
  companyName: z.string().trim().min(2).max(120),
  baseCurrency: z.enum(['EUR', 'USD', 'GBP', 'CHF']).default('EUR'),
  timezone: z.string().trim().min(1).max(64).default('Europe/Berlin'),
  seedStarterData: z.boolean().default(true),
});

/**
 * Self-serve Free Workspace Provisioning (Pass 12 PLG Onboarding):
 * - Rate-limited per IP (5 signups / 15 min)
 * - Can be disabled for private single-tenant deployments via OPENPO_ALLOW_PUBLIC_SIGNUP=false
 * - Atomically creates workspace, owner admin key (opo_admin_*), starter MCP agent key (opo_live_*),
 *   conservative anti-smurfing velocity policy, and an optional starter €10,000 GENERAL budget
 *   funded with a balanced zero-sum double-entry allocation batch.
 */
export function createPublicSignupRouter(deps: {
  db: PostgresJsDatabase<typeof schema>;
  appBaseUrl: string;
}) {
  const { db } = deps;
  const router = new Hono();

  router.use('/api/v1/public/workspaces', createPortalRateLimit(5, 15 * 60_000));

  router.post('/api/v1/public/workspaces', async (c) => {
    if ((process.env.OPENPO_ALLOW_PUBLIC_SIGNUP ?? 'true').toLowerCase() === 'false') {
      return c.json({ error: 'PUBLIC_SIGNUP_DISABLED' }, 403);
    }

    const body = signupSchema.parse(await c.req.json());
    if (!isValidIanaTimezone(body.timezone)) {
      return c.json({ error: 'INVALID_IANA_TIMEZONE', timezone: body.timezone }, 400);
    }

    const adminKey = generateAdminApiKey();
    const agentKey = generateAgentApiKey('opo_live_');
    const currentYear = new Date().getUTCFullYear();

    const created = await withDeadlockRetry(db, async (tx) => {
      const [ws] = await tx
        .insert(schema.workspaces)
        .values({
          name: body.companyName,
          baseCurrency: body.baseCurrency,
          timezone: body.timezone,
          planTier: 'free',
          subscriptionStatus: 'active',
        })
        .returning();

      const [ownerKeyRow] = await tx
        .insert(schema.apiKeys)
        .values([
          {
            workspaceId: ws.id,
            keyPrefix: adminKey.keyPrefix,
            keyHash: adminKey.keyHash,
            agentId: 'finance-owner',
            requesterType: 'human',
            role: 'owner',
            scopes: ['mcp:admin', 'mcp:read', 'mcp:write'],
          },
          {
            workspaceId: ws.id,
            keyPrefix: agentKey.keyPrefix,
            keyHash: agentKey.keyHash,
            agentId: 'agent-primary',
            requesterType: 'agent',
            role: 'agent',
            scopes: [
              'budget:read',
              'vendor:read',
              'req:write',
              'po:issue',
              'receipt:write',
              'invoice:match',
            ],
          },
        ])
        .returning({ id: schema.apiKeys.id });

      // Conservative default anti-smurfing velocity guard for starter agent
      await tx.insert(schema.agentSpendPolicies).values({
        workspaceId: ws.id,
        agentId: 'agent-primary',
        maxSinglePoMinor: 50_000n, // 500.00
        maxRolling24hMinor: 150_000n, // 1,500.00
        maxSameVendor7dMinor: 250_000n, // 2,500.00
        allowedCostCenters: ['GENERAL'],
        active: true,
      });

      let starterBudgetId: string | null = null;
      if (body.seedStarterData) {
        const starterAmountMinor = 1_000_000n; // 10,000.00
        const [period] = await tx
          .insert(schema.budgetPeriods)
          .values({
            workspaceId: ws.id,
            costCenterCode: 'GENERAL',
            name: `FY${currentYear} General Operations`,
            ownerUserId: ownerKeyRow.id,
            currency: body.baseCurrency,
            periodStart: `${currentYear}-01-01`,
            periodEnd: `${currentYear}-12-31`,
            allocatedMinor: starterAmountMinor,
          })
          .returning();

        const [batch] = await tx
          .insert(schema.budgetJournalBatches)
          .values({
            workspaceId: ws.id,
            budgetPeriodId: period.id,
            eventType: 'allocation',
            referenceType: 'budget',
            referenceId: period.id,
            idempotencyKey: `signup-starter-budget:${ws.id}`,
          })
          .returning();

        await tx.insert(schema.budgetLedgerLines).values([
          {
            batchId: batch.id,
            budgetPeriodId: period.id,
            bucket: 'funding_source',
            deltaMinor: -starterAmountMinor,
          },
          {
            batchId: batch.id,
            budgetPeriodId: period.id,
            bucket: 'available',
            deltaMinor: starterAmountMinor,
          },
        ]);

        starterBudgetId = period.id;
      }

      return { ws, starterBudgetId };
    });

    const apiPublicUrl = (
      process.env.OPENPO_PUBLIC_API_URL ??
      deps.appBaseUrl.replace('://openpo.dev', '://api.openpo.dev')
    ).replace(/\/+$/, '');

    return c.json(
      {
        workspace: {
          id: created.ws.id,
          name: created.ws.name,
          baseCurrency: created.ws.baseCurrency,
          timezone: created.ws.timezone,
          planTier: created.ws.planTier,
        },
        starterBudgetId: created.starterBudgetId,
        credentials: {
          adminApiKey: adminKey.rawKey,
          agentApiKey: agentKey.rawKey,
          note: 'Shown once — store safely. Only SHA-256 hashes are persisted.',
        },
        mcpConfig: {
          mcpServers: {
            openpo: {
              command: 'npx',
              args: ['-y', '@openpo/mcp'],
              env: {
                OPENPO_API_KEY: agentKey.rawKey,
                OPENPO_MCP_URL: `${apiPublicUrl}/v1/mcp`,
              },
            },
          },
        },
      },
      201
    );
  });

  return router;
}
