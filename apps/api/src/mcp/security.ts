import type { MiddlewareHandler } from 'hono';

export const GRANULAR_MCP_SCOPES = [
  'budget:read',
  'vendor:read',
  'vendor:invite',
  'req:write',
  'po:issue',
  'receipt:write',
  'lease:mint',
  'invoice:match',
  'voucher:export',
  'mcp:admin',
] as const;

export type McpScope = (typeof GRANULAR_MCP_SCOPES)[number];

export interface ScopedMcpPrincipal {
  workspaceId: string;
  agentId: string;
  requesterType: 'agent' | 'human';
  isDemo?: boolean;
  scopes?: string[];
}

const LEGACY_READ_SCOPES = new Set<McpScope>(['budget:read', 'vendor:read']);
const LEGACY_WRITE_SCOPES = new Set<McpScope>([
  'budget:read',
  'vendor:read',
  'vendor:invite',
  'req:write',
  'po:issue',
  'receipt:write',
  'lease:mint',
  'invoice:match',
  'voucher:export',
]);

/**
 * Enforces least-privilege per-tool MCP scopes while preserving backwards compatibility
 * for coarse `mcp:read`, `mcp:write`, and `mcp:admin` API keys.
 */
export function hasRequiredScope(principal: ScopedMcpPrincipal, required: McpScope): boolean {
  const scopes = principal.scopes ?? ['mcp:read', 'mcp:write'];
  if (scopes.includes('mcp:admin') || scopes.includes(required)) return true;
  if (scopes.includes('mcp:write') && LEGACY_WRITE_SCOPES.has(required)) return true;
  if (scopes.includes('mcp:read') && LEGACY_READ_SCOPES.has(required)) return true;
  return false;
}

export function scopeDeniedResult(required: McpScope) {
  return {
    isError: true as const,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify({ error: 'FORBIDDEN_SCOPE_REQUIRED', required_scope: required }),
      },
    ],
  };
}

/**
 * MCP Streamable HTTP DNS-rebinding defense:
 * - CLI / backend agents omit `Origin` -> allowed.
 * - Browser contexts ALWAYS send `Origin` -> must strictly match allowedOrigins.
 * - Optional Host allowlist blocks Host-header rebinding on localhost/self-hosted deploys.
 */
export function createMcpOriginHostGuard(params: {
  allowedOrigins: string[];
  allowedHosts?: string[];
}): MiddlewareHandler {
  const originSet = new Set(
    params.allowedOrigins.map((o) => o.trim().toLowerCase()).filter(Boolean)
  );
  const hostSet = new Set(
    (params.allowedHosts ?? []).map((h) => h.trim().toLowerCase()).filter(Boolean)
  );

  return async (c, next) => {
    const origin = c.req.header('origin')?.trim().toLowerCase();
    if (origin && !originSet.has(origin)) {
      return c.json({ error: 'FORBIDDEN_MCP_ORIGIN', origin }, 403);
    }

    if (hostSet.size > 0) {
      const host = (c.req.header('host') ?? '').trim().toLowerCase();
      if (!host || !hostSet.has(host)) {
        return c.json({ error: 'FORBIDDEN_MCP_HOST', host }, 403);
      }
    }

    return next();
  };
}
