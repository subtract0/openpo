import postgres from 'postgres';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';
import {
  markRenewalContractsAlerted,
  purgeExpiredDemoWorkspaces,
  purgeExpiredEnterpriseInquiries,
  scanUpcomingRenewalTraps,
} from '@openpo/core';
import { sendWorkspaceAlert } from '../services/notifier';

async function runWatchdog() {
  const masterKeyHex = process.env.OPENPO_MASTER_KEY_HEX ?? '';
  if (masterKeyHex.length !== 64) {
    throw new Error('OPENPO_MASTER_KEY_HEX must be 64 hex chars');
  }
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) throw new Error('Missing DATABASE_URL');

  const sqlClient = postgres(dbUrl, { max: 4 });
  const db = drizzle(sqlClient, { schema });

  try {
    const purgedDemos = await purgeExpiredDemoWorkspaces(db, 100);
    if (purgedDemos > 0) {
      console.log(`[renewal-watchdog] purged ${purgedDemos} expired demo sandbox workspace(s).`);
    }
    const purgedInquiries = await purgeExpiredEnterpriseInquiries(db, 180).catch(() => 0);
    if (purgedInquiries > 0) {
      console.log(`[renewal-watchdog] purged ${purgedInquiries} enterprise inquiry record(s) > 180d.`);
    }

    const allWorkspaces = await db
      .select({
        id: schema.workspaces.id,
        name: schema.workspaces.name,
        currency: schema.workspaces.baseCurrency,
      })
      .from(schema.workspaces)
      .where(eq(schema.workspaces.isDemo, false));

    let totalAlerts = 0;
    let failedWorkspaces = 0;
    for (const ws of allWorkspaces) {
      try {
        // Respect 7-day cooldown while deferring lastAlertedAt stamp until dispatch succeeds
        const traps = await scanUpcomingRenewalTraps(db, ws.id, 60, {
          respectCooldown: true,
          markAlerted: false,
        });
        if (traps.length === 0) continue;

        const sent = await sendWorkspaceAlert(db, {
          workspaceId: ws.id,
          masterKeyHex,
          title: `Renewal-Trap Watchdog (${ws.name}) — ${traps.length} contract(s) approaching notice deadline`,
          bodyLines: traps.map(
            (t) =>
              `• ${t.vendorName}: ${t.annualValueFormatted} ${ws.currency.trim()}/yr | Renews ${t.renewalDate} | Cancel by ${t.cancelByDate}`
          ),
        });
        if (sent > 0) {
          await markRenewalContractsAlerted(
            db,
            ws.id,
            traps.map((t) => t.contractId)
          );
          totalAlerts += traps.length;
        }
      } catch (wsErr) {
        failedWorkspaces += 1;
        console.error(`[renewal-watchdog] workspace ${ws.id} failed:`, wsErr);
      }
    }

    console.log(
      `[renewal-watchdog] scanned ${allWorkspaces.length} workspaces, dispatched ${totalAlerts} alert(s), failed=${failedWorkspaces}.`
    );
  } finally {
    await sqlClient.end({ timeout: 5 });
  }
}

runWatchdog().catch((err) => {
  console.error('[renewal-watchdog] failed:', err);
  process.exit(1);
});
