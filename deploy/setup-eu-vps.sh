#!/usr/bin/env bash
# OpenPO v2 — Idempotent One-Command EU VPS Setup (Ubuntu 24.04 / Debian 12, Hetzner Falkenstein/Nuremberg)
# Safe to re-run: never overwrites an existing .env file.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_DIR"

echo "=== OpenPO v2 EU Production Bootstrap (openpo.dev) ==="

if ! command -v docker >/dev/null 2>&1; then
  echo "[error] Docker is not installed. Install with: curl -fsSL https://get.docker.com | sh"
  exit 1
fi
if ! docker compose version >/dev/null 2>&1; then
  echo "[error] Docker Compose v2 plugin missing."
  exit 1
fi

if [ ! -f "$REPO_DIR/.env" ]; then
  echo "[setup] Generating fresh production secrets into .env (0600)..."
  PG_PW=$(openssl rand -hex 24)
  MASTER_KEY=$(openssl rand -hex 32)
  LEASE_PEM=$(docker run --rm node:22-alpine node -e \
    "console.log(require('node:crypto').generateKeyPairSync('ed25519',{privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}}).privateKey.trim().replace(/\n/g,'\\\\n'))")

  cat > "$REPO_DIR/.env" <<EOF
# OpenPO v2 Production Environment (generated $(date -u +%Y-%m-%dT%H:%M:%SZ))
POSTGRES_USER=openpo
POSTGRES_PASSWORD=${PG_PW}
POSTGRES_DB=openpo
DATABASE_URL=postgres://openpo:${PG_PW}@postgres:5432/openpo
DIRECT_DATABASE_URL=postgres://openpo:${PG_PW}@postgres:5432/openpo

OPENPO_MASTER_KEY_HEX=${MASTER_KEY}
OPENPO_LEASE_PRIVATE_KEY_PEM="${LEASE_PEM}"

# Public self-serve free workspace signup (set false for private single-tenant)
OPENPO_ALLOW_PUBLIC_SIGNUP=true
OPENPO_PUBLIC_API_URL=https://api.openpo.dev
CADDY_TLS_EMAIL=contact@openpo.dev

# GoBD 8-Year WORM Storage (switch WORM_PROVIDER=r2 once Cloudflare R2 EU bucket is wired)
WORM_PROVIDER=local_fs
WORM_LOCAL_DIR=/var/lib/openpo-worm
# WORM_S3_ENDPOINT=https://<ACCOUNT_ID>.eu.r2.cloudflarestorage.com
# WORM_S3_REGION=auto
# WORM_S3_BUCKET=openpo-worm-eu
# WORM_S3_ACCESS_KEY=
# WORM_S3_SECRET_KEY=

# Stripe Live Billing (auto-provision all 12 prices + portal + webhook via: npx tsx scripts/provision-prod.ts)
# STRIPE_SECRET_KEY=sk_live_...
# STRIPE_WEBHOOK_SECRET=whsec_...
# STRIPE_PORTAL_CONFIG_ID=bpc_...
# STRIPE_PRICE_GROWTH=price_...
# STRIPE_PRICE_GROWTH_ANNUAL=price_...
# STRIPE_PRICE_GROWTH_EUR=price_...
# STRIPE_PRICE_GROWTH_ANNUAL_EUR=price_...
# STRIPE_PRICE_SCALE=price_...
# STRIPE_PRICE_SCALE_ANNUAL=price_...
# STRIPE_PRICE_SCALE_EUR=price_...
# STRIPE_PRICE_SCALE_ANNUAL_EUR=price_...
# STRIPE_PRICE_ENTERPRISE=price_...
# STRIPE_PRICE_ENTERPRISE_ANNUAL=price_...
# STRIPE_PRICE_ENTERPRISE_EUR=price_...
# STRIPE_PRICE_ENTERPRISE_ANNUAL_EUR=price_...

# German Impressum (§ 5 DDG)
OPENPO_IMPRESSUM_OPERATOR="Dr. Alexander Monas (OpenPO)"
OPENPO_IMPRESSUM_ADDRESS=""
OPENPO_IMPRESSUM_VAT_ID=""
EOF
  chmod 600 "$REPO_DIR/.env"
  echo "[setup] Created $REPO_DIR/.env (mode 0600)."
else
  echo "[setup] Existing .env found — preserving untouched."
fi

echo "[deploy] Building and starting PostgreSQL 16, migrate, API, Web & Caddy..."
docker compose --env-file "$REPO_DIR/.env" -p openpo -f deploy/docker-compose.prod.yml up -d --build

# Install idempotent cron jobs for daily Postgres backup (03:15 UTC) & Renewal Watchdog (07:00 UTC)
BACKUP_CRON="15 3 * * * ${REPO_DIR}/deploy/backup-pg.sh >> /var/log/openpo-backup.log 2>&1 # openpo-backup"
WATCHDOG_CRON="0 7 * * * docker compose --env-file ${REPO_DIR}/.env -p openpo -f ${REPO_DIR}/deploy/docker-compose.prod.yml exec -T api node dist/renewal-watchdog-job.js >> /var/log/openpo-watchdog.log 2>&1 # openpo-watchdog"

if command -v crontab >/dev/null 2>&1; then
  CURRENT_CRON=$(crontab -l 2>/dev/null || true)
  UPDATED_CRON="$CURRENT_CRON"
  if ! echo "$UPDATED_CRON" | grep -q "# openpo-backup"; then
    UPDATED_CRON=$(printf "%s\n%s\n" "$UPDATED_CRON" "$BACKUP_CRON")
  fi
  if ! echo "$UPDATED_CRON" | grep -q "# openpo-watchdog"; then
    UPDATED_CRON=$(printf "%s\n%s\n" "$UPDATED_CRON" "$WATCHDOG_CRON")
  fi
  printf "%s\n" "$UPDATED_CRON" | sed '/^$/d' | crontab -
  echo "[cron] Installed daily Postgres backup & 60-day Renewal Watchdog cron entries."
fi

docker compose --env-file "$REPO_DIR/.env" -p openpo -f deploy/docker-compose.prod.yml ps
echo ""
echo "=== Next Checks ==="
echo "1. Point Porkbun DNS A records (@, www, app, po, api, mcp) to this server's public IPv4."
echo "2. Fill Cloudflare R2 EU WORM credentials, Stripe Live keys & OPENPO_IMPRESSUM_ADDRESS in .env, then re-run:"
echo "   docker compose -f deploy/docker-compose.prod.yml up -d"
echo "3. Verify live endpoints: https://openpo.dev , https://openpo.dev/check , https://api.openpo.dev/ready"
