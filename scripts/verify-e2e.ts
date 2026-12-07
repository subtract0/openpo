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
    version: string;
  };
  assert.equal(health.ok, true);
  const readyRes = await fetch(`${API}/ready`);
  assert.equal(readyRes.status, 200);
  const ready = (await readyRes.json()) as { ok: boolean; db: string };
  assert.equal(ready.ok, true);
  assert.equal(ready.db, 'connected');
  console.log(`[PASS 1/6] /health & /ready ok (v${health.version}, db=${ready.db})`);

  // 2. MCP Streamable HTTP exposes all 16 authenticated tools + 6 keyless public tools
  const toolsRes = (await mcpCall(1, 'tools/list')) as {
    result?: { tools?: Array<{ name: string }> };
  };
  const toolNames = (toolsRes.result?.tools ?? []).map((t) => t.name);
  assert.equal(toolNames.length, 16, `Expected 16 MCP tools, got ${toolNames.length}`);
  assert.ok(toolNames.includes('einvoice_render_report_pdf'), 'Missing einvoice_render_report_pdf on /v1/mcp');
  assert.ok(toolNames.includes('einvoice_verify_three_way'), 'Missing einvoice_verify_three_way on /v1/mcp');
  const pubMcpRes = await fetch(`${API}/v1/mcp/public`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
  });
  assert.equal(pubMcpRes.status, 200, `Public MCP tools/list failed with HTTP ${pubMcpRes.status}`);
  const pubTools = ((await pubMcpRes.json()) as { result?: { tools?: Array<{ name: string }> } }).result?.tools ?? [];
  assert.equal(pubTools.length, 6, `Expected 6 public MCP tools, got ${pubTools.length}`);
  assert.ok(
    pubTools.some((t) => t.name === 'einvoice_render_report_pdf'),
    'Missing einvoice_render_report_pdf on /v1/mcp/public'
  );
  assert.ok(
    pubTools.some((t) => t.name === 'einvoice_verify_three_way'),
    'Missing einvoice_verify_three_way on /v1/mcp/public'
  );
  console.log(`[PASS 2/6] MCP Streamable HTTP verified (${toolNames.length} workspace + ${pubTools.length} public tools)`);

  // 3. Machine-readable supplier portal JSON
  const portalRes = await fetch(`${API}/portal/o/${PORTAL_TOKEN}?format=json`);
  assert.equal(portalRes.status, 200);
  const portalJson = (await portalRes.json()) as { protocol: string; po_number: string };
  assert.equal(portalJson.protocol, 'openpo-supplier-v2');
  console.log(`[PASS 3/6] Supplier Portal JSON live for ${portalJson.po_number}`);

  // Private match decisions remain with Finance. Suppliers get the same receipt for both documents.
  const held = await uploadFixture('03-fraud-iban-swap.xml', 'application/xml');
  assert.equal(held.status, 202);
  const heldReceipt = await held.json() as { status: string };
  assert.equal(heldReceipt.status, 'received');
  assert.ok(!('exceptions' in heldReceipt));
  console.log('[PASS 4/6] Supplier received a neutral receipt for the held invoice.');

  const accepted = await uploadFixture('02-zugferd-2.4-tolerance.pdf', 'application/pdf');
  assert.equal(accepted.status, 202);
  const receipt = await accepted.json() as { reference_id: string; status: string };
  assert.equal(receipt.status, 'received');
  assert.ok(receipt.reference_id);
  const retry = await uploadFixture('02-zugferd-2.4-tolerance.pdf', 'application/pdf');
  assert.equal(retry.status, 202);
  assert.equal((await retry.json() as { reference_id: string }).reference_id, receipt.reference_id);
  console.log('[PASS 5/6] The same invoice returned its original receipt.');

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
  console.log('\nALL 6 END-TO-END CHECKS PASSED.\n');
}

run().catch((err) => {
  console.error('[E2E FAILED]', err);
  process.exit(1);
});
