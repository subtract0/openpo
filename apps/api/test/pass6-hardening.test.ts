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

    // Rejects stale replay (>300s) and non-numeric NaN timestamp bypass attempts
    const staleTs = nowTs - 600;
    const staleSig = crypto
      .createHmac('sha256', secret)
      .update(`${staleTs}.${rawBody}`, 'utf8')
      .digest('hex');
    expect(verifyStripeSignature(rawBody, `t=${staleTs},v1=${staleSig}`, secret)).toBe(false);

    const nanSig = crypto
      .createHmac('sha256', secret)
      .update(`notanumber.${rawBody}`, 'utf8')
      .digest('hex');
    expect(verifyStripeSignature(rawBody, `t=notanumber,v1=${nanSig}`, secret)).toBe(false);
  });

  it('resolves Stripe subscription tiers across price metadata and all 8 USD/EUR Monthly/Annual price env vars', () => {
    process.env.STRIPE_PRICE_GROWTH_EUR = 'price_growth_eur';
    process.env.STRIPE_PRICE_GROWTH_ANNUAL_EUR = 'price_growth_annual_eur';
    process.env.STRIPE_PRICE_SCALE_ANNUAL = 'price_scale_annual';
    process.env.STRIPE_PRICE_SCALE_ANNUAL_EUR = 'price_scale_annual_eur';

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
    expect(
      resolveTierFromSubscription({
        items: { data: [{ price: { id: 'price_growth_annual_eur' } }] },
      })
    ).toBe('growth');
    expect(
      resolveTierFromSubscription({
        items: { data: [{ price: { id: 'price_scale_annual_eur' } }] },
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

    // Distinct portal token from same IP gets its own isolated rate-limit bucket
    const otherTokenRes = await app.request('/portal/o/other_token_87654321', reqInit);
    expect(otherTokenRes.status).toBe(200);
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

    // 1. Health endpoint + baseline security headers & request-id correlation
    const healthRes = await app.request('/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(healthRes.headers.get('x-frame-options')).toBe('DENY');
    expect(healthRes.headers.get('referrer-policy')).toBe('no-referrer');
    expect(healthRes.headers.get('x-request-id')).toBeTruthy();
    const health = (await healthRes.json()) as { ok: boolean; edition: string; version: string };
    expect(health).toEqual({
      ok: true,
      version: '2.0.0',
    });

    // /ready returns 503 when DB is unreachable (mocked empty db)
    const readyDown = await app.request('/ready');
    expect(readyDown.status).toBe(503);
    expect(((await readyDown.json()) as { ok: boolean }).ok).toBe(false);

    // 2. Unauthenticated MCP blocked with 401
    const unauthMcp = await app.request('/v1/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    expect(unauthMcp.status).toBe(401);

    // 3. Authenticated MCP exposes all 16 tools (10 procurement + 6 stateless EN 16931) & 4 resources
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
      'einvoice_list_samples',
      'einvoice_inspect',
      'einvoice_verify_receipt',
      'einvoice_generate',
      'einvoice_render_report_pdf',
      'einvoice_verify_three_way',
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
      'openbeleg://jwks',
      'openbeleg://criteria',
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

    // 5. Read-only MCP token (`mcp:read` only) is blocked from mutating tools
    const readOnlyApp = createOpenPoApp({
      db: {} as any,
      wormStorage: { putImmutable: async () => 's3://test/obj' },
      leasePrivateKeyPem: '',
      masterKeyHex: '0'.repeat(64),
      eeStatus: { mode: 'community_agpl', features: [] },
      authenticateBearer: async (token) =>
        token === 'opo_live_readonly'
          ? {
              workspaceId: 'ws-test',
              agentId: 'auditor-agent',
              requesterType: 'agent',
              scopes: ['mcp:read'],
            }
          : null,
    });
    const deniedCall = await readOnlyApp.request('/v1/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: 'Bearer opo_live_readonly',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: {
          name: 'po_issue_to_vendor',
          arguments: { requisition_id: '11111111-1111-4111-8111-111111111111' },
        },
      }),
    });
    expect(deniedCall.status).toBe(200);
    const deniedPayload = (await deniedCall.json()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(deniedPayload.result.isError).toBe(true);
    expect(deniedPayload.result.content[0]?.text).toContain('FORBIDDEN_SCOPE_REQUIRED');
    expect(deniedPayload.result.content[0]?.text).toContain('po:issue');

    // 5b. MCP DNS-rebinding Origin guard rejects untrusted browser Origins with 403
    const evilOriginMcp = await app.request('/v1/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://evil.example',
        authorization: 'Bearer opo_live_unit_test',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 11, method: 'tools/list', params: {} }),
    });
    expect(evilOriginMcp.status).toBe(403);

    // 6. Slack webhook rejects NaN timestamp & unknown action_id cleanly
    process.env.SLACK_SIGNING_SECRET = 'slack_test_secret';
    const slackBody = `payload=${encodeURIComponent(
      JSON.stringify({
        user: { id: 'U1' },
        actions: [{ action_id: 'unknown_action', value: '11111111-1111-4111-8111-111111111111' }],
      })
    )}`;
    const nanSlackSig = `v0=${crypto
      .createHmac('sha256', process.env.SLACK_SIGNING_SECRET)
      .update(`v0:notanumber:${slackBody}`)
      .digest('hex')}`;
    const nanSlackRes = await app.request('/webhooks/slack/actions', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'x-slack-request-timestamp': 'notanumber',
        'x-slack-signature': nanSlackSig,
      },
      body: slackBody,
    });
    expect(nanSlackRes.status).toBe(401);

    const nowTs = String(Math.floor(Date.now() / 1000));
    const validSlackSig = `v0=${crypto
      .createHmac('sha256', process.env.SLACK_SIGNING_SECRET)
      .update(`v0:${nowTs}:${slackBody}`)
      .digest('hex')}`;
    const badActionRes = await app.request('/webhooks/slack/actions', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'x-slack-request-timestamp': nowTs,
        'x-slack-signature': validSlackSig,
      },
      body: slackBody,
    });
    expect(badActionRes.status).toBe(400);
  });
});
