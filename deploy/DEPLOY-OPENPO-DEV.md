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

### 2. Provision & Boot (3 Commands on Ubuntu 24.04 VPS)

```bash
git clone https://github.com/subtract0/openpo.git && cd openpo
cp .env.example .env
# Generate production keys (Node 22 / OpenSSL):
#   OPENPO_MASTER_KEY_HEX=$(openssl rand -hex 32)
#   OPENPO_LEASE_PRIVATE_KEY_PEM=$(node -e "console.log(require('node:crypto').generateKeyPairSync('ed25519',{privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}}).privateKey.trim().replace(/\n/g,'\\n'))")
# Set POSTGRES_PASSWORD, DATABASE_URL=postgres://openpo:<POSTGRES_PASSWORD>@postgres:5432/openpo,
# Cloudflare R2 EU WORM credentials (WORM_PROVIDER=r2), and live Stripe keys.
docker compose -f deploy/docker-compose.prod.yml up -d --build
```

Verify live endpoints:
- `https://openpo.dev` — Commercial landing page
- `https://openpo.dev/check` — Free EN 16931 XRechnung / ZUGFeRD & IBAN-Fraud Inspector
- `https://api.openpo.dev/ready` — Live PostgreSQL readiness check

### 3. Schedule Daily 60-Day Renewal-Trap Watchdog (Host Cron)

```bash
0 7 * * * docker compose -f /root/openpo/deploy/docker-compose.prod.yml exec -T api node dist/renewal-watchdog-job.js >> /var/log/openpo-watchdog.log 2>&1
```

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
