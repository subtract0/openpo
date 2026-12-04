# Security Policy

## Reporting a Vulnerability

Please do **not** open public GitHub issues for security vulnerabilities (such as cross-tenant isolation flaws, cryptographic bypasses, XML/PDF parser DoS vectors, or ledger/SEPA manipulation bugs).

Instead, report vulnerabilities privately via GitHub Security Advisories on `https://github.com/subtract0/openpo/security/advisories/new`. Include reproduction steps, affected files, and impact.

## Core Security Invariants

* **Zero Floating-Point Accounting:** All monetary figures use PostgreSQL `BIGINT` minor units and quantities use `BIGINT` micro-units (`1e6`), guarded by a `DEFERRABLE` zero-sum double-entry constraint trigger.
* **Tenant Isolation:** Every database query in core services and API routers scopes reads and writes to the authenticated `workspace_id`.
* **Cryptographic Controls:**
  * API keys (`opo_live_*`, `opo_admin_*`) are stored strictly as SHA-256 hashes.
  * Vendor IBANs and multi-tenant Slack/Telegram bot tokens use AES-256-GCM bound to `workspace_id` AAD, with pre-export SHA-256 fingerprint re-verification before SEPA XML generation.
  * Spend Leases and Enterprise Edition licenses use offline Ed25519 (EdDSA) verification.
  * Slack, Telegram, and Stripe webhooks verify signatures with `crypto.timingSafeEqual` and replay-window checks.
* **Untrusted Document Hardening:** The EN 16931 XML/PDF parser disables XML entity expansion (`processEntities: false` + `DOCTYPE`/`ENTITY` rejection), enforces BR-CO-13/BR-CO-15 arithmetic consistency, strips control prose, and deduplicates SHA-256 hashes prior to WORM storage writes.
