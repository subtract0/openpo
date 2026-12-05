import crypto from 'node:crypto';
import { and, eq, inArray, isNull, or, gt } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';
import type { McpPrincipal } from '../mcp/server';
import type { HumanAdminPrincipal } from '../routes/finance-admin';

export function generateAgentApiKey(prefix: 'opo_live_' | 'opo_test_' = 'opo_live_'): {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
} {
  const secret = crypto.randomBytes(24).toString('base64url');
  const rawKey = `${prefix}${secret}`;
  const keyPrefix = rawKey.slice(0, 14);
  const keyHash = crypto.createHash('sha256').update(rawKey, 'utf8').digest('hex');
  return { rawKey, keyPrefix, keyHash };
}

export function generateAdminApiKey(): {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
} {
  const secret = crypto.randomBytes(24).toString('base64url');
  const rawKey = `opo_admin_${secret}`;
  const keyPrefix = rawKey.slice(0, 14);
  const keyHash = crypto.createHash('sha256').update(rawKey, 'utf8').digest('hex');
  return { rawKey, keyPrefix, keyHash };
}

function activeWorkspace() {
  return or(eq(schema.workspaces.isDemo, false), gt(schema.workspaces.expiresAt, new Date()));
}

export function createDbBearerAuthenticator(db: PostgresJsDatabase<typeof schema>) {
  return async (token: string): Promise<McpPrincipal | null> => {
    if (!token.startsWith('opo_live_') && !token.startsWith('opo_test_')) return null;
    const keyHash = crypto.createHash('sha256').update(token, 'utf8').digest('hex');
    const [row] = await db
      .select({ key: schema.apiKeys, isDemo: schema.workspaces.isDemo })
      .from(schema.apiKeys)
      .innerJoin(schema.workspaces, eq(schema.apiKeys.workspaceId, schema.workspaces.id))
      .where(and(eq(schema.apiKeys.keyHash, keyHash), isNull(schema.apiKeys.revokedAt), activeWorkspace()))
      .limit(1);
    if (!row) return null;
    const record = row.key;

    // Non-blocking telemetry update
    db.update(schema.apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(schema.apiKeys.id, record.id))
      .catch(() => {});

    return {
      workspaceId: record.workspaceId,
      agentId: record.agentId,
      isDemo: row.isDemo,
      requesterType: record.requesterType as 'agent' | 'human',
      scopes: record.scopes,
    };
  };
}

export function createHumanAdminAuthenticator(db: PostgresJsDatabase<typeof schema>) {
  return async (authHeader: string): Promise<HumanAdminPrincipal | null> => {
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token.startsWith('opo_admin_')) return null;
    const keyHash = crypto.createHash('sha256').update(token, 'utf8').digest('hex');
    const [row] = await db
      .select({ key: schema.apiKeys, isDemo: schema.workspaces.isDemo })
      .from(schema.apiKeys)
      .innerJoin(schema.workspaces, eq(schema.apiKeys.workspaceId, schema.workspaces.id))
      .where(
        and(
          eq(schema.apiKeys.keyHash, keyHash),
          isNull(schema.apiKeys.revokedAt),
          activeWorkspace(),
          inArray(schema.apiKeys.role, ['owner', 'finance_admin'])
        )
      )
      .limit(1);
    if (!row) return null;
    const record = row.key;

    db.update(schema.apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(schema.apiKeys.id, record.id))
      .catch(() => {});

    return {
      workspaceId: record.workspaceId,
      userId: record.id,
      role: record.role as 'owner' | 'finance_admin',
    };
  };
}
