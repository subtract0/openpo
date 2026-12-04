# Deploying OpenPO v2 Live to `openpo.dev` (EU / Germany)

## Option A — Recommended: Single €4.50/mo Hetzner EU VPS (Falkenstein / Nuremberg)

Lowest cost, EU-resident PostgreSQL + GoBD data sovereignty, automatic Let's Encrypt TLS via Caddy.

### 1. Porkbun DNS Records (point to your VPS IPv4 `<VPS_IP>`)

| Type | Host | Value |
|---|---|---|
| `A` | `@` (`openpo.dev`) | `<VPS_IP>` |
| `A` | `www` | `<VPS_IP>` |
| `A` | `app` | `<VPS_IP>` |
| `A` | `po` | `<VPS_IP>` |
| `A` | `api` | `<VPS_IP>` |
| `A` | `mcp` | `<VPS_IP>` |

### 2. Provision & Boot (1 Command on Ubuntu 24.04 VPS)

```bash
git clone https://github.com/subtract0/openpo.git && cd openpo
bash deploy/setup-eu-vps.sh
```

`setup-eu-vps.sh` safely generates `0600` `.env` secrets (PostgreSQL password, `OPENPO_MASTER_KEY_HEX`, Ed25519 `OPENPO_LEASE_PRIVATE_KEY_PEM`), boots Postgres 16 + migrations + API + Web + auto-HTTPS Caddy, and installs daily cron jobs for compressed PostgreSQL backups (`deploy/backup-pg.sh`) and the 60-day Renewal-Trap Watchdog.

Afterwards, add your Cloudflare R2 EU WORM credentials, Stripe Live keys, and `OPENPO_IMPRESSUM_ADDRESS` in `.env` and run `docker compose -f deploy/docker-compose.prod.yml up -d`.

Verify live endpoints:
- `https://openpo.dev` — Commercial landing page & self-serve signup
- `https://openpo.dev/check` — Free EN 16931 XRechnung / ZUGFeRD & IBAN-Fraud Inspector
- `https://openpo.dev/impressum` & `https://openpo.dev/privacy` — German legal & DSGVO/GoBD pages
- `https://api.openpo.dev/ready` — Live PostgreSQL readiness check

---

## Option B — Zero-VPS PaaS: Fly.io Frankfurt (`fra`)

```bash
fly auth login
fly apps create openpo-api --org personal
fly apps create openpo-web --org personal
# Set DATABASE_URL (EU Neon / Fly Postgres), OPENPO_MASTER_KEY_HEX, OPENPO_LEASE_PRIVATE_KEY_PEM, R2 WORM & Stripe secrets:
fly secrets set -a openpo-api DATABASE_URL=... OPENPO_MASTER_KEY_HEX=... OPENPO_LEASE_PRIVATE_KEY_PEM=...
fly deploy -c deploy/fly.api.toml .
fly deploy -c deploy/fly.web.toml .
fly certs add -a openpo-web openpo.dev www.openpo.dev app.openpo.dev po.openpo.dev
fly certs add -a openpo-api api.openpo.dev mcp.openpo.dev
```

---

## Publish MIT Packages to npm

```bash
npm login
pnpm --filter @openpo/sdk build && pnpm --filter @openpo/sdk publish --access public --no-git-checks
pnpm --filter @openpo/mcp build && pnpm --filter @openpo/mcp publish --access public --no-git-checks
```
