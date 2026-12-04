import { Hono } from 'hono';
import { describe, it, expect } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  extractXmlFromPdfA3Bounded,
  parseEn16931Document,
  MAX_UNCOMPRESSED_XML_BYTES,
  MAX_INVOICE_LINE_ITEMS,
} from '@openpo/einvoice';
import { getWorkspaceFiscalYear, withDeadlockRetry, sha256Hex } from '@openpo/core';
import {
  createMcpOriginHostGuard,
  hasRequiredScope,
  scopeDeniedResult,
} from '../src/mcp/security';
import {
  createRedactedRequestLogger,
  redactPortalPath,
} from '../src/middleware/portal-guard';

describe('OpenPO v2 Pass 10 Red-Team Security & Concurrency Suite', () => {
  it('aborts a 6 MB FlateDecode PDF/A-3 zip-bomb before OOM allocation', async () => {
    // 6 MB zero-filled XML payload compresses to <25 KB via FlateDecode inside a valid PDF/A-3
    const bombBytes = Buffer.alloc(MAX_UNCOMPRESSED_XML_BYTES + 1024 * 1024, 0x20);
    const pdf = await PDFDocument.create();
    pdf.addPage([200, 200]);
    await pdf.attach(bombBytes, 'factur-x.xml', { mimeType: 'text/xml' });
    const pdfBytes = await pdf.save();

    expect(pdfBytes.byteLength).toBeLessThan(25_000);
    await expect(extractXmlFromPdfA3Bounded(pdfBytes)).rejects.toThrow(
      'PDF_STREAM_BOMB_LIMIT_EXCEEDED'
    );
  });

  it('rejects EN 16931 XML exceeding the 500 invoice line-item DoS ceiling', async () => {
    const linesXml = Array.from({ length: MAX_INVOICE_LINE_ITEMS + 1 }, (_, i) =>
      `<cac:InvoiceLine><cbc:ID>${i + 1}</cbc:ID><cbc:InvoicedQuantity unitCode="C62">1</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="EUR">1.00</cbc:LineExtensionAmount><cac:Item><cbc:Name>Item ${i + 1}</cbc:Name></cac:Item><cac:Price><cbc:PriceAmount currencyID="EUR">1.00</cbc:PriceAmount></cac:Price></cac:InvoiceLine>`
    ).join('');
    const bigXml = `<?xml version="1.0" encoding="UTF-8"?>
<ubl:Invoice xmlns:ubl="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ID>BIG-LINES-501</cbc:ID>
  <cbc:IssueDate>2026-12-04</cbc:IssueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cac:TaxTotal><cbc:TaxAmount currencyID="EUR">0.00</cbc:TaxAmount></cac:TaxTotal>
  <cac:LegalMonetaryTotal><cbc:TaxExclusiveAmount currencyID="EUR">501.00</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount currencyID="EUR">501.00</cbc:TaxInclusiveAmount></cac:LegalMonetaryTotal>
  ${linesXml}
</ubl:Invoice>`;

    await expect(
      parseEn16931Document(Buffer.from(bigXml, 'utf8'), 'application/xml')
    ).rejects.toThrow('INVOICE_LINE_LIMIT_EXCEEDED');
  });

  it('computes fiscal year in workspace IANA timezone across New Year midnight boundary', () => {
    // 2026-12-31 23:30 UTC is already 2027-01-01 00:30 CET in Europe/Berlin
    const instant = new Date('2026-12-31T23:30:00.000Z');
    expect(getWorkspaceFiscalYear('UTC', instant)).toBe(2026);
    expect(getWorkspaceFiscalYear('Europe/Berlin', instant)).toBe(2027);
    expect(getWorkspaceFiscalYear('America/New_York', instant)).toBe(2026);
    // Invalid timezone safely falls back to Europe/Berlin
    expect(getWorkspaceFiscalYear('Invalid/Timezone', instant)).toBe(2027);
  });

  it('retries transient PostgreSQL 40P01 deadlocks and immediately rethrows non-retryable errors', async () => {
    let calls = 0;
    const mockDb = {
      transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        calls += 1;
        if (calls === 1) {
          const err = Object.assign(new Error('deadlock detected'), { code: '40P01' });
          throw err;
        }
        return fn({});
      },
    } as any;

    const result = await withDeadlockRetry(mockDb, async () => 'COMMITTED', 3);
    expect(result).toBe('COMMITTED');
    expect(calls).toBe(2);

    let fatalCalls = 0;
    const fatalDb = {
      transaction: async () => {
        fatalCalls += 1;
        throw Object.assign(new Error('duplicate key'), { code: '23505' });
      },
    } as any;
    await expect(withDeadlockRetry(fatalDb, async () => 'NEVER', 3)).rejects.toThrow('duplicate key');
    expect(fatalCalls).toBe(1);
  });

  it('enforces granular least-privilege MCP scopes and DNS-rebinding Origin/Host protection', async () => {
    const readOnlyAgent = {
      workspaceId: 'ws_1',
      agentId: 'analyst-bot',
      requesterType: 'agent' as const,
      scopes: ['budget:read', 'vendor:read'],
    };
    expect(hasRequiredScope(readOnlyAgent, 'budget:read')).toBe(true);
    expect(hasRequiredScope(readOnlyAgent, 'vendor:read')).toBe(true);
    expect(hasRequiredScope(readOnlyAgent, 'req:write')).toBe(false);
    expect(hasRequiredScope(readOnlyAgent, 'po:issue')).toBe(false);
    expect(hasRequiredScope(readOnlyAgent, 'lease:mint')).toBe(false);
    expect(scopeDeniedResult('lease:mint').isError).toBe(true);

    const requesterOnly = {
      workspaceId: 'ws_1',
      agentId: 'requester-bot',
      requesterType: 'agent' as const,
      scopes: ['budget:read', 'req:write'],
    };
    expect(hasRequiredScope(requesterOnly, 'req:write')).toBe(true);
    expect(hasRequiredScope(requesterOnly, 'po:issue')).toBe(false);

    const app = new Hono();
    app.use(
      '/v1/mcp',
      createMcpOriginHostGuard({
        allowedOrigins: ['https://app.openpo.dev'],
        allowedHosts: ['api.openpo.dev'],
      })
    );
    app.post('/v1/mcp', (c) => c.json({ ok: true }));

    // CLI agent with matching Host and no Origin -> allowed
    const cliRes = await app.request('/v1/mcp', {
      method: 'POST',
      headers: { host: 'api.openpo.dev' },
    });
    expect(cliRes.status).toBe(200);

    // Browser cross-origin DNS-rebinding attack -> 403
    const badOrigin = await app.request('/v1/mcp', {
      method: 'POST',
      headers: { host: 'api.openpo.dev', origin: 'https://evil-attacker.example' },
    });
    expect(badOrigin.status).toBe(403);

    // Rebound Host header -> 403
    const badHost = await app.request('/v1/mcp', {
      method: 'POST',
      headers: { host: 'rebound.evil.example' },
    });
    expect(badHost.status).toBe(403);
  });

  it('produces deterministic SHA-256 portal token hashes and strictly redacts /portal/o/<token> in logs', async () => {
    const token = 'tok_live_sample_portal_123456';
    const h1 = sha256Hex(token);
    const h2 = sha256Hex(token);
    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);

    expect(redactPortalPath(`/portal/o/${token}/invoices`)).toBe('/portal/o/[REDACTED]/invoices');

    const logged: string[] = [];
    const app = new Hono();
    app.use('*', createRedactedRequestLogger((line) => logged.push(line)));
    app.get('/portal/o/:token', (c) => c.json({ ok: true }));

    await app.request(`/portal/o/${token}`);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain('/portal/o/[REDACTED]');
    expect(logged[0]).not.toContain(token);
  });
});
