'use client';

import { demoKey, workspaceKey, storeVerifiedWorkspace } from './workspace-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DPA_VERSION, TERMS_VERSION } from '@openpo/einvoice';
import { SiteNav } from '../_components/SiteNav';
import { SiteFooter } from '../_components/SiteFooter';

function formatEscalationReason(raw: string, currency: string): string {
  const formatAmount = (minorStr: string) => {
    const n = Number(minorStr);
    if (!Number.isFinite(n)) return `${minorStr} ${currency}`;
    return `${(n / 100).toFixed(2)} ${currency}`;
  };
  const singlePo = /^EXCEEDS_SINGLE_PO_CAP:(\d+)$/.exec(raw);
  if (singlePo) return `Exceeds single-PO auto-approval cap (${formatAmount(singlePo[1])})`;
  const rolling24 = /^EXCEEDS_24H_VELOCITY_CAP:(\d+)$/.exec(raw);
  if (rolling24) return `Exceeds 24h anti-smurfing velocity cap (${formatAmount(rolling24[1])})`;
  const rolling7d = /^EXCEEDS_7D_VENDOR_CAP:(\d+)$/.exec(raw);
  if (rolling7d) return `Exceeds 7-day same-vendor cap (${formatAmount(rolling7d[1])})`;
  if (raw === 'COST_CENTER_NOT_ALLOWLISTED') return 'Cost center requires human sign-off';
  if (raw === 'NO_AGENT_POLICY') return 'No auto-approval policy configured for this agent';
  return raw.replace(/_/g, ' ').toLowerCase();
}

interface OverviewData {
  workspace: { name: string; planTier: string; baseCurrency: string; isDemo: boolean; sepaExportEnabled: boolean };
  exportBatches: Array<{ id: string; filename: string; itemCount: number; createdAt: string }>;
  budgets: Array<{
    id: string;
    costCenterCode: string;
    name: string;
    currency: string;
    periodStart?: string;
    periodEnd?: string;
    allocatedMinor: string;
    availableMinor: string;
    encumberedMinor: string;
    actualMinor: string;
  }>;
  pendingRequisitions: Array<{
    id: string;
    requesterId: string;
    requesterType: string;
    totalNetMinor: string;
    currency: string;
    justification: string;
    escalationReasons: string[];
  }>;
  openPurchaseOrders: Array<{
    id: string;
    poNumber: string;
    status: string;
    totalNetMinor: string;
    currency: string;
  }>;
  heldInvoices: Array<{
    invoice: {
      id: string;
      invoiceNumber: string;
      totalGrossMinor: string;
      currency: string;
      poReferenceRaw: string | null;
    };
    match: {
      exceptionsJson: Array<{
        gate: number;
        code: string;
        expected?: string;
        actual?: string;
      }>;
    } | null;
  }>;
  upcomingRenewals: Array<{
    contractId: string;
    vendorName: string;
    annualValueFormatted: string;
    renewalDate: string;
    cancelByDate: string;
  }>;
  vendors?: Array<{
    id: string;
    legalName: string;
    vatId: string | null;
    status: string;
    paymentTermsDays: number;
    portalEmail: string;
    ibanVersion?: number;
    hasVerifiedIban: boolean;
  }>;
  pendingIbanChanges?: Array<{
    id: string;
    vendorId: string;
    vendorLegalName: string;
    proposedBy: string;
    proposedByLabel: string;
    newIbanHashPrefix: string;
    baseIbanVersion: number;
    reason: string | null;
    createdAt: string;
    expiresAt: string;
    canConfirm: boolean;
  }>;
  activeAdminCount?: number;
  readyForAccountingExportCount?: number;
  legalConsent?: {
    termsVersion: string;
    dpaVersion: string;
    acceptedAt: string;
  } | null;
  currentUserId?: string;
  agentPolicies?: Array<{
    id: string;
    agentId: string;
    maxSinglePoMinor: string;
    maxRolling24hMinor: string;
    maxSameVendor7dMinor: string;
    allowedCostCenters: string[];
    active: boolean;
  }>;
  agentKeys?: Array<{
    id: string;
    keyPrefix: string;
    agentId: string;
    role: string;
    scopes: string[];
    revokedAt: string | null;
    lastUsedAt: string | null;
  }>;
  auditEvents?: Array<{
    id: string;
    actorType: string;
    actorId: string;
    action: string;
    targetType: string;
    targetId: string | null;
    reason: string | null;
    createdAt: string;
  }>;
  currentRole?: 'owner' | 'finance_admin';
}

const fmtMinor = (minorStr: string, currency: string) => {
  const n = BigInt(minorStr);
  const sign = n < 0n ? '-' : '';
  const abs = n < 0n ? -n : n;
  return `${sign}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')} ${currency}`;
};

const parseMajorToMinorStr = (raw: string): string | null => {
  const cleaned = raw.trim().replace(/,/g, '.');
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!m) return null;
  const whole = BigInt(m[1]);
  const frac = BigInt((m[2] ?? '').padEnd(2, '0'));
  const total = whole * 100n + frac;
  return total > 0n ? total.toString() : null;
};

export default function FinanceDashboardPage() {
  const apiBase = process.env.NEXT_PUBLIC_OPENPO_API_URL ?? 'http://localhost:8787';
  const [adminToken, setAdminToken] = useState<string>('');
  const [data, setData] = useState<OverviewData | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [ibanConfirmMap, setIbanConfirmMap] = useState<Record<string, boolean>>({});
  const [overrideReasonMap, setOverrideReasonMap] = useState<Record<string, string>>({});

  // SEPA XML export state
  const [showSepaPanel, setShowSepaPanel] = useState(false);
  const [debtorName, setDebtorName] = useState('');
  const [debtorIban, setDebtorIban] = useState('');
  const [debtorBic, setDebtorBic] = useState('');

  // Budget creation state
  const [showBudgetForm, setShowBudgetForm] = useState(false);
  const [newCcCode, setNewCcCode] = useState('');
  const [newCcName, setNewCcName] = useState('');
  const [newCcAmount, setNewCcAmount] = useState('10000.00');

  // Vendor IBAN verification & 4-eyes rotation inputs per vendor
  const [vendorIbanMap, setVendorIbanMap] = useState<Record<string, string>>({});
  const [vendorVatMap, setVendorVatMap] = useState<Record<string, string>>({});
  const [rotateVendorId, setRotateVendorId] = useState<string | null>(null);
  const [rotateIbanInput, setRotateIbanInput] = useState('');
  const [rotateNoteInput, setRotateNoteInput] = useState('');
  const [confirmIbanMap, setConfirmIbanMap] = useState<Record<string, string>>({});
  const [confirmNoteMap, setConfirmNoteMap] = useState<Record<string, string>>({});

  // Agent & Backup Admin key minting & one-time supplier portal link state
  const [newAgentId, setNewAgentId] = useState('');
  const [scopePreset, setScopePreset] = useState<'full' | 'requester' | 'readonly'>('full');
  const [backupAdminLabel, setBackupAdminLabel] = useState('finance-backup');
  const [backupAdminRole, setBackupAdminRole] = useState<'finance_admin' | 'owner'>('finance_admin');
  const [mintedSecret, setMintedSecret] = useState<{
    label: string;
    secret: string;
    kind: 'agent' | 'admin';
  } | null>(null);
  const [freshPortalLink, setFreshPortalLink] = useState<{ poNumber: string; path: string } | null>(
    null
  );

  // Pass 13: Self-serve Vendor creation & direct human PO issuance
  const [showVendorForm, setShowVendorForm] = useState(false);
  const [newVendorName, setNewVendorName] = useState('');
  const [newVendorEmail, setNewVendorEmail] = useState('');
  const [newVendorVat, setNewVendorVat] = useState('');
  const [newVendorIban, setNewVendorIban] = useState('');

  const [showPoForm, setShowPoForm] = useState(false);
  const [poCostCenter, setPoCostCenter] = useState('');
  const [poVendorId, setPoVendorId] = useState('');
  const [poDescription, setPoDescription] = useState('');
  const [poQty, setPoQty] = useState('1');
  const [poUnitPrice, setPoUnitPrice] = useState('200.00');

  // Pass 12/14: Self-serve Free Workspace signup, quota paywall & settings state
  const [authTab, setAuthTab] = useState<'create' | 'connect'>('create');
  const [signupCompany, setSignupCompany] = useState('');
  const [signupCurrency, setSignupCurrency] = useState<'EUR' | 'USD' | 'GBP' | 'CHF'>('EUR');
  const [signupTimezone, setSignupTimezone] = useState('Europe/Berlin');
  const [signupConsent, setSignupConsent] = useState(false);
  const [signupBusy, setSignupBusy] = useState(false);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [quotaPaywallMsg, setQuotaPaywallMsg] = useState<string | null>(null);
  const [signupWelcome, setSignupWelcome] = useState<{
    workspaceName: string;
    adminApiKey: string;
    agentApiKey: string;
    mcpConfigText: string;
  } | null>(null);

  // Pass 21: Opt-in DATEV EXTF v700 panel state
  const [showExtfPanel, setShowExtfPanel] = useState(false);
  const [extfChart, setExtfChart] = useState<'SKR03' | 'SKR04'>('SKR03');
  const [extfConsultant, setExtfConsultant] = useState('1001');
  const [extfClient, setExtfClient] = useState('1');
  const [extfExpenseAcc, setExtfExpenseAcc] = useState('3400');
  const [extfCreditorAcc, setExtfCreditorAcc] = useState('70000');

  // Pass 14: Budget top-up, Velocity policy, Slack/Telegram alerts, Renewal contract & Timezone UI
  const [topupMap, setTopupMap] = useState<Record<string, string>>({});
  const [showSettingsDesk, setShowSettingsDesk] = useState(false);
  const [wsTimezoneInput, setWsTimezoneInput] = useState('Europe/Berlin');
  const [alertChannelType, setAlertChannelType] = useState<'slack' | 'telegram'>('slack');
  const [alertTargetId, setAlertTargetId] = useState('');
  const [alertBotToken, setAlertBotToken] = useState('');
  const [policyAgentId, setPolicyAgentId] = useState('agent-primary');
  const [policySinglePo, setPolicySinglePo] = useState('500.00');
  const [policy24h, setPolicy24h] = useState('1500.00');
  const [policy7dVendor, setPolicy7dVendor] = useState('2500.00');
  const [policyCenters, setPolicyCenters] = useState('GENERAL');
  const [contractVendorId, setContractVendorId] = useState('');
  const [contractAnnualEur, setContractAnnualEur] = useState('12000.00');
  const [contractRenewalDate, setContractRenewalDate] = useState('2027-02-15');
  const [contractNoticeDays, setContractNoticeDays] = useState('30');

  const loadOverview = useCallback(
    async (token: string, demoOnly = false, connect = false) => {
      if (!token) return;
      try {
        const res = await fetch(`${apiBase}/api/v1/finance/overview`, {
          headers: { authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          if (demoOnly && res.status === 401) window.sessionStorage.removeItem(demoKey);
          setStatusMsg(`Auth error (${res.status}) — verify Finance Admin Bearer token.`);
          return;
        }
        const loaded = (await res.json()) as OverviewData;
        if (demoOnly && !loaded.workspace.isDemo) {
          window.sessionStorage.removeItem(demoKey);
          setStatusMsg('Start a new demo to open a sample workspace.');
          return;
        }
        if (connect || loaded.workspace.isDemo) storeVerifiedWorkspace(token, loaded.workspace.isDemo);
        if (loaded.workspace.isDemo) window.history.replaceState({}, '', '/dashboard?autostart=demo');
        setAdminToken(token);
        setData(loaded);
        setDebtorName((prev) => prev || loaded.workspace.name);
        setStatusMsg(null);
      } catch {
        setStatusMsg('Network error — unable to reach OpenPO API.');
      }
    },
    [apiBase]
  );

  const autostartRef = useRef(false);

  useEffect(() => {
    if (autostartRef.current) return;
    autostartRef.current = true;
    const demoOnly = new URLSearchParams(window.location.search).get('autostart') === 'demo';
    const saved = demoOnly
      ? window.sessionStorage.getItem(demoKey)
      : window.localStorage.getItem(workspaceKey);
    if (saved) {
      void loadOverview(saved, demoOnly);
    } else if (demoOnly) {
      void handleCreateWorkspace(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadOverview]);

  async function postAction(
    path: string,
    body: Record<string, unknown>,
    successNote: string,
    method: 'POST' | 'PUT' = 'POST'
  ) {
    try {
      const res = await fetch(`${apiBase}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${adminToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      const out = await res.json();
      if (!res.ok) {
        const errText = String(out.error ?? res.statusText);
        const detail = typeof out.message === 'string' ? ` — ${out.message}` : '';
        if (res.status === 402 || errText.includes('PLAN_QUOTA_EXCEEDED')) {
          setQuotaPaywallMsg(errText);
        }
        setStatusMsg(`Blocked: ${errText}${detail}`);
        return null;
      }
      setQuotaPaywallMsg(null);
      await loadOverview(adminToken);
      if (res.status === 202 && out.pendingSecondApproval) {
        setStatusMsg(String(out.message ?? '4-eyes confirmation required by a second admin key.'));
      } else {
        setStatusMsg(successNote);
      }
      return out;
    } catch {
      setStatusMsg('Request failed — verify API connectivity.');
      return null;
    }
  }

  function triggerDownload(content: string, filename: string, mime: string) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function downloadAccounting() {
    const out = await postAction(
      '/api/v1/finance/exports/datev',
      {},
      'Accounting CSV is ready.'
    );
    if (!out) return;
    if (!out.count) { setStatusMsg('No new invoices eligible for accounting export.'); return; }
    triggerDownload(
      out.payload,
      out.filename,
      'text/csv;charset=utf-8'
    );
  }

  async function downloadDatevExtf() {
    const out = await postAction(
      '/api/v1/finance/exports/datev-extf',
      {
        chartOfAccounts: extfChart,
        consultantNumber: Math.max(1001, Number(extfConsultant) || 1001),
        clientNumber: Math.max(1, Number(extfClient) || 1),
        expenseAccount: extfExpenseAcc.trim() || (extfChart === 'SKR04' ? '5400' : '3400'),
        creditorAccount: extfCreditorAcc.trim() || '70000',
      },
      'DATEV EXTF v700 draft is ready.'
    );
    if (!out) return;
    if (!out.count) {
      setStatusMsg('No new matched invoices eligible for DATEV EXTF export.');
      return;
    }
    // Download the exact Windows-1252 encoded batch from the archive endpoint
    if (out.batchId) {
      await downloadPriorBatch({ id: out.batchId, filename: out.filename, itemCount: out.count, createdAt: new Date().toISOString() });
    } else {
      triggerDownload(out.payload, out.filename, 'text/csv;charset=windows-1252');
    }
    setShowExtfPanel(false);
  }

  async function downloadSepa() {
    const out = await postAction(
      '/api/v1/finance/exports/sepa',
      {
        debtorName,
        debtorIban,
        ...(debtorBic.trim() ? { debtorBic: debtorBic.trim() } : {}),
      },
      'SEPA pain.001.001.09 XML batch exported.'
    );
    if (!out) return;
    const withheld = (out.withheld ?? []) as Array<{ reason: string; count: number }>;
    const reviewNotes = withheld.map(({ reason, count }) => {
      if (reason === 'LEGACY_PAYABLE_UNVERIFIED') return `${count} older invoice(s) need their payable amount verified.`;
      if (reason === 'LINKED_CREDIT_RECONCILIATION') return `${count} invoice(s) need reconciliation with linked credit notes.`;
      return `${count} invoice(s) require review.`;
    });
    setStatusMsg([
      out.count ? `Created a payment file for ${out.count} invoice(s).` : 'No new invoices eligible for SEPA export.',
      ...reviewNotes,
    ].join(' '));
    if (!out.count) return;
    triggerDownload(
      out.xml,
      out.filename,
      'application/xml;charset=utf-8'
    );
    setShowSepaPanel(false);
  }

  async function downloadPriorBatch(batch: OverviewData['exportBatches'][number]) {
    try {
      const response = await fetch(`${apiBase}/api/v1/finance/exports/${batch.id}/download`, {
        headers: { authorization: `Bearer ${adminToken}` },
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(`Could not retrieve export (HTTP ${response.status}).`);
      const file = await response.blob();
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = batch.filename;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setStatusMsg(error instanceof Error ? error.message : 'Export download failed.');
    }
  }

  async function handleCreateBudget() {
    const minor = parseMajorToMinorStr(newCcAmount);
    if (!minor) {
      setStatusMsg('Enter a valid positive amount (e.g. 10000.00).');
      return;
    }
    const year = new Date().getUTCFullYear();
    const out = await postAction(
      '/api/v1/finance/budgets',
      {
        costCenterCode: newCcCode.trim().toUpperCase(),
        name: newCcName.trim(),
        currency: data?.workspace.baseCurrency ?? 'EUR',
        periodStart: `${year}-01-01`,
        periodEnd: `${year}-12-31`,
        allocatedMinor: minor,
      },
      `Cost-center budget ${newCcCode.trim().toUpperCase()} funded.`
    );
    if (out) {
      setNewCcCode('');
      setNewCcName('');
      setShowBudgetForm(false);
    }
  }

  async function handleMintAgentKey() {
    const label = newAgentId.trim();
    const scopes =
      scopePreset === 'readonly'
        ? ['budget:read', 'vendor:read']
        : scopePreset === 'requester'
          ? ['budget:read', 'vendor:read', 'req:write']
          : ['mcp:read', 'mcp:write'];
    const out = await postAction(
      '/api/v1/finance/agent-keys',
      {
        agentId: label,
        scopes,
      },
      `Minted API key for ${label} (copy now — shown once).`
    );
    if (out?.apiKey) {
      setMintedSecret({ label, secret: String(out.apiKey), kind: 'agent' });
      setNewAgentId('');
    }
  }

  async function handleMintBackupAdminKey() {
    const label = backupAdminLabel.trim() || 'finance-backup';
    const out = await postAction(
      '/api/v1/finance/admin-keys',
      {
        label,
        role: backupAdminRole,
      },
      `Minted backup ${backupAdminRole} key (${label}) — store offline now, shown once.`
    );
    if (out?.adminApiKey) {
      setMintedSecret({ label: `${label} (${backupAdminRole})`, secret: String(out.adminApiKey), kind: 'admin' });
    }
  }

  async function handleCreateVendor() {
    if (newVendorName.trim().length < 2 || !newVendorEmail.includes('@')) {
      setStatusMsg('Enter a valid vendor legal name and billing/portal email.');
      return;
    }
    const cleanIban = newVendorIban.trim();
    const out = await postAction(
      '/api/v1/finance/vendors',
      {
        legalName: newVendorName.trim(),
        portalEmail: newVendorEmail.trim(),
        ...(newVendorVat.trim() ? { vatId: newVendorVat.trim() } : {}),
        ...(cleanIban ? { iban: cleanIban, approveImmediately: true } : {}),
      },
      cleanIban
        ? `Vendor ${newVendorName.trim()} added & IBAN-verified.`
        : `Vendor ${newVendorName.trim()} added (verify IBAN below before issuing POs).`
    );
    if (out?.vendor) {
      setNewVendorName('');
      setNewVendorEmail('');
      setNewVendorVat('');
      setNewVendorIban('');
      setShowVendorForm(false);
    }
  }

  async function handleIssueDirectPo() {
    const cc = poCostCenter || data?.budgets[0]?.costCenterCode || '';
    const vId = poVendorId || (data?.vendors ?? []).find((v) => v.status === 'approved')?.id || '';
    const unitMinor = parseMajorToMinorStr(poUnitPrice);
    const qtyNum = Number(poQty.trim().replace(/,/g, '.'));
    if (!cc || !vId || !poDescription.trim() || !unitMinor || !Number.isFinite(qtyNum) || qtyNum <= 0) {
      setStatusMsg('Select a budget & approved vendor, and enter description, quantity > 0, and unit price.');
      return;
    }
    const qtyMicro = Math.round(qtyNum * 1_000_000).toString();
    const out = await postAction(
      '/api/v1/finance/pos',
      {
        costCenterCode: cc,
        vendorId: vId,
        justification: poDescription.trim(),
        currency: data?.workspace.baseCurrency ?? 'EUR',
        lines: [
          {
            description: poDescription.trim(),
            qtyMicro,
            unitPriceMinor: unitMinor,
          },
        ],
      },
      'Purchase Order issued & budget encumbered.'
    );
    if (out?.poNumber && out?.supplierPortalToken) {
      setFreshPortalLink({
        poNumber: out.poNumber,
        path: `/o/${out.supplierPortalToken}`,
      });
      setPoDescription('');
      setShowPoForm(false);
    }
  }

  async function handleCreateWorkspace(demoWalkthrough = false) {
    const company = demoWalkthrough
      ? signupCompany.trim() || 'Nordlicht Sandbox GmbH'
      : signupCompany.trim();
    if (company.length < 2) {
      setStatusMsg('Enter a company or workspace name (at least 2 characters).');
      return;
    }
    if (!demoWalkthrough && !signupConsent) {
      setStatusMsg('Please confirm business status (§ 14 BGB), Terms and DPA first.');
      return;
    }
    setSignupBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`${apiBase}/api/v1/public/workspaces`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          companyName: company,
          baseCurrency: signupCurrency,
          timezone: signupTimezone.trim() || 'Europe/Berlin',
          seedStarterData: true,
          seedDemoWalkthrough: demoWalkthrough,
          ...(!demoWalkthrough
            ? {
                consent: {
                  b2bConfirmed: true,
                  termsVersion: TERMS_VERSION,
                  dpaVersion: DPA_VERSION,
                },
              }
            : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setStatusMsg(`Workspace creation failed (${res.status}): ${json.error ?? 'Unknown error'}`);
        return;
      }
      const newAdminKey = String(json.credentials.adminApiKey);
      const newAgentKey = String(json.credentials.agentApiKey);
      if (demoWalkthrough && json.workspace?.isDemo !== true) {
        setStatusMsg('The API could not confirm an isolated demo. Please try again later.');
        return;
      }
      storeVerifiedWorkspace(newAdminKey, demoWalkthrough);
      window.history.replaceState({}, '', demoWalkthrough ? '/dashboard?autostart=demo' : '/dashboard');
      setAdminToken(newAdminKey);
      setSignupWelcome(demoWalkthrough ? null : {
        workspaceName: String(json.workspace?.name ?? company),
        adminApiKey: newAdminKey,
        agentApiKey: newAgentKey,
        mcpConfigText: JSON.stringify(json.mcpConfig, null, 2),
      });
      if (json.demoWalkthrough?.poNumber && json.demoWalkthrough?.supplierPortalPath) {
        setFreshPortalLink({
          poNumber: json.demoWalkthrough.poNumber,
          path: `${json.demoWalkthrough.supplierPortalPath}?demo=1`,
        });
      }
      await loadOverview(newAdminKey);
    } catch {
      setStatusMsg('Network error — unable to reach OpenPO API.');
    } finally {
      setSignupBusy(false);
    }
  }

  async function handleDeleteWorkspace() {
    if (!data) return;
    if (deleteConfirmName.trim() !== data.workspace.name.trim()) {
      setStatusMsg(`Type the exact workspace name ("${data.workspace.name}") to confirm deletion.`);
      return;
    }
    setDeleteBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`${apiBase}/api/v1/finance/workspace`, {
        method: 'DELETE',
        headers: {
          authorization: `Bearer ${adminToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ confirmWorkspaceName: deleteConfirmName.trim() }),
      });
      const json = await res.json();
      if (!res.ok) {
        setStatusMsg(json.message ?? json.error ?? `Workspace deletion failed (${res.status})`);
        setDeleteBusy(false);
        return;
      }
      if (data.workspace.isDemo) window.sessionStorage.removeItem(demoKey);
      else window.localStorage.removeItem(workspaceKey);
      setData(null);
      setAdminToken('');
      setDeleteConfirmName('');
      setDeleteBusy(false);
      setStatusMsg(`Workspace "${json.deletedWorkspaceName}" permanently deleted.`);
    } catch {
      setStatusMsg('Network error while deleting workspace.');
      setDeleteBusy(false);
    }
  }

  async function handleSaveVelocityPolicy() {
    const singleMinor = parseMajorToMinorStr(policySinglePo);
    const h24Minor = parseMajorToMinorStr(policy24h);
    const d7Minor = parseMajorToMinorStr(policy7dVendor);
    const centers = policyCenters
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    if (!policyAgentId.trim() || !singleMinor || !h24Minor || !d7Minor || centers.length === 0) {
      setStatusMsg('Fill valid agent ID, positive caps, and at least one cost-center code.');
      return;
    }
    await postAction(
      `/api/v1/finance/agent-policies/${encodeURIComponent(policyAgentId.trim())}`,
      {
        maxSinglePoMinor: singleMinor,
        maxRolling24hMinor: h24Minor,
        maxSameVendor7dMinor: d7Minor,
        allowedCostCenters: centers,
        active: true,
      },
      `Anti-smurfing velocity policy saved for ${policyAgentId.trim()}.`,
      'PUT'
    );
  }

  async function handleSaveAlertChannel() {
    if (!alertTargetId.trim() || alertBotToken.trim().length < 8) {
      setStatusMsg('Enter channel/chat ID and bot token (encrypted with AES-256-GCM).');
      return;
    }
    const out = await postAction(
      '/api/v1/finance/notification-channels',
      {
        channelType: alertChannelType,
        targetId: alertTargetId.trim(),
        botToken: alertBotToken.trim(),
        active: true,
      },
      `Encrypted ${alertChannelType.toUpperCase()} approval & watchdog channel saved.`,
      'PUT'
    );
    if (out) setAlertBotToken('');
  }

  async function handleAddRenewalContract() {
    const vId = contractVendorId || (data?.vendors ?? [])[0]?.id || '';
    const annualMinor = parseMajorToMinorStr(contractAnnualEur);
    const notice = Number(contractNoticeDays);
    if (!vId || !annualMinor || !/^\d{4}-\d{2}-\d{2}$/.test(contractRenewalDate) || !Number.isFinite(notice)) {
      setStatusMsg('Select a vendor, positive annual value, YYYY-MM-DD renewal date, and notice days.');
      return;
    }
    await postAction(
      '/api/v1/finance/contracts',
      {
        vendorId: vId,
        annualValueMinor: annualMinor,
        renewalDate: contractRenewalDate,
        noticePeriodDays: Math.max(0, Math.min(365, Math.round(notice))),
        autoRenews: true,
      },
      'Renewal-trap watchdog contract registered.'
    );
  }

  if (!data) {
    return (
      <main className="mx-auto max-w-lg space-y-6 p-8 font-sans text-neutral-900">
        <div className="flex items-center justify-between border-b pb-4">
          <div>
            <a href="/" className="font-mono text-xs font-bold text-emerald-700 hover:underline">
              openpo.dev
            </a>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">
              OpenPO Finance Control Plane
            </h1>
          </div>
          <a href="/check" className="text-xs font-medium text-neutral-600 underline">
            Free E-Invoice Checker
          </a>
        </div>

        <div className="grid grid-cols-2 rounded-lg border bg-neutral-100 p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setAuthTab('create');
              setStatusMsg(null);
            }}
            className={`rounded-md py-2 transition ${
              authTab === 'create' ? 'bg-white text-neutral-950 shadow-sm' : 'text-neutral-600'
            }`}
          >
            Create Free Workspace
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthTab('connect');
              setStatusMsg(null);
            }}
            className={`rounded-md py-2 transition ${
              authTab === 'connect' ? 'bg-white text-neutral-950 shadow-sm' : 'text-neutral-600'
            }`}
          >
            Connect Existing Token
          </button>
        </div>

        {authTab === 'create' ? (
          <div className="space-y-4 rounded-xl border bg-white p-6 shadow-sm">
            <p className="text-xs leading-relaxed text-neutral-600">
              Launch a free workspace in 10 seconds — includes 15 POs/month, a starter double-entry
              budget, anti-smurfing velocity rules, and your MCP agent API key. No credit card required.
            </p>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-700">Company / Team Name</span>
              <input
                type="text"
                placeholder="e.g. Nordlicht GmbH"
                value={signupCompany}
                onChange={(e) => setSignupCompany(e.target.value)}
                className="w-full rounded-md border px-3 py-2 text-sm"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-neutral-700">Base Currency</span>
                <select
                  value={signupCurrency}
                  onChange={(e) =>
                    setSignupCurrency(e.target.value as 'EUR' | 'USD' | 'GBP' | 'CHF')
                  }
                  className="w-full rounded-md border bg-white px-3 py-2 text-sm"
                >
                  <option value="EUR">EUR (€)</option>
                  <option value="USD">USD ($)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="CHF">CHF</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-neutral-700">Fiscal Timezone</span>
                <input
                  type="text"
                  value={signupTimezone}
                  onChange={(e) => setSignupTimezone(e.target.value)}
                  className="w-full rounded-md border px-3 py-2 font-mono text-xs"
                />
              </label>
            </div>
            <label className="flex items-start gap-2 text-xs leading-relaxed text-neutral-700">
              <input
                type="checkbox"
                checked={signupConsent}
                onChange={(e) => setSignupConsent(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-neutral-400 text-emerald-700"
              />
              <span>
                I act as a business (§ 14 BGB) and accept the{' '}
                <a href="/terms" className="font-semibold text-emerald-800 underline">
                  Terms ({TERMS_VERSION})
                </a>{' '}
                and the{' '}
                <a href="/dpa" className="font-semibold text-emerald-800 underline">
                  Art. 28 GDPR DPA ({DPA_VERSION})
                </a>
                .
              </span>
            </label>
            <button
              type="button"
              disabled={signupBusy || !signupConsent}
              onClick={() => handleCreateWorkspace(false)}
              className="w-full rounded-md bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {signupBusy ? 'Provisioning Workspace…' : 'Create Free Workspace →'}
            </button>
            <div className="border-t pt-3">
              <button
                type="button"
                disabled={signupBusy}
                onClick={() => handleCreateWorkspace(true)}
                className="w-full rounded-md border border-neutral-900 bg-neutral-50 px-4 py-2 text-xs font-semibold text-neutral-900 transition hover:bg-neutral-900 hover:text-white disabled:opacity-60"
              >
                Try a sample workspace
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4 rounded-xl border bg-white p-6 shadow-sm">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-700">
                Finance Admin Session Token
              </span>
              <input
                type="password"
                placeholder="opo_admin_..."
                value={adminToken}
                onChange={(e) => setAdminToken(e.target.value)}
                className="w-full rounded-md border px-3 py-2 font-mono text-sm"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                void loadOverview(adminToken.trim(), false, true);
              }}
              className="w-full rounded-md bg-neutral-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-neutral-700"
            >
              Connect Workspace
            </button>
          </div>
        )}

      {statusMsg && (
          <p className="rounded-md border border-red-200 bg-red-50 p-3 font-mono text-xs text-red-800">
            {statusMsg}
          </p>
        )}
      </main>
    );
  }

  const vendors = data.vendors ?? [];
  const pendingIbanChanges = data.pendingIbanChanges ?? [];
  const activeAdminCount = data.activeAdminCount ?? 1;
  const readyForAccountingExportCount = data.readyForAccountingExportCount ?? 0;
  const agentKeys = data.agentKeys ?? [];
  const agentPolicies = data.agentPolicies ?? [];
  const auditEvents = data.auditEvents ?? [];

  const hasCompanyToken =
    typeof window !== 'undefined' && Boolean(window.localStorage.getItem(workspaceKey));
  const isBelegHost =
    typeof window !== 'undefined' &&
    (window.location.hostname.toLowerCase() === 'openbeleg.de' ||
      window.location.hostname.toLowerCase().endsWith('.openbeleg.de'));

  return (
    <div lang="en" className="min-h-screen bg-neutral-50 text-neutral-900">
      <SiteNav locale="en" brand={isBelegHost ? 'openbeleg' : 'openpo'} />
      <main className="mx-auto max-w-6xl space-y-8 p-6 font-sans text-neutral-900">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <h1 className="text-2xl font-semibold">{data.workspace.name}</h1>
          <p className="text-xs uppercase tracking-wide text-neutral-500">
            {data.workspace.isDemo ? 'Demo workspace · Sample data' : `Plan: ${data.workspace.planTier}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowSettingsDesk((v) => !v)}
            className="rounded border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium hover:bg-neutral-50"
          >
            Alerts &amp; Settings
          </button>
          <a
            href="/docs"
            className="rounded border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium hover:bg-neutral-50"
          >
            Docs
          </a>
          <a
            href="/billing"
            className="rounded border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium hover:bg-neutral-50"
          >
            Plans &amp; Billing
          </a>
          {data.workspace.isDemo && (
            <button
              type="button"
              onClick={() => {
                window.sessionStorage.removeItem(demoKey);
                window.location.assign('/dashboard');
              }}
              className="rounded border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-950 hover:bg-emerald-100"
            >
              {hasCompanyToken ? 'Return to company workspace' : 'Create free workspace'}
            </button>
          )}
          <button
            disabled={!data.workspace.sepaExportEnabled}
            onClick={() => setShowSepaPanel((v) => !v)}
            className="rounded border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium hover:bg-neutral-50 disabled:opacity-60"
          >
            {data.workspace.sepaExportEnabled ? 'Export SEPA XML' : 'New payment files paused'}
          </button>
          <button
            onClick={downloadAccounting}
            className="rounded border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium hover:bg-neutral-50"
          >
            Export accounting CSV
          </button>
          <button
            onClick={() => setShowExtfPanel((v) => !v)}
            className="rounded border border-emerald-300 bg-emerald-50/70 px-3 py-1.5 text-xs font-medium text-emerald-950 hover:bg-emerald-100/70"
          >
            DATEV EXTF v700{readyForAccountingExportCount > 0 ? ` (${readyForAccountingExportCount})` : ' (Opt-in)'}
          </button>
          <button
            onClick={() => loadOverview(adminToken)}
            className="rounded bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white"
          >
            Refresh
          </button>
          <button
            onClick={() => {
              if (data.workspace.isDemo) window.sessionStorage.removeItem(demoKey);
              else window.localStorage.removeItem(workspaceKey);
              window.location.assign('/dashboard');
            }}
            className="rounded border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-600 hover:bg-neutral-50"
          >
            Disconnect
          </button>
        </div>
      </header>

      {data.exportBatches.length > 0 && (
        <section className="space-y-2 rounded-lg border p-4">
          <h2 className="text-sm font-semibold">Recent exports</h2>
          <p className="text-xs text-neutral-600">Download the original file again. Check your bank records before submitting a payment file a second time.</p>
          <ul className="divide-y">
            {data.exportBatches.map((batch) => (
              <li key={batch.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                <span>{batch.filename} · {batch.itemCount} invoice(s) · {new Date(batch.createdAt).toLocaleDateString()}</span>
                <button className="font-medium text-emerald-800 underline" onClick={() => downloadPriorBatch(batch)}>Download again</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {showExtfPanel && (
        <section className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/40 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-emerald-950">
              Opt-in DATEV EXTF v700 Buchungsstapel (Windows-1252 · SKR03 / SKR04)
            </h2>
            <span className="text-[11px] text-neutral-600">
              Festschreibung = 0 (offen) · bitte zuerst per DATEV-Testimport mit Kanzlei abnehmen
            </span>
          </div>
          <p className="text-xs text-emerald-950/85">
            {readyForAccountingExportCount > 0
              ? `✓ ${readyForAccountingExportCount} geprüfte Rechnung(en) bereit für den Buchungsstapel-Export.`
              : 'Aktuell 0 neue geprüfte Rechnungen bereit — lade zuerst eine passende Rechnung über den Supplier-Portal-Link einer Bestellung hoch.'}
          </p>
          <div className="grid gap-2 md:grid-cols-5">
            <label className="space-y-1 text-[11px] text-neutral-700">
              <span>Kontenrahmen</span>
              <select
                value={extfChart}
                onChange={(e) => {
                  const next = e.target.value === 'SKR04' ? 'SKR04' : 'SKR03';
                  setExtfChart(next);
                  setExtfExpenseAcc(next === 'SKR04' ? '5400' : '3400');
                }}
                className="w-full rounded border bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="SKR03">SKR03 (Standard 3400)</option>
                <option value="SKR04">SKR04 (Standard 5400)</option>
              </select>
            </label>
            <label className="space-y-1 text-[11px] text-neutral-700">
              <span>Beraternummer</span>
              <input
                value={extfConsultant}
                onChange={(e) => setExtfConsultant(e.target.value)}
                className="w-full rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
              />
            </label>
            <label className="space-y-1 text-[11px] text-neutral-700">
              <span>Mandantennummer</span>
              <input
                value={extfClient}
                onChange={(e) => setExtfClient(e.target.value)}
                className="w-full rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
              />
            </label>
            <label className="space-y-1 text-[11px] text-neutral-700">
              <span>Aufwandskonto</span>
              <input
                value={extfExpenseAcc}
                onChange={(e) => setExtfExpenseAcc(e.target.value)}
                className="w-full rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
              />
            </label>
            <label className="space-y-1 text-[11px] text-neutral-700">
              <span>Kreditorenkonto</span>
              <input
                value={extfCreditorAcc}
                onChange={(e) => setExtfCreditorAcc(e.target.value)}
                className="w-full rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
              />
            </label>
          </div>
          <div className="flex gap-2">
            <button
              onClick={downloadDatevExtf}
              className="rounded bg-emerald-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
            >
              EXTF-Buchungsstapel herunterladen
            </button>
            <button
              onClick={() => setShowExtfPanel(false)}
              className="rounded border bg-white px-3 py-1.5 text-xs"
            >
              Cancel
            </button>
          </div>
        </section>
      )}

      {showSepaPanel && (
        <section className="space-y-3 rounded-lg border bg-neutral-50 p-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-600">
            Export ISO 20022 SEPA pain.001.001.09 Batch (EUR Matched Invoices)
          </h2>
          <div className="grid gap-2 md:grid-cols-3">
            <input
              placeholder="Debtor Legal Name"
              value={debtorName}
              onChange={(e) => setDebtorName(e.target.value)}
              className="rounded border bg-white px-2.5 py-1.5 text-xs"
            />
            <input
              placeholder="Debtor IBAN (e.g. DE89370400440532013000)"
              value={debtorIban}
              onChange={(e) => setDebtorIban(e.target.value)}
              className="rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
            />
            <input
              placeholder="Debtor BIC (optional)"
              value={debtorBic}
              onChange={(e) => setDebtorBic(e.target.value)}
              className="rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
            />
          </div>
          <div className="flex gap-2">
            <button
              onClick={downloadSepa}
              className="rounded bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white"
            >
              Download payment file
            </button>
            <button
              onClick={() => setShowSepaPanel(false)}
              className="rounded border px-3 py-1.5 text-xs"
            >
              Cancel
            </button>
          </div>
        </section>
      )}

      {quotaPaywallMsg && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-400 bg-emerald-50 p-4 text-xs text-emerald-950">
          <div>
            <div className="font-bold">Workspace quota reached</div>
            <p className="mt-0.5 font-mono text-[11px]">{quotaPaywallMsg}</p>
          </div>
          <a
            href="/billing"
            className="shrink-0 rounded-md bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700"
          >
            View plans and availability →
          </a>
        </section>
      )}

      {statusMsg && (
        <div className="rounded border border-neutral-300 bg-neutral-50 px-4 py-2 font-mono text-xs">
          {statusMsg}
        </div>
      )}

      {signupWelcome && (
        <section className="space-y-3 rounded-xl border border-emerald-400 bg-emerald-50 p-5 text-xs text-emerald-950">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold">
              Workspace Ready — Save Your One-Time Keys Now
            </h2>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() =>
                  triggerDownload(
                    JSON.stringify(
                      {
                        workspace: signupWelcome.workspaceName,
                        adminApiKey: signupWelcome.adminApiKey,
                        agentApiKey: signupWelcome.agentApiKey,
                        mcpConfig: JSON.parse(signupWelcome.mcpConfigText),
                      },
                      null,
                      2
                    ),
                    'openpo-workspace-keys.json',
                    'application/json'
                  )
                }
                className="rounded bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
              >
                Download Keys Backup (.json)
              </button>
              <button
                type="button"
                onClick={() => setSignupWelcome(null)}
                className="rounded border border-emerald-400 px-2 py-0.5 text-[11px] font-medium hover:bg-emerald-100"
              >
                Dismiss
              </button>
            </div>
          </div>
          <p>
            Only SHA-256 hashes are stored in PostgreSQL. Save your Admin token (to reconnect later)
            and paste the MCP snippet into Claude Code, Codex, or Hermes:
          </p>
          <div className="grid gap-2 md:grid-cols-2">
            <div>
              <div className="font-semibold">Finance Admin Token (opo_admin_*)</div>
              <code className="mt-1 block break-all rounded bg-white p-2 font-mono text-[11px]">
                {signupWelcome.adminApiKey}
              </code>
            </div>
            <div>
              <div className="font-semibold">Starter MCP Agent Key (opo_live_*)</div>
              <code className="mt-1 block break-all rounded bg-white p-2 font-mono text-[11px]">
                {signupWelcome.agentApiKey}
              </code>
            </div>
          </div>
          <pre className="overflow-x-auto rounded bg-neutral-950 p-3 font-mono text-[11px] text-neutral-100">
            {signupWelcome.mcpConfigText}
          </pre>
        </section>
      )}

      {mintedSecret && (
        <div className="space-y-2 rounded border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-950">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold">
              {mintedSecret.kind === 'admin'
                ? `New Backup Admin Key · ${mintedSecret.label} (shown once — save in your password manager):`
                : `New Agent API Key · ${mintedSecret.label} (shown once — store safely):`}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() =>
                  triggerDownload(
                    JSON.stringify(
                      {
                        workspace: data.workspace.name,
                        kind: mintedSecret.kind,
                        label: mintedSecret.label,
                        apiKey: mintedSecret.secret,
                        createdAt: new Date().toISOString(),
                      },
                      null,
                      2
                    ),
                    `openpo-${mintedSecret.kind}-key-backup.json`,
                    'application/json'
                  )
                }
                className="rounded bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
              >
                Download .json
              </button>
              <button
                type="button"
                onClick={() => setMintedSecret(null)}
                className="rounded border border-emerald-400 px-2 py-0.5 text-[11px] hover:bg-emerald-100"
              >
                Dismiss
              </button>
            </div>
          </div>
          <code className="block break-all rounded bg-white px-2 py-1 font-mono text-xs">
            {mintedSecret.secret}
          </code>
        </div>
      )}

      {freshPortalLink && (
        <div className="space-y-1 rounded border border-blue-300 bg-blue-50 p-3 text-xs text-blue-950">
          <div className="font-semibold">
            One-Time Supplier Portal Link for {freshPortalLink.poNumber} (only SHA-256 hash is stored):
          </div>
          <a
            href={freshPortalLink.path}
            target={data.workspace.isDemo ? '_self' : '_blank'}
            rel="noreferrer"
            className="block break-all rounded bg-white px-2 py-1 font-mono text-xs underline"
          >
            {freshPortalLink.path}
          </a>
        </div>
      )}

      {/* Self-Serve 4-Step Guided Setup (auto-hides once first PO is issued) */}
      {(vendors.filter((v) => v.status === 'approved').length === 0 ||
        data.openPurchaseOrders.length === 0) && (
        <section className="rounded-xl border border-neutral-200 bg-neutral-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-neutral-700">
              Self-Serve Quickstart (Zero Setup Calls)
            </h2>
            <a href="/docs" className="text-xs font-medium text-emerald-700 underline">
              Full Self-Diagnostic Guide →
            </a>
          </div>
          <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-950">
              <div className="font-semibold">✓ 1. Budget Funded</div>
              <div className="mt-0.5 text-[11px] opacity-80">
                {data.budgets.length} double-entry cost center(s) active.
              </div>
            </div>
            <div
              className={`rounded-lg border p-3 ${
                vendors.some((v) => v.status === 'approved')
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                  : 'border-neutral-300 bg-white'
              }`}
            >
              <div className="font-semibold">
                {vendors.some((v) => v.status === 'approved') ? '✓ ' : '2. '}Add &amp; Verify Vendor
              </div>
              <button
                type="button"
                onClick={() => setShowVendorForm(true)}
                className="mt-1 text-[11px] font-semibold text-emerald-700 underline"
              >
                + Add Vendor with IBAN
              </button>
            </div>
            <div
              className={`rounded-lg border p-3 ${
                data.openPurchaseOrders.length > 0
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                  : 'border-neutral-300 bg-white'
              }`}
            >
              <div className="font-semibold">
                {data.openPurchaseOrders.length > 0 ? '✓ ' : '3. '}Issue First PO
              </div>
              <button
                type="button"
                onClick={() => setShowPoForm(true)}
                className="mt-1 text-[11px] font-semibold text-emerald-700 underline"
              >
                + Issue PO &amp; Get Portal Link
              </button>
            </div>
            <div className="rounded-lg border border-neutral-300 bg-white p-3">
              <div className="font-semibold">4. Match &amp; Export</div>
              <div className="mt-0.5 text-[11px] text-neutral-600">
                Submit the invoice through the supplier portal. Review held items before exporting accounting or payment files.
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 1. Double-Entry Cost Center Balances */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-500">
            Cost-Center Budgets
          </h2>
          <button
            onClick={() => setShowBudgetForm((v) => !v)}
            className="rounded border border-neutral-300 px-2.5 py-1 text-xs font-medium hover:bg-neutral-50"
          >
            {showBudgetForm ? 'Close' : '+ New Budget'}
          </button>
        </div>

        {showBudgetForm && (
          <div className="grid gap-2 rounded-lg border bg-neutral-50 p-3 md:grid-cols-4">
            <input
              placeholder="Code (e.g. ENG-CLOUD)"
              value={newCcCode}
              onChange={(e) => setNewCcCode(e.target.value)}
              className="rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
            />
            <input
              placeholder="Budget Name"
              value={newCcName}
              onChange={(e) => setNewCcName(e.target.value)}
              className="rounded border bg-white px-2.5 py-1.5 text-xs"
            />
            <input
              placeholder="Amount (e.g. 25000.00)"
              value={newCcAmount}
              onChange={(e) => setNewCcAmount(e.target.value)}
              className="rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
            />
            <button
              onClick={handleCreateBudget}
              className="rounded bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white"
            >
              Create &amp; Fund
            </button>
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          {data.budgets.map((b) => {
            const alloc = Number(BigInt(b.allocatedMinor)) || 1;
            const actualPct = Math.min(100, (Number(BigInt(b.actualMinor)) / alloc) * 100);
            const encPct = Math.min(
              100 - actualPct,
              (Number(BigInt(b.encumberedMinor)) / alloc) * 100
            );
            return (
              <div key={b.id} className="space-y-2 rounded-lg border p-4">
                <div className="flex items-baseline justify-between">
                  <span className="font-mono text-sm font-semibold">{b.costCenterCode}</span>
                  <span className="text-xs text-neutral-500">
                    Allocated: {fmtMinor(b.allocatedMinor, b.currency)}
                  </span>
                </div>
                <div className="flex h-2.5 overflow-hidden rounded-full bg-neutral-100">
                  <div
                    style={{ width: `${actualPct}%` }}
                    className="bg-neutral-900"
                    title="Actual Matched"
                  />
                  <div
                    style={{ width: `${encPct}%` }}
                    className="bg-amber-400"
                    title="Encumbered Open POs"
                  />
                </div>
                <div className="grid grid-cols-3 font-mono text-xs">
                  <div>
                    Avail: <strong>{fmtMinor(b.availableMinor, b.currency)}</strong>
                  </div>
                  <div>
                    Encumb:{' '}
                    <strong className="text-amber-700">
                      {fmtMinor(b.encumberedMinor, b.currency)}
                    </strong>
                  </div>
                  <div>
                    Actual: <strong>{fmtMinor(b.actualMinor, b.currency)}</strong>
                  </div>
                </div>
                <div className="flex items-center gap-2 border-t pt-2">
                  <input
                    placeholder="Top-up amount (e.g. 5000.00)"
                    value={topupMap[b.id] ?? ''}
                    onChange={(e) => setTopupMap((m) => ({ ...m, [b.id]: e.target.value }))}
                    className="flex-1 rounded border px-2 py-1 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const minor = parseMajorToMinorStr(topupMap[b.id] ?? '');
                      if (!minor) {
                        setStatusMsg('Enter a positive top-up amount (e.g. 2500.00).');
                        return;
                      }
                      const out = await postAction(
                        `/api/v1/finance/budgets/${b.id}/topup`,
                        {
                          amountMinor: minor,
                          idempotencyKey: `ui-topup-${b.id}-${Date.now()}`,
                        },
                        `Topped up ${b.costCenterCode}.`
                      );
                      if (out) setTopupMap((m) => ({ ...m, [b.id]: '' }));
                    }}
                    className="rounded border border-neutral-300 px-2.5 py-1 text-[11px] font-medium hover:bg-neutral-50"
                  >
                    + Top-Up
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. Pending Agent & Team Approvals (Anti-Smurfing Queue) */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-500">
          Pending Spend Approvals ({data.pendingRequisitions.length})
        </h2>
        {data.pendingRequisitions.length === 0 ? (
          <p className="text-xs text-neutral-500">No pending requisitions.</p>
        ) : (
          <div className="divide-y rounded-lg border">
            {data.pendingRequisitions.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold">
                      {fmtMinor(r.totalNetMinor, r.currency)}
                    </span>
                    <span className="rounded bg-neutral-100 px-2 py-0.5 font-mono text-xs">
                      {r.requesterType}:{r.requesterId}
                    </span>
                  </div>
                  <p className="text-xs text-neutral-700">{r.justification}</p>
                  {r.escalationReasons.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {r.escalationReasons.map((flag, idx) => (
                        <span
                          key={idx}
                          title={flag}
                          className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900"
                        >
                          {formatEscalationReason(flag, r.currency)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={async () => {
                      const out = await postAction(
                        `/api/v1/finance/requisitions/${r.id}/decide`,
                        { decision: 'approve' },
                        'Requisition approved & PO issued.'
                      );
                      if (out?.supplierPortalToken && out?.poNumber) {
                        setFreshPortalLink({
                          poNumber: out.poNumber,
                          path: `/o/${out.supplierPortalToken}`,
                        });
                      }
                    }}
                    className="rounded bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white"
                  >
                    Approve &amp; Issue PO
                  </button>
                  <button
                    onClick={() =>
                      postAction(
                        `/api/v1/finance/requisitions/${r.id}/decide`,
                        { decision: 'reject' },
                        'Requisition rejected.'
                      )
                    }
                    className="rounded border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. 3-Way Match Exception Holds (Fraud & Variance Diff Desk) */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-500">
          3-Way Match Exception Holds ({data.heldInvoices.length})
        </h2>
        {data.heldInvoices.length === 0 ? (
          <p className="text-xs text-neutral-500">No invoices are currently on hold.</p>
        ) : (
          <div className="divide-y rounded-lg border border-red-200">
            {data.heldInvoices.map(({ invoice, match }) => {
              const exList = match?.exceptionsJson ?? [];
              const hasIbanMismatch = exList.some((e) => ['CRITICAL_IBAN_MISMATCH', 'MISSING_INVOICE_IBAN_HOLD'].includes(e.code));
              const reasonText =
                overrideReasonMap[invoice.id] ??
                '';
              return (
                <div key={invoice.id} className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-mono text-sm font-semibold">
                      {invoice.invoiceNumber} · PO: {invoice.poReferenceRaw ?? 'UNLINKED'} ·{' '}
                      {fmtMinor(invoice.totalGrossMinor, invoice.currency)}
                    </div>
                    <button
                      disabled={reasonText.trim().length < 8 || (hasIbanMismatch && !ibanConfirmMap[invoice.id])}
                      onClick={() =>
                        postAction(
                          `/api/v1/finance/invoices/${invoice.id}/override`,
                          {
                            overrideReason: reasonText.trim(),
                            closePoOnMatch: true,
                            confirmIbanVerifiedOutOfBand: Boolean(ibanConfirmMap[invoice.id]),
                          },
                          `Invoice ${invoice.invoiceNumber} overridden and liquidated.`
                        )
                      }
                      className="rounded bg-amber-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
                    >
                      Approve Audited Override
                    </button>
                  </div>
                  <input
                    placeholder="Reason for approval (at least 8 characters)…"
                    value={reasonText}
                    onChange={(e) =>
                      setOverrideReasonMap((m) => ({ ...m, [invoice.id]: e.target.value }))
                    }
                    className="w-full rounded border px-2.5 py-1.5 text-xs"
                  />
                  <ul className="space-y-1 font-mono text-xs text-red-800">
                    {exList.map((ex, i) => (
                      <li key={i}>
                        Gate {ex.gate} [{ex.code}] expected={ex.expected ?? 'n/a'} actual=
                        {ex.actual ?? 'n/a'}
                      </li>
                    ))}
                  </ul>
                  {hasIbanMismatch && (
                    <label className="flex items-center gap-2 text-xs font-medium text-red-900">
                      <input
                        type="checkbox"
                        checked={Boolean(ibanConfirmMap[invoice.id])}
                        onChange={(e) =>
                          setIbanConfirmMap((m) => ({ ...m, [invoice.id]: e.target.checked }))
                        }
                      />
                      I confirmed the bank details with the supplier using independently verified contact information.
                    </label>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Open POs (Direct Issue, 1-Click Receive, Rotate Portal Link & Cancel) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-500">
            Open Purchase Orders ({data.openPurchaseOrders.length})
          </h2>
          <button
            type="button"
            onClick={() => setShowPoForm((v) => !v)}
            className="rounded border border-neutral-300 px-2.5 py-1 text-xs font-medium hover:bg-neutral-50"
          >
            {showPoForm ? 'Close' : '+ Issue Purchase Order'}
          </button>
        </div>

        {showPoForm && (
          <div className="space-y-2 rounded-lg border bg-neutral-50 p-4">
            <div className="grid gap-2 md:grid-cols-5">
              <select
                value={poCostCenter || data.budgets[0]?.costCenterCode || ''}
                onChange={(e) => setPoCostCenter(e.target.value)}
                className="rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
              >
                {data.budgets.map((b) => (
                  <option key={b.id} value={b.costCenterCode}>
                    {b.costCenterCode} ({fmtMinor(b.availableMinor, b.currency)} avail)
                  </option>
                ))}
              </select>
              <select
                value={poVendorId || vendors.find((v) => v.status === 'approved')?.id || ''}
                onChange={(e) => setPoVendorId(e.target.value)}
                className="rounded border bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">Select approved vendor…</option>
                {vendors
                  .filter((v) => v.status === 'approved')
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.legalName}
                    </option>
                  ))}
              </select>
              <input
                placeholder="Line item description"
                value={poDescription}
                onChange={(e) => setPoDescription(e.target.value)}
                className="rounded border bg-white px-2.5 py-1.5 text-xs"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  placeholder="Qty"
                  value={poQty}
                  onChange={(e) => setPoQty(e.target.value)}
                  className="rounded border bg-white px-2 py-1.5 font-mono text-xs"
                />
                <input
                  placeholder="Unit Price"
                  value={poUnitPrice}
                  onChange={(e) => setPoUnitPrice(e.target.value)}
                  className="rounded border bg-white px-2 py-1.5 font-mono text-xs"
                />
              </div>
              <button
                type="button"
                onClick={handleIssueDirectPo}
                className="rounded bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                Issue PO
              </button>
            </div>
            {vendors.filter((v) => v.status === 'approved').length === 0 && (
              <p className="text-[11px] text-amber-800">
                Add &amp; IBAN-verify at least one vendor below first before issuing a PO.
              </p>
            )}
          </div>
        )}

        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-left text-xs">
            <thead className="bg-neutral-50 uppercase text-neutral-500">
              <tr>
                <th className="px-4 py-2">PO Number</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2 text-right">Net Total</th>
                <th className="px-4 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y font-mono">
              {data.openPurchaseOrders.map((po) => (
                <tr key={po.id}>
                  <td className="px-4 py-2 font-semibold">{po.poNumber}</td>
                  <td className="px-4 py-2">{po.status}</td>
                  <td className="px-4 py-2 text-right">
                    {fmtMinor(po.totalNetMinor, po.currency)}
                  </td>
                  <td className="space-x-3 px-4 py-2 text-right">
                    {(po.status === 'issued' ||
                      po.status === 'acknowledged' ||
                      po.status === 'partially_received') && (
                      <button
                        onClick={() =>
                          postAction(
                            `/api/v1/finance/pos/${po.id}/receive`,
                            {},
                            `Logged full receipt for ${po.poNumber} (ready for 3-way match).`
                          )
                        }
                        className="text-emerald-700 underline"
                      >
                        Mark Received
                      </button>
                    )}
                    <button
                      onClick={async () => {
                        const out = await postAction(
                          `/api/v1/finance/pos/${po.id}/rotate-portal-token`,
                          {},
                          `Rotated supplier portal link for ${po.poNumber}.`
                        );
                        if (out?.supplierPortalToken) {
                          setFreshPortalLink({
                            poNumber: po.poNumber,
                            path: `/o/${out.supplierPortalToken}`,
                          });
                        }
                      }}
                      className="underline"
                    >
                      Portal Link
                    </button>
                    {po.status === 'issued' && (
                      <button
                        onClick={() =>
                          postAction(
                            `/api/v1/finance/pos/${po.id}/cancel`,
                            { reason: 'Cancelled via finance dashboard' },
                            `PO ${po.poNumber} cancelled & encumbrance released.`
                          )
                        }
                        className="text-red-700 underline"
                      >
                        Cancel &amp; Release
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 5. Vendor Onboarding & IBAN Vault Desk */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-500">
              Vendors &amp; IBAN Verification ({vendors.length})
            </h2>
            <span
              className={`rounded px-2 py-0.5 font-mono text-[11px] ${
                activeAdminCount >= 2
                  ? 'bg-emerald-100 text-emerald-900'
                  : 'bg-amber-100 text-amber-900'
              }`}
            >
              {activeAdminCount >= 2
                ? `4-Eyes IBAN Guard active (${activeAdminCount} admins)`
                : 'Single-admin mode · Mint Backup Admin Key below for 4-eyes IBAN guard'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowVendorForm((v) => !v)}
            className="rounded border border-neutral-300 px-2.5 py-1 text-xs font-medium hover:bg-neutral-50"
          >
            {showVendorForm ? 'Close' : '+ Add Vendor'}
          </button>
        </div>

        {showVendorForm && (
          <div className="grid gap-2 rounded-lg border bg-neutral-50 p-4 md:grid-cols-5">
            <input
              placeholder="Legal Name (e.g. Acme GmbH)"
              value={newVendorName}
              onChange={(e) => setNewVendorName(e.target.value)}
              className="rounded border bg-white px-2.5 py-1.5 text-xs"
            />
            <input
              type="email"
              placeholder="Billing / Portal Email"
              value={newVendorEmail}
              onChange={(e) => setNewVendorEmail(e.target.value)}
              className="rounded border bg-white px-2.5 py-1.5 text-xs"
            />
            <input
              placeholder="VAT ID (e.g. DE298765432)"
              value={newVendorVat}
              onChange={(e) => setNewVendorVat(e.target.value)}
              className="rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
            />
            <input
              placeholder="Verified IBAN (ISO 13616)"
              value={newVendorIban}
              onChange={(e) => setNewVendorIban(e.target.value)}
              className="rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
            />
            <button
              type="button"
              onClick={handleCreateVendor}
              className="rounded bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              Save &amp; Verify
            </button>
          </div>
        )}
        <div className="divide-y rounded-lg border">
          {vendors.map((v) => {
            const vendorPending = pendingIbanChanges.filter((p) => p.vendorId === v.id);
            const isRotating = rotateVendorId === v.id;
            return (
            <div key={v.id} className="space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-sm font-semibold">{v.legalName}</span>{' '}
                  <span className="rounded bg-neutral-100 px-2 py-0.5 font-mono text-[11px] uppercase">
                    {v.status}
                  </span>
                  <p className="font-mono text-xs text-neutral-500">
                    VAT: {v.vatId ?? 'unset'} · IBAN:{' '}
                    {v.hasVerifiedIban
                      ? `AES-256-GCM verified (v${v.ibanVersion ?? 1})`
                      : 'missing'}{' '}
                    · {v.portalEmail}
                  </p>
                </div>
                {v.status === 'approved' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (isRotating) {
                          setRotateVendorId(null);
                        } else {
                          setRotateVendorId(v.id);
                          setRotateIbanInput('');
                          setRotateNoteInput('');
                        }
                      }}
                      className="rounded border border-amber-300 bg-amber-50/70 px-2.5 py-1 text-xs font-medium text-amber-950 hover:bg-amber-100"
                    >
                      {isRotating ? 'Close IBAN Change' : 'Rotate IBAN'}
                    </button>
                    <button
                      onClick={() =>
                        postAction(
                          `/api/v1/finance/vendors/${v.id}/block`,
                          {},
                          `Vendor ${v.legalName} blocked.`
                        )
                      }
                      className="rounded border border-red-300 px-2.5 py-1 text-xs text-red-700"
                    >
                      Block
                    </button>
                  </div>
                )}
              </div>

              {isRotating && v.status === 'approved' && (
                <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-xs">
                  <p className="text-[11px] text-amber-950">
                    {activeAdminCount >= 2
                      ? `4-Eyes active (${activeAdminCount} admin keys): submitting proposes the new IBAN (HTTP 202). A second distinct admin must independently confirm it within 24 hours.`
                      : 'Single-admin workspace: rotating a verified IBAN requires a phone callback verification note (≥ 8 chars), or mint a Backup Admin Key below for 4-eyes approval.'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <input
                      placeholder="New verified IBAN (ISO 13616)"
                      value={rotateIbanInput}
                      onChange={(e) => setRotateIbanInput(e.target.value)}
                      className="min-w-[230px] flex-1 rounded border bg-white px-2.5 py-1 font-mono text-xs"
                    />
                    <input
                      placeholder="Callback verification note (e.g. Verified with CFO +49...)"
                      value={rotateNoteInput}
                      onChange={(e) => setRotateNoteInput(e.target.value)}
                      className="min-w-[240px] flex-1 rounded border bg-white px-2.5 py-1 text-xs"
                    />
                    <button
                      type="button"
                      disabled={rotateIbanInput.trim().length < 15}
                      onClick={async () => {
                        const out = await postAction(
                          `/api/v1/finance/vendors/${v.id}/approve`,
                          {
                            iban: rotateIbanInput.trim(),
                            ...(rotateNoteInput.trim() ? { verificationNote: rotateNoteInput.trim() } : {}),
                          },
                          `Vendor ${v.legalName} IBAN rotated.`
                        );
                        if (out) {
                          setRotateIbanInput('');
                          setRotateNoteInput('');
                          setRotateVendorId(null);
                        }
                      }}
                      className="rounded bg-amber-900 px-3 py-1 font-medium text-white hover:bg-amber-950 disabled:opacity-40"
                    >
                      {activeAdminCount >= 2 ? 'Propose 4-Eyes Change' : 'Rotate IBAN'}
                    </button>
                  </div>
                </div>
              )}

              {vendorPending.map((prop) => (
                <div
                  key={prop.id}
                  className="space-y-2 rounded-lg border-2 border-amber-400 bg-amber-50 p-3 text-xs text-amber-950"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold">
                      4-Eyes IBAN Change Pending · New IBAN SHA-256:{' '}
                      <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px]">
                        {prop.newIbanHashPrefix}…
                      </code>
                    </div>
                    <span className="font-mono text-[11px] text-amber-900">
                      Proposed by {prop.proposedByLabel} · Expires{' '}
                      {new Date(prop.expiresAt).toLocaleString()}
                    </span>
                  </div>
                  {prop.reason && (
                    <p className="text-[11px] text-amber-900">
                      Proposer callback note: <strong>{prop.reason}</strong>
                    </p>
                  )}
                  {prop.canConfirm ? (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <input
                        placeholder="Independently verified IBAN (must match SHA-256)"
                        value={confirmIbanMap[prop.id] ?? ''}
                        onChange={(e) =>
                          setConfirmIbanMap((m) => ({ ...m, [prop.id]: e.target.value }))
                        }
                        className="min-w-[240px] flex-1 rounded border border-amber-300 bg-white px-2.5 py-1 font-mono text-xs"
                      />
                      <input
                        placeholder="2nd-eyes callback note (optional)"
                        value={confirmNoteMap[prop.id] ?? ''}
                        onChange={(e) =>
                          setConfirmNoteMap((m) => ({ ...m, [prop.id]: e.target.value }))
                        }
                        className="min-w-[180px] flex-1 rounded border border-amber-300 bg-white px-2.5 py-1 text-xs"
                      />
                      <button
                        type="button"
                        disabled={(confirmIbanMap[prop.id] ?? '').trim().length < 15}
                        onClick={async () => {
                          const out = await postAction(
                            `/api/v1/finance/vendors/${v.id}/approve`,
                            {
                              iban: (confirmIbanMap[prop.id] ?? '').trim(),
                              ...(confirmNoteMap[prop.id]?.trim()
                                ? { verificationNote: confirmNoteMap[prop.id].trim() }
                                : {}),
                            },
                            `4-Eyes confirmed: ${v.legalName} IBAN rotated.`
                          );
                          if (out) {
                            setConfirmIbanMap((m) => ({ ...m, [prop.id]: '' }));
                            setConfirmNoteMap((m) => ({ ...m, [prop.id]: '' }));
                          }
                        }}
                        className="rounded bg-emerald-800 px-3 py-1 font-semibold text-white hover:bg-emerald-900 disabled:opacity-40"
                      >
                        Confirm 4-Eyes IBAN Change
                      </button>
                    </div>
                  ) : (
                    <p className="font-mono text-[11px] text-amber-900">
                      Waiting for a second distinct admin key to confirm this exact IBAN (self-approval is blocked).
                    </p>
                  )}
                </div>
              ))}

              {v.status !== 'approved' && (
                <div className="flex flex-wrap gap-2">
                  <input
                    placeholder="Verified IBAN (ISO 13616)"
                    value={vendorIbanMap[v.id] ?? ''}
                    onChange={(e) =>
                      setVendorIbanMap((m) => ({ ...m, [v.id]: e.target.value }))
                    }
                    className="min-w-[240px] flex-1 rounded border px-2.5 py-1 font-mono text-xs"
                  />
                  <input
                    placeholder="VAT ID (optional)"
                    value={vendorVatMap[v.id] ?? v.vatId ?? ''}
                    onChange={(e) =>
                      setVendorVatMap((m) => ({ ...m, [v.id]: e.target.value }))
                    }
                    className="w-40 rounded border px-2.5 py-1 font-mono text-xs"
                  />
                  <button
                    onClick={() =>
                      postAction(
                        `/api/v1/finance/vendors/${v.id}/approve`,
                        {
                          ...(vendorIbanMap[v.id]?.trim()
                            ? { iban: vendorIbanMap[v.id].trim() }
                            : {}),
                          ...(vendorVatMap[v.id]?.trim()
                            ? { vatId: vendorVatMap[v.id].trim() }
                            : {}),
                        },
                        `Vendor ${v.legalName} approved with encrypted IBAN.`
                      )
                    }
                    className="rounded bg-emerald-700 px-3 py-1 text-xs font-medium text-white"
                  >
                    Verify IBAN &amp; Approve
                  </button>
                </div>
              )}
            </div>
            );
          })}
        </div>
      </section>

      {/* 6. Agent API Keys & Spend Guardrails */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-500">
          Agent API Keys &amp; Spend Policies ({agentKeys.length} keys · {agentPolicies.length}{' '}
          policies)
        </h2>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 px-3 py-2 text-xs text-emerald-950">
          <strong>Streamable HTTP MCP:</strong>{' '}
          <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px]">https://api.openpo.dev/v1/mcp</code>{' '}
          (16 workspace tools · <code>Authorization: Bearer opo_live_…</code>) · Keyless public MCP:{' '}
          <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px]">
            {isBelegHost ? 'https://api.openbeleg.de/v1/mcp/public' : 'https://api.openpo.dev/v1/mcp/public'}
          </code>{' '}
          ·{' '}
          <a href="/developers" className="font-semibold underline">
            MCP &amp; SDK docs →
          </a>
        </div>
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-neutral-50 p-3">
          <input
            placeholder="Agent ID (e.g. ops-agent-2)"
            value={newAgentId}
            onChange={(e) => setNewAgentId(e.target.value)}
            className="w-56 rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
          />
          <select
            value={scopePreset}
            onChange={(e) => setScopePreset(e.target.value as 'full' | 'requester' | 'readonly')}
            className="rounded border bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="full">Full operational (mcp:read + mcp:write)</option>
            <option value="requester">Requester only (budget:read, vendor:read, req:write)</option>
            <option value="readonly">Read-only analyst (budget:read, vendor:read)</option>
          </select>
          <button
            disabled={newAgentId.trim().length < 2}
            onClick={handleMintAgentKey}
            className="rounded bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
          >
            Mint Agent Key
          </button>
        </div>

        {data.currentRole === 'owner' && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3">
            <span className="text-xs font-semibold text-amber-950">Backup Admin Key:</span>
            <input
              placeholder="Label (e.g. cfo-recovery)"
              value={backupAdminLabel}
              onChange={(e) => setBackupAdminLabel(e.target.value)}
              className="rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
            />
            <select
              value={backupAdminRole}
              onChange={(e) => setBackupAdminRole(e.target.value as 'finance_admin' | 'owner')}
              className="rounded border bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="finance_admin">finance_admin (daily ops)</option>
              <option value="owner">owner (full lockout recovery)</option>
            </select>
            <button
              disabled={backupAdminLabel.trim().length < 2}
              onClick={handleMintBackupAdminKey}
              className="rounded bg-amber-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-950 disabled:opacity-40"
            >
              Mint Backup Admin Key
            </button>
          </div>
        )}

        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-left text-xs">
            <thead className="bg-neutral-50 uppercase text-neutral-500">
              <tr>
                <th className="px-4 py-2">Prefix</th>
                <th className="px-4 py-2">Agent / Role</th>
                <th className="px-4 py-2">Scopes</th>
                <th className="px-4 py-2 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y font-mono">
              {agentKeys.map((k) => (
                <tr key={k.id}>
                  <td className="px-4 py-2">{k.keyPrefix}…</td>
                  <td className="px-4 py-2">
                    {k.agentId} ({k.role})
                  </td>
                  <td className="px-4 py-2">{k.scopes.join(', ')}</td>
                  <td className="px-4 py-2 text-right">
                    {k.revokedAt ? (
                      <span className="text-neutral-400">revoked</span>
                    ) : k.role !== 'owner' ? (
                      <button
                        onClick={() =>
                          postAction(
                            `/api/v1/finance/agent-keys/${k.id}/revoke`,
                            {},
                            `Revoked key ${k.keyPrefix}….`
                          )
                        }
                        className="text-red-700 underline"
                      >
                        Revoke
                      </button>
                    ) : (
                      <span className="text-emerald-700">active</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 7. Upcoming Contract Renewal Traps (60-Day Watchdog) */}
      {data.upcomingRenewals.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-500">
            Upcoming Renewal Traps ({data.upcomingRenewals.length})
          </h2>
          <div className="divide-y rounded-lg border border-amber-200 bg-amber-50/40">
            {data.upcomingRenewals.map((r) => (
              <div
                key={r.contractId}
                className="flex flex-wrap items-center justify-between gap-2 p-3 font-mono text-xs"
              >
                <span className="font-semibold">{r.vendorName}</span>
                <span>
                  {r.annualValueFormatted} {data.workspace.baseCurrency}/yr · Renews{' '}
                  {r.renewalDate} · Cancel by <strong>{r.cancelByDate}</strong>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
      {/* 7b. Immutable Audit Journal (audit_events) */}
      {auditEvents.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-500">
            Immutable Audit Journal ({auditEvents.length})
          </h2>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-left text-xs">
              <thead className="bg-neutral-50 uppercase text-neutral-500">
                <tr>
                  <th className="px-4 py-2">Time (UTC)</th>
                  <th className="px-4 py-2">Action</th>
                  <th className="px-4 py-2">Target</th>
                  <th className="px-4 py-2">Note / Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y font-mono">
                {auditEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td className="whitespace-nowrap px-4 py-2 text-neutral-500">
                      {new Date(ev.createdAt).toISOString().replace('T', ' ').slice(0, 19)}
                    </td>
                    <td className="px-4 py-2 font-semibold text-neutral-900">{ev.action}</td>
                    <td className="px-4 py-2 text-neutral-600">
                      {ev.targetType}
                      {ev.targetId ? `:${ev.targetId.slice(0, 8)}` : ''}
                    </td>
                    <td className="px-4 py-2 font-sans text-neutral-700">{ev.reason ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 8. Self-Serve Velocity Policies, Encrypted Slack/Telegram Alerts, Renewal Contracts & Timezone */}
      {showSettingsDesk && (
        <section className="space-y-6 rounded-xl border bg-neutral-50 p-5">
          <div className="flex items-center justify-between border-b pb-3">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-800">
              Self-Serve Workspace Settings, Guardrails &amp; Alerts
            </h2>
            <button
              type="button"
              onClick={() => setShowSettingsDesk(false)}
              className="rounded border bg-white px-2.5 py-1 text-xs"
            >
              Close
            </button>
          </div>

          {/* Anti-Smurfing Velocity Policy */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase text-neutral-600">
              Anti-Smurfing Agent Spend Policy (Single PO / 24h / 7d Same-Vendor)
            </h3>
            <div className="grid gap-2 md:grid-cols-6">
              <input
                placeholder="Agent ID"
                value={policyAgentId}
                onChange={(e) => setPolicyAgentId(e.target.value)}
                className="rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
              />
              <input
                placeholder="Max Single PO"
                value={policySinglePo}
                onChange={(e) => setPolicySinglePo(e.target.value)}
                className="rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
              />
              <input
                placeholder="Max Rolling 24h"
                value={policy24h}
                onChange={(e) => setPolicy24h(e.target.value)}
                className="rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
              />
              <input
                placeholder="Max 7d / Vendor"
                value={policy7dVendor}
                onChange={(e) => setPolicy7dVendor(e.target.value)}
                className="rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
              />
              <input
                placeholder="Cost Centers (CSV)"
                value={policyCenters}
                onChange={(e) => setPolicyCenters(e.target.value)}
                className="rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
              />
              <button
                type="button"
                onClick={handleSaveVelocityPolicy}
                className="rounded bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white"
              >
                Save Policy
              </button>
            </div>
          </div>

          {/* Encrypted Slack / Telegram Alerts */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase text-neutral-600">
              Slack / Telegram Approval &amp; Renewal Watchdog Channel (AES-256-GCM Encrypted)
            </h3>
            <div className="grid gap-2 md:grid-cols-4">
              <select
                value={alertChannelType}
                onChange={(e) => setAlertChannelType(e.target.value as 'slack' | 'telegram')}
                className="rounded border bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="slack">Slack Bot</option>
                <option value="telegram">Telegram Bot</option>
              </select>
              <input
                placeholder={alertChannelType === 'slack' ? 'Slack Channel ID (C01...)' : 'Telegram Chat ID'}
                value={alertTargetId}
                onChange={(e) => setAlertTargetId(e.target.value)}
                className="rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
              />
              <input
                type="password"
                placeholder="Bot Token (stored encrypted)"
                value={alertBotToken}
                onChange={(e) => setAlertBotToken(e.target.value)}
                className="rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
              />
              <button
                type="button"
                onClick={handleSaveAlertChannel}
                className="rounded bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white"
              >
                Save Encrypted Channel
              </button>
            </div>
          </div>

          {/* Register 60-Day Renewal-Trap Watchdog Contract */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase text-neutral-600">
              Register SaaS Contract (60-Day Renewal-Trap Watchdog)
            </h3>
            <div className="grid gap-2 md:grid-cols-5">
              <select
                value={contractVendorId || vendors[0]?.id || ''}
                onChange={(e) => setContractVendorId(e.target.value)}
                className="rounded border bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">Select vendor…</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.legalName}
                  </option>
                ))}
              </select>
              <input
                placeholder="Annual Value (e.g. 12000.00)"
                value={contractAnnualEur}
                onChange={(e) => setContractAnnualEur(e.target.value)}
                className="rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
              />
              <input
                type="date"
                value={contractRenewalDate}
                onChange={(e) => setContractRenewalDate(e.target.value)}
                className="rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
              />
              <input
                placeholder="Notice days (e.g. 30)"
                value={contractNoticeDays}
                onChange={(e) => setContractNoticeDays(e.target.value)}
                className="rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
              />
              <button
                type="button"
                onClick={handleAddRenewalContract}
                className="rounded bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white"
              >
                Track Renewal
              </button>
            </div>
          </div>

          {/* Workspace IANA Fiscal Timezone */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase text-neutral-600">
              Workspace Fiscal-Year IANA Timezone
            </h3>
            <div className="flex flex-wrap gap-2">
              <input
                value={wsTimezoneInput}
                onChange={(e) => setWsTimezoneInput(e.target.value)}
                placeholder="Europe/Berlin"
                className="w-60 rounded border bg-white px-2.5 py-1.5 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() =>
                  postAction(
                    '/api/v1/finance/workspace',
                    { timezone: wsTimezoneInput.trim() },
                    `Workspace timezone updated to ${wsTimezoneInput.trim()}.`,
                    'PUT'
                  )
                }
                className="rounded bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white"
              >
                Update Timezone
              </button>
            </div>
          </div>

          {/* Recorded Legal Consent & Self-Service Workspace Erasure (Wave A1 + A6) */}
          <div className="space-y-3 border-t border-neutral-200 pt-4">
            <h3 className="text-xs font-semibold uppercase text-neutral-600">
              Legal Consent &amp; Self-Service Workspace Erasure (Terms § 7 / DPA § 7)
            </h3>
            <p className="font-mono text-xs text-neutral-700">
              {data.legalConsent
                ? `Accepted Terms ${data.legalConsent.termsVersion} & DPA ${data.legalConsent.dpaVersion} on ${new Date(
                    data.legalConsent.acceptedAt
                  ).toLocaleString()}`
                : 'No Terms/DPA click-wrap acceptance recorded yet for this workspace.'}
            </p>
            {data.currentRole === 'owner' && (
              <div className="rounded-lg border border-red-200 bg-red-50/60 p-3 space-y-2">
                <p className="text-xs text-red-900">
                  <strong>Permanent self-service deletion:</strong> Export any needed DATEV/JSON records first.
                  Production database records are erased immediately; encrypted off-host backups expire within 30 days.
                  Active paid Stripe subscriptions must be cancelled in the Stripe billing portal first.
                </p>
                <div className="flex flex-wrap gap-2">
                  <input
                    value={deleteConfirmName}
                    onChange={(e) => setDeleteConfirmName(e.target.value)}
                    placeholder={`Type "${data.workspace.name}" to confirm`}
                    className="w-64 rounded border border-red-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                  />
                  <button
                    type="button"
                    disabled={deleteBusy || deleteConfirmName.trim() !== data.workspace.name.trim()}
                    onClick={handleDeleteWorkspace}
                    className="rounded bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {deleteBusy ? 'Deleting…' : 'Delete workspace permanently'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      )}
      </main>
      <SiteFooter locale="en" brand={isBelegHost ? 'openbeleg' : 'openpo'} />
    </div>
  );
}
