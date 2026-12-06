import cp from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';

const cliDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cliEntry = path.join(cliDir, 'dist', 'index.js');

describe('@openpo/mcp stdio-to-HTTP CLI bridge (MIT)', () => {
  it('supports --version and --help without requiring OPENPO_API_KEY', () => {
    const versionOut = cp.execFileSync(process.execPath, [cliEntry, '--version'], {
      encoding: 'utf8',
    });
    expect(versionOut.trim()).toBe('@openpo/mcp 2.0.0');

    const helpOut = cp.execFileSync(process.execPath, [cliEntry, '--help'], {
      encoding: 'utf8',
    });
    expect(helpOut).toContain('OPENPO_API_KEY');
  });

  it('serializes back-to-back JSON-RPC frames and propagates mcp-session-id in order', async () => {
    const received: Array<{ auth?: string; sessionId?: string; method?: string }> = [];

    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        const parsed = JSON.parse(body) as { id?: number; method?: string };
        received.push({
          auth: req.headers.authorization,
          sessionId: req.headers['mcp-session-id'] as string | undefined,
          method: parsed.method,
        });
        if (parsed.method === 'initialize') {
          res.writeHead(200, {
            'content-type': 'application/json',
            'mcp-session-id': 'sess-ordered-001',
          });
          res.end(JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: { ok: true } }));
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: { tools: [] } }));
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    try {
      const stdout = await new Promise<string>((resolve, reject) => {
        const child = cp.spawn(process.execPath, [cliEntry], {
          env: {
            ...process.env,
            OPENPO_API_KEY: 'opo_live_cli_test',
            OPENPO_MCP_URL: `http://127.0.0.1:${port}/v1/mcp`,
          },
          stdio: ['pipe', 'pipe', 'pipe'],
        });

        let out = '';
        let err = '';
        child.stdout.on('data', (d) => {
          out += d.toString();
        });
        child.stderr.on('data', (d) => {
          err += d.toString();
        });
        child.on('error', reject);
        child.on('close', (code) => {
          if (code !== 0) reject(new Error(`CLI exited ${code}: ${err}`));
          else resolve(out);
        });

        // Write two frames back-to-back without waiting; serialized queue must propagate session ID to frame #2
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' })}\n`);
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`);
        child.stdin.end();
      });

      const lines = stdout
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l) as { id: number });
      expect(lines.map((l) => l.id)).toEqual([1, 2]);
      expect(received).toHaveLength(2);
      expect(received[0].auth).toBe('Bearer opo_live_cli_test');
      expect(received[0].sessionId).toBeUndefined();
      expect(received[1].sessionId).toBe('sess-ordered-001');
    } finally {
      server.close();
    }
  });

  it('supports keyless --public mode without OPENPO_API_KEY and omits Authorization header', async () => {
    const received: Array<{ auth?: string; method?: string }> = [];

    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        const parsed = JSON.parse(body) as { id?: number; method?: string };
        received.push({ auth: req.headers.authorization, method: parsed.method });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: { tools: ['einvoice_inspect'] } }));
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    try {
      const envWithoutKey = { ...process.env };
      delete envWithoutKey.OPENPO_API_KEY;
      const stdout = await new Promise<string>((resolve, reject) => {
        const child = cp.spawn(process.execPath, [cliEntry, '--public'], {
          env: {
            ...envWithoutKey,
            OPENPO_MCP_URL: `http://127.0.0.1:${port}/v1/mcp/public`,
          },
          stdio: ['pipe', 'pipe', 'pipe'],
        });
        let out = '';
        let err = '';
        child.stdout.on('data', (d) => {
          out += d.toString();
        });
        child.stderr.on('data', (d) => {
          err += d.toString();
        });
        child.on('error', reject);
        child.on('close', (code) => {
          if (code !== 0) reject(new Error(`CLI exited ${code}: ${err}`));
          else resolve(out);
        });
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/list' })}\n`);
        child.stdin.end();
      });

      expect(JSON.parse(stdout.trim()).id).toBe(7);
      expect(received).toHaveLength(1);
      expect(received[0].auth).toBeUndefined();
      expect(received[0].method).toBe('tools/list');
    } finally {
      server.close();
    }
  });
});
