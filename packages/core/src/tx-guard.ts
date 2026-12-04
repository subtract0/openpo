import crypto from 'node:crypto';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';

const RETRYABLE_PG_CODES = new Set([
  '40P01', // deadlock_detected
  '40001', // serialization_failure
]);

export type CoreDbTx = Parameters<Parameters<PostgresJsDatabase<typeof schema>['transaction']>[0]>[0];

/**
 * Global Lock Hierarchy across all @openpo/core transactions (prevents 40P01 deadlocks):
 *   1. workspaces
 *   2. budget_periods
 *   3. agent_spend_policies
 *   4. purchase_orders
 *   5. requisitions
 *   6. inbound_invoices
 *   7. po_sequences
 */
export const GLOBAL_LOCK_HIERARCHY = [
  'workspaces',
  'budget_periods',
  'agent_spend_policies',
  'purchase_orders',
  'requisitions',
  'inbound_invoices',
  'po_sequences',
] as const;

export function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

/**
 * Executes a PostgreSQL transaction with bounded exponential jitter retry
 * strictly on transient deadlock (40P01) or serialization (40001) errors.
 */
export async function withDeadlockRetry<T>(
  db: PostgresJsDatabase<typeof schema>,
  fn: (tx: CoreDbTx) => Promise<T>,
  maxAttempts = 3
): Promise<T> {
  let attempt = 0;
  while (true) {
    attempt += 1;
    try {
      return await db.transaction((tx) => fn(tx));
    } catch (err: unknown) {
      const pgCode =
        (err as { code?: string; cause?: { code?: string } })?.code ??
        (err as { cause?: { code?: string } })?.cause?.code;
      if (!pgCode || !RETRYABLE_PG_CODES.has(pgCode) || attempt >= maxAttempts) {
        throw err;
      }
      const backoffMs = 20 * 2 ** (attempt - 1) + Math.floor(Math.random() * 25);
      await new Promise((r) => setTimeout(r, backoffMs));
    }
  }
}

export function isValidIanaTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Derives fiscal year in the workspace's configured IANA timezone (default Europe/Berlin),
 * preventing off-by-one PO numbers between 00:00 and 01:00 CET on January 1.
 */
export function getWorkspaceFiscalYear(timezone = 'Europe/Berlin', now = new Date()): number {
  const safeTz = isValidIanaTimezone(timezone) ? timezone : 'Europe/Berlin';
  const yearStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
  }).format(now);
  return Number(yearStr);
}
