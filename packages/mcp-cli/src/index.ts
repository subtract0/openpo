#!/usr/bin/env node
import readline from 'node:readline';

const args = process.argv.slice(2);
if (args.includes('--version') || args.includes('-v')) {
  process.stdout.write('@openpo/mcp 2.0.0\n');
  process.exit(0);
}
if (args.includes('--help') || args.includes('-h')) {
  process.stdout.write(
    [
      '@openpo/mcp 2.0.0 — MIT stdio-to-Streamable-HTTP bridge for OpenPO v2 & OpenBeleg',
      '',
      'Modes:',
      '  Default (workspace)  Requires OPENPO_API_KEY; connects to https://mcp.openpo.dev/v1/mcp',
      '  --public             Keyless mode; connects to https://api.openbeleg.de/v1/mcp/public',
      '',
      'Environment variables:',
      '  OPENPO_API_KEY       Required unless --public is set. Scoped agent bearer token (opo_live_... or opo_test_...)',
      '  OPENPO_MCP_URL       Optional override URL',
      '  OPENPO_MCP_PUBLIC    Set to "1" or "true" to enable keyless --public mode',
      '',
      'Flags:',
      '  --public             Connect keyless to the public OpenBeleg / OpenPO EN 16931 MCP server',
      '  -v, --version        Print CLI version',
      '  -h, --help           Show this help text',
    ].join('\n') + '\n'
  );
  process.exit(0);
}

const isPublicMode =
  args.includes('--public') ||
  process.env.OPENPO_MCP_PUBLIC === '1' ||
  process.env.OPENPO_MCP_PUBLIC === 'true';

const endpoint =
  process.env.OPENPO_MCP_URL ??
  (isPublicMode ? 'https://api.openbeleg.de/v1/mcp/public' : 'https://mcp.openpo.dev/v1/mcp');
const apiKey = process.env.OPENPO_API_KEY;

if (!isPublicMode && !apiKey) {
  process.stderr.write(
    '[openpo-mcp] Missing OPENPO_API_KEY environment variable (or pass --public for keyless OpenBeleg EN 16931 tools).\n'
  );
  process.exit(1);
}

let sessionId: string | null = null;

async function forwardJsonRpc(rawLine: string): Promise<void> {
  const trimmed = rawLine.trim();
  if (!trimmed) return;

  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  };
  if (apiKey && !isPublicMode) headers.authorization = `Bearer ${apiKey}`;
  if (sessionId) headers['mcp-session-id'] = sessionId;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: trimmed,
    signal: AbortSignal.timeout(60_000),
  });
  const returnedSession = res.headers.get('mcp-session-id');
  if (returnedSession) sessionId = returnedSession;

  if (res.status === 202 || res.status === 204) return; // Notification ack

  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('text/event-stream') && res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const chunks = buffer.split('\n\n');
      buffer = chunks.pop() ?? '';
      for (const chunk of chunks) {
        const dataLines = chunk
          .split('\n')
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim())
          .join('');
        if (dataLines) process.stdout.write(`${dataLines}\n`);
      }
    }
    return;
  }

  const body = await res.text();
  if (!res.ok) {
    let id: unknown = null;
    try {
      id = JSON.parse(trimmed).id ?? null;
    } catch {
      // ignore malformed input id
    }
    process.stdout.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id,
        error: { code: -32000, message: `OpenPO HTTP ${res.status}: ${body.slice(0, 300)}` },
      })}\n`
    );
    return;
  }

  if (body.trim()) process.stdout.write(`${body.trim()}\n`);
}

// Serialize stdin JSON-RPC frames so `initialize` sets `mcp-session-id` before subsequent requests fire
let pending = Promise.resolve();
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  pending = pending.then(() =>
    forwardJsonRpc(line).catch((err) => {
      process.stderr.write(`[openpo-mcp] Transport error: ${String(err)}\n`);
    })
  );
});
