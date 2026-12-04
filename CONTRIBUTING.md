# Contributing to OpenPO

## Local Setup

Requirements: Node.js `>=22`, `pnpm@9.15.0`.

```bash
pnpm install
pnpm -r build
pnpm -r typecheck
pnpm test
pnpm verify:agpl
```

## Non-Negotiable Architecture Rules

1. **Canonical Workspace Imports Only:** Never use relative cross-package imports (`../../db/...`). Always import via `@openpo/db`, `@openpo/einvoice`, or `@openpo/core`.
2. **AGPLv3 Clean-Deletion Boundary:** Neither `apps/*` nor `packages/*` may statically import from `ee/`. Run `pnpm verify:agpl` before opening a pull request to prove `rm -rf ee/` builds, typechecks, and passes all Vitest suites cleanly.
3. **Zero-Float Financial Math:** Represent money strictly as `bigint` minor units and quantities as `bigint` micro-units (`1e6`).
4. **Unified Schema & Idempotent SQL:** Add schema changes to both `packages/db/src/schema.ts` and an ordered SQL migration in `packages/db/migrations/` so zero-devdep `migrate-prod.ts` deploys stay reproducible.
5. **Global Lock Hierarchy:** Acquire `FOR UPDATE` row locks strictly in ascending order (`workspaces` → `budget_periods` → `agent_spend_policies` → `purchase_orders` → `requisitions` → `inbound_invoices` → `po_sequences`) and wrap mutating transactions in `withDeadlockRetry()`.

## Contributor License Agreement (CLA)

Before submitting a pull request, review [CLA.md](CLA.md) and sign your commits with a DCO `Signed-off-by:` trailer (`git commit -s`).
