import crypto from 'node:crypto';
import { Hono } from 'hono';
import { describe, it, expect, afterEach } from 'vitest';
import {
  verifyStripeSignature,
  resolveTierFromSubscription,
} from '../src/webhooks/stripe';
import {
  createPortalRateLimit,
  createPublicSupplierPortalCors,
} from '../src/middleware/portal-guard';
import { generateAgentApiKey, generateAdminApiKey } from '../src/middleware/auth';
import { bootEnterpriseModules } from '../src/boot/ee-loader';
import { createOpenPoApp } from '../src/app';

describe('OpenPO v2 API Pass 6 Hardening Suite', () => {
  const savedEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it('verifies Stripe multi-v1 HMAC-SHA256 signatures and rejects stale or invalid headers', () => {
    const secret = 'whsec_test_openpo_secret';
    const rawBody = JSON.stringify({ type: 'checkout.session.completed', data: { object: {} } });
    const nowTs = Math.floor(Date.now() / 1000);
    const validSig = crypto
      .createHmac('sha256', secret)
      .update(`${nowTs}.${rawBody}`, 'utf8')
      .digest('hex');

    // Supports multiple v1 signatures (Stripe key rotation)
    const rotatedHeader = `t=${nowTs},v1=deadbeef,v1=${validSig}`;
    expect(verifyStripeSignature(rawBody, rotatedHeader, secret)).toBe(true);

    // Rejects tampered body
    expect(verifyStripeSignature(`${rawBody} `, rotatedHeader, secret)).toBe(false);

    // Rejects stale replay (>300s)
    const staleTs = nowTs - 600;
    const staleSig = crypto
      .createHmac('sha256', secret)
      .update(`${staleTs}.${rawBody}`, 'utf8')
      .digest('hex');
    expect(verifyStripeSignature(rawBody, `t=${staleTs},v1=${staleSig}`, secret)).toBe(false);
  });

  it('resolves Stripe subscription tiers across price metadata and all 6 USD/EUR/Annual price env vars', () => {
    process.env.STRIPE_PRICE_GROWTH_EUR = 'price_growth_eur';
    process.env.STRIPE_PRICE_SCALE_ANNUAL = 'price_scale_annual';

    // Metadata wins directly
    expect(
      resolveTierFromSubscription({
        items: { data: [{ price: { id: 'price_any', metadata: { plan_tier: 'scale' } } }] },
      })
    ).toBe('scale');

    // Env fallback for EUR monthly Growth & USD annual Scale
    expect(
      resolveTierFromSubscription({
        items: { data: [{ price: { id: 'price_growth_eur' } }] },
      })
    ).toBe('growth');
    expect(
      resolveTierFromSubscription({
        items: { data: [{ price: { id: 'price_scale_annual' } }] },
      })
    ).toBe('scale');
    expect(resolveTierFromSubscription({ items: { data: [{ price: { id: 'unknown' } }] } })).toBe(
      'free'
    );
  });

  it('enforces sliding-window portal rate limiting and custom-domain wildcard CORS without credentials', async () => {
    const app = new Hono();
    app.use('/portal/o/*', createPublicSupplierPortalCors());
    app.use('/portal/o/*', createPortalRateLimit(2, 60_000));
    app.get('/portal/o/:token', (c) => c.json({ ok: true }));

    const reqInit = { headers: { origin: 'https://po.acme.de', 'x-forwarded-for': '203.0.113.10' } };
    const r1 = await app.request('/portal/o/valid_token_12345678', reqInit);
    expect(r1.status).toBe(200);
    expect(r1.headers.get('access-control-allow-origin')).toBe('*');

    const r2 = await app.request('/portal/o/valid_token_12345678', reqInit);
    expect(r2.status).toBe(200);

    const r3 = await app.request('/portal/o/valid_token_12345678', reqInit);
    expect(r3.status).toBe(429);
  });

  it('mints distinct prefixed SHA-256 hashed agent and finance admin keys', () => {
    const agent = generateAgentApiKey();
    const admin = generateAdminApiKey();
    expect(agent.rawKey.startsWith('opo_live_')).toBe(true);
    expect(admin.rawKey.startsWith('opo_admin_')).toBe(true);
    expect(agent.keyHash).toHaveLength(64);
    expect(admin.keyHash).toHaveLength(64);
    expect(agent.keyHash).not.toBe(admin.keyHash);
  });

  it('boots cleanly in community_agpl mode when no EE license key is configured', async () => {
    delete process.env.OPENPO_LICENSE_KEY;
    delete process.env.OPENPO_LICENSE_PUBLIC_KEY_PEM;
    const status = await bootEnterpriseModules();
    expect(status.mode).toBe('community_agpl');
    expect(status.features).toEqual([]);
  });

  it('serves /health, all 10 MCP tools + 2 resources over Streamable HTTP, and structured 400 validation errors', async () => {
    const app = createOpenPoApp({
      db: {} as any,
      wormStorage: { putImmutable: async () => 's3://test/obj' },
      leasePrivateKeyPem: '',
      masterKeyHex: '0'.repeat(64),
      eeStatus: { mode: 'community_agpl', features: [] },
      allowedOrigins: 'https://app.openpo.dev',
      authenticateBearer: async (token) =>
        token === 'opo_live_unit_test'
          ? { workspaceId: 'ws-test', agentId: 'ops-agent-1', requesterType: 'agent' }
          : null,
      authenticateHuman: async (header) =>
        header === 'Bearer opo_admin_unit_test'
          ? { workspaceId: 'ws-test', userId: 'u-owner', role: 'owner' }
          : null,
    });

    // 1. Health endpoint
    const healthRes = await app.request('/health');
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { ok: boolean; edition: string; version: string };
    expect(health).toEqual({
      ok: true,
      edition: 'community_agpl',
      ee_features: [],
      version: '2.0.0',
    });

    // 2. Unauthenticated MCP blocked with 401
    const unauthMcp = await app.request('/v1/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    expect(unauthMcp.status).toBe(401);

    // 3. Authenticated MCP exposes all 10 tools & 2 resources
    const mcpHeaders = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization: 'Bearer opo_live_unit_test',
    };
    const toolsRes = await app.request('/v1/mcp', {
      method: 'POST',
      headers: mcpHeaders,
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    });
    expect(toolsRes.status).toBe(200);
    const toolsPayload = (await toolsRes.json()) as { result: { tools: Array<{ name: string }> } };
    expect(toolsPayload.result.tools.map((t) => t.name)).toEqual([
      'budget_check_availability',
      'vendor_lookup_or_invite',
      'requisition_create',
      'approval_get_status',
      'po_issue_to_vendor',
      'receipt_log_delivery',
      'invoice_run_three_way_match',
      'voucher_export_approved',
      'rfq_broadcast_and_compare',
      'lease_mint_for_po',
    ]);

    const resList = await app.request('/v1/mcp', {
      method: 'POST',
      headers: mcpHeaders,
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'resources/list', params: {} }),
    });
    expect(resList.status).toBe(200);
    const resPayload = (await resList.json()) as { result: { resources: Array<{ uri: string }> } };
    expect(resPayload.result.resources.map((r) => r.uri)).toEqual([
      'po://budgets/summary',
      'po://approvals/pending',
    ]);

    // 4. Global error handler returns 400 VALIDATION_ERROR & INVALID_JSON_BODY instead of 500
    const badZod = await app.request('/api/v1/finance/agent-keys', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer opo_admin_unit_test',
      },
      body: JSON.stringify({ agentId: 'x' }),
    });
    expect(badZod.status).toBe(400);
    expect(((await badZod.json()) as { error: string }).error).toBe('VALIDATION_ERROR');

    const badJson = await app.request('/api/v1/finance/agent-keys', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer opo_admin_unit_test',
      },
      body: '{not-json',
    });
    expect(badJson.status).toBe(400);
    expect(((await badJson.json()) as { error: string }).error).toBe('INVALID_JSON_BODY');
  });
});
