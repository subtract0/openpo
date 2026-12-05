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
    const sinkUrl = process.env.OPENPO_SIEM_WEBHOOK_URL;
    if (!sinkUrl.startsWith('https://')) {
      throw new Error('OPENPO_SIEM_WEBHOOK_URL_MUST_USE_HTTPS');
    }
    registry.auditSinks.push({
      async emit(event) {
        const res = await fetch(sinkUrl, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-openpo-org': claims.sub,
          },
          signal: AbortSignal.timeout(10_000),
          body: JSON.stringify(event),
        });
        if (!res.ok) {
          throw new Error(`SIEM_WEBHOOK_DELIVERY_FAILED:${res.status}`);
        }
      },
    });
  }
  // Note: ERP sync exporters are only registered once backed by receipt-verified production transports.
}
