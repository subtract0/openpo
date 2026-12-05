#!/usr/bin/env bash
# OpenPO v2 — Daily Compressed PostgreSQL 16 Backup (14-day retention)
set -euo pipefail
umask 077

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${OPENPO_BACKUP_DIR:-/var/backups/openpo}"
RETENTION_DAYS="${OPENPO_BACKUP_RETENTION_DAYS:-14}"
STAMP=$(date -u +%Y%m%d-%H%M%SZ)

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

OUT_FILE="${BACKUP_DIR}/openpo-pg-${STAMP}.sql.gz"
PART=$(mktemp "${BACKUP_DIR}/.pgdump.XXXXXX")
trap 'rm -f -- "$PART"' EXIT

# Load POSTGRES_USER / POSTGRES_DB safely from .env if present
PG_USER="openpo"
PG_DB="openpo"
if [ -f "${REPO_DIR}/.env" ]; then
  PG_USER=$(grep -E '^POSTGRES_USER=' "${REPO_DIR}/.env" | tail -n1 | cut -d= -f2- | tr -d '"' || echo "openpo")
  PG_DB=$(grep -E '^POSTGRES_DB=' "${REPO_DIR}/.env" | tail -n1 | cut -d= -f2- | tr -d '"' || echo "openpo")
fi

COMPOSE_FILE="${OPENPO_COMPOSE_FILE:-${REPO_DIR}/deploy/docker-compose.prod.yml}"
COMPOSE_PROJECT="${OPENPO_COMPOSE_PROJECT:-openpo}"

docker compose --env-file "${REPO_DIR}/.env" -p "${COMPOSE_PROJECT}" -f "${COMPOSE_FILE}" exec -T postgres \
  pg_dump -U "${PG_USER:-openpo}" -d "${PG_DB:-openpo}" --no-owner --no-privileges \
  | gzip -9 > "${PART}"

gzip -t "${PART}"
mv "${PART}" "${OUT_FILE}"
find "$BACKUP_DIR" -name 'openpo-pg-*.sql.gz' -type f -mtime "+${RETENTION_DAYS}" -delete
echo "[backup] Wrote ${OUT_FILE} ($(du -h "${OUT_FILE}" | cut -f1))"
