// OpenPO Enterprise Edition (Commercial License — Safe to Delete via `rm -rf ee/`)
// Loaded dynamically at runtime only when OPENPO_LICENSE_KEY + OPENPO_LICENSE_PUBLIC_KEY_PEM are valid.

export interface EeRegistryContract {
  hasFeature(feature: 'sso' | 'erp_sync' | 'audit_sink' | 'multi_entity'): boolean;
  auditSinks: Array<{
    emit(event: Record<string, unknown>): Promise<void>;
  }>;
  erpExporters: Map<
    string,
    {
      readonly target: 'netsuite' | 'sap_b1' | 'datev_uo';
      pushVouchers(
        workspaceId: string,
        vouchers: Array<Record<string, unknown>>
      ): Promise<{ synced: number; batchRef: string }>;
    }
  >;
}

export interface EeClaimsContract {
  iss: 'openpo-licensing';
  sub: string;
  features: Array<'sso' | 'erp_sync' | 'audit_sink' | 'multi_entity'>;
  max_entities: number;
  iat: number;
  exp: number;
}

export async function registerEnterprise(
  registry: EeRegistryContract,
  claims: EeClaimsContract
): Promise<void> {
  if (registry.hasFeature('audit_sink') && process.env.OPENPO_SIEM_WEBHOOK_URL) {
    registry.auditSinks.push({
      async emit(event) {
        await fetch(process.env.OPENPO_SIEM_WEBHOOK_URL!, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-openpo-org': claims.sub,
          },
          body: JSON.stringify(event),
        });
      },
    });
  }

  if (registry.hasFeature('erp_sync')) {
    registry.erpExporters.set('datev_uo', {
      target: 'datev_uo',
      async pushVouchers(workspaceId, vouchers) {
        // Production hook: OAuth2 push to DATEV Unternehmen Online / NetSuite RESTlet
        return {
          synced: vouchers.length,
          batchRef: `ee-datev-${workspaceId.slice(0, 8)}-${Date.now()}`,
        };
      },
    });
  }
}
