import {
  pgTable,
  uuid,
  text,
  char,
  bigint,
  integer,
  boolean,
  date,
  timestamp,
  bigserial,
  jsonb,
  uniqueIndex,
  index,
  primaryKey,
  customType,
} from 'drizzle-orm/pg-core';

const minor = (name: string) => bigint(name, { mode: 'bigint' });
const micro = (name: string) => bigint(name, { mode: 'bigint' });

export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
  toDriver(value: Buffer): Buffer {
    return Buffer.isBuffer(value) ? value : Buffer.from(value);
  },
  fromDriver(value: unknown): Buffer {
    if (Buffer.isBuffer(value)) return value;
    if (value instanceof Uint8Array) return Buffer.from(value);
    if (typeof value === 'string' && value.startsWith('\\x')) {
      return Buffer.from(value.slice(2), 'hex');
    }
    return Buffer.from(String(value));
  },
});

// 1. Workspace, plan entitlements & match tolerances
export const workspaces = pgTable('workspaces', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  baseCurrency: char('base_currency', { length: 3 }).notNull().default('EUR'),
  timezone: text('timezone').notNull().default('Europe/Berlin'),
  planTier: text('plan_tier').notNull().default('free'), // free | growth | scale | enterprise
  stripeCustomerId: text('stripe_customer_id').unique(),
  stripeSubscriptionId: text('stripe_subscription_id').unique(),
  subscriptionStatus: text('subscription_status').notNull().default('active'),
  stripeLastEventAt: timestamp('stripe_last_event_at', { withTimezone: true }),
  autoApproveMaxMinor: minor('auto_approve_max_minor').notNull().default(25000n),
  priceTolBps: integer('price_tol_bps').notNull().default(100),
  qtyTolBps: integer('qty_tol_bps').notNull().default(0),
  absTolMinor: minor('abs_tol_minor').notNull().default(500n),
  isDemo: boolean('is_demo').notNull().default(false),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  deletionRequestedAt: timestamp('deletion_requested_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 2. Scoped agent & human API keys (SHA-256 hash stored; raw token shown once)
export const apiKeys = pgTable(
  'api_keys',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    keyPrefix: text('key_prefix').notNull(),
    keyHash: text('key_hash').notNull().unique(),
    agentId: text('agent_id').notNull(),
    requesterType: text('requester_type').notNull().default('agent'), // agent | human
    role: text('role').notNull().default('agent'), // agent | finance_admin | owner
    scopes: text('scopes').array().notNull().default(['mcp:read', 'mcp:write']),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uq_api_key_hash').on(t.keyHash)]
);

// 3. Multi-tenant Slack & Telegram notification channels (encrypted bot tokens)
export const workspaceNotificationChannels = pgTable(
  'workspace_notification_channels',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    channelType: text('channel_type').notNull(), // slack | telegram
    targetId: text('target_id').notNull(),
    encryptedBotToken: bytea('encrypted_bot_token').notNull(),
    active: boolean('active').notNull().default(true),
  },
  (t) => [uniqueIndex('uq_ws_channel_type').on(t.workspaceId, t.channelType)]
);

// 4. Authorized human approvers for Slack/Telegram 1-tap cards
export const workspaceApprovers = pgTable(
  'workspace_approvers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull(),
    channel: text('channel').notNull(), // slack | telegram
    externalUserId: text('external_user_id').notNull(),
    maxApproveMinor: minor('max_approve_minor'),
    active: boolean('active').notNull().default(true),
  },
  (t) => [uniqueIndex('uq_ws_approver').on(t.workspaceId, t.channel, t.externalUserId)]
);

// 5. Cost-center fiscal budgets
export const budgetPeriods = pgTable(
  'budget_periods',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    costCenterCode: text('cost_center_code').notNull(),
    name: text('name').notNull(),
    currency: char('currency', { length: 3 }).notNull().default('EUR'),
    periodStart: date('period_start').notNull(),
    periodEnd: date('period_end').notNull(),
    allocatedMinor: minor('allocated_minor').notNull(),
    ownerUserId: uuid('owner_user_id').notNull(),
  },
  (t) => [uniqueIndex('uq_budget_period').on(t.workspaceId, t.costCenterCode, t.periodStart)]
);

// 6. Double-entry budget encumbrance ledger
export const budgetJournalBatches = pgTable(
  'budget_journal_batches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    budgetPeriodId: uuid('budget_period_id')
      .notNull()
      .references(() => budgetPeriods.id),
    eventType: text('event_type').notNull(), // allocation | encumber_po | amend_po | liquidate_match | release_cancel
    referenceType: text('reference_type').notNull(), // budget | po | invoice_match
    referenceId: uuid('reference_id').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uq_budget_batches_ws_idempotency').on(t.workspaceId, t.idempotencyKey)]
);

export const budgetLedgerLines = pgTable(
  'budget_ledger_lines',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => budgetJournalBatches.id, { onDelete: 'restrict' }),
    budgetPeriodId: uuid('budget_period_id')
      .notNull()
      .references(() => budgetPeriods.id),
    bucket: text('bucket').notNull(), // funding_source | available | encumbered | actual
    deltaMinor: minor('delta_minor').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_budget_ledger_period').on(t.budgetPeriodId, t.bucket)]
);

// 7. Anti-smurfing agent velocity policies
export const agentSpendPolicies = pgTable(
  'agent_spend_policies',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    agentId: text('agent_id').notNull(),
    maxSinglePoMinor: minor('max_single_po_minor').notNull().default(25000n),
    maxRolling24hMinor: minor('max_rolling_24h_minor').notNull().default(75000n),
    maxSameVendor7dMinor: minor('max_same_vendor_7d_minor').notNull().default(50000n),
    allowedCostCenters: text('allowed_cost_centers').array().notNull(),
    active: boolean('active').notNull().default(true),
  },
  (t) => [uniqueIndex('uq_agent_spend_policy').on(t.workspaceId, t.agentId)]
);

// 8. Approved vendors (SHA-256 IBAN fingerprint + AES-256-GCM encrypted IBAN for SEPA)
export const vendors = pgTable(
  'vendors',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    legalName: text('legal_name').notNull(),
    vatId: text('vat_id'),
    ibanHash: text('iban_hash'),
    ibanEncrypted: bytea('iban_encrypted'),
    ibanVersion: integer('iban_version').notNull().default(1),
    bic: text('bic'),
    paymentTermsDays: integer('payment_terms_days').notNull().default(30),
    status: text('status').notNull().default('pending_onboarding'), // pending_onboarding | approved | blocked
    portalEmail: text('portal_email').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uq_vendor_vat').on(t.workspaceId, t.vatId)]
);

// 9. Gapless sequential PO numbering lock table
export const poSequences = pgTable(
  'po_sequences',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    fiscalYear: integer('fiscal_year').notNull(),
    lastNumber: integer('last_number').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.fiscalYear] })]
);

// 10. Requisitions
export const requisitions = pgTable(
  'requisitions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    budgetPeriodId: uuid('budget_period_id')
      .notNull()
      .references(() => budgetPeriods.id),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id),
    requesterType: text('requester_type').notNull(), // agent | human
    requesterId: text('requester_id').notNull(),
    justification: text('justification').notNull(),
    currency: char('currency', { length: 3 }).notNull().default('EUR'),
    totalNetMinor: minor('total_net_minor').notNull(),
    linesJson: jsonb('lines_json').notNull(),
    escalationReasons: text('escalation_reasons').array().notNull().default([]),
    status: text('status').notNull().default('pending_approval'), // pending_approval | approved | rejected | converted_to_po
    idempotencyKey: text('idempotency_key').notNull(),
    approvedByUserId: uuid('approved_by_user_id'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    lastNudgedAt: timestamp('last_nudged_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_req_agent_velocity').on(t.workspaceId, t.requesterId, t.createdAt),
    uniqueIndex('uq_requisitions_ws_idempotency').on(t.workspaceId, t.idempotencyKey),
  ]
);

// 11. Formal Purchase Orders (with exact tracked remaining encumbrance)
export const purchaseOrders = pgTable(
  'purchase_orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    requisitionId: uuid('requisition_id')
      .unique()
      .references(() => requisitions.id),
    budgetPeriodId: uuid('budget_period_id')
      .notNull()
      .references(() => budgetPeriods.id),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id),
    poNumber: text('po_number').notNull(),
    currency: char('currency', { length: 3 }).notNull().default('EUR'),
    totalNetMinor: minor('total_net_minor').notNull(),
    encumberedRemainingMinor: minor('encumbered_remaining_minor').notNull(),
    status: text('status').notNull().default('issued'), // issued | acknowledged | partially_received | received | closed | cancelled
    supplierPortalTokenHash: text('supplier_portal_token_hash').notNull(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_po_number').on(t.workspaceId, t.poNumber),
    uniqueIndex('uq_po_portal_token_hash').on(t.supplierPortalTokenHash),
  ]
);

export const purchaseOrderLines = pgTable(
  'purchase_order_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    poId: uuid('po_id')
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: 'cascade' }),
    lineNumber: integer('line_number').notNull(),
    sku: text('sku'),
    description: text('description').notNull(),
    uomCode: text('uom_code').notNull().default('C62'),
    qtyOrderedMicro: micro('qty_ordered_micro').notNull(),
    unitPriceMinor: minor('unit_price_minor').notNull(),
    lineNetMinor: minor('line_net_minor').notNull(),
    vatRateBps: integer('vat_rate_bps').notNull().default(1900),
  },
  (t) => [uniqueIndex('uq_po_line_num').on(t.poId, t.lineNumber)]
);

// 12. Single-use Ed25519 Spend Leases
export const spendLeases = pgTable('spend_leases', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  poId: uuid('po_id')
    .notNull()
    .unique()
    .references(() => purchaseOrders.id),
  vendorVatId: text('vendor_vat_id').notNull(),
  maxAmountMinor: minor('max_amount_minor').notNull(),
  currency: char('currency', { length: 3 }).notNull().default('EUR'),
  jwtJti: text('jwt_jti').notNull().unique(),
  status: text('status').notNull().default('active'), // active | redeemed | revoked | expired
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  redeemedAt: timestamp('redeemed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 13. Renewal-Trap Watchdog contracts
export const vendorContracts = pgTable('vendor_contracts', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  vendorId: uuid('vendor_id')
    .notNull()
    .references(() => vendors.id),
  annualValueMinor: minor('annual_value_minor').notNull(),
  renewalDate: date('renewal_date').notNull(),
  noticePeriodDays: integer('notice_period_days').notNull().default(30),
  autoRenews: boolean('auto_renews').notNull().default(true),
  lastAlertedAt: timestamp('last_alerted_at', { withTimezone: true }),
});

// 14. Goods & Service Receipts
export const receipts = pgTable('receipts', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  poId: uuid('po_id')
    .notNull()
    .references(() => purchaseOrders.id),
  recordedByType: text('recorded_by_type').notNull(), // agent | human | webhook
  recordedById: text('recorded_by_id').notNull(),
  deliveryNoteRef: text('delivery_note_ref'),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
});

export const receiptLines = pgTable('receipt_lines', {
  id: uuid('id').defaultRandom().primaryKey(),
  receiptId: uuid('receipt_id')
    .notNull()
    .references(() => receipts.id, { onDelete: 'cascade' }),
  poLineId: uuid('po_line_id')
    .notNull()
    .references(() => purchaseOrderLines.id),
  qtyAcceptedMicro: micro('qty_accepted_micro').notNull(),
  qtyRejectedMicro: micro('qty_rejected_micro').notNull().default(0n),
  notes: text('notes'),
});

// 15. Inbound EN 16931 Invoices & Credit Notes
export const inboundInvoices = pgTable(
  'inbound_invoices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    vendorId: uuid('vendor_id').references(() => vendors.id),
    matchedPoId: uuid('matched_po_id').references(() => purchaseOrders.id),
    sourceFormat: text('source_format').notNull(), // xrechnung_ubl | xrechnung_cii | zugferd_cii | facturx_cii
    profileUrn: text('profile_urn'),
    invoiceNumber: text('invoice_number').notNull(),
    invoiceTypeCode: text('invoice_type_code').notNull().default('380'),
    precedingInvoiceNumber: text('preceding_invoice_number'), // BT-25 for BT-3=381 credit notes
    issueDate: date('issue_date').notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    buyerReference: text('buyer_reference'),
    poReferenceRaw: text('po_reference_raw'),
    sellerVatId: text('seller_vat_id'),
    sellerIbanHash: text('seller_iban_hash'),
    docAllowancesMinor: minor('doc_allowances_minor').notNull().default(0n), // BG-20
    docChargesMinor: minor('doc_charges_minor').notNull().default(0n), // BG-21
    totalNetMinor: minor('total_net_minor').notNull(),
    totalVatMinor: minor('total_vat_minor').notNull(),
    totalGrossMinor: minor('total_gross_minor').notNull(),
    prepaidMinor: minor('prepaid_minor').notNull().default(0n), // BT-113
    roundingMinor: minor('rounding_minor').notNull().default(0n), // BT-114
    duePayableMinor: minor('due_payable_minor'), // BT-115; unknown for pre-migration records
    primaryTaxCategory: text('primary_tax_category'), // BG-23 single-category code (S/Z/E/AE/K/G/O) for DATEV EXTF BU mapping
    skontoMinor: minor('skonto_minor').notNull().default(0n), // Primary BR-DE-18 early-payment Skonto amount for DATEV EXTF col 13
    sepaHoldReason: text('sepa_hold_reason'),
    matchedVendorIbanHash: text('matched_vendor_iban_hash'),
    accountingExportedAt: timestamp('accounting_exported_at', { withTimezone: true }),
    accountingExportRunId: uuid('accounting_export_run_id'),
    sepaExportedAt: timestamp('sepa_exported_at', { withTimezone: true }),
    sepaPaymentRunId: uuid('sepa_payment_run_id'),
    rawXmlSha256: text('raw_xml_sha256').notNull(),
    wormArchiveUri: text('worm_archive_uri').notNull(),
    matchStatus: text('match_status').notNull().default('pending'), // pending | matched_auto | matched_override | exception_hold | exported
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_invoice_raw_sha256').on(t.workspaceId, t.rawXmlSha256),
    index('idx_invoice_status').on(t.workspaceId, t.matchStatus, t.createdAt),
  ]
);

export const inboundInvoiceLines = pgTable('inbound_invoice_lines', {
  id: uuid('id').defaultRandom().primaryKey(),
  invoiceId: uuid('invoice_id')
    .notNull()
    .references(() => inboundInvoices.id, { onDelete: 'cascade' }),
  invoiceLineId: text('invoice_line_id').notNull(),
  poLineRef: integer('po_line_ref'),
  matchedPoLineId: uuid('matched_po_line_id').references(() => purchaseOrderLines.id),
  sku: text('sku'),
  description: text('description').notNull(),
  uomCode: text('uom_code'),
  qtyInvoicedMicro: micro('qty_invoiced_micro').notNull(),
  unitPriceMinor: minor('unit_price_minor').notNull(),
  lineNetMinor: minor('line_net_minor').notNull(),
});

// 16. Immutable 3-Way Match Audit Record
export const threeWayMatches = pgTable('three_way_matches', {
  id: uuid('id').defaultRandom().primaryKey(),
  workspaceId: uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  invoiceId: uuid('invoice_id')
    .notNull()
    .references(() => inboundInvoices.id),
  poId: uuid('po_id').references(() => purchaseOrders.id),
  outcome: text('outcome').notNull(), // pass | pass_within_tolerance | fail
  priceVarianceMinor: minor('price_variance_minor').notNull().default(0n),
  qtyVarianceMicro: micro('qty_variance_micro').notNull().default(0n),
  exceptionsJson: jsonb('exceptions_json').notNull().default([]),
  budgetBatchId: uuid('budget_batch_id').references(() => budgetJournalBatches.id),
  evaluatedAt: timestamp('evaluated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 17. Stripe Webhook Replay Idempotency Ledger (Pass 9)
export const stripeWebhookEvents = pgTable('stripe_webhook_events', {
  eventId: text('event_id').primaryKey(),
  eventType: text('event_type').notNull(),
  eventCreatedAt: timestamp('event_created_at', { withTimezone: true }).notNull(),
  processedAt: timestamp('processed_at', { withTimezone: true }).notNull().defaultNow(),
});

// 18. Immutable Re-Downloadable Export Batches (Pass 16: decoupled Accounting CSV/JSON vs SEPA pain.001)
export const exportBatches = pgTable(
  'export_batches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    exportKind: text('export_kind').notNull(), // accounting_csv | accounting_json | datev_extf_v700 | sepa_pain001
    itemCount: integer('item_count').notNull(),
    totalAmountMinor: minor('total_amount_minor').notNull().default(0n),
    currency: char('currency', { length: 3 }).notNull().default('EUR'),
    payloadSha256: text('payload_sha256').notNull(),
    filename: text('filename').notNull(),
    payloadText: text('payload_text').notNull(),
    createdById: uuid('created_by_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_export_batches_ws_created').on(t.workspaceId, t.exportKind, t.createdAt)]
);

export const exportBatchItems = pgTable(
  'export_batch_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    batchId: uuid('batch_id')
      .notNull()
      .references(() => exportBatches.id, { onDelete: 'cascade' }),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => inboundInvoices.id, { onDelete: 'cascade' }),
    exportKind: text('export_kind').notNull(), // accounting_csv | accounting_json | datev_extf_v700 | sepa_pain001
    amountMinor: minor('amount_minor').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uq_export_batch_item_channel').on(t.workspaceId, t.invoiceId, t.exportKind)]
);

// 19. Append-Only Security & Governance Audit Journal (Pass 16)
export const auditEvents = pgTable(
  'audit_events',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    actorType: text('actor_type').notNull(), // human | agent | system | webhook
    actorId: text('actor_id').notNull(),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull(),
    reason: text('reason'),
    metadataJson: jsonb('metadata_json').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_audit_events_ws_created').on(t.workspaceId, t.createdAt)]
);

// 20. Server-Side B2B (§ 14 BGB), Terms & DPA Checkout Consent Ledger (Pass 37)
export const billingConsents = pgTable(
  'billing_consents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    actorUserId: uuid('actor_user_id'), // API key ID of the consenting human admin/owner
    termsVersion: text('terms_version').notNull(),
    dpaVersion: text('dpa_version').notNull(),
    b2bConfirmed: boolean('b2b_confirmed').notNull(),
    ipHash: text('ip_hash').notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_billing_consents_ws_accepted').on(t.workspaceId, t.acceptedAt)]
);

// 21. Structured Enterprise Commercial Licence Inquiries (Pass 37 Wave B2)
export const enterpriseInquiries = pgTable(
  'enterprise_inquiries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    inquiryRef: text('inquiry_ref').notNull().unique(),
    companyName: text('company_name').notNull(),
    vatId: text('vat_id'),
    contactEmail: text('contact_email').notNull(),
    useCase: text('use_case').notNull(),
    locale: text('locale').notNull().default('de'),
    ipHash: text('ip_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_enterprise_inquiries_created').on(t.createdAt)]
);
