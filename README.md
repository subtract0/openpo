# OpenPO — Open-Source Agent-First Procurement, PO & EN 16931 3-Way Match Engine

[![CI & AGPL Clean Deletion Gate](https://github.com/subtract0/openpo/actions/workflows/ci.yml/badge.svg)](https://github.com/subtract0/openpo/actions/workflows/ci.yml)
[![Website: openpo.dev](https://img.shields.io/badge/Website-openpo.dev-10b981.svg)](https://openpo.dev)
[![License: AGPL v3](https://img.shields.io/badge/Core-AGPLv3-blue.svg)](LICENSE)
[![License: MIT CLI & SDK](https://img.shields.io/badge/MCP%20CLI%20%26%20SDK-MIT-green.svg)](packages/mcp-cli/LICENSE)

**Give autonomous agents and teams a governed front door to spend money—without paying $75,000/yr to Zip or Coupa, or paying per-seat taxes and FX markups.**

OpenPO v2 is an AGPLv3 procurement ledger with a **10-tool MIT MCP client** (`npx @openpo/mcp`). It enforces double-entry PostgreSQL budget encumbrances, rolling anti-smurfing velocity caps, single-use Ed25519 Spend Leases, deterministic EN 16931 (XRechnung / ZUGFeRD 2.4 / Factur-X) 3-way matching, 8-year GoBD WORM archiving, and native DATEV CSV & ISO 20022 SEPA `pain.001.001.09` exports.

## Why OpenPO Exists

| Platform | Entry Price | Seat Tax / FX Markup | Open Source | Native Agent Spend Guard |
|---|---|---|---|---|
| **Zip / Coupa** | $50,000–$75,000/yr | Quote-gated, 3–6 mo rollout | No | No |
| **Pleo Beyond** | £199/mo + £18/user | 1.49%–2.49% FX fee on spend | No | No |
| **Precoro** | $499–$999/mo (annual) | Intake gated to $999/mo | No | No |
| **OpenPO Cloud** | **€0 / €139 / €369/mo** (Enterprise SLA €2,490/mo) | **Unlimited seats · 0% FX · 100% self-serve** | **AGPLv3 + MIT CLI** | **Built-in MCP + Ed25519** |

## Core Guarantees

* **Zero Floating-Point Math & GoBD Immutability:** All money in PostgreSQL `BIGINT` minor units, all quantities in `BIGINT` micro-units (`1e6`), enforced by a `DEFERRABLE` zero-sum double-entry ledger trigger (`SUM(delta_minor) = 0`), append-only `BEFORE UPDATE OR DELETE` immutability triggers, tenant-scoped idempotency keys, workspace-local IANA timezone fiscal-year sequencing, and a global deadlock-free lock hierarchy with bounded `40P01` retries.
* **Anti-Smurfing, Granular MCP Scopes & Ed25519 Spend Leases:** Blocks rogue or prompt-injected agents from splitting purchases past single-PO, rolling 24h, and 7-day same-vendor velocity caps (row-locked per agent policy). Enforces 10 granular least-privilege MCP scopes (`budget:read`, `vendor:read`, `vendor:invite`, `req:write`, `po:issue`, `receipt:write`, `lease:mint`, `invoice:match`, `voucher:export`, `mcp:admin`), Streamable HTTP `Origin`/`Host` DNS-rebinding guards, and instant key revocation.
* **Deterministic EN 16931 3-Way Match (Zero LLM Math):** Extracts UBL 2.1, CII, and ZUGFeRD/Factur-X PDF/A-3 XML (with entity-expansion DoS protection, 5 MB streaming `FlateDecode` zip-bomb abort, 500-line item cap, cycle-safe `/Kids` name-tree traversal, and BT-149 `BaseQuantity` scaling), enforces EN 16931 BR-CO-10/BR-CO-13/BR-CO-15 line, net, and gross arithmetic invariants, verifies vendor VAT & SHA-256 IBAN against fraud swaps, binds public supplier uploads to their SHA-256 hashed PO token (with redacted access logs and `410` auto-lock on terminal POs), enforces cumulative receipt & credit-note ceilings, and writes immutably to 8-year WORM storage (Cloudflare R2 EU Bucket Lock, S3/MinIO Compliance Object Lock, or read-only `local_fs` for CI/dev).
* **Two-Sided Branded Supplier Portal + 1-Click PO-Flip (`po.yourdomain.com/o/<token>`):** Human suppliers upload XRechnung/ZUGFeRD XML/PDF for sub-2-second 3-way match clearance—or use built-in **1-Click PO-Flip** to generate a compliant EN 16931 XRechnung 3.0 XML directly in the browser from the PO lines with zero third-party invoicing software—while supplier billing agents read `?format=json`.
* **Multi-Tenant Control Plane & Billing:** Self-serve Next.js 15 Finance Dashboard (`/dashboard` — budgets, vendor Mod-97 IBAN onboarding, agent keys & revocation, SEPA XML & DATEV exports, audited overrides), Self-Serve Stripe Billing (`/billing`, EU VAT Reverse Charge + `past_due` grace + replay/out-of-order webhook deduplication), encrypted per-workspace Slack/Telegram notifications, `/ready` DB readiness probe, and a daily 60-day Renewal-Trap Watchdog binary.

## Architecture

| Path | License | Responsibility |
|---|---|---|
| `packages/db` | AGPLv3 | Unified 21-table Drizzle schema, baseline + GoBD immutability + operational SQL migrations, advisory-locked `migrate-prod.ts` |
| `packages/einvoice` | AGPLv3 | Hardened EN 16931 UBL 2.1 / CII / ZUGFeRD 2.4 PDF/A-3 parser (XXE-hardened, BT-149 `BaseQuantity`, BigInt decimals) + browser/Node PO-Flip XRechnung 3.0 XML generator (`@openpo/einvoice/generator`) |
| `packages/core` | AGPLv3 | Double-entry ledger, anti-smurfing, 6-gate 3-way matcher, reversals, Ed25519 leases, AES-256-GCM IBAN vault, SEPA `pain.001.001.09`, dual-mode WORM adapter, plan entitlements |
| `packages/mcp-cli` | **MIT** | Ordered stdio-to-Streamable-HTTP MCP bridge (`npx @openpo/mcp`), zero AGPL dependencies |
| `packages/sdk` | **MIT** | Offline Ed25519 Spend Lease verifier & typed Supplier Portal client (`fetchSupplierPo`, `acknowledgeSupplierPo`, `submitSupplierInvoice`), zero AGPL dependencies |
| `apps/api` | AGPLv3 | Hono Streamable HTTP MCP server (10 tools + 2 resources), Finance Admin API, Stripe Billing & Webhooks, Slack/Telegram approval webhooks, Supplier Portal API, Renewal Watchdog job |
| `apps/web` | AGPLv3 | Next.js 15 standalone `openpo.dev` landing page, Free EN 16931 / IBAN-Fraud Inspector (`/check`), Supplier Portal (`/o/[token]`), Finance Dashboard (`/dashboard`), Billing (`/billing`), custom-domain middleware, `/llms.txt` & `/.well-known/openpo.json` |
| `deploy/` | AGPLv3 | EU production deploy kit (`docker-compose.prod.yml` + Caddy auto-HTTPS, Fly.io `fra` configs, Porkbun DNS & npm publish guide in [deploy/DEPLOY-OPENPO-DEV.md](deploy/DEPLOY-OPENPO-DEV.md)) |
| `ee/` | Commercial | Optional dynamic enterprise hooks (SIEM audit sink, ERP sync). Excluded from `pnpm-workspace.yaml`; `rm -rf ee/` keeps build, typecheck & tests 100% green |

## 60-Second Self-Host Quickstart

```bash
git clone https://github.com/subtract0/openpo.git && cd openpo
cp .env.example .env
# Generate OPENPO_MASTER_KEY_HEX (openssl rand -hex 32) and OPENPO_LEASE_PRIVATE_KEY_PEM (openssl genpkey -algorithm ED25519) in .env
pnpm install
pnpm verify:agpl          # Proves build + typecheck + Vitest pass even after rm -rf ee/
docker compose up -d --build
DATABASE_URL=postgres://openpo:openpo_dev_pw@localhost:5432/openpo pnpm seed
```

CI continuously verifies three gates on every push: (1) full monorepo + `rm -rf ee/` AGPLv3 clean deletion, (2) live PostgreSQL 16 migrations, trigger/accounting integration tests, 6-step HTTP/MCP/ZUGFeRD/SEPA E2E, and compiled watchdog execution, and (3) production Docker image builds for both `@openpo/api` and `@openpo/web`.

Connect Claude Code, Codex, OpenClaw, or Hermes via the MIT CLI bridge:

```json
{
  "mcpServers": {
    "openpo": {
      "command": "npx",
      "args": ["-y", "@openpo/mcp"],
      "env": {
        "OPENPO_API_KEY": "opo_live_from_seed_output",
        "OPENPO_MCP_URL": "http://localhost:8787/v1/mcp"
      }
    }
  }
}
```

## Licensing

* Root, `apps/*`, `packages/core`, `packages/db`, `packages/einvoice`: **GNU AGPLv3** ([LICENSE](LICENSE))
* `packages/mcp-cli`, `packages/sdk`: **MIT** ([packages/mcp-cli/LICENSE](packages/mcp-cli/LICENSE), [packages/sdk/LICENSE](packages/sdk/LICENSE))
* `ee/`: **Commercial Enterprise License** ([ee/LICENSE](ee/LICENSE)). Deleting `rm -rf ee/` compiles and passes 100% of CI checks.
* External contributions follow [CONTRIBUTING.md](CONTRIBUTING.md) and [CLA.md](CLA.md).
