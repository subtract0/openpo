export type EeFeature = 'sso' | 'erp_sync' | 'audit_sink' | 'multi_entity';

export interface ApprovedVoucherPayload {
  invoiceId: string;
  workspaceId: string;
  poNumber: string;
  vendorName: string;
  vendorVatId: string | null;
  invoiceNumber: string;
  issueDate: string;
  currency: string;
  totalNetMinor: string;
  totalVatMinor: string;
  totalGrossMinor: string;
  wormArchiveUri: string;
}

export interface ErpExporterHook {
  readonly target: 'netsuite' | 'sap_b1' | 'datev_uo';
  pushVouchers(
    workspaceId: string,
    vouchers: ApprovedVoucherPayload[]
  ): Promise<{ synced: number; batchRef: string }>;
}

export interface AuditSinkHook {
  emit(event: {
    workspaceId: string;
    actorType: 'agent' | 'human' | 'system';
    actorId: string;
    action: string;
    resourceId: string;
    metadata: Record<string, unknown>;
    timestampIso: string;
  }): Promise<void>;
}

export interface WormStorageAdapter {
  putImmutable(params: {
    key: string;
    bytes: Uint8Array;
    contentType: string;
    sha256Hex: string;
    retentionYears: number;
  }): Promise<string>;
}

export class EnterpriseHookRegistry {
  public licensedFeatures = new Set<EeFeature>();
  public licenseOrg: string | null = null;
  public erpExporters = new Map<string, ErpExporterHook>();
  public auditSinks: AuditSinkHook[] = [];

  hasFeature(feature: EeFeature): boolean {
    return this.licensedFeatures.has(feature);
  }

  async emitAudit(event: Parameters<AuditSinkHook['emit']>[0]): Promise<void> {
    if (this.auditSinks.length === 0) return;
    await Promise.allSettled(this.auditSinks.map((sink) => sink.emit(event)));
  }
}

export const eeRegistry = new EnterpriseHookRegistry();
