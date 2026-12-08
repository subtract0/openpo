import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DPA_VERSION,
  FAIR_USE,
  LEGAL_EFFECTIVE,
  MCP_TOOL_COUNTS,
  PLAN_ENTITLEMENTS,
  PLAN_MATRIX_ALL_TIERS,
  PLAN_MATRIX_DIFF_ROWS,
  PLAN_MATRIX_TIERS,
  STRIPE_PRODUCT_CATALOG,
  TERMS_VERSION,
} from '../src/index';
import { OPENPO_BENCHMARK_ARTIFACT } from '@openpo/einvoice';

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectSourceFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe('Pass 37: Single-source Plan Matrix, Legal Constants, Benchmark & Truthfulness Invariants', () => {
  it('matches PLAN_ENTITLEMENTS 1:1 across all 4 tiers', () => {
    expect(PLAN_MATRIX_TIERS.map((t) => t.id)).toEqual(['free', 'growth', 'scale', 'enterprise']);
    for (const tier of PLAN_MATRIX_TIERS) {
      const ent = PLAN_ENTITLEMENTS[tier.id];
      expect(ent).toBeDefined();
      expect(tier.maxPosPerMonth).toBe(ent.maxPosPerMonth);
      expect(tier.maxBudgets).toBe(ent.maxBudgets);
      expect(tier.whiteLabelPortal).toBe(ent.whiteLabelPortal);
      expect(tier.annualEur).toBe(tier.monthlyEur * 10);
      expect(tier.annualUsd).toBe(tier.monthlyUsd * 10);
    }
    expect(PLAN_MATRIX_DIFF_ROWS.length).toBeGreaterThanOrEqual(5);
    expect(PLAN_MATRIX_ALL_TIERS.length).toBeGreaterThanOrEqual(8);
  });

  it('pins exact legal versions, MCP tool counts, and fair-use bounds', () => {
    expect(TERMS_VERSION).toBe('agb-1.0-2026-12');
    expect(DPA_VERSION).toBe('avv-1.0-2026-12');
    expect(LEGAL_EFFECTIVE).toBe(false);
    expect(MCP_TOOL_COUNTS).toEqual({ public: 6, workspace: 16 });
    expect(FAIR_USE.reqPerSecAvg5m).toBe(50);
    expect(FAIR_USE.reqPerMonth).toBe(5_000_000);
  });

  it('keeps Stripe product catalog truthful and clears stale SLA metadata', () => {
    const forbidden = [
      /4-business-hour/i,
      /ERP sync/i,
      /custom supplier portal domain/i,
      /SEPA pain\.001/i,
      /multi-stage approvals/i,
      /\+\s*SLA/i,
    ];
    for (const prod of Object.values(STRIPE_PRODUCT_CATALOG)) {
      expect(prod.description.length).toBeLessThanOrEqual(360);
      expect(prod.metadata.sla_response_hours).toBe('');
      expect(prod.metadata.support).toBe('self_service_no_sla');
      expect(prod.metadata.terms_version).toBe(TERMS_VERSION);
      expect(prod.metadata.dpa_version).toBe(DPA_VERSION);
      for (const rx of forbidden) {
        expect(prod.name).not.toMatch(rx);
        expect(prod.description).not.toMatch(rx);
      }
    }
  });

  it('ships a passing 18-case reproducible EN 16931 benchmark with 0% FP and 100% trap recall', () => {
    expect(OPENPO_BENCHMARK_ARTIFACT.summary.totalCases).toBe(18);
    expect(OPENPO_BENCHMARK_ARTIFACT.summary.cleanCases).toBe(8);
    expect(OPENPO_BENCHMARK_ARTIFACT.summary.cleanPassed).toBe(8);
    expect(OPENPO_BENCHMARK_ARTIFACT.summary.falsePositiveRatePct).toBe(0);
    expect(OPENPO_BENCHMARK_ARTIFACT.summary.trapCases).toBe(10);
    expect(OPENPO_BENCHMARK_ARTIFACT.summary.trapsDetected).toBe(10);
    expect(OPENPO_BENCHMARK_ARTIFACT.summary.trapRecallPct).toBe(100);
    expect(OPENPO_BENCHMARK_ARTIFACT.corpusSha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('has zero banned contradictory or overstated claims anywhere in apps/web/app', () => {
    const webAppDir = path.resolve(__dirname, '../../../apps/web/app');
    const files = collectSourceFiles(webAppDir);
    const bannedPatterns = [
      /für 99 %/i,
      /for 99%/i,
      /hohe api-?\/?prüfkontingente|hohe api-kontingente/i,
      /dedizierte ed25519|dedizierte keys/i,
      /eidas-add-on/i,
      /unbegrenzte browser-prüfung/i,
      /fälschungssicher/i,
      /general accounting csv/i,
      /allgemeine csv/i,
      /14-tool/i,
      /4-business-hour/i,
      /nur die großen zahlen/i,
      /Growth-\/Scale|Growth\/Scale/i,
      /Portal & Belegen|portal & documents/i,
      /siehe Block unten/i,
      /OPENPO_CHECKOUT_ENABLED/i,
    ];
    const violations: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      for (const rx of bannedPatterns) {
        if (rx.test(text)) {
          violations.push(`${path.relative(webAppDir, file)} matched ${rx}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
