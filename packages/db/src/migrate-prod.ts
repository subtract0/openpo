import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

export async function runProdMigrations() {
  const url = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) throw new Error('Missing DIRECT_DATABASE_URL or DATABASE_URL');

  const sql = postgres(url, { max: 1, idle_timeout: 5 });
  const MIGRATION_LOCK_KEY = 79164201;
  let lockHeld = false;

  try {
    // Serialize concurrent multi-replica release commands via session advisory lock
    await sql`SELECT pg_advisory_lock(${MIGRATION_LOCK_KEY})`;
    lockHeld = true;

    // Idempotent migration tracking ledger
    await sql`
      CREATE TABLE IF NOT EXISTS _openpo_migrations (
        filename   TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const candidates = [
      path.resolve(process.cwd(), 'migrations'),
      path.resolve(process.cwd(), 'packages/db/migrations'),
      path.resolve(currentDir, '../migrations'),
      path.resolve(currentDir, '../../packages/db/migrations'),
    ];
    const migDir = candidates.find((d) => fs.existsSync(d));
    if (!migDir) {
      throw new Error(`Migrations directory not found in: ${candidates.join(', ')}`);
    }

    const files = fs
      .readdirSync(migDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    const appliedRows = await sql<Array<{ filename: string }>>`
      SELECT filename FROM _openpo_migrations
    `;
    const applied = new Set(appliedRows.map((r) => r.filename));

    for (const file of files) {
      if (applied.has(file)) {
        console.log(`[migrate] skip already applied: ${file}`);
        continue;
      }
      const content = fs.readFileSync(path.join(migDir, file), 'utf8');
      console.log(`[migrate] applying: ${file}`);
      await sql.begin(async (tx) => {
        await tx.unsafe(content);
        await tx`INSERT INTO _openpo_migrations (filename) VALUES (${file})`;
      });
    }

    console.log('[migrate] all production migrations verified.');
  } finally {
    if (lockHeld) {
      await sql`SELECT pg_advisory_unlock(${MIGRATION_LOCK_KEY})`.catch(() => {});
    }
    await sql.end({ timeout: 5 });
  }
}

const isEntrypoint =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  runProdMigrations().catch((err) => {
    console.error('[migrate] fatal error:', err);
    process.exit(1);
  });
}
