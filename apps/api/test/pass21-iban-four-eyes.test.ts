import { describe, it, expect } from 'vitest';
import { createFinanceAdminRouter, type HumanAdminPrincipal } from '../src/routes/finance-admin';
import * as schema from '@openpo/db';
import { sha256Iban } from '@openpo/einvoice';

const MASTER_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const IBAN_OLD = 'DE89370400440532013000';
const IBAN_NEW = 'DE02120300000000202051';

interface MockState {
  vendor: {
    id: string;
    workspaceId: string;
    legalName: string;
    vatId: string | null;
    ibanHash: string | null;
    ibanEncrypted: Buffer | null;
    ibanVersion: number;
    bic: string | null;
    paymentTermsDays: number;
    status: string;
  };
  activeAdminIds: string[];
  auditEvents: Array<{
    workspaceId: string;
    actorType: string;
    actorId: string;
    action: string;
    targetType: string;
    targetId: string;
    reason?: string | null;
    metadataJson?: Record<string, unknown>;
    createdAt: Date;
  }>;
}

function makeMockDb(state: MockState) {
  const tx = {
    select() {
      let table: unknown = null;
      const chain: any = {
        from(t: unknown) {
          table = t;
          return chain;
        },
        where() {
          return chain;
        },
        orderBy() {
          return chain;
        },
        limit() {
          return chain;
        },
        for() {
          return Promise.resolve([state.vendor]);
        },
        then(resolve: (v: unknown) => void, reject: (e: unknown) => void) {
          if (table === schema.apiKeys) {
            return Promise.resolve(state.activeAdminIds.map((id) => ({ id }))).then(resolve, reject);
          }
          if (table === schema.auditEvents) {
            // Return proposals from any OTHER actor (simulate DB WHERE actorId != current)
            const rows = [...state.auditEvents]
              .filter((e) => e.action === 'vendor.iban_change_proposed')
              .reverse();
            return Promise.resolve(rows).then(resolve, reject);
          }
          return Promise.resolve([state.vendor]).then(resolve, reject);
        },
      };
      return chain;
    },
    insert(table: unknown) {
      return {
        values(val: any) {
          if (table === schema.auditEvents) {
            state.auditEvents.push({ ...val, createdAt: new Date() });
          }
          return Promise.resolve([]);
        },
      };
    },
    update() {
      return {
        set(vals: any) {
          return {
            where() {
              return {
                returning() {
                  Object.assign(state.vendor, vals);
                  return Promise.resolve([state.vendor]);
                },
              };
            },
          };
        },
      };
    },
  };

  return {
    transaction<T>(fn: (t: any) => Promise<T>): Promise<T> {
      return fn(tx);
    },
  } as any;
}

function makeStatefulMockDb(state: MockState, currentActorRef: { id: string }) {
  const base = makeMockDb(state);
  const origTx = base.transaction.bind(base);
  base.transaction = (fn: any) =>
    origTx((tx: any) => {
      const origSelect = tx.select.bind(tx);
      tx.select = () => {
        const ch = origSelect();
        const origFrom = ch.from.bind(ch);
        let tbl: unknown = null;
        ch.from = (t: unknown) => {
          tbl = t;
          return origFrom(t);
        };
        ch.then = (resolve: any, reject: any) => {
          if (tbl === schema.apiKeys) {
            return Promise.resolve(state.activeAdminIds.map((id) => ({ id }))).then(resolve, reject);
          }
          if (tbl === schema.auditEvents) {
            const rows = [...state.auditEvents]
              .filter(
                (e) =>
                  e.action === 'vendor.iban_change_proposed' &&
                  e.actorId !== currentActorRef.id
              )
              .reverse();
            return Promise.resolve(rows).then(resolve, reject);
          }
          return Promise.resolve([state.vendor]).then(resolve, reject);
        };
        return ch;
      };
      return fn(tx);
    });
  return base;
}

describe('Pass 21 — 4-eyes vendor IBAN rotation guard', () => {
  it('blocks silent IBAN rotation in a single-admin workspace without callback note, then allows with note', async () => {
    const actorRef = { id: 'admin-1' };
    const state: MockState = {
      vendor: {
        id: 'vendor-1',
        workspaceId: 'ws-1',
        legalName: 'Nordstern GmbH',
        vatId: 'DE298765432',
        ibanHash: sha256Iban(IBAN_OLD),
        ibanEncrypted: Buffer.from('enc'),
        ibanVersion: 1,
        bic: null,
        paymentTermsDays: 14,
        status: 'approved',
      },
      activeAdminIds: ['admin-1'],
      auditEvents: [],
    };
    const router = createFinanceAdminRouter({
      db: makeStatefulMockDb(state, actorRef),
      masterKeyHex: MASTER_KEY,
      authenticateHuman: async (): Promise<HumanAdminPrincipal> => ({
        workspaceId: 'ws-1',
        userId: actorRef.id,
        role: 'owner',
      }),
    });

    const denied = await router.request('/api/v1/finance/vendors/vendor-1/approve', {
      method: 'POST',
      headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
      body: JSON.stringify({ iban: IBAN_NEW }),
    });
    expect(denied.status).toBe(400);
    expect((await denied.json()).error).toBe('IBAN_ROTATION_REQUIRES_CALLBACK_NOTE');
    expect(state.vendor.ibanVersion).toBe(1);

    const allowed = await router.request('/api/v1/finance/vendors/vendor-1/approve', {
      method: 'POST',
      headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
      body: JSON.stringify({
        iban: IBAN_NEW,
        verificationNote: 'Callback verified with CFO Frau Hartmann +49 40 55501920',
      }),
    });
    expect(allowed.status).toBe(200);
    expect(state.vendor.ibanVersion).toBe(2);
    expect(state.vendor.ibanHash).toBe(sha256Iban(IBAN_NEW));
  });

  it('enforces strict 4-eyes approval when >= 2 active admin keys exist (blocks self-approval, commits on 2nd admin)', async () => {
    const actorRef = { id: 'admin-1' };
    const state: MockState = {
      vendor: {
        id: 'vendor-2',
        workspaceId: 'ws-1',
        legalName: 'Rheinwerk AG',
        vatId: 'DE123456789',
        ibanHash: sha256Iban(IBAN_OLD),
        ibanEncrypted: Buffer.from('enc'),
        ibanVersion: 1,
        bic: null,
        paymentTermsDays: 30,
        status: 'approved',
      },
      activeAdminIds: ['admin-1', 'admin-2'],
      auditEvents: [],
    };
    const router = createFinanceAdminRouter({
      db: makeStatefulMockDb(state, actorRef),
      masterKeyHex: MASTER_KEY,
      authenticateHuman: async (): Promise<HumanAdminPrincipal> => ({
        workspaceId: 'ws-1',
        userId: actorRef.id,
        role: 'owner',
      }),
    });

    // Step 1: Admin 1 proposes rotation -> 202 pending, IBAN untouched
    const step1 = await router.request('/api/v1/finance/vendors/vendor-2/approve', {
      method: 'POST',
      headers: { authorization: 'Bearer a1', 'content-type': 'application/json' },
      body: JSON.stringify({ iban: IBAN_NEW, verificationNote: 'Phone check #1' }),
    });
    expect(step1.status).toBe(202);
    const body1 = await step1.json();
    expect(body1.pendingSecondApproval).toBe(true);
    expect(state.vendor.ibanHash).toBe(sha256Iban(IBAN_OLD));
    expect(state.vendor.ibanVersion).toBe(1);

    // Step 2: Admin 1 tries to self-approve -> STILL 202, IBAN untouched!
    const selfRetry = await router.request('/api/v1/finance/vendors/vendor-2/approve', {
      method: 'POST',
      headers: { authorization: 'Bearer a1', 'content-type': 'application/json' },
      body: JSON.stringify({ iban: IBAN_NEW, verificationNote: 'Self retry' }),
    });
    expect(selfRetry.status).toBe(202);
    expect(state.vendor.ibanHash).toBe(sha256Iban(IBAN_OLD));

    // Step 3: Distinct Admin 2 confirms exact same IBAN -> 200 committed with 4-eyes audit metadata!
    actorRef.id = 'admin-2';
    const step3 = await router.request('/api/v1/finance/vendors/vendor-2/approve', {
      method: 'POST',
      headers: { authorization: 'Bearer a2', 'content-type': 'application/json' },
      body: JSON.stringify({ iban: IBAN_NEW, verificationNote: 'Second admin verified' }),
    });
    expect(step3.status).toBe(200);
    const body3 = await step3.json();
    expect(body3.fourEyesConfirmed).toBe(true);
    expect(body3.proposedBy).toBe('admin-1');
    expect(state.vendor.ibanHash).toBe(sha256Iban(IBAN_NEW));
    expect(state.vendor.ibanVersion).toBe(2);
    expect(state.auditEvents.some((e) => e.action === 'vendor.iban_rotated')).toBe(true);
  });

  it('surfaces active 4-eyes pending IBAN proposals in GET /api/v1/finance/overview without leaking raw IBAN', async () => {
    const actorRef = { id: 'admin-1' };
    const proposedHash = sha256Iban(IBAN_NEW);
    const vendor = {
      id: 'vendor-3',
      workspaceId: 'ws-1',
      legalName: 'Alpenwerk GmbH',
      vatId: 'DE298765432',
      status: 'approved',
      paymentTermsDays: 30,
      portalEmail: 'ap@alpenwerk.example',
      ibanVersion: 1,
      hasVerifiedIban: true,
      createdAt: new Date(),
    };
    const keys = [
      { id: 'admin-1', keyPrefix: 'opo_admin_1', agentId: 'finance-owner', requesterType: 'human', role: 'owner', scopes: ['mcp:admin'], revokedAt: null, lastUsedAt: null, createdAt: new Date() },
      { id: 'admin-2', keyPrefix: 'opo_admin_2', agentId: 'cfo-backup', requesterType: 'human', role: 'finance_admin', scopes: ['mcp:admin'], revokedAt: null, lastUsedAt: null, createdAt: new Date() },
    ];
    const proposals = [
      {
        id: 101n,
        actorId: 'admin-1',
        targetId: 'vendor-3',
        reason: 'Phone callback verified',
        metadataJson: {
          legalName: 'Alpenwerk GmbH',
          newIbanHashPrefix: proposedHash.slice(0, 12),
          newIbanHash: proposedHash,
          baseIbanVersion: 1,
        },
        createdAt: new Date(),
      },
      {
        // Stale proposal from older ibanVersion=0 must be filtered out
        id: 99n,
        actorId: 'admin-2',
        targetId: 'vendor-3',
        reason: 'Old version',
        metadataJson: {
          legalName: 'Alpenwerk GmbH',
          newIbanHashPrefix: '000000000000',
          newIbanHash: '0'.repeat(64),
          baseIbanVersion: 0,
        },
        createdAt: new Date(),
      },
    ];

    let auditSelectCount = 0;
    const mockOverviewDb: any = {
      query: {
        workspaces: {
          findFirst: async () => ({
            id: 'ws-1',
            name: 'Overview Test GmbH',
            planTier: 'growth',
            baseCurrency: 'EUR',
            timezone: 'Europe/Berlin',
            isDemo: false,
            expiresAt: null,
            autoApproveMaxMinor: 25000n,
          }),
        },
      },
      select(cols?: any) {
        let tbl: unknown = null;
        const ch: any = {
          from(t: unknown) {
            tbl = t;
            return ch;
          },
          leftJoin() {
            return ch;
          },
          innerJoin() {
            return ch;
          },
          where() {
            return ch;
          },
          orderBy() {
            return ch;
          },
          limit() {
            return ch;
          },
          then(resolve: any, reject: any) {
            if (tbl === schema.vendors) return Promise.resolve([vendor]).then(resolve, reject);
            if (tbl === schema.apiKeys) return Promise.resolve(keys).then(resolve, reject);
            if (tbl === schema.inboundInvoices && cols && 'count' in cols) {
              return Promise.resolve([{ count: 3 }]).then(resolve, reject);
            }
            if (tbl === schema.auditEvents) {
              auditSelectCount += 1;
              if (cols && 'metadataJson' in cols) {
                return Promise.resolve(proposals).then(resolve, reject);
              }
              return Promise.resolve([]).then(resolve, reject);
            }
            return Promise.resolve([]).then(resolve, reject);
          },
        };
        return ch;
      },
      transaction(fn: any) {
        return fn(mockOverviewDb);
      },
    };

    const router = createFinanceAdminRouter({
      db: mockOverviewDb,
      masterKeyHex: MASTER_KEY,
      authenticateHuman: async (): Promise<HumanAdminPrincipal> => ({
        workspaceId: 'ws-1',
        userId: actorRef.id,
        role: 'owner',
      }),
    });

    // Admin 1 sees their own proposal with canConfirm=false
    const res1 = await router.request('/api/v1/finance/overview', {
      headers: { authorization: 'Bearer a1' },
    });
    expect(res1.status).toBe(200);
    const ov1 = await res1.json();
    expect(ov1.activeAdminCount).toBe(2);
    expect(ov1.readyForAccountingExportCount).toBe(3);
    expect(ov1.pendingIbanChanges).toHaveLength(1);
    expect(ov1.pendingIbanChanges[0].proposedByLabel).toBe('finance-owner');
    expect(ov1.pendingIbanChanges[0].newIbanHashPrefix).toBe(proposedHash.slice(0, 12));
    expect(ov1.pendingIbanChanges[0].canConfirm).toBe(false);
    expect(JSON.stringify(ov1.pendingIbanChanges)).not.toContain(IBAN_NEW);
    expect(JSON.stringify(ov1.pendingIbanChanges)).not.toContain(proposedHash);

    // Admin 2 sees the same pending proposal with canConfirm=true
    actorRef.id = 'admin-2';
    const res2 = await router.request('/api/v1/finance/overview', {
      headers: { authorization: 'Bearer a2' },
    });
    const ov2 = await res2.json();
    expect(ov2.pendingIbanChanges).toHaveLength(1);
    expect(ov2.pendingIbanChanges[0].canConfirm).toBe(true);
    expect(auditSelectCount).toBeGreaterThanOrEqual(2);
  });
});
