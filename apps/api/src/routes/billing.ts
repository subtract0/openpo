import crypto from 'node:crypto';
import { Hono } from 'hono';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';
import {
  DPA_VERSION,
  PLAN_ENTITLEMENTS,
  recordAuditEvent,
  TERMS_VERSION,
  type PlanTier,
} from '@openpo/core';
import type { HumanAdminPrincipal } from './finance-admin';

function hmacIpHash(scope: string, rawIp: string): string {
  const pepper =
    process.env.OPENPO_IP_HASH_PEPPER?.trim() ||
    process.env.OPENPO_MASTER_KEY_HEX?.trim() ||
    'openpo-local-dev-ip-pepper';
  return crypto.createHmac('sha256', pepper).update(`${scope}:${rawIp}`, 'utf8').digest('hex');
}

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

async function stripePost<T = any>(
  path: string,
  body: Record<string, unknown>,
  opts?: { idempotencyKey?: string; fetchImpl?: typeof fetch }
): Promise<T> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error('STRIPE_SECRET_KEY_NOT_CONFIGURED');
  const fetchFn = opts?.fetchImpl ?? fetch;
  const headers: Record<string, string> = {
    authorization: `Bearer ${key}`,
    'content-type': 'application/x-www-form-urlencoded',
    'stripe-version': '2025-02-24.acacia',
  };
  if (opts?.idempotencyKey) {
    headers['idempotency-key'] = opts.idempotencyKey;
  }
  const res = await fetchFn(`https://api.stripe.com/v1${path}`, {
    method: 'POST',
    headers,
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
  fetchImpl?: typeof fetch;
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

  // ── POST /api/v1/finance/billing/consent (Pass 37 Wave A1) ────────────────
  router.post('/api/v1/finance/billing/consent', async (c) => {
    const { workspaceId, userId } = c.get('admin');
    const body = z
      .object({
        b2bConfirmed: z.literal(true),
        termsVersion: z.literal(TERMS_VERSION),
        dpaVersion: z.literal(DPA_VERSION),
      })
      .parse(await c.req.json());

    const rawIp =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      'unknown';
    const ipHash = hmacIpHash('openpo-consent', rawIp);

    const [inserted] = await db
      .insert(schema.billingConsents)
      .values({
        workspaceId,
        actorUserId: userId,
        termsVersion: body.termsVersion,
        dpaVersion: body.dpaVersion,
        b2bConfirmed: true,
        ipHash,
      })
      .returning({
        id: schema.billingConsents.id,
        termsVersion: schema.billingConsents.termsVersion,
        dpaVersion: schema.billingConsents.dpaVersion,
        acceptedAt: schema.billingConsents.acceptedAt,
      });

    await recordAuditEvent(db, {
      workspaceId,
      actorType: 'human',
      actorId: userId,
      action: 'billing.consent_recorded',
      targetType: 'billing_consent',
      targetId: inserted.id,
      metadata: {
        termsVersion: inserted.termsVersion,
        dpaVersion: inserted.dpaVersion,
        b2bConfirmed: true,
      },
    }).catch(() => {});

    return c.json(
      {
        ok: true,
        consentId: inserted.id,
        termsVersion: inserted.termsVersion,
        dpaVersion: inserted.dpaVersion,
        acceptedAt: inserted.acceptedAt,
      },
      201
    );
  });

  // ── GET /api/v1/finance/billing/usage ─────────────────────────────────────
  router.get('/api/v1/finance/billing/usage', async (c) => {
    const { workspaceId } = c.get('admin');
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);

    const todayIso = new Date().toISOString().slice(0, 10);
    const [ws, poCountRow, budgetCountRow, latestConsent] = await Promise.all([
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
      Promise.resolve(
        db
          .select({
            id: schema.billingConsents.id,
            acceptedAt: schema.billingConsents.acceptedAt,
          })
          .from(schema.billingConsents)
          .where(
            and(
              eq(schema.billingConsents.workspaceId, workspaceId),
              eq(schema.billingConsents.termsVersion, TERMS_VERSION),
              eq(schema.billingConsents.dpaVersion, DPA_VERSION),
              eq(schema.billingConsents.b2bConfirmed, true)
            )
          )
          .orderBy(desc(schema.billingConsents.acceptedAt))
          .limit(1)
      ).catch(() => []),
    ]);

    const planTier = (ws?.planTier ?? 'free') as PlanTier;
    const limits = PLAN_ENTITLEMENTS[planTier] ?? PLAN_ENTITLEMENTS.free;

    return c.json({
      planTier,
      isDemo: Boolean(ws?.isDemo),
      checkoutEnabled: checkoutEnabled() && !ws?.isDemo,
      portalConfigured: portalConfigured(),
      portalLoginUrl: portalLoginUrl(),
      termsVersion: TERMS_VERSION,
      dpaVersion: DPA_VERSION,
      hasCurrentConsent: latestConsent.length > 0,
      consentAcceptedAt: latestConsent[0]?.acceptedAt ?? null,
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

  // ── POST /api/v1/finance/billing/checkout (Pass 37 Wave A1+A2) ────────────
  router.post('/api/v1/finance/billing/checkout', async (c) => {
    const { workspaceId } = c.get('admin');
    const body = z
      .object({
        tier: z.enum(['growth', 'scale']),
        interval: z.enum(['month', 'year']).default('month'),
        currency: z.enum(['usd', 'eur']).default('eur'),
        locale: z.enum(['de', 'en', 'auto']).default('auto'),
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
      return c.json(
        { error: 'CHECKOUT_PAUSED', message: 'New subscriptions are currently paused.' },
        503
      );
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

    // Wave A1 invariant: refuse checkout unless current B2B + Terms + DPA consent is recorded server-side
    const [consentRow] = await db
      .select({
        id: schema.billingConsents.id,
        termsVersion: schema.billingConsents.termsVersion,
        dpaVersion: schema.billingConsents.dpaVersion,
      })
      .from(schema.billingConsents)
      .where(
        and(
          eq(schema.billingConsents.workspaceId, workspaceId),
          eq(schema.billingConsents.termsVersion, TERMS_VERSION),
          eq(schema.billingConsents.dpaVersion, DPA_VERSION),
          eq(schema.billingConsents.b2bConfirmed, true)
        )
      )
      .orderBy(desc(schema.billingConsents.acceptedAt))
      .limit(1);

    if (!consentRow) {
      return c.json(
        {
          error: 'BILLING_CONSENT_REQUIRED',
          termsVersion: TERMS_VERSION,
          dpaVersion: DPA_VERSION,
          message:
            'Confirm B2B status (§ 14 BGB) and accept the current Terms and GDPR Art. 28 DPA before starting checkout.',
        },
        422
      );
    }

    try {
      const priceId = resolvePriceId(body.tier, body.interval, body.currency);
      const minuteBucket = Math.floor(Date.now() / 60_000);
      const idempotencyKey = `openpo-checkout:${workspaceId}:${body.tier}:${body.interval}:${body.currency}:${body.locale}:${consentRow.id}:${minuteBucket}`;
      const isDe = body.locale === 'de';
      const customSubmitMessage = isDe
        ? 'Nur für Unternehmer (§ 14 BGB). Self-Service ohne persönlichen Support und ohne SLA. Kündigung jederzeit zum Laufzeitende im Kundenportal.'
        : 'Business customers only. Self-service, no personal support, no SLA. Cancel any time to the end of the term in the customer portal.';
      const tosAcceptanceMessage = isDe
        ? `Ich akzeptiere die [AGB v1.0](${appBaseUrl}/terms) und die [AVV v1.0](${appBaseUrl}/dpa).`
        : `I accept the [Terms v1.0](${appBaseUrl}/terms) and the [DPA v1.0](${appBaseUrl}/dpa).`;

      const useStripeTosCollection =
        process.env.STRIPE_TOS_CONSENT_COLLECTION_ENABLED === 'true';

      const sessionMetadata = {
        workspace_id: workspaceId,
        plan_tier: body.tier,
        terms_version: consentRow.termsVersion,
        dpa_version: consentRow.dpaVersion,
        b2b_confirmed: 'true',
        consent_id: consentRow.id,
      };

      const session = await stripePost<{ url: string; id: string }>(
        '/checkout/sessions',
        {
          mode: 'subscription',
          locale: body.locale,
          ...(ws.stripeCustomerId
            ? { customer: ws.stripeCustomerId, customer_update: { address: 'auto', name: 'auto' } }
            : { billing_address_collection: 'required' }),
          line_items: [{ price: priceId, quantity: 1 }],
          automatic_tax: { enabled: true },
          tax_id_collection: { enabled: true }, // Enables EU VAT ID & 0% Reverse Charge
          allow_promotion_codes: true,
          ...(useStripeTosCollection
            ? { consent_collection: { terms_of_service: 'required' } }
            : {}),
          custom_text: {
            submit: { message: customSubmitMessage },
            ...(useStripeTosCollection
              ? { terms_of_service_acceptance: { message: tosAcceptanceMessage } }
              : {}),
          },
          success_url: `${appBaseUrl}/billing?checkout=success`,
          cancel_url: `${appBaseUrl}/billing?checkout=cancelled`,
          client_reference_id: workspaceId,
          metadata: sessionMetadata,
          subscription_data: { metadata: sessionMetadata },
        },
        { idempotencyKey, fetchImpl: deps.fetchImpl }
      );

      return c.json({ checkoutUrl: session.url, sessionId: session.id });
    } catch (err) {
      console.error('[openpo-billing] checkout creation failed:', err);
      return c.json(
        {
          error: 'STRIPE_CHECKOUT_UNAVAILABLE',
          message: 'Checkout could not be initialized. Please retry shortly.',
        },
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
      const portal = await stripePost<{ url: string }>(
        '/billing_portal/sessions',
        {
          customer: ws.stripeCustomerId,
          ...(portalConfigId ? { configuration: portalConfigId } : {}),
          return_url: `${appBaseUrl}/billing`,
        },
        { fetchImpl: deps.fetchImpl }
      );
      return c.json({ portalUrl: portal.url });
    } catch (err) {
      console.error('[openpo-billing] portal session creation failed:', err);
      return c.json(
        {
          error: 'STRIPE_PORTAL_UNAVAILABLE',
          message: 'Billing portal could not be initialized. Please retry shortly.',
        },
        503
      );
    }
  });

  return router;
}
