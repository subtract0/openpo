import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DPA_VERSION, TERMS_VERSION } from '@openpo/core';
import { createBillingRouter } from '../src/routes/billing';
import { createStripeWebhookRouter } from '../src/webhooks/stripe';
import { createFinanceAdminRouter } from '../src/routes/finance-admin';
import { createMcpRouter } from '../src/mcp/server';

function signStripe(payload: string, secret: string, ts = Math.floor(Date.now() / 1000)): string {
  const sig = crypto.createHmac('sha256', secret).update(`${ts}.${payload}`).digest('hex');
  return `t=${ts},v1=${sig}`;
}

function makeFakeBillingDb(opts: {
  hasConsent: boolean;
  workspace?: {
    id: string;
    name: string;
    isDemo: boolean;
    planTier: string;
    stripeCustomerId: string | null;
    stripeSubscriptionId: string | null;
    subscriptionStatus: string;
  };
}) {
  const ws = opts.workspace ?? {
    id: '00000000-0000-0000-0000-000000000101',
    name: 'Test GmbH',
    isDemo: false,
    planTier: 'free',
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    subscriptionStatus: 'active',
  };
  let consentStored = opts.hasConsent;

  const db = {
    query: {
      workspaces: {
        findFirst: async () => ws,
      },
    },
    select: () => ({
      from: () => ({
        where: () => ({
          orderBy: () => ({
            limit: async () =>
              consentStored
                ? [
                    {
                      id: '00000000-0000-0000-0000-000000000999',
                      termsVersion: TERMS_VERSION,
                      dpaVersion: DPA_VERSION,
                      acceptedAt: new Date('2026-12-08T18:00:00Z'),
                    },
                  ]
                : [],
          }),
        }),
      }),
    }),
    insert: () => ({
      values: () => ({
        returning: async () => {
          consentStored = true;
          return [
            {
              id: '00000000-0000-0000-0000-000000000999',
              termsVersion: TERMS_VERSION,
              dpaVersion: DPA_VERSION,
              acceptedAt: new Date('2026-12-08T18:00:00Z'),
            },
          ];
        },
      }),
    }),
  };

  return db as any;
}

describe('Pass 37: Checkout Consent, Stripe Hardening, MCP 405 & Workspace Deletion Guards', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('Wave A5: returns HTTP 405 with Allow: POST, OPTIONS on GET /v1/mcp/public and /v1/mcp', async () => {
    const mcpApp = createMcpRouter({
      db: {} as any,
      wormStorage: {} as any,
      leasePrivateKeyPem: '',
      masterKeyHex: '0'.repeat(64),
      publicPortalBaseUrl: 'https://openpo.dev',
      authenticateBearer: async () => null,
    });

    const pubRes = await mcpApp.request('https://api.openpo.dev/v1/mcp/public', { method: 'GET' });
    expect(pubRes.status).toBe(405);
    expect(pubRes.headers.get('allow')).toBe('POST, OPTIONS');
    const pubJson = (await pubRes.json()) as any;
    expect(pubJson.error).toBe('METHOD_NOT_ALLOWED');
    expect(pubJson.protocol).toBe('mcp-streamable-http');
    expect(pubJson.auth).toBe('none');
    expect(pubJson.endpoint).toBe('https://api.openpo.dev/v1/mcp/public');

    const privRes = await mcpApp.request('https://api.openpo.dev/v1/mcp', { method: 'GET' });
    expect(privRes.status).toBe(405);
    expect(privRes.headers.get('allow')).toBe('POST, OPTIONS');
    const privJson = (await privRes.json()) as any;
    expect(privJson.auth).toContain('Bearer');
  });

  it('Wave A1+A2: refuses checkout without consent (422), then sends idempotent Stripe checkout with legal metadata', async () => {
    process.env.OPENPO_CHECKOUT_ENABLED = 'true';
    process.env.STRIPE_SECRET_KEY = 'sk_test_fake';
    process.env.STRIPE_PRICE_GROWTH_EUR = 'price_growth_eur_test';

    const captured: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
    const fetchMock: typeof fetch = async (input, init) => {
      captured.push({
        url: String(input),
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: String(init?.body ?? ''),
      });
      return new Response(
        JSON.stringify({ id: 'cs_test_123', url: 'https://checkout.stripe.com/c/pay/cs_test_123' }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const db = makeFakeBillingDb({ hasConsent: false });
    const app = createBillingRouter({
      db,
      appBaseUrl: 'https://openpo.dev',
      authenticateHuman: async () => ({
        workspaceId: '00000000-0000-0000-0000-000000000101',
        userId: '00000000-0000-0000-0000-000000000202',
        role: 'owner',
      }),
      fetchImpl: fetchMock,
    });

    // 1. Without consent -> 422 BILLING_CONSENT_REQUIRED, zero Stripe API call
    const noConsentRes = await app.request('http://localhost/api/v1/finance/billing/checkout', {
      method: 'POST',
      headers: { authorization: 'Bearer opo_admin_test', 'content-type': 'application/json' },
      body: JSON.stringify({ tier: 'growth', interval: 'month', currency: 'eur', locale: 'de' }),
    });
    expect(noConsentRes.status).toBe(422);
    expect((await noConsentRes.json()).error).toBe('BILLING_CONSENT_REQUIRED');
    expect(captured).toHaveLength(0);

    // 2. Record B2B + AGB + AVV consent -> 201
    const consentRes = await app.request('http://localhost/api/v1/finance/billing/consent', {
      method: 'POST',
      headers: { authorization: 'Bearer opo_admin_test', 'content-type': 'application/json' },
      body: JSON.stringify({
        b2bConfirmed: true,
        termsVersion: TERMS_VERSION,
        dpaVersion: DPA_VERSION,
      }),
    });
    expect(consentRes.status).toBe(201);

    // 3. Checkout succeeds with Idempotency-Key, locale, custom_text, and version metadata
    const okRes = await app.request('http://localhost/api/v1/finance/billing/checkout', {
      method: 'POST',
      headers: { authorization: 'Bearer opo_admin_test', 'content-type': 'application/json' },
      body: JSON.stringify({ tier: 'growth', interval: 'month', currency: 'eur', locale: 'de' }),
    });
    expect(okRes.status).toBe(200);
    expect(captured).toHaveLength(1);
    expect(captured[0].headers['idempotency-key']).toMatch(/^openpo-checkout:/);
    const params = new URLSearchParams(captured[0].body);
    expect(params.get('locale')).toBe('de');
    expect(params.get('metadata[terms_version]')).toBe(TERMS_VERSION);
    expect(params.get('metadata[dpa_version]')).toBe(DPA_VERSION);
    expect(params.get('metadata[b2b_confirmed]')).toBe('true');
    expect(params.get('custom_text[submit][message]')).toContain('Nur für Unternehmer');
  });

  it('Wave A2: masks raw Stripe errors behind generic STRIPE_CHECKOUT_UNAVAILABLE (503)', async () => {
    process.env.OPENPO_CHECKOUT_ENABLED = 'true';
    process.env.STRIPE_SECRET_KEY = 'sk_test_fake';
    process.env.STRIPE_PRICE_SCALE_EUR = 'price_scale_eur_test';

    const failingFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({ error: { message: 'SENSITIVE_INTERNAL_STRIPE_KEY_DETAIL' } }),
        { status: 500, headers: { 'content-type': 'application/json' } }
      );

    const app = createBillingRouter({
      db: makeFakeBillingDb({ hasConsent: true }),
      appBaseUrl: 'https://openpo.dev',
      authenticateHuman: async () => ({
        workspaceId: '00000000-0000-0000-0000-000000000101',
        userId: '00000000-0000-0000-0000-000000000202',
        role: 'owner',
      }),
      fetchImpl: failingFetch,
    });

    const res = await app.request('http://localhost/api/v1/finance/billing/checkout', {
      method: 'POST',
      headers: { authorization: 'Bearer opo_admin_test', 'content-type': 'application/json' },
      body: JSON.stringify({ tier: 'scale', interval: 'month', currency: 'eur', locale: 'en' }),
    });
    expect(res.status).toBe(503);
    const json = (await res.json()) as any;
    expect(json.error).toBe('STRIPE_CHECKOUT_UNAVAILABLE');
    expect(JSON.stringify(json)).not.toContain('SENSITIVE_INTERNAL_STRIPE_KEY_DETAIL');
  });

  it('Wave A3: enforces paid-only activation, rejects unknown plan_tier (422), handles async SEPA & replay dedup', async () => {
    const secret = 'whsec_test_pass37_secret';
    const seenEvents = new Set<string>();
    const updates: Array<Record<string, unknown>> = [];

    const fakeTx = {
      insert: () => ({
        values: (v: { eventId: string }) => ({
          onConflictDoNothing: () => ({
            returning: async () => {
              if (seenEvents.has(v.eventId)) return [];
              seenEvents.add(v.eventId);
              return [{ eventId: v.eventId }];
            },
          }),
        }),
      }),
      update: () => ({
        set: (payload: Record<string, unknown>) => ({
          where: async () => {
            updates.push(payload);
            return [];
          },
        }),
      }),
    };

    const fakeDb = {
      transaction: async (fn: (tx: any) => Promise<any>) => {
        // Simulate real SQL transaction rollback on throw (P1-3 verification)
        const snapshot = new Set(seenEvents);
        try {
          return await fn(fakeTx);
        } catch (err) {
          seenEvents.clear();
          for (const id of snapshot) seenEvents.add(id);
          throw err;
        }
      },
    } as any;

    process.env.STRIPE_WEBHOOK_SECRET = secret;
    const webhookApp = createStripeWebhookRouter(fakeDb);

    const sendEvent = async (evt: Record<string, unknown>) => {
      const payload = JSON.stringify(evt);
      return webhookApp.request('http://localhost/webhooks/stripe', {
        method: 'POST',
        headers: { 'stripe-signature': signStripe(payload, secret) },
        body: payload,
      });
    };

    // 1. Unpaid SEPA checkout.session.completed -> pending_payment, NO planTier upgrade!
    const unpaidRes = await sendEvent({
      id: 'evt_unpaid_1',
      type: 'checkout.session.completed',
      created: 1800000100,
      data: {
        object: {
          client_reference_id: '00000000-0000-0000-0000-000000000101',
          customer: 'cus_sepa_1',
          subscription: 'sub_sepa_1',
          payment_status: 'unpaid',
          metadata: { workspace_id: '00000000-0000-0000-0000-000000000101', plan_tier: 'scale' },
        },
      },
    });
    expect(unpaidRes.status).toBe(200);
    expect(updates[0].subscriptionStatus).toBe('pending_payment');
    expect(updates[0].planTier).toBeUndefined();

    // 2. Unknown plan_tier -> 500 UNKNOWN_PLAN_TIER + transaction rollback (retry MUST also error, never duplicate!)
    const badTierEvt = {
      id: 'evt_bad_tier_1',
      type: 'checkout.session.completed',
      created: 1800000200,
      data: {
        object: {
          client_reference_id: '00000000-0000-0000-0000-000000000101',
          customer: 'cus_bad_1',
          subscription: 'sub_bad_1',
          payment_status: 'paid',
          metadata: { workspace_id: '00000000-0000-0000-0000-000000000101', plan_tier: 'ultra_vip' },
        },
      },
    };
    const badTierRes1 = await sendEvent(badTierEvt);
    expect(badTierRes1.status).toBe(500);
    expect((await badTierRes1.json()).error).toBe('UNKNOWN_PLAN_TIER');

    const badTierRes2 = await sendEvent(badTierEvt);
    expect(badTierRes2.status).toBe(500);
    const badTierBody2 = (await badTierRes2.json()) as any;
    expect(badTierBody2.error).toBe('UNKNOWN_PLAN_TIER');
    expect(badTierBody2.duplicate).toBeUndefined();

    // 3. Async SEPA payment succeeded -> activates scale
    const asyncOkRes = await sendEvent({
      id: 'evt_async_ok_1',
      type: 'checkout.session.async_payment_succeeded',
      created: 1800000300,
      data: {
        object: {
          client_reference_id: '00000000-0000-0000-0000-000000000101',
          customer: 'cus_sepa_1',
          subscription: 'sub_sepa_1',
          payment_status: 'paid',
          metadata: { workspace_id: '00000000-0000-0000-0000-000000000101', plan_tier: 'scale' },
        },
      },
    });
    expect(asyncOkRes.status).toBe(200);
    expect(updates[1].planTier).toBe('scale');
    expect(updates[1].subscriptionStatus).toBe('active');

    // 4. Async SEPA payment failed -> resets to free + payment_failed
    const asyncFailRes = await sendEvent({
      id: 'evt_async_fail_1',
      type: 'checkout.session.async_payment_failed',
      created: 1800000400,
      data: {
        object: {
          client_reference_id: '00000000-0000-0000-0000-000000000101',
          customer: 'cus_sepa_1',
          subscription: 'sub_sepa_1',
          metadata: { workspace_id: '00000000-0000-0000-0000-000000000101', plan_tier: 'scale' },
        },
      },
    });
    expect(asyncFailRes.status).toBe(200);
    expect(updates[2].planTier).toBe('free');
    expect(updates[2].subscriptionStatus).toBe('payment_failed');

    // 5. customer.subscription.created handled cleanly
    const subCreatedRes = await sendEvent({
      id: 'evt_sub_created_1',
      type: 'customer.subscription.created',
      created: 1800000500,
      data: {
        object: {
          id: 'sub_new_1',
          customer: 'cus_new_1',
          status: 'active',
          metadata: { workspace_id: '00000000-0000-0000-0000-000000000101', plan_tier: 'growth' },
        },
      },
    });
    expect(subCreatedRes.status).toBe(200);
    expect(updates[3].planTier).toBe('growth');
    expect(updates[3].subscriptionStatus).toBe('active');

    // 6. Replay of evt_sub_created_1 -> duplicate no-op
    const replayRes = await sendEvent({
      id: 'evt_sub_created_1',
      type: 'customer.subscription.created',
      created: 1800000500,
      data: {
        object: {
          id: 'sub_new_1',
          customer: 'cus_new_1',
          status: 'active',
          metadata: { workspace_id: '00000000-0000-0000-0000-000000000101', plan_tier: 'growth' },
        },
      },
    });
    expect(replayRes.status).toBe(200);
    expect((await replayRes.json()).duplicate).toBe(true);
    expect(updates).toHaveLength(4);
  });

  it('Wave A6: enforces owner role and exact name confirmation on DELETE /api/v1/finance/workspace', async () => {
    const db = makeFakeBillingDb({ hasConsent: true });

    const nonOwnerApp = createFinanceAdminRouter({
      db,
      masterKeyHex: '0'.repeat(64),
      authenticateHuman: async () => ({
        workspaceId: '00000000-0000-0000-0000-000000000101',
        userId: '00000000-0000-0000-0000-000000000202',
        role: 'finance_admin',
      }),
    });
    const forbidden = await nonOwnerApp.request('http://localhost/api/v1/finance/workspace', {
      method: 'DELETE',
      headers: { authorization: 'Bearer opo_admin_test', 'content-type': 'application/json' },
      body: JSON.stringify({ confirmWorkspaceName: 'Test GmbH' }),
    });
    expect(forbidden.status).toBe(403);

    const ownerApp = createFinanceAdminRouter({
      db,
      masterKeyHex: '0'.repeat(64),
      authenticateHuman: async () => ({
        workspaceId: '00000000-0000-0000-0000-000000000101',
        userId: '00000000-0000-0000-0000-000000000202',
        role: 'owner',
      }),
    });
    const mismatch = await ownerApp.request('http://localhost/api/v1/finance/workspace', {
      method: 'DELETE',
      headers: { authorization: 'Bearer opo_admin_test', 'content-type': 'application/json' },
      body: JSON.stringify({ confirmWorkspaceName: 'Wrong Name' }),
    });
    expect(mismatch.status).toBe(422);
    expect((await mismatch.json()).error).toBe('WORKSPACE_NAME_CONFIRMATION_MISMATCH');

    // P1-4: past_due workspace with active Stripe subscription ID must return 409 ACTIVE_SUBSCRIPTION_CANCEL_FIRST
    const pastDueWs = {
      id: '00000000-0000-0000-0000-000000000101',
      name: 'Test GmbH',
      isDemo: false,
      planTier: 'growth',
      stripeCustomerId: 'cus_past_due',
      stripeSubscriptionId: 'sub_past_due',
      subscriptionStatus: 'past_due',
    };
    const pastDueDb = {
      query: { workspaces: { findFirst: async () => pastDueWs } },
      transaction: async (fn: (tx: any) => Promise<any>) =>
        fn({
          select: () => ({
            from: () => ({
              where: () => ({
                for: async () => [pastDueWs],
              }),
            }),
          }),
        }),
    } as any;
    const pastDueApp = createFinanceAdminRouter({
      db: pastDueDb,
      masterKeyHex: '0'.repeat(64),
      authenticateHuman: async () => ({
        workspaceId: pastDueWs.id,
        userId: '00000000-0000-0000-0000-000000000202',
        role: 'owner',
      }),
    });
    const pastDueRes = await pastDueApp.request('http://localhost/api/v1/finance/workspace', {
      method: 'DELETE',
      headers: { authorization: 'Bearer opo_admin_test', 'content-type': 'application/json' },
      body: JSON.stringify({ confirmWorkspaceName: 'Test GmbH' }),
    });
    expect(pastDueRes.status).toBe(409);
    expect((await pastDueRes.json()).error).toBe('ACTIVE_SUBSCRIPTION_CANCEL_FIRST');
  });
});
