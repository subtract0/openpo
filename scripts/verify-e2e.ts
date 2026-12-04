import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const API = (process.env.OPENPO_API_URL ?? 'http://localhost:8787').replace(/\/+$/, '');
const AGENT_KEY = process.env.E2E_AGENT_KEY ?? '';
const ADMIN_KEY = process.env.E2E_ADMIN_KEY ?? '';
const PORTAL_TOKEN = process.env.E2E_PORTAL_TOKEN ?? '';

if (!AGENT_KEY || !ADMIN_KEY || !PORTAL_TOKEN) {
  console.error('Set E2E_AGENT_KEY, E2E_ADMIN_KEY, and E2E_PORTAL_TOKEN from `pnpm seed` output.');
  process.exit(1);
}

async function mcpCall(id: number, method: string, params: Record<string, unknown> = {}) {
  const res = await fetch(`${API}/v1/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization: `Bearer ${AGENT_KEY}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
  assert.equal(res.status, 200, `MCP ${method} failed with HTTP ${res.status}`);
  return res.json();
}

async function uploadFixture(filename: string, mime: string) {
  const bytes = fs.readFileSync(path.resolve(process.cwd(), 'fixtures', filename));
  const form = new FormData();
  form.append('invoice', new Blob([bytes], { type: mime }), filename);
  return fetch(`${API}/portal/o/${PORTAL_TOKEN}/invoices`, { method: 'POST', body: form });
}

async function run() {
  // 1. Health, DB readiness & edition verification
  const healthRes = await fetch(`${API}/health`);
  assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
  const health = (await healthRes.json()) as {
    ok: boolean;
    edition: string;
  };
  assert.equal(health.ok, true);
  const readyRes = await fetch(`${API}/ready`);
  assert.equal(readyRes.status, 200);
  const ready = (await readyRes.json()) as { ok: boolean; db: string };
  assert.equal(ready.ok, true);
  assert.equal(ready.db, 'connected');
  console.log(`[PASS 1/6] /health & /ready ok (${health.edition}, db=${ready.db})`);

  // 2. MCP Streamable HTTP exposes all 10 tools
  const toolsRes = (await mcpCall(1, 'tools/list')) as {
    result?: { tools?: Array<{ name: string }> };
  };
  const toolNames = (toolsRes.result?.tools ?? []).map((t) => t.name);
  assert.equal(toolNames.length, 10, `Expected 10 MCP tools, got ${toolNames.length}`);
  console.log(`[PASS 2/6] MCP Streamable HTTP verified (${toolNames.length} tools)`);

  // 3. Machine-readable supplier portal JSON
  const portalRes = await fetch(`${API}/portal/o/${PORTAL_TOKEN}?format=json`);
  assert.equal(portalRes.status, 200);
  const portalJson = (await portalRes.json()) as { protocol: string; po_number: string };
  assert.equal(portalJson.protocol, 'openpo-supplier-v2');
  console.log(`[PASS 3/6] Supplier Portal JSON live for ${portalJson.po_number}`);

  // 4. Fraud IBAN swap + +25% price inflation + prompt injection MUST trigger HTTP 422 hold
  const fraudRes = await uploadFixture('03-fraud-iban-swap.xml', 'application/xml');
  assert.equal(fraudRes.status, 422);
  const fraudBody = (await fraudRes.json()) as { exceptions: Array<{ code: string }> };
  const codes = fraudBody.exceptions.map((e) => e.code);
  assert.ok(codes.includes('CRITICAL_IBAN_MISMATCH'), 'Missing CRITICAL_IBAN_MISMATCH');
  assert.ok(codes.includes('UNIT_PRICE_VARIANCE'), 'Missing UNIT_PRICE_VARIANCE');
  console.log(`[PASS 4/6] Fraud attack halted (${codes.join(', ')})`);

  // 5. ZUGFeRD 2.4.0 PDF/A-3 (-0.5% tolerance) MUST pass & liquidate budget + reject WORM retry
  const zfRes = await uploadFixture('02-zugferd-2.4-tolerance.pdf', 'application/pdf');
  assert.equal(zfRes.status, 200);
  const zfBody = (await zfRes.json()) as {
    outcome: string;
    fast_track_payment_approved: boolean;
  };
  assert.equal(zfBody.outcome, 'pass_within_tolerance');
  assert.equal(zfBody.fast_track_payment_approved, true);

  const dupRes = await uploadFixture('02-zugferd-2.4-tolerance.pdf', 'application/pdf');
  assert.equal(dupRes.status, 409);
  console.log(`[PASS 5/6] ZUGFeRD PDF/A-3 matched (${zfBody.outcome}) & WORM duplicate blocked (409)`);

  // 6. Verified EUR-only SEPA pain.001.001.09 export via Finance Admin API
  const sepaRes = await fetch(`${API}/api/v1/finance/exports/sepa`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${ADMIN_KEY}`,
    },
    body: JSON.stringify({
      debtorName: 'Acme Robotics GmbH',
      debtorIban: 'DE89370400440532013000',
    }),
  });
  assert.equal(sepaRes.status, 200);
  const sepaBody = (await sepaRes.json()) as { count: number; xml: string };
  assert.equal(sepaBody.count, 1);
  assert.ok(sepaBody.xml.includes('pain.001.001.09'));
  assert.ok(sepaBody.xml.includes('<CtrlSum>236.81</CtrlSum>'));
  console.log('[PASS 6/6] SEPA pain.001.001.09 exported (1 tx, CtrlSum=236.81 EUR)');
  console.log('\nALL 6 END-TO-END PRODUCTION CHECKS PASSED.\n');
}

run().catch((err) => {
  console.error('[E2E FAILED]', err);
  process.exit(1);
});
