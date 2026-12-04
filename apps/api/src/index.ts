import { serve } from '@hono/node-server';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';
import { createWormStorageAdapter, type WormProviderMode } from '@openpo/core';
import { bootEnterpriseModules } from './boot/ee-loader';
import { createOpenPoApp } from './app';

/** Handles escaped \n sequences produced by Docker Compose env_file */
function normalizePem(raw: string | undefined, envName: string): string {
  if (!raw || raw.trim().length === 0) {
    throw new Error(`Missing required PEM env var: ${envName}`);
  }
  return raw.replace(/\\n/g, '\n').trim();
}

function resolveWormProvider(): WormProviderMode {
  const explicit = process.env.WORM_PROVIDER?.trim();
  if (
    explicit === 'r2_bucket_lock' ||
    explicit === 's3_object_lock' ||
    explicit === 'local_fs' ||
    explicit === 'none'
  ) {
    return explicit;
  }
  return process.env.WORM_OBJECT_LOCK_ENABLED === 'true' ? 's3_object_lock' : 'none';
}

async function main() {
  const eeStatus = await bootEnterpriseModules();
  const leasePrivateKeyPem = normalizePem(
    process.env.OPENPO_LEASE_PRIVATE_KEY_PEM,
    'OPENPO_LEASE_PRIVATE_KEY_PEM'
  );
  const masterKeyHex = process.env.OPENPO_MASTER_KEY_HEX ?? '';
  if (masterKeyHex.length !== 64) {
    throw new Error('OPENPO_MASTER_KEY_HEX must be 64 hex chars (32 bytes)');
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('Missing required DATABASE_URL');

  const sqlClient = postgres(databaseUrl, { max: 20 });
  const db = drizzle(sqlClient, { schema });

  const wormStorage = createWormStorageAdapter({
    provider: resolveWormProvider(),
    bucket: process.env.WORM_S3_BUCKET ?? 'openpo-worm-eu',
    region: process.env.WORM_S3_REGION ?? 'eu-central-1',
    endpoint: process.env.WORM_S3_ENDPOINT,
    accessKeyId: process.env.WORM_S3_ACCESS_KEY,
    secretAccessKey: process.env.WORM_S3_SECRET_KEY,
    forcePathStyle: true,
    keyPrefix: process.env.WORM_KEY_PREFIX ?? 'invoices/',
    localDir: process.env.WORM_LOCAL_DIR,
  });

  const app = createOpenPoApp({
    db,
    wormStorage,
    leasePrivateKeyPem,
    masterKeyHex,
    eeStatus,
    allowedOrigins: process.env.OPENPO_ALLOWED_ORIGINS ?? 'http://localhost:3000',
    allowedHosts: process.env.OPENPO_ALLOWED_HOSTS,
    publicPortalBaseUrl: process.env.OPENPO_PORTAL_BASE_URL ?? 'http://localhost:3000',
    appBaseUrl:
      process.env.OPENPO_APP_BASE_URL ??
      process.env.OPENPO_PORTAL_BASE_URL ??
      'http://localhost:3000',
  });

  const port = Number(process.env.PORT ?? 8787);
  const server = serve({ fetch: app.fetch, port }, () => {
    console.log(`[openpo-api] listening on :${port} (${eeStatus.mode})`);
  });

  const shutdown = async () => {
    server.close();
    await sqlClient.end({ timeout: 5 });
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error('[openpo-api] fatal boot error:', err);
  process.exit(1);
});
