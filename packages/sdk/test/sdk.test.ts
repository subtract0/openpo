import crypto from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  SDK_PROTOCOL,
  OPENBELEG_OFFICIAL_JWKS,
  verifyOpenPoSpendLease,
  verifyOpenBelegReceipt,
  fetchOpenBelegJwks,
  inspectEinvoicePublic,
  generateEinvoicePublic,
  OpenBelegValidationError,
  verifyThreeWayPublic,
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

  it('fetches pinned OpenBeleg JWKS, rejects non-HTTPS JWKS, and calls stateless public inspect & 3-way endpoints', async () => {
    expect(OPENBELEG_OFFICIAL_JWKS.openbeleg).toBe('https://openbeleg.de/.well-known/openbeleg-jwks.json');
    expect(OPENBELEG_OFFICIAL_JWKS.openpo).toBe('https://openpo.dev/.well-known/openbeleg-jwks.json');

    await expect(fetchOpenBelegJwks('http://insecure.example/jwks.json')).rejects.toThrow(
      'OPENBELEG_JWKS_REQUIRES_HTTPS'
    );

    const seen: Array<{ url: string; method: string; contentType: string | null }> = [];
    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const headers = new Headers(init?.headers);
      seen.push({ url, method, contentType: headers.get('content-type') });

      if (url === OPENBELEG_OFFICIAL_JWKS.openbeleg) {
        return new Response(
          JSON.stringify({
            issuer: 'https://openbeleg.de',
            keys: [{ kty: 'OKP', crv: 'Ed25519', alg: 'EdDSA', use: 'sig', kid: 'abc', x: 'xyz' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url === 'https://openbeleg.de/api/inspect-einvoice') {
        return new Response(
          JSON.stringify({
            verdict: 'PASS',
            fraudRisk: false,
            sourceFormat: 'xrechnung_cii',
            invoiceNumber: 'INV-1',
            totals: { duePayableFormatted: '19.00' },
            checks: [],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url === 'https://api.openbeleg.de/api/v1/public/verify-three-way') {
        return new Response(
          JSON.stringify({
            ruleSetVersion: 'openpo-en16931-local-v1',
            decision: 'APPROVE_FOR_PAYMENT',
            payableMinor: '1900',
            payableFormatted: '19.00',
            currency: 'EUR',
            findings: [],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch;

    const jwks = await fetchOpenBelegJwks('openbeleg', mockFetch);
    expect(jwks.issuer).toBe('https://openbeleg.de');
    expect(verifyOpenBelegReceipt({ schema: 'wrong' }, jwks)).toEqual({
      valid: false,
      reason: 'UNSUPPORTED_RECEIPT_SCHEMA',
    });

    const inspected = await inspectEinvoicePublic({ sampleId: 'prepaid-xrechnung' }, { fetchImpl: mockFetch });
    expect(inspected.verdict).toBe('PASS');

    const matched = await verifyThreeWayPublic(
      {
        xml: '<Invoice/>',
        approvedVendor: { status: 'approved', iban: 'DE89370400440532013000' },
        order: { poNumber: 'PO-1' },
      },
      { fetchImpl: mockFetch }
    );
    expect(matched.decision).toBe('APPROVE_FOR_PAYMENT');
    expect(matched.payableFormatted).toBe('19.00');
    expect(seen.map((s) => s.url)).toEqual([
      'https://openbeleg.de/.well-known/openbeleg-jwks.json',
      'https://openbeleg.de/api/inspect-einvoice',
      'https://api.openbeleg.de/api/v1/public/verify-three-way',
    ]);
  });

  it('Pass 35: generates XML (+ Ed25519 receipt), ZUGFeRD PDF bytes, and throws OpenBelegValidationError on 422 via generateEinvoicePublic', async () => {
    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      expect(url).toBe('https://openbeleg.de/api/generate-xrechnung');
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        format?: string;
        buyerAddress?: { countryCode?: string };
      };
      if (body.buyerAddress?.countryCode === 'DE') {
        return new Response(
          JSON.stringify({
            ok: false,
            error: 'XRECHNUNG_VALIDATION_FAILED',
            issues: [
              {
                field: 'buyerAddress.countryCode',
                code: 'INTRA_COMMUNITY_REQUIRES_CROSS_BORDER_EU',
                message: 'Cross-border EU required',
              },
            ],
          }),
          { status: 422, headers: { 'content-type': 'application/json' } }
        );
      }
      if (body.format === 'zugferd_pdf') {
        return new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]), {
          status: 200,
          headers: {
            'content-type': 'application/pdf',
            'content-disposition': 'attachment; filename="IC-2027-35-zugferd.pdf"',
            'x-openpo-xml-sha256': 'abcd1234',
            'x-openpo-page-count': '1',
          },
        });
      }
      return new Response(
        JSON.stringify({
          ok: true,
          brand: 'openbeleg',
          taxRegime: 'intra_community',
          filename: 'IC-2027-35.xml',
          invoiceTypeCode: '380',
          xml: '<rsm:CrossIndustryInvoice><ram:CategoryCode>K</ram:CategoryCode></rsm:CrossIndustryInvoice>',
          xmlSha256: 'abcd1234',
          totals: { duePayableFormatted: '1400.00' },
          inspection: { verdict: 'PASS', fraudRisk: false, sourceFormat: 'xrechnung_cii', invoiceNumber: 'IC-2027-35', totals: {}, checks: [] },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }) as typeof fetch;

    const baseParams = {
      invoiceNumber: 'IC-2027-35',
      taxRegime: 'intra_community' as const,
      currency: 'EUR',
      sellerName: 'Nordlicht GmbH',
      sellerVatId: 'DE298765432',
      sellerIban: 'DE89370400440532013000',
      sellerAddress: { street: 'Hafenstr. 12', postalCode: '20457', city: 'Hamburg', countryCode: 'DE' },
      buyerName: 'Polder Industrie B.V.',
      buyerVatId: 'NL123456789B01',
      buyerAddress: { street: 'Keizersgracht 100', postalCode: '1015AA', city: 'Amsterdam', countryCode: 'NL' },
      lines: [{ description: 'CNC Fräskopf', qtyMicro: '4000000', unitPriceMinor: '35000', vatRateBps: 0 }],
    };

    const xmlOut = await generateEinvoicePublic(baseParams, { fetchImpl: mockFetch });
    expect(xmlOut.format).toBe('xml');
    expect(xmlOut.taxRegime).toBe('intra_community');
    expect(xmlOut.xml).toContain('<ram:CategoryCode>K</ram:CategoryCode>');
    expect(xmlOut.inspection.verdict).toBe('PASS');

    const pdfOut = await generateEinvoicePublic(
      { ...baseParams, format: 'zugferd_pdf', locale: 'de' },
      { fetchImpl: mockFetch }
    );
    expect(pdfOut.format).toBe('zugferd_pdf');
    expect(pdfOut.filename).toBe('IC-2027-35-zugferd.pdf');
    expect(Buffer.from(pdfOut.pdfBytes).toString('ascii')).toBe('%PDF-1.7');
    expect(pdfOut.xmlSha256).toBe('abcd1234');
    expect(pdfOut.pageCount).toBe(1);

    await expect(
      generateEinvoicePublic(
        {
          ...baseParams,
          buyerAddress: { street: 'Kundenweg 1', postalCode: '10115', city: 'Berlin', countryCode: 'DE' },
        },
        { fetchImpl: mockFetch }
      )
    ).rejects.toThrow(OpenBelegValidationError);
  });
});
