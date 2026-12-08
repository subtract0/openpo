import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildVerificationReportPdf, type OpenBelegVerificationReceipt } from '@openpo/einvoice';
import { createMcpRouter } from '../src/mcp/server';
import { createPublicCheckerRouter } from '../src/routes/public-checker';

const { privateKey } = crypto.generateKeyPairSync('ed25519');
const TEST_PEM = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

async function mcpRpc(
  router: ReturnType<typeof createMcpRouter>,
  path: string,
  payload: Record<string, unknown>,
  headers: Record<string, string> = {}
) {
  const res = await router.request(`http://api.openbeleg.de${path}`, {
    method: 'POST',
    headers: {
      host: 'api.openbeleg.de',
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...headers,
    },
    body: JSON.stringify(payload),
  });
  return {
    status: res.status,
    body: (await res.json()) as Record<string, unknown>,
  };
}

function makeTestRouter() {
  return createMcpRouter({
    // Stateless public MCP and tools/list never touch Postgres
    db: {} as never,
    wormStorage: {} as never,
    leasePrivateKeyPem: TEST_PEM,
    receiptSigningKeyPem: TEST_PEM,
    masterKeyHex: '0'.repeat(64),
    publicPortalBaseUrl: 'https://po.openpo.dev',
    allowedOrigins: ['https://openbeleg.de', 'https://openpo.dev'],
    allowedHosts: ['api.openbeleg.de', 'api.openpo.dev', 'mcp.openpo.dev'],
    authenticateBearer: async (token) =>
      token === 'opo_test_valid'
        ? {
            workspaceId: '00000000-0000-0000-0000-000000000001',
            agentId: 'agent-test-1',
            requesterType: 'agent',
            scopes: ['mcp:read', 'mcp:write'],
          }
        : null,
  });
}

describe('Pass 26: Agent-Native Public OpenBeleg MCP & Authenticated MCP Parity', () => {
  it('exposes 6 keyless EN 16931 tools and 2 resources on /v1/mcp/public with host-aware OpenBeleg branding', async () => {
    const router = makeTestRouter();

    const init = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'vitest-agent', version: '1.0.0' },
      },
    });
    expect(init.status).toBe(200);
    const initResult = init.body.result as { serverInfo: { name: string } };
    expect(initResult.serverInfo.name).toBe('openbeleg-public-mcp');

    const toolsRes = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
      params: {},
    });
    expect(toolsRes.status).toBe(200);
    const tools = (toolsRes.body.result as { tools: Array<{ name: string }> }).tools.map((t) => t.name);
    expect(tools).toEqual([
      'einvoice_list_samples',
      'einvoice_inspect',
      'einvoice_verify_receipt',
      'einvoice_generate',
      'einvoice_render_report_pdf',
      'einvoice_verify_three_way',
    ]);

    const resList = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 3,
      method: 'resources/list',
      params: {},
    });
    const uris = (resList.body.result as { resources: Array<{ uri: string }> }).resources.map((r) => r.uri);
    expect(uris).toContain('openbeleg://jwks');
    expect(uris).toContain('openbeleg://criteria');

    const jwksRead = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 4,
      method: 'resources/read',
      params: { uri: 'openbeleg://jwks' },
    });
    const jwksContents = (jwksRead.body.result as { contents: Array<{ text: string }> }).contents[0].text;
    const jwksParsed = JSON.parse(jwksContents) as { issuer: string; keys: Array<{ crv: string; kid: string }> };
    expect(jwksParsed.issuer).toBe('https://openbeleg.de');
    expect(jwksParsed.keys[0].crv).toBe('Ed25519');
  });

  it('inspects prepaid-xrechnung, signs an Ed25519 receipt, verifies JSON & Prüfbericht PDF, and rejects 1-cent tampering', async () => {
    const router = makeTestRouter();

    const inspectRes = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: {
        name: 'einvoice_inspect',
        arguments: { sample_id: 'prepaid-xrechnung' },
      },
    });
    expect(inspectRes.status).toBe(200);
    const inspectText = (
      inspectRes.body.result as { content: Array<{ text: string }>; isError?: boolean }
    ).content[0].text;
    const inspected = JSON.parse(inspectText) as {
      verdict: string;
      totals: { duePayableFormatted: string };
      checks: Array<{ code: string; title: string; status: string; detail?: string }>;
      receipt: OpenBelegVerificationReceipt;
    };
    expect(inspected.verdict).toBe('PASS');
    expect(inspected.totals.duePayableFormatted).toBe('19.00');
    expect(inspected.receipt.brand).toBe('openbeleg');
    expect(inspected.receipt.issuer).toBe('https://openbeleg.de');

    // Verify signed JSON receipt
    const verifyJsonRes = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: {
        name: 'einvoice_verify_receipt',
        arguments: { receipt: inspected.receipt },
      },
    });
    const verifyJson = JSON.parse(
      (verifyJsonRes.body.result as { content: Array<{ text: string }> }).content[0].text
    ) as { valid: boolean; source: string; receiptId: string };
    expect(verifyJson.valid).toBe(true);
    expect(verifyJson.source).toBe('json');
    expect(verifyJson.receiptId).toBe(inspected.receipt.receiptId);

    // Render printable Prüfbericht PDF directly via MCP (einvoice_render_report_pdf) and round-trip verify
    const renderPdfRes = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 115,
      method: 'tools/call',
      params: {
        name: 'einvoice_render_report_pdf',
        arguments: {
          receipt: inspected.receipt,
          checks: inspected.checks,
          locale: 'de',
        },
      },
    });
    expect(renderPdfRes.status).toBe(200);
    const renderPdfResult = renderPdfRes.body.result as {
      isError?: boolean;
      content: Array<{ text: string }>;
    };
    expect(renderPdfResult.isError).toBeUndefined();
    const renderedPdf = JSON.parse(renderPdfResult.content[0].text) as {
      ok: boolean;
      filename: string;
      mime_type: string;
      byte_length: number;
      receipt_id: string;
      qr_url: string;
      embedded_receipt_filename: string;
      pdf_base64: string;
    };
    expect(renderedPdf.ok).toBe(true);
    expect(renderedPdf.mime_type).toBe('application/pdf');
    expect(renderedPdf.receipt_id).toBe(inspected.receipt.receiptId);
    expect(renderedPdf.qr_url).toContain('https://verify.openbeleg.de/');
    expect(renderedPdf.embedded_receipt_filename).toBe('openbeleg-receipt.json');
    expect(
      Buffer.from(renderedPdf.pdf_base64, 'base64').subarray(0, 5).toString('ascii')
    ).toBe('%PDF-');

    const verifyMcpPdfRes = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 116,
      method: 'tools/call',
      params: {
        name: 'einvoice_verify_receipt',
        arguments: { pdf_base64: renderedPdf.pdf_base64 },
      },
    });
    const verifyMcpPdf = JSON.parse(
      (verifyMcpPdfRes.body.result as { content: Array<{ text: string }> }).content[0].text
    ) as { valid: boolean; source: string; receiptId: string };
    expect(verifyMcpPdf.valid).toBe(true);
    expect(verifyMcpPdf.source).toBe('pdf_attachment');
    expect(verifyMcpPdf.receiptId).toBe(inspected.receipt.receiptId);

    // Verify embedded receipt extracted from direct library helper as well
    const builtPdf = await buildVerificationReportPdf(inspected.receipt, { locale: 'de' });
    const verifyPdfRes = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/call',
      params: {
        name: 'einvoice_verify_receipt',
        arguments: { pdf_base64: Buffer.from(builtPdf.pdfBytes).toString('base64') },
      },
    });
    const verifyPdf = JSON.parse(
      (verifyPdfRes.body.result as { content: Array<{ text: string }> }).content[0].text
    ) as { valid: boolean; source: string };
    expect(verifyPdf.valid).toBe(true);
    expect(verifyPdf.source).toBe('pdf_attachment');

    // Tamper 1 cent -> deterministic rejection on BOTH verify and render_report_pdf
    const tampered = structuredClone(inspected.receipt);
    tampered.document.duePayableFormatted = '19.01';
    const verifyTamperedRes = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 13,
      method: 'tools/call',
      params: {
        name: 'einvoice_verify_receipt',
        arguments: { receipt: tampered },
      },
    });
    const verifyTampered = JSON.parse(
      (verifyTamperedRes.body.result as { content: Array<{ text: string }> }).content[0].text
    ) as { valid: boolean; reason: string };
    expect(verifyTampered.valid).toBe(false);
    expect(verifyTampered.reason).toBe('PAYLOAD_HASH_MISMATCH_TAMPERED');

    const renderTamperedRes = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 14,
      method: 'tools/call',
      params: {
        name: 'einvoice_render_report_pdf',
        arguments: { receipt: tampered, locale: 'de' },
      },
    });
    const renderTamperedResult = renderTamperedRes.body.result as {
      isError?: boolean;
      content: Array<{ text: string }>;
    };
    expect(renderTamperedResult.isError).toBe(true);
    const renderTamperedJson = JSON.parse(renderTamperedResult.content[0].text) as {
      error: string;
      reason: string;
    };
    expect(renderTamperedJson.error).toBe('INVALID_OR_TAMPERED_RECEIPT');
    expect(renderTamperedJson.reason).toBe('PAYLOAD_HASH_MISMATCH_TAMPERED');
  });

  it('generates ZUGFeRD Hybrid PDF via MCP and returns structured field issues on invalid input', async () => {
    const router = makeTestRouter();

    const genRes = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 20,
      method: 'tools/call',
      params: {
        name: 'einvoice_generate',
        arguments: {
          invoice_number: 'MCP-2026-001',
          currency: 'EUR',
          buyer_name: 'Musterwerk Handel AG',
          buyer_email: 'einkauf@musterwerk.example',
          buyer_reference: '991-12345-67',
          buyer_address: {
            street: 'Kundenweg 1',
            postal_code: '10115',
            city: 'Berlin',
            country_code: 'DE',
          },
          seller_name: 'Nordlicht Beratung GmbH',
          seller_vat_id: 'DE123456789',
          seller_iban: 'DE89370400440532013000',
          seller_email: 'info@openbeleg.de',
          seller_contact_name: 'Buchhaltung',
          seller_contact_phone: '+49 30 123456',
          seller_address: {
            street: 'Musterstr. 12',
            postal_code: '20095',
            city: 'Hamburg',
            country_code: 'DE',
          },
          lines: [
            {
              description: 'EN 16931 Beratungspaket',
              uom_code: 'HUR',
              qty_micro: '2000000',
              unit_price_minor: '15000',
              vat_rate_bps: 1900,
            },
          ],
          format: 'zugferd_pdf',
          locale: 'de',
        },
      },
    });
    const genPayload = JSON.parse(
      (genRes.body.result as { content: Array<{ text: string }> }).content[0].text
    ) as {
      ok: boolean;
      format: string;
      brand: string;
      pdf_base64: string;
      inspection: { verdict: string };
      receipt: { brand: string; receiptId: string };
    };
    expect(genPayload.ok).toBe(true);
    expect(genPayload.format).toBe('zugferd_pdf');
    expect(genPayload.brand).toBe('openbeleg');
    expect(Buffer.from(genPayload.pdf_base64, 'base64').subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(genPayload.inspection.verdict).toBe('PASS');
    expect(genPayload.receipt.brand).toBe('openbeleg');

    // Invalid IBAN yields structured self-correctable validation error
    const badRes = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 21,
      method: 'tools/call',
      params: {
        name: 'einvoice_generate',
        arguments: {
          invoice_number: 'MCP-BAD-1',
          currency: 'EUR',
          buyer_name: 'Buyer GmbH',
          seller_name: 'Seller GmbH',
          seller_vat_id: 'DE123456789',
          seller_iban: 'DE00000000000000000000',
          lines: [
            {
              description: 'Item',
              qty_micro: '1000000',
              unit_price_minor: '1000',
              vat_rate_bps: 1900,
            },
          ],
        },
      },
    });
    const badResult = badRes.body.result as { isError?: boolean; content: Array<{ text: string }> };
    expect(badResult.isError).toBe(true);
    const badJson = JSON.parse(badResult.content[0].text) as { error: string; issues: Array<{ field: string }> };
    expect(badJson.error).toBe('XRECHNUNG_VALIDATION_FAILED');
    expect(badJson.issues.length).toBeGreaterThan(0);

    // Kleinunternehmer (§ 19 UStG) via MCP using Steuernummer (no seller_vat_id)
    const kuRes = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 22,
      method: 'tools/call',
      params: {
        name: 'einvoice_generate',
        arguments: {
          invoice_number: 'MCP-KU-2027-1',
          tax_regime: 'kleinunternehmer',
          currency: 'EUR',
          buyer_name: 'Musterwerk Handel AG',
          buyer_email: 'einkauf@musterwerk.example',
          buyer_reference: 'REF-KU-1',
          buyer_address: {
            street: 'Kundenweg 1',
            postal_code: '10115',
            city: 'Berlin',
            country_code: 'DE',
          },
          seller_name: 'Atelier Beispiel',
          seller_tax_number: '12/345/67890',
          seller_iban: 'DE89370400440532013000',
          seller_email: 'info@atelier.example',
          seller_contact_name: 'Alex',
          seller_contact_phone: '+49 30 123456',
          seller_address: {
            street: 'Atelierstr. 8',
            postal_code: '10115',
            city: 'Berlin',
            country_code: 'DE',
          },
          lines: [
            {
              description: 'Beratung Kleinunternehmer § 19 UStG',
              uom_code: 'HUR',
              qty_micro: '3000000',
              unit_price_minor: '10000',
            },
          ],
          format: 'xml',
        },
      },
    });
    const kuPayload = JSON.parse(
      (kuRes.body.result as { content: Array<{ text: string }> }).content[0].text
    ) as {
      ok: boolean;
      tax_regime: string;
      xml: string;
      totals: { vat_formatted: string; due_payable_formatted: string };
      inspection: { verdict: string };
    };
    expect(kuPayload.ok).toBe(true);
    expect(kuPayload.tax_regime).toBe('kleinunternehmer');
    expect(kuPayload.totals.vat_formatted).toBe('0.00');
    expect(kuPayload.totals.due_payable_formatted).toBe('300.00');
    expect(kuPayload.xml).toContain('<ram:CategoryCode>E</ram:CategoryCode>');
    expect(kuPayload.xml).toContain('schemeID="FC"');
    expect(kuPayload.inspection.verdict).toBe('PASS');

    // Reverse Charge (§ 13b UStG) via MCP with buyer_vat_id
    const rcRes = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 23,
      method: 'tools/call',
      params: {
        name: 'einvoice_generate',
        arguments: {
          invoice_number: 'MCP-RC-2027-1',
          tax_regime: 'reverse_charge',
          currency: 'EUR',
          buyer_name: 'Alpenwerk Handel GmbH',
          buyer_vat_id: 'ATU12345678',
          buyer_email: 'ap@alpenwerk.example',
          buyer_reference: 'REF-RC-1',
          buyer_address: {
            street: 'Ringstr. 14',
            postal_code: '1010',
            city: 'Wien',
            country_code: 'AT',
          },
          seller_name: 'Nordlicht Beratung GmbH',
          seller_vat_id: 'DE298765432',
          seller_iban: 'DE89370400440532013000',
          seller_email: 'billing@nordlicht.example',
          seller_contact_name: 'Buchhaltung',
          seller_contact_phone: '+49 30 987654',
          seller_address: {
            street: 'Musterstr. 12',
            postal_code: '20095',
            city: 'Hamburg',
            country_code: 'DE',
          },
          lines: [
            {
              description: 'EU B2B Consulting § 13b UStG',
              uom_code: 'DAY',
              qty_micro: '1000000',
              unit_price_minor: '90000',
            },
          ],
          format: 'xml',
        },
      },
    });
    const rcPayload = JSON.parse(
      (rcRes.body.result as { content: Array<{ text: string }> }).content[0].text
    ) as {
      ok: boolean;
      tax_regime: string;
      xml: string;
      inspection: { verdict: string };
    };
    expect(rcPayload.ok).toBe(true);
    expect(rcPayload.tax_regime).toBe('reverse_charge');
    expect(rcPayload.xml).toContain('<ram:CategoryCode>AE</ram:CategoryCode>');
    expect(rcPayload.xml).toContain('<ram:ExemptionReasonCode>VATEX-EU-AE</ram:ExemptionReasonCode>');
    expect(rcPayload.xml).toContain('<ram:ID schemeID="VA">ATU12345678</ram:ID>');
    expect(rcPayload.inspection.verdict).toBe('PASS');

    // Pass 34: Intra-Community Supply (§ 4 Nr. 1b UStG · Cat. K · VATEX-EU-IC) via MCP
    const icRes = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 24,
      method: 'tools/call',
      params: {
        name: 'einvoice_generate',
        arguments: {
          invoice_number: 'MCP-IC-2027-1',
          tax_regime: 'intra_community',
          currency: 'EUR',
          buyer_name: 'Polder Industrie B.V.',
          buyer_vat_id: 'NL123456789B01',
          buyer_email: 'ap@polder-industrie.example',
          buyer_reference: 'REF-IC-1',
          buyer_address: {
            street: 'Keizersgracht 100',
            postal_code: '1015AA',
            city: 'Amsterdam',
            country_code: 'NL',
          },
          seller_name: 'Nordlicht Werkzeugbau GmbH',
          seller_vat_id: 'DE298765432',
          seller_iban: 'DE89370400440532013000',
          seller_email: 'billing@nordlicht.example',
          seller_contact_name: 'Buchhaltung',
          seller_contact_phone: '+49 40 123456',
          seller_address: {
            street: 'Hafenstr. 12',
            postal_code: '20457',
            city: 'Hamburg',
            country_code: 'DE',
          },
          lines: [
            {
              description: 'CNC Fräskopf (EU-Warenlieferung)',
              uom_code: 'C62',
              qty_micro: '2000000',
              unit_price_minor: '45000',
            },
          ],
          format: 'xml',
        },
      },
    });
    const icPayload = JSON.parse(
      (icRes.body.result as { content: Array<{ text: string }> }).content[0].text
    ) as {
      ok: boolean;
      tax_regime: string;
      xml: string;
      inspection: { verdict: string };
    };
    expect(icPayload.ok).toBe(true);
    expect(icPayload.tax_regime).toBe('intra_community');
    expect(icPayload.xml).toContain('<ram:CategoryCode>K</ram:CategoryCode>');
    expect(icPayload.xml).toContain('<ram:ExemptionReasonCode>VATEX-EU-IC</ram:ExemptionReasonCode>');
    expect(icPayload.xml).toContain('<ram:ID schemeID="VA">NL123456789B01</ram:ID>');
    expect(icPayload.inspection.verdict).toBe('PASS');

    // Domestic DE -> DE intra_community must be rejected cleanly
    const icDomesticRes = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 25,
      method: 'tools/call',
      params: {
        name: 'einvoice_generate',
        arguments: {
          invoice_number: 'MCP-IC-DOMESTIC-1',
          tax_regime: 'intra_community',
          currency: 'EUR',
          buyer_name: 'Inland GmbH',
          buyer_vat_id: 'DE111222333',
          buyer_email: 'ap@inland.example',
          buyer_reference: 'REF-IC-DOM',
          buyer_address: {
            street: 'Kundenweg 1',
            postal_code: '10115',
            city: 'Berlin',
            country_code: 'DE',
          },
          seller_name: 'Nordlicht Werkzeugbau GmbH',
          seller_vat_id: 'DE298765432',
          seller_iban: 'DE89370400440532013000',
          seller_email: 'billing@nordlicht.example',
          seller_contact_name: 'Buchhaltung',
          seller_contact_phone: '+49 40 123456',
          seller_address: {
            street: 'Hafenstr. 12',
            postal_code: '20457',
            city: 'Hamburg',
            country_code: 'DE',
          },
          lines: [
            {
              description: 'Domestic item',
              uom_code: 'C62',
              qty_micro: '1000000',
              unit_price_minor: '10000',
            },
          ],
          format: 'xml',
        },
      },
    });
    const icDomResult = icDomesticRes.body.result as { isError?: boolean; content: Array<{ text: string }> };
    expect(icDomResult.isError).toBe(true);
    expect(icDomResult.content[0].text).toContain('INTRA_COMMUNITY_REQUIRES_CROSS_BORDER_EU');
  });

  it('enforces DNS-rebinding Origin/Host guards on /v1/mcp/public and exposes 16 tools + DATEV EXTF v700 on /v1/mcp', async () => {
    const router = makeTestRouter();

    const evilOrigin = await mcpRpc(
      router,
      '/v1/mcp/public',
      { jsonrpc: '2.0', id: 30, method: 'tools/list', params: {} },
      { origin: 'https://evil.attacker' }
    );
    expect(evilOrigin.status).toBe(403);
    expect(evilOrigin.body.error).toBe('FORBIDDEN_MCP_ORIGIN');

    const evilHost = await mcpRpc(
      router,
      '/v1/mcp/public',
      { jsonrpc: '2.0', id: 31, method: 'tools/list', params: {} },
      { host: 'evil.attacker' }
    );
    expect(evilHost.status).toBe(403);
    expect(evilHost.body.error).toBe('FORBIDDEN_MCP_HOST');

    // Authenticated /v1/mcp rejects unauthenticated calls
    const unauth = await mcpRpc(
      router,
      '/v1/mcp',
      { jsonrpc: '2.0', id: 32, method: 'tools/list', params: {} },
      { host: 'api.openpo.dev' }
    );
    expect(unauth.status).toBe(401);

    // Authenticated /v1/mcp exposes all 16 tools and DATEV EXTF v700 on voucher_export_approved
    const authList = await mcpRpc(
      router,
      '/v1/mcp',
      { jsonrpc: '2.0', id: 33, method: 'tools/list', params: {} },
      { host: 'api.openpo.dev', authorization: 'Bearer opo_test_valid' }
    );
    expect(authList.status).toBe(200);
    const authTools = (
      authList.body.result as {
        tools: Array<{ name: string; inputSchema: { properties?: Record<string, { enum?: string[] }> } }>;
      }
    ).tools;
    expect(authTools).toHaveLength(16);
    expect(authTools.map((t) => t.name)).toContain('einvoice_inspect');
    expect(authTools.map((t) => t.name)).toContain('einvoice_generate');
    expect(authTools.map((t) => t.name)).toContain('einvoice_render_report_pdf');
    expect(authTools.map((t) => t.name)).toContain('einvoice_verify_three_way');

    const exportTool = authTools.find((t) => t.name === 'voucher_export_approved');
    expect(exportTool?.inputSchema.properties?.format?.enum).toContain('datev_extf_v700');
  });

  it('Pass 32: runs stateless 6-gate 3-way PO/receipt/IBAN/BG-23 verification via MCP einvoice_verify_three_way and HTTP POST /api/v1/public/verify-three-way', async () => {
    const router = makeTestRouter();

    // 1. Sample prepaid-xrechnung -> APPROVE_FOR_PAYMENT with BT-115 payable 19.00
    const prepaidRes = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 40,
      method: 'tools/call',
      params: {
        name: 'einvoice_verify_three_way',
        arguments: { sample_id: 'prepaid-xrechnung' },
      },
    });
    const prepaid = JSON.parse(
      (prepaidRes.body.result as { content: Array<{ text: string }> }).content[0].text
    ) as { decision: string; payableFormatted: string; payableMinor: string };
    expect(prepaid.decision).toBe('APPROVE_FOR_PAYMENT');
    expect(prepaid.payableFormatted).toBe('19.00');
    expect(prepaid.payableMinor).toBe('1900');

    // 2. Sample fraud-iban-swap -> HALT_FRAUD_RISK with payableMinor 0
    const fraudRes = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 41,
      method: 'tools/call',
      params: {
        name: 'einvoice_verify_three_way',
        arguments: { sample_id: 'fraud-iban-swap' },
      },
    });
    const fraud = JSON.parse(
      (fraudRes.body.result as { content: Array<{ text: string }> }).content[0].text
    ) as { decision: string; payableMinor: string; findings: Array<{ code: string }> };
    expect(fraud.decision).toBe('HALT_FRAUD_RISK');
    expect(fraud.payableMinor).toBe('0');
    expect(fraud.findings.some((f) => f.code === 'CRITICAL_IBAN_MISMATCH')).toBe(true);

    // 3. Generate Kleinunternehmer + BR-DE-18 Skonto XML, then run 3-way match (matching PO+receipt vs qty-over-receipt)
    const genKu = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 42,
      method: 'tools/call',
      params: {
        name: 'einvoice_generate',
        arguments: {
          invoice_number: 'MCP-3WAY-KU-1',
          tax_regime: 'kleinunternehmer',
          currency: 'EUR',
          po_number: 'PO-2026-00320',
          buyer_name: 'Musterwerk Handel AG',
          buyer_email: 'ap@musterwerk.example',
          buyer_reference: 'REF-3WAY-1',
          buyer_address: {
            street: 'Kundenweg 1',
            postal_code: '10115',
            city: 'Berlin',
            country_code: 'DE',
          },
          seller_name: 'Atelier Beispiel',
          seller_tax_number: '12/345/67890',
          seller_iban: 'DE89370400440532013000',
          seller_email: 'info@atelier.example',
          seller_contact_name: 'Alex',
          seller_contact_phone: '+49 30 123456',
          seller_address: {
            street: 'Atelierstr. 8',
            postal_code: '10115',
            city: 'Berlin',
            country_code: 'DE',
          },
          skonto_days: 14,
          skonto_percent: 2,
          lines: [
            {
              po_line_number: 1,
              description: 'Werkstatt-Paket',
              uom_code: 'HUR',
              qty_micro: '5000000',
              unit_price_minor: '9500',
            },
          ],
          format: 'xml',
        },
      },
    });
    const kuXml = (
      JSON.parse(
        (genKu.body.result as { content: Array<{ text: string }> }).content[0].text
      ) as { xml: string }
    ).xml;

    // 3a. Matching PO + Goods Receipt + BT-32 Steuernummer vendor -> APPROVE_FOR_PAYMENT + Skonto 465.50
    const matchOkRes = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 43,
      method: 'tools/call',
      params: {
        name: 'einvoice_verify_three_way',
        arguments: {
          xml: kuXml,
          approved_vendor: {
            status: 'approved',
            vat_id: '12/345/67890',
            iban: 'DE89370400440532013000',
          },
          order: {
            po_number: 'PO-2026-00320',
            currency: 'EUR',
            lines: [
              {
                line_number: 1,
                qty_ordered_micro: '5000000',
                unit_price_minor: '9500',
                qty_received_micro: '5000000',
              },
            ],
          },
        },
      },
    });
    const matchOk = JSON.parse(
      (matchOkRes.body.result as { content: Array<{ text: string }> }).content[0].text
    ) as {
      decision: string;
      payableFormatted: string;
      invoice: { skontoTerms: Array<{ payableWithSkontoFormatted: string }> };
    };
    expect(matchOk.decision).toBe('APPROVE_FOR_PAYMENT');
    expect(matchOk.payableFormatted).toBe('475.00');
    expect(matchOk.invoice.skontoTerms[0]?.payableWithSkontoFormatted).toBe('465.50');

    // 3b. Qty-over-receipt (invoiced 5.0 vs received 2.0) -> HOLD_FOR_REVIEW + QTY_EXCEEDS_RECEIPT + payableMinor 0
    const overQtyRes = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 44,
      method: 'tools/call',
      params: {
        name: 'einvoice_verify_three_way',
        arguments: {
          xml: kuXml,
          approved_vendor: {
            status: 'approved',
            vat_id: '12/345/67890',
            iban: 'DE89370400440532013000',
          },
          order: {
            po_number: 'PO-2026-00320',
            currency: 'EUR',
            lines: [
              {
                line_number: 1,
                qty_ordered_micro: '5000000',
                unit_price_minor: '9500',
                qty_received_micro: '2000000',
              },
            ],
          },
        },
      },
    });
    const overQty = JSON.parse(
      (overQtyRes.body.result as { content: Array<{ text: string }> }).content[0].text
    ) as { decision: string; payableMinor: string; findings: Array<{ code: string }> };
    expect(overQty.decision).toBe('HOLD_FOR_REVIEW');
    expect(overQty.payableMinor).toBe('0');
    expect(overQty.findings.some((f) => f.code === 'QTY_EXCEEDS_RECEIPT')).toBe(true);

    // 4. Broken Reverse Charge (missing BT-48 buyer VAT ID) -> REJECT_COMPLIANCE
    const brokenRcXml = kuXml
      .replace(/<ram:CategoryCode>E<\/ram:CategoryCode>/g, '<ram:CategoryCode>AE</ram:CategoryCode>')
      .replace('schemeID="FC"', 'schemeID="VA"')
      .replace('12/345/67890', 'DE298765432');
    const brokenRcRes = await mcpRpc(router, '/v1/mcp/public', {
      jsonrpc: '2.0',
      id: 45,
      method: 'tools/call',
      params: {
        name: 'einvoice_verify_three_way',
        arguments: { xml: brokenRcXml },
      },
    });
    const brokenRc = JSON.parse(
      (brokenRcRes.body.result as { content: Array<{ text: string }> }).content[0].text
    ) as {
      decision: string;
      payableMinor: string;
      findings: Array<{ code: string; severity: string; message: string }>;
    };
    expect(brokenRc.decision).toBe('REJECT_COMPLIANCE');
    expect(brokenRc.payableMinor).toBe('0');
    expect(
      brokenRc.findings.some(
        (f) =>
          f.code === 'VAT_EXEMPTION_AND_REGIME' &&
          f.severity === 'fail' &&
          f.message.includes('BR-AE-02')
      )
    ).toBe(true);

    // 5. Stateless HTTP endpoint POST /api/v1/public/verify-three-way parity
    const pubRouter = createPublicCheckerRouter();
    const httpOk = await pubRouter.request('http://api.openbeleg.de/api/v1/public/verify-three-way', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        xml: kuXml,
        approvedVendor: {
          status: 'approved',
          vatId: '12/345/67890',
          iban: 'DE89370400440532013000',
        },
        order: {
          poNumber: 'PO-2026-00320',
          currency: 'EUR',
          lines: [
            {
              lineNumber: 1,
              qtyOrderedMicro: '5000000',
              unitPriceMinor: '9500',
              qtyReceivedMicro: '5000000',
            },
          ],
        },
      }),
    });
    expect(httpOk.status).toBe(200);
    expect(httpOk.headers.get('cache-control')).toBe('no-store');
    const httpOkJson = (await httpOk.json()) as { decision: string; payableFormatted: string };
    expect(httpOkJson.decision).toBe('APPROVE_FOR_PAYMENT');
    expect(httpOkJson.payableFormatted).toBe('475.00');

    const httpMissing = await pubRouter.request('http://api.openbeleg.de/api/v1/public/verify-three-way', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(httpMissing.status).toBe(400);
    expect(((await httpMissing.json()) as { error: string }).error).toBe('MISSING_XML_OR_FILE_BASE64');

    const httpBrokenRc = await pubRouter.request('http://api.openbeleg.de/api/v1/public/verify-three-way', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ xml: brokenRcXml }),
    });
    expect(httpBrokenRc.status).toBe(200);
    expect(((await httpBrokenRc.json()) as { decision: string }).decision).toBe('REJECT_COMPLIANCE');
  });
});
