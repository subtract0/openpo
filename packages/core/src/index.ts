export const OPENPO_VERSION = '2.0.0' as const;

// 1. Enterprise DI hooks & WORM storage abstraction
export {
  eeRegistry,
  EnterpriseHookRegistry,
  type EeFeature,
  type ApprovedVoucherPayload,
  type ErpExporterHook,
  type AuditSinkHook,
  type WormStorageAdapter,
} from './hooks';

export {
  createWormStorageAdapter,
  type WormProviderMode,
  type WormAdapterConfig,
} from './worm-adapter';

// 2. Double-entry budget ledger & anti-smurfing intake
export {
  computeLineNetMinor,
  fundBudgetPeriod,
  getBudgetBalances,
  submitRequisitionWithAntiSmurfing,
  type RequisitionLineInput,
  type CreateRequisitionInput,
  type BudgetBalances,
} from './ledger-service';

// 3. Hardened v2 lifecycle (replaces legacy un-scoped issuePurchaseOrder)
export {
  issuePurchaseOrderV2,
  approveAndIssueRequisitionV2,
  overrideHeldInvoiceMatch,
  exportSepaBatchVerified,
  type CanonicalInvoiceV2,
} from './wired-lifecycle';

// 4. Deterministic 6-gate EN 16931 3-way match engine
export {
  ingestAndRunThreeWayMatch,
  validateEn16931Arithmetic,
  derivePrimaryTaxCategory,
  derivePrimarySkontoMinor,
  type MatchException,
  type ThreeWayMatchResult,
} from './three-way-matcher';

// 5. PO cancellation & EN 16931 credit-note reversals (BT-3 = 381)
export { cancelPurchaseOrder, applyCreditNoteReversal } from './reversals';

// 6. Hardened utilities, validated receipts, locked DATEV export & renewal watchdog
export {
  formatMinorBigInt,
  computeLiquidationLegs,
  assertTenantOwnership,
  logValidatedReceipt,
  exportApprovedVouchersAtomic,
  verifyAuthorizedApprover,
  scanUpcomingRenewalTraps,
  markRenewalContractsAlerted,
  recordAuditEvent,
  purgeExpiredDemoWorkspaces,
  deleteWorkspaceSelfServe,
  purgeExpiredEnterpriseInquiries,
} from './hardened-services';

// 7. Single-use Ed25519 Spend Leases
export {
  generateEd25519KeypairPem,
  mintSpendLeaseForPo,
  verifySpendLeaseSignature,
  redeemSpendLease,
  type SpendLeaseClaims,
} from './spend-lease';

// 8. Envelope-encrypted IBAN vault & DFÜ v3.9 SEPA pain.001.001.09 builder
export {
  normalizeIban,
  isValidIban,
  encryptSensitiveField,
  decryptSensitiveField,
  buildSepaPain001v09Xml,
  type SepaTransferItem,
} from './iban-vault';

// 9. Monetization plan tiers & transactional quota gates
export {
  PLAN_ENTITLEMENTS,
  assertPoQuotaAvailable,
  assertBudgetQuotaAvailable,
  type PlanTier,
  type PlanLimits,
} from './billing-entitlements';

// 10. Deadlock-retry transaction guard, lock hierarchy & IANA timezone fiscal year
export {
  GLOBAL_LOCK_HIERARCHY,
  sha256Hex,
  withDeadlockRetry,
  getWorkspaceFiscalYear,
  isValidIanaTimezone,
  type CoreDbTx,
} from './tx-guard';

// 11. Opt-in DATEV EXTF v700 Buchungsstapel builder (SKR03 / SKR04, Windows-1252)
export {
  buildDatevExtfV700Buchungsstapel,
  encodeWindows1252,
  type DatevChartOfAccounts,
  type DatevExtfOptions,
  type DatevExtfVoucherRow,
} from './datev-extf';

// 12. Single-source plan matrix, legal versions & MCP tool counts (Pass 37)
export {
  TERMS_VERSION,
  DPA_VERSION,
  LEGAL_EFFECTIVE,
  FAIR_USE,
  MCP_TOOL_COUNTS,
  PLAN_MATRIX_DIFF_ROWS,
  PLAN_MATRIX_ALL_TIERS,
  PLAN_MATRIX_TIERS,
  STRIPE_PRODUCT_CATALOG,
  type BillingPlanTierId,
  type BilingualText,
  type PlanMatrixTierSpec,
  type PlanMatrixDiffRow,
  type PlanMatrixIncludedItem,
} from '@openpo/einvoice';
