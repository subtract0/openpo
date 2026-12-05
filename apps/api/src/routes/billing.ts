import { Hono } from 'hono';
import { and, eq, gte, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';
import { PLAN_ENTITLEMENTS, type PlanTier } from '@openpo/core';
import type { HumanAdminPrincipal } from './finance-admin';

function encodeStripeForm(obj: Record<string, unknown>): string {
  const params = new URLSearchParams();
  const push = (k: string, v: unknown) => {
    if (v === undefined || v === null) return;
    if (Array.isArray(v)) {
      v.forEach((item, i) => push(`${k}[${i}]`, item));
    } else if (typeof v === 'object') {
      for (const [ck, cv] of Object.entries(v as Record<string, unknown>)) {
        push(`${k}[${ck}]`, cv);
      }
    } else {
      params.append(k, String(v));
    }
  };
  for (const [k, v] of Object.entries(obj)) push(k, v);
  return params.toString();
}

async function stripePost<T = any>(path: string, body: Record<string, unknown>): Promise<T> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error('STRIPE_SECRET_KEY_NOT_CONFIGURED');
  const res = await fetch(`https://api.stripe.com/v1${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${key}`,
      'content-type': 'application/x-www-form-urlencoded',
      'stripe-version': '2025-02-24.acacia',
    },
    body: encodeStripeForm(body),
  });
  const data = (await res.json()) as { error?: { message?: string } };
  if (!res.ok) throw new Error(data?.error?.message ?? `Stripe error ${res.status}`);
  return data as T;
}

function resolvePriceId(
  tier: 'growth' | 'scale',
  interval: 'month' | 'year',
  currency: 'usd' | 'eur'
): string {
  const map: Record<string, string | undefined> = {
    'growth:month:usd': process.env.STRIPE_PRICE_GROWTH,
    'growth:year:usd': process.env.STRIPE_PRICE_GROWTH_ANNUAL,
    'growth:month:eur': process.env.STRIPE_PRICE_GROWTH_EUR,
    'growth:year:eur': process.env.STRIPE_PRICE_GROWTH_ANNUAL_EUR,
    'scale:month:usd': process.env.STRIPE_PRICE_SCALE,
    'scale:year:usd': process.env.STRIPE_PRICE_SCALE_ANNUAL,
    'scale:month:eur': process.env.STRIPE_PRICE_SCALE_EUR,
    'scale:year:eur': process.env.STRIPE_PRICE_SCALE_ANNUAL_EUR,
  };
  const priceId = map[`${tier}:${interval}:${currency}`];
  if (!priceId) throw new Error(`PRICE_NOT_CONFIGURED:${tier}:${interval}:${currency}`);
  return priceId;
}

function checkoutEnabled(): boolean {
  return process.env.OPENPO_CHECKOUT_ENABLED === 'true' && Boolean(process.env.STRIPE_SECRET_KEY);
}

function portalLoginUrl(): string | null {
  const raw = process.env.STRIPE_PORTAL_LOGIN_URL?.trim();
  if (!raw) return null;
  return /^https:\/\/billing\.stripe\.com\/p\/login\/[A-Za-z0-9_-]+$/.test(raw) ? raw : null;
}

function portalConfigured(): boolean {
  return Boolean(process.env.STRIPE_PORTAL_CONFIG_ID?.trim() || portalLoginUrl());
}

export function createBillingRouter(deps: {
  db: PostgresJsDatabase<typeof schema>;
  appBaseUrl: string;
  authenticateHuman: (authHeader: string) => Promise<HumanAdminPrincipal | null>;
}) {
  const { db } = deps;
  const appBaseUrl = deps.appBaseUrl.replace(/\/+$/, '');
  const router = new Hono<{ Variables: { admin: HumanAdminPrincipal } }>();

  router.get('/api/v1/public/billing-status', (c) =>
    c.json({
      checkoutEnabled: checkoutEnabled(),
      portalConfigured: portalConfigured(),
      portalLoginUrl: portalLoginUrl(),
    })
  );

  router.use('/api/v1/finance/billing/*', async (c, next) => {
    const admin = await deps.authenticateHuman(c.req.header('authorization') ?? '');
    if (!admin) return c.json({ error: 'UNAUTHORIZED_FINANCE_SESSION' }, 401);
    c.set('admin', admin);
    return next();
  });

  // ── GET /api/v1/finance/billing/usage ─────────────────────────────────────
  router.get('/api/v1/finance/billing/usage', async (c) => {
    const { workspaceId } = c.get('admin');
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);

    const todayIso = new Date().toISOString().slice(0, 10);
    const [ws, poCountRow, budgetCountRow] = await Promise.all([
      db.query.workspaces.findFirst({ where: eq(schema.workspaces.id, workspaceId) }),
      db
        .select({ cnt: sql<number>`COUNT(*)::int` })
        .from(schema.purchaseOrders)
        .where(
          and(
            eq(schema.purchaseOrders.workspaceId, workspaceId),
            gte(schema.purchaseOrders.issuedAt, monthStart)
          )
        ),
      db
        .select({ cnt: sql<number>`COUNT(*)::int` })
        .from(schema.budgetPeriods)
        .where(
          and(
            eq(schema.budgetPeriods.workspaceId, workspaceId),
            gte(schema.budgetPeriods.periodEnd, todayIso)
          )
        ),
    ]);

    const planTier = (ws?.planTier ?? 'free') as PlanTier;
    const limits = PLAN_ENTITLEMENTS[planTier] ?? PLAN_ENTITLEMENTS.free;

    return c.json({
      planTier,
      isDemo: Boolean(ws?.isDemo),
      checkoutEnabled: checkoutEnabled() && !ws?.isDemo,
      portalConfigured: portalConfigured(),
      portalLoginUrl: portalLoginUrl(),
      subscriptionStatus: ws?.subscriptionStatus ?? 'active',
      hasStripeCustomer: Boolean(ws?.stripeCustomerId),
      hasActiveSubscription: Boolean(
        ws?.stripeSubscriptionId &&
          (ws.subscriptionStatus === 'active' || ws.subscriptionStatus === 'trialing')
      ),
      posUsedThisMonth: poCountRow[0]?.cnt ?? 0,
      maxPosPerMonth: limits.maxPosPerMonth,
      budgetsUsed: budgetCountRow[0]?.cnt ?? 0,
      maxBudgets: limits.maxBudgets,
    });
  });

  // ── POST /api/v1/finance/billing/checkout ─────────────────────────────────
  router.post('/api/v1/finance/billing/checkout', async (c) => {
    const { workspaceId } = c.get('admin');
    const body = z
      .object({
        tier: z.enum(['growth', 'scale']),
        interval: z.enum(['month', 'year']).default('month'),
        currency: z.enum(['usd', 'eur']).default('eur'),
      })
      .parse(await c.req.json());

    const ws = await db.query.workspaces.findFirst({
      where: eq(schema.workspaces.id, workspaceId),
    });
    if (!ws) return c.json({ error: 'WORKSPACE_NOT_FOUND' }, 404);
    if (ws.isDemo) {
      return c.json(
        {
          error: 'DEMO_WORKSPACE_CANNOT_SUBSCRIBE',
          message: 'Create a real company workspace before subscribing.',
        },
        409
      );
    }
    if (!checkoutEnabled()) {
      return c.json({ error: 'CHECKOUT_PAUSED', message: 'New subscriptions are currently paused.' }, 503);
    }
    if (
      ws.stripeSubscriptionId &&
      (ws.subscriptionStatus === 'active' || ws.subscriptionStatus === 'trialing')
    ) {
      return c.json(
        {
          error: 'SUBSCRIPTION_ALREADY_ACTIVE',
          message:
            'Workspace already has an active subscription. Manage invoices, payment methods, or cancel in the Stripe Billing Portal.',
        },
        409
      );
    }

    try {
      const priceId = resolvePriceId(body.tier, body.interval, body.currency);
      const session = await stripePost<{ url: string; id: string }>('/checkout/sessions', {
        mode: 'subscription',
        ...(ws.stripeCustomerId
          ? { customer: ws.stripeCustomerId, customer_update: { address: 'auto', name: 'auto' } }
          : { billing_address_collection: 'required' }),
        line_items: [{ price: priceId, quantity: 1 }],
        automatic_tax: { enabled: true },
        tax_id_collection: { enabled: true }, // Enables EU VAT ID & 0% Reverse Charge
        allow_promotion_codes: true,
        success_url: `${appBaseUrl}/billing?checkout=success`,
        cancel_url: `${appBaseUrl}/billing?checkout=cancelled`,
        client_reference_id: workspaceId,
        metadata: { workspace_id: workspaceId, plan_tier: body.tier },
        subscription_data: { metadata: { workspace_id: workspaceId, plan_tier: body.tier } },
      });

      return c.json({ checkoutUrl: session.url, sessionId: session.id });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : 'STRIPE_CHECKOUT_FAILED' },
        503
      );
    }
  });

  // ── POST /api/v1/finance/billing/portal ───────────────────────────────────
  router.post('/api/v1/finance/billing/portal', async (c) => {
    const { workspaceId } = c.get('admin');
    const ws = await db.query.workspaces.findFirst({
      where: eq(schema.workspaces.id, workspaceId),
    });
    if (!ws?.stripeCustomerId) {
      return c.json({ error: 'NO_ACTIVE_BILLING_CUSTOMER' }, 400);
    }

    try {
      const portalConfigId = process.env.STRIPE_PORTAL_CONFIG_ID?.trim();
      const portal = await stripePost<{ url: string }>('/billing_portal/sessions', {
        customer: ws.stripeCustomerId,
        ...(portalConfigId ? { configuration: portalConfigId } : {}),
        return_url: `${appBaseUrl}/billing`,
      });
      return c.json({ portalUrl: portal.url });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : 'STRIPE_PORTAL_FAILED' },
        503
      );
    }
  });

  return router;
}
