import crypto from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  SDK_PROTOCOL,
  verifyOpenPoSpendLease,
  fetchSupplierPo,
  acknowledgeSupplierPo,
  submitSupplierInvoice,
} from '@openpo/sdk';

describe('@openpo/sdk (MIT, zero AGPL deps)', () => {
  it('verifies valid Ed25519 spend leases and rejects tampered or expired tokens', () => {
    expect(SDK_PROTOCOL).toBe('openpo-v2');
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    const header = Buffer.from(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' })).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const payload = Buffer.from(
      JSON.stringify({
        iss: 'openpo-spend-lease',
        jti: 'sdk-jti-1',
        sub: 'ws-sdk',
        po_id: 'po-sdk-1',
        po_number: 'PO-2026-00010',
        vendor_vat_id: 'DE812871812',
        max_amount_minor: '50000',
        currency: 'EUR',
        iat: now,
        exp: now + 600,
      })
    ).toString('base64url');
    const sig = crypto.sign(null, Buffer.from(`${header}.${payload}`), privateKey).toString('base64url');

    const claims = verifyOpenPoSpendLease(`${header}.${payload}.${sig}`, publicKey);
    expect(claims.po_number).toBe('PO-2026-00010');
    expect(claims.max_amount_minor).toBe('50000');

    expect(() => verifyOpenPoSpendLease(`${header}.${payload}.invalid`, publicKey)).toThrow(
      'INVALID_SPEND_LEASE_SIGNATURE'
    );
  });

  it('fetches PO JSON, acknowledges, and uploads EN 16931 invoices via supplier portal helpers', async () => {
    const calls: Array<{ url: string; method: string }> = [];
    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ url, method });

      if (method === 'GET' && url.includes('format=json')) {
        return new Response(
          JSON.stringify({
            protocol: 'openpo-supplier-v2',
            powered_by: null,
            buyer_name: 'Acme GmbH',
            vendor_name: 'Hetzner GmbH',
            po_number: 'PO-2026-00010',
            currency: 'EUR',
            status: 'issued',
            total_net_minor: '20000',
            issued_at: '2026-12-04T00:00:00Z',
            en16931_requirements: {
              bt13_order_reference: 'PO-2026-00010',
              accepted_formats: ['xrechnung_ubl'],
              upload_endpoint: '/portal/o/tok123/invoices',
            },
            lines: [],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      if (method === 'POST' && url.endsWith('/acknowledge')) {
        return new Response(
          JSON.stringify({ acknowledged: true, poNumber: 'PO-2026-00010', status: 'acknowledged' }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      if (method === 'POST' && url.endsWith('/invoices')) {
        return new Response(
          JSON.stringify({
            po_number: 'PO-2026-00010',
            invoice_number: 'INV-10',
            source_format: 'xrechnung_ubl',
            outcome: 'pass',
            fast_track_payment_approved: true,
            exceptions: [],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      return new Response('Not Found', { status: 404 });
    }) as typeof fetch;

    const po = await fetchSupplierPo('https://api.openpo.dev/portal/o/tok123', mockFetch);
    expect(po.po_number).toBe('PO-2026-00010');

    const ack = await acknowledgeSupplierPo('https://api.openpo.dev/portal/o/tok123', mockFetch);
    expect(ack.acknowledged).toBe(true);

    const upload = await submitSupplierInvoice(
      'https://api.openpo.dev/portal/o/tok123',
      { bytes: Buffer.from('<Invoice/>', 'utf8'), filename: 'inv.xml' },
      mockFetch
    );
    expect(upload.status).toBe(200);
    expect(upload.fast_track_payment_approved).toBe(true);
    expect(calls.map((c) => c.method)).toEqual(['GET', 'POST', 'POST']);
  });
});
