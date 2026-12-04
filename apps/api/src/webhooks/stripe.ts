import crypto from 'node:crypto';
import { Hono } from 'hono';
import { and, eq, isNull, lte, or } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';
import type { PlanTier } from '@openpo/core';

export function verifyStripeSignature(rawBody: string, sigHeader: string, secret: string): boolean {
  const parts = sigHeader.split(',').reduce<Record<string, string[]>>((acc, kv) => {
    const eqIdx = kv.indexOf('=');
    if (eqIdx > 0) {
      const k = kv.slice(0, eqIdx).trim();
      const v = kv.slice(eqIdx + 1).trim();
      if (k && v) (acc[k] ??= []).push(v);
    }
    return acc;
  }, {});

  const ts = parts['t']?.[0];
  const v1List = parts['v1'] ?? [];
  if (!ts || v1List.length === 0) return false;
  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum) || Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) {
    return false;
  }

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${ts}.${rawBody}`, 'utf8')
    .digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');

  return v1List.some((sig) => {
    const b = Buffer.from(sig, 'utf8');
    return b.length === expectedBuf.length && crypto.timingSafeEqual(expectedBuf, b);
  });
}

export function resolveTierFromSubscription(subObj: any): PlanTier {
  const price = subObj?.items?.data?.[0]?.price;
  const metaTier = price?.metadata?.plan_tier ?? subObj?.metadata?.plan_tier;
  if (metaTier === 'growth' || metaTier === 'scale' || metaTier === 'enterprise') {
    return metaTier;
  }

  const id = price?.id as string | undefined;
  const scaleIds = new Set(
    [
      process.env.STRIPE_PRICE_SCALE,
      process.env.STRIPE_PRICE_SCALE_ANNUAL,
      process.env.STRIPE_PRICE_SCALE_EUR,
      process.env.STRIPE_PRICE_SCALE_ANNUAL_EUR,
    ].filter(Boolean)
  );
  const growthIds = new Set(
    [
      process.env.STRIPE_PRICE_GROWTH,
      process.env.STRIPE_PRICE_GROWTH_ANNUAL,
      process.env.STRIPE_PRICE_GROWTH_EUR,
      process.env.STRIPE_PRICE_GROWTH_ANNUAL_EUR,
    ].filter(Boolean)
  );

  const enterpriseIds = new Set(
    [
      process.env.STRIPE_PRICE_ENTERPRISE,
      process.env.STRIPE_PRICE_ENTERPRISE_ANNUAL,
      process.env.STRIPE_PRICE_ENTERPRISE_EUR,
      process.env.STRIPE_PRICE_ENTERPRISE_ANNUAL_EUR,
    ].filter(Boolean)
  );

  if (id && enterpriseIds.has(id)) return 'enterprise';
  if (id && scaleIds.has(id)) return 'scale';
  if (id && growthIds.has(id)) return 'growth';
  return 'free';
}

export function createStripeWebhookRouter(db: PostgresJsDatabase<typeof schema>) {
  const router = new Hono();

  router.post('/webhooks/stripe', async (c) => {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) return c.text('Stripe webhook secret missing', 503);

    const rawBody = await c.req.text();
    const sig = c.req.header('stripe-signature') ?? '';
    if (!verifyStripeSignature(rawBody, sig, secret)) {
      return c.text('Invalid Stripe signature', 401);
    }

    const event = JSON.parse(rawBody) as {
      id?: string;
      type: string;
      created?: number;
      data: { object: any };
    };
    const obj = event.data?.object ?? {};
    const eventCreatedAt = new Date(
      (typeof event.created === 'number' && Number.isFinite(event.created)
        ? event.created
        : Math.floor(Date.now() / 1000)) * 1000
    );

    const outcome = await db.transaction(async (tx) => {
      // Pass 9: Deduplicate retried Stripe events atomically by event.id
      if (event.id) {
        const inserted = await tx
          .insert(schema.stripeWebhookEvents)
          .values({
            eventId: event.id,
            eventType: event.type,
            eventCreatedAt,
          })
          .onConflictDoNothing()
          .returning({ eventId: schema.stripeWebhookEvents.eventId });
        if (inserted.length === 0) {
          return { received: true, duplicate: true };
        }
      }

      const freshGuard = or(
        isNull(schema.workspaces.stripeLastEventAt),
        lte(schema.workspaces.stripeLastEventAt, eventCreatedAt)
      );

      if (event.type === 'checkout.session.completed' && obj.metadata?.workspace_id) {
        const rawTier = obj.metadata.plan_tier;
        const tier: PlanTier =
          rawTier === 'free' || rawTier === 'growth' || rawTier === 'scale' || rawTier === 'enterprise'
            ? rawTier
            : 'growth';
        await tx
          .update(schema.workspaces)
          .set({
            stripeCustomerId: obj.customer,
            stripeSubscriptionId: obj.subscription ?? null,
            planTier: tier,
            subscriptionStatus: 'active',
            stripeLastEventAt: eventCreatedAt,
          })
          .where(and(eq(schema.workspaces.id, obj.metadata.workspace_id), freshGuard));
      }

      if (event.type === 'customer.subscription.updated' && obj.customer) {
        const status = String(obj.status ?? 'active');
        // Keep paid tier active during `active`, `trialing`, and `past_due` Smart Retries; downgrade only on terminal states
        const keepPaidTier = status === 'active' || status === 'trialing' || status === 'past_due';
        const tier: PlanTier = keepPaidTier ? resolveTierFromSubscription(obj) : 'free';
        await tx
          .update(schema.workspaces)
          .set({
            stripeSubscriptionId: obj.id,
            planTier: tier,
            subscriptionStatus: status,
            stripeLastEventAt: eventCreatedAt,
          })
          .where(and(eq(schema.workspaces.stripeCustomerId, obj.customer), freshGuard));
      }

      if (event.type === 'invoice.payment_failed' && obj.customer) {
        await tx
          .update(schema.workspaces)
          .set({ subscriptionStatus: 'past_due', stripeLastEventAt: eventCreatedAt })
          .where(and(eq(schema.workspaces.stripeCustomerId, obj.customer), freshGuard));
      }

      if (event.type === 'customer.subscription.deleted' && obj.customer) {
        await tx
          .update(schema.workspaces)
          .set({
            planTier: 'free',
            subscriptionStatus: 'canceled',
            stripeLastEventAt: eventCreatedAt,
          })
          .where(and(eq(schema.workspaces.stripeCustomerId, obj.customer), freshGuard));
      }

      return { received: true, duplicate: false };
    });

    return c.json(outcome);
  });

  return router;
}
