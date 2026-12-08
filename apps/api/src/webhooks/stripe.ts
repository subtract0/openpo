import crypto from 'node:crypto';
import { Hono } from 'hono';
import { and, eq, isNull, lte, ne, or } from 'drizzle-orm';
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

export function resolveKnownPaidTier(raw: unknown): Exclude<PlanTier, 'free'> | null {
  if (raw === 'growth' || raw === 'scale' || raw === 'enterprise') {
    return raw;
  }
  return null;
}

export function resolvePaidTierFromSubscription(subObj: any): Exclude<PlanTier, 'free'> | null {
  const price = subObj?.items?.data?.[0]?.price;
  const metaTier = resolveKnownPaidTier(price?.metadata?.plan_tier ?? subObj?.metadata?.plan_tier);
  if (metaTier) return metaTier;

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
  return null;
}

export function resolveTierFromSubscription(subObj: any): PlanTier {
  return resolvePaidTierFromSubscription(subObj) ?? 'free';
}

class WebhookProcessingError extends Error {
  constructor(
    public readonly code: string,
    message?: string
  ) {
    super(message ?? code);
  }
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

    let outcome: { received: boolean; duplicate: boolean };
    try {
      outcome = await db.transaction(async (tx) => {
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
            return { received: true, duplicate: true as const };
          }
        }

        const freshGuard = or(
          isNull(schema.workspaces.stripeLastEventAt),
          lte(schema.workspaces.stripeLastEventAt, eventCreatedAt)
        );

        // Wave A3 / P1-3: checkout.session.completed checks payment_status strictly; throws on unknown tier to rollback dedup
        if (event.type === 'checkout.session.completed' && obj.metadata?.workspace_id) {
          const tier = resolveKnownPaidTier(obj.metadata.plan_tier);
          if (!tier) {
            console.error('[openpo-stripe] unknown plan_tier on checkout.session.completed:', {
              eventId: event.id,
              workspaceId: obj.metadata.workspace_id,
              rawTier: obj.metadata.plan_tier,
            });
            throw new WebhookProcessingError('UNKNOWN_PLAN_TIER');
          }

          const paymentStatus = String(obj.payment_status ?? '');
          const isSettled = paymentStatus === 'paid' || paymentStatus === 'no_payment_required';

          await tx
            .update(schema.workspaces)
            .set({
              stripeCustomerId: obj.customer ?? null,
              stripeSubscriptionId: obj.subscription ?? null,
              ...(isSettled ? { planTier: tier, subscriptionStatus: 'active' } : { subscriptionStatus: 'pending_payment' }),
              stripeLastEventAt: eventCreatedAt,
            })
            .where(and(eq(schema.workspaces.id, obj.metadata.workspace_id), freshGuard));
        }

        // Wave A3 / P1-3: Async payment settlement (e.g. SEPA Direct Debit)
        if (event.type === 'checkout.session.async_payment_succeeded' && obj.metadata?.workspace_id) {
          const tier = resolveKnownPaidTier(obj.metadata.plan_tier);
          if (!tier) {
            console.error('[openpo-stripe] unknown plan_tier on async_payment_succeeded:', {
              eventId: event.id,
              workspaceId: obj.metadata.workspace_id,
              rawTier: obj.metadata.plan_tier,
            });
            throw new WebhookProcessingError('UNKNOWN_PLAN_TIER');
          }
          await tx
            .update(schema.workspaces)
            .set({
              stripeCustomerId: obj.customer ?? null,
              stripeSubscriptionId: obj.subscription ?? null,
              planTier: tier,
              subscriptionStatus: 'active',
              stripeLastEventAt: eventCreatedAt,
            })
            .where(and(eq(schema.workspaces.id, obj.metadata.workspace_id), freshGuard));
        }

        if (event.type === 'checkout.session.async_payment_failed' && obj.metadata?.workspace_id) {
          await tx
            .update(schema.workspaces)
            .set({
              planTier: 'free',
              subscriptionStatus: 'payment_failed',
              stripeLastEventAt: eventCreatedAt,
            })
            .where(and(eq(schema.workspaces.id, obj.metadata.workspace_id), freshGuard));
        }

        // Wave A3 / P1-5: Handle customer.subscription.created & updated.
        // Never allow subscription.created to overwrite a SEPA pending_payment hold before payment settlement.
        if (
          (event.type === 'customer.subscription.created' ||
            event.type === 'customer.subscription.updated') &&
          (obj.customer || obj.metadata?.workspace_id)
        ) {
          const status = String(obj.status ?? 'incomplete');
          const keepPaidTier = status === 'active' || status === 'trialing' || status === 'past_due';
          const isTerminalDowngrade =
            status === 'canceled' || status === 'unpaid' || status === 'incomplete_expired';
          const resolvedPaidTier = keepPaidTier ? resolvePaidTierFromSubscription(obj) : null;

          if (keepPaidTier && !resolvedPaidTier) {
            console.error('[openpo-stripe] unknown subscription price/tier — rolling back for retry:', {
              eventId: event.id,
              subscriptionId: obj.id,
              priceId: obj?.items?.data?.[0]?.price?.id,
            });
            throw new WebhookProcessingError('UNKNOWN_SUBSCRIPTION_TIER');
          }

          const wsMatch =
            obj.customer && obj.metadata?.workspace_id
              ? or(
                  eq(schema.workspaces.stripeCustomerId, obj.customer),
                  eq(schema.workspaces.id, obj.metadata.workspace_id)
                )
              : obj.customer
                ? eq(schema.workspaces.stripeCustomerId, obj.customer)
                : eq(schema.workspaces.id, obj.metadata.workspace_id);

          const sepaPendingGuard =
            event.type === 'customer.subscription.created'
              ? ne(schema.workspaces.subscriptionStatus, 'pending_payment')
              : undefined;

          await tx
            .update(schema.workspaces)
            .set({
              ...(obj.customer ? { stripeCustomerId: obj.customer } : {}),
              stripeSubscriptionId: obj.id,
              ...(resolvedPaidTier
                ? { planTier: resolvedPaidTier }
                : isTerminalDowngrade
                  ? { planTier: 'free' as PlanTier }
                  : {}),
              subscriptionStatus: status,
              stripeLastEventAt: eventCreatedAt,
            })
            .where(
              sepaPendingGuard
                ? and(wsMatch, freshGuard, sepaPendingGuard)
                : and(wsMatch, freshGuard)
            );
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

        return { received: true, duplicate: false as const };
      });
    } catch (err) {
      if (err instanceof WebhookProcessingError) {
        return c.json({ received: false, error: err.code }, 500);
      }
      throw err;
    }

    return c.json(outcome);
  });

  return router;
}
