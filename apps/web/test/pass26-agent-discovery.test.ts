import { describe, expect, it } from 'vitest';
import {
  buildAgentCard,
  buildLlmsTxt,
  buildOpenApiSpec,
  buildProtocolManifest,
  buildSkillMd,
} from '../app/_lib/agent-discovery';

describe('Pass 26: Host-Aware Agent-Native Discovery (/llms.txt, /SKILL.md, /openapi.json, agent-card)', () => {
  it('serves German OpenBeleg discovery with keyless MCP and zero OpenPO-only leakage', () => {
    const llms = buildLlmsTxt('openbeleg');
    expect(llms).toContain('# OpenBeleg');
    expect(llms).toContain('https://api.openbeleg.de/v1/mcp/public');
    expect(llms).toContain('einvoice_render_report_pdf');
    expect(llms).toContain('einvoice_verify_three_way');
    expect(llms).toContain('verifyOpenBelegReceipt');
    expect(llms).toContain('https://api.openbeleg.de/api/v1/public/verify-three-way');
    expect(llms).toContain('https://openbeleg.de/zugferd-pruefen');
    expect(llms).toContain('https://openbeleg.de/xrechnung-pruefen');
    expect(llms).toContain('https://openbeleg.de/kleinunternehmer-erechnung');
    expect(llms).toContain('https://openbeleg.de/reverse-charge-erechnung');
    expect(llms).toContain('https://openbeleg.de/innergemeinschaftliche-lieferung-erechnung');
    expect(llms).toContain('generateEinvoicePublic');
    expect(llms).toContain('https://openbeleg.de/en16931-fehlercodes');
    expect(llms).toContain('https://openbeleg.de/SKILL.md');
    expect(llms).toContain('https://openbeleg.de/openapi.json');
    expect(llms).toContain('§ 5a UWG');

    const skill = buildSkillMd('openbeleg');
    expect(skill).toContain('name: openbeleg-einvoice');
    expect(skill).toContain('https://api.openbeleg.de/v1/mcp/public');
    expect(skill).toContain('einvoice_verify_receipt');
    expect(skill).toContain('einvoice_render_report_pdf');
    expect(skill).toContain('einvoice_verify_three_way');
    expect(skill).toContain('verifyOpenBelegReceipt');
    expect(skill).toContain('generateEinvoicePublic');
    expect(skill).toContain('BR-CO-10/13/14/15/16');
    expect(skill).toContain('https://api.openbeleg.de/api/v1/public/verify-three-way');
    expect(skill).toContain('kleinunternehmer');
    expect(skill).toContain('intra_community');
    expect(skill).toContain('skontoTerms');
    expect(skill).toContain('sellerTaxNumber');
    expect(skill).toContain('render-report');

    const card = buildAgentCard('openbeleg') as {
      name: string;
      provider: { contact: string };
      interfaces: Array<{ protocol: string; url: string }>;
      skills: Array<{ id: string }>;
      discovery: { jwks_uri: string; skill_md_url: string };
    };
    expect(card.name).toBe('OpenBeleg');
    expect(card.provider.contact).toBe('info@openbeleg.de');
    expect(card.interfaces.some((i) => i.url === 'https://api.openbeleg.de/v1/mcp/public')).toBe(true);
    expect(card.skills.some((s) => s.id === 'einvoice_render_report_pdf')).toBe(true);
    expect(card.skills.some((s) => s.id === 'einvoice_verify_three_way')).toBe(true);
    expect(card.discovery.jwks_uri).toBe('https://openbeleg.de/.well-known/openbeleg-jwks.json');
    expect(card.discovery.skill_md_url).toBe('https://openbeleg.de/SKILL.md');
  });

  it('serves OpenPO discovery advertising both public keyless 6-tool MCP, authenticated 16-tool MCP, and DATEV EXTF v700', () => {
    const llms = buildLlmsTxt('openpo');
    expect(llms).toContain('https://api.openpo.dev/v1/mcp/public');
    expect(llms).toContain('https://api.openpo.dev/v1/mcp');
    expect(llms).toContain('6 tools');
    expect(llms).toContain('16 tools');
    expect(llms).toContain('DATEV EXTF v700');

    const skill = buildSkillMd('openpo');
    expect(skill).toContain('name: openpo-procurement');
    expect(skill).toContain('einvoice_render_report_pdf');
    expect(skill).toContain('einvoice_verify_three_way');
    expect(skill).toContain('datev_extf_v700');

    const manifest = buildProtocolManifest('openpo', 'openpo') as {
      protocol: string;
      mcp: {
        public_streamable_http: string;
        public_tools: string[];
        authenticated_streamable_http: string;
      };
      public_tools: { three_way_verifier_api: string };
      exports: { accounting: string[] };
      discovery: { openapi: string; agent_card: string };
    };
    expect(manifest.protocol).toBe('openpo-v2');
    expect(manifest.mcp.public_streamable_http).toBe('https://api.openpo.dev/v1/mcp/public');
    expect(manifest.mcp.public_tools).toHaveLength(6);
    expect(manifest.mcp.public_tools).toContain('einvoice_render_report_pdf');
    expect(manifest.mcp.public_tools).toContain('einvoice_verify_three_way');
    expect(manifest.public_tools.three_way_verifier_api).toBe(
      'https://api.openpo.dev/api/v1/public/verify-three-way'
    );
    expect(manifest.mcp.authenticated_streamable_http).toBe('https://api.openpo.dev/v1/mcp');
    expect(manifest.exports.accounting.join(' ')).toContain('DATEV EXTF v700');
    expect(manifest.discovery.openapi).toBe('https://openpo.dev/openapi.json');
    expect(manifest.discovery.agent_card).toBe('https://openpo.dev/.well-known/agent-card.json');
  });

  it('produces valid OpenAPI 3.1.0 documents for both hosts', () => {
    for (const brand of ['openbeleg', 'openpo'] as const) {
      const spec = buildOpenApiSpec(brand) as {
        openapi: string;
        paths: Record<string, unknown>;
        'x-mcp': { public_streamable_http: string };
      };
      expect(spec.openapi).toBe('3.1.0');
      expect(Object.keys(spec.paths)).toEqual(
        expect.arrayContaining([
          '/api/inspect-einvoice',
          '/api/verify-receipt',
          '/api/receipt-pdf',
          '/api/generate-xrechnung',
          '/api/verify-batch',
          '/api/v1/public/verify-three-way',
          '/.well-known/openbeleg-jwks.json',
          '/v1/mcp/public',
        ])
      );
      expect(spec['x-mcp'].public_streamable_http).toContain('/v1/mcp/public');
      expect(JSON.stringify(spec.paths['/v1/mcp/public'])).toContain('einvoice_verify_three_way');
      expect(JSON.stringify(spec.paths['/api/generate-xrechnung'])).toContain('kleinunternehmer');
      expect(JSON.stringify(spec.paths['/api/generate-xrechnung'])).toContain('reverse_charge');
      expect(JSON.stringify(spec.paths['/api/generate-xrechnung'])).toContain('intra_community');
    }
  });
});
