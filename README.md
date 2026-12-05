# OpenPO

OpenPO compares supplier invoices with purchase orders, receipts and approved supplier bank details before finance prepares a payment file. The hosted [invoice checker](https://openpo.dev/check) includes fictional examples you can run without an account. The [workspace demo](https://openpo.dev/dashboard?autostart=demo) shows the procurement and review workflow.

[![CI](https://github.com/subtract0/openpo/actions/workflows/ci.yml/badge.svg)](https://github.com/subtract0/openpo/actions/workflows/ci.yml)

## Finance workflow

1. Set a budget, register a supplier and record the independently verified bank details.
2. Issue a purchase order and record the goods or services received.
3. Match a structured invoice to the order and receipt. Review any amount, quantity or bank-detail differences.
4. Export accounting records to a general-purpose CSV. A separate export prepares an EUR SEPA `pain.001.001.09` XML payment file for review. Payment authorisation takes place in the bank.

The inspector reads UBL/CII XML and supported PDFs with embedded invoice XML. It runs selected rules and shows which checks were performed. Full profile validation, bank acceptance and mapping a CSV to a DATEV EXTF posting batch require separate checks. The hosted archive uses local file storage without a retention lock. Keep originals in your primary archive. [Finance guide](https://openpo.dev/docs)

## Working with the repository

Use Git, Node.js 22 or later, and pnpm 9.15.0.

```bash
git clone https://github.com/subtract0/openpo.git
cd openpo
pnpm install --frozen-lockfile
pnpm --filter @openpo/mcp build
node packages/mcp-cli/dist/index.js --version
pnpm --filter @openpo/sdk build
node --input-type=module -e "import { SDK_PROTOCOL } from './packages/sdk/dist/index.js'; console.log(SDK_PROTOCOL)"
```

The version and SDK checks print `@openpo/mcp 2.0.0` and `openpo-v2`. For remote clients use Streamable HTTP at `https://api.openpo.dev/v1/mcp` and a scoped workspace agent key. For stdio clients, use `node` as the command and pass the absolute path to the built bridge. [Developer guide](https://openpo.dev/developers)

## Architecture

| Path | Responsibility |
| --- | --- |
| `packages/db` | Drizzle schema, PostgreSQL migrations, append-only budget journal and zero-sum posting checks |
| `packages/einvoice` | Structured invoice parsing, selected arithmetic and reference checks, and CII generation |
| `packages/core` | Budget reservations, matching, supplier bank details, accounting exports and payment file generation |
| `packages/mcp-cli` | Local stdio bridge for Streamable HTTP MCP clients |
| `packages/sdk` | Node SDK for spend lease verification and supplier portal interactions |
| `apps/api` | Procurement, supplier portal, finance and MCP interfaces |
| `apps/web` | Invoice checker, supplier portal, workspace dashboard and billing |
| `deploy` | Deployment configurations and backup scripts |

For development, copy `.env.example` to `.env`, configure the database, encryption and signing keys as documented there, then use the included Docker Compose configuration. Keep development data separate from real supplier records. `pnpm -r build`, `pnpm -r typecheck` and `pnpm vitest run` exercise the repository locally. The [CI workflow](.github/workflows/ci.yml) also runs database migrations, the PostgreSQL integration suite, HTTP workflows and image builds.

## Licenses

The [root license](LICENSE) is AGPL-3.0-only. The [MCP bridge](packages/mcp-cli/LICENSE) and [SDK](packages/sdk/LICENSE) are MIT-licensed. Optional files under `ee/` have [separate license terms](ee/LICENSE). See [contribution guidance](CONTRIBUTING.md) and the [CLA](CLA.md).
