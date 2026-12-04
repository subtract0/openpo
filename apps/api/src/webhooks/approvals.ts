import crypto from 'node:crypto';
import { Hono } from 'hono';
import { and, eq } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';
import { approveAndIssueRequisitionV2, verifyAuthorizedApprover } from '@openpo/core';
import {
  resolveWorkspaceChannelBotToken,
  sendWorkspaceApprovalCard,
  type WorkspaceApprovalCardInput,
} from '../services/notifier';

export type ApprovalCardPayload = WorkspaceApprovalCardInput;

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Multi-tenant approval card dispatcher (uses encrypted workspace_notification_channels,
 * with single-tenant .env fallback for self-hosted deployments).
 */
export async function dispatchApprovalCard(
  db: PostgresJsDatabase<typeof schema>,
  masterKeyHex: string,
  card: ApprovalCardPayload
): Promise<number> {
  return sendWorkspaceApprovalCard(db, masterKeyHex, card);
}

async function resolveRequisitionDecision(
  db: PostgresJsDatabase<typeof schema>,
  params: {
    requisitionId: string;
    channel: 'slack' | 'telegram';
    externalUserId: string;
    decision: 'approve' | 'reject';
  }
) {
  const [req] = await db
    .select()
    .from(schema.requisitions)
    .where(eq(schema.requisitions.id, params.requisitionId))
    .limit(1);

  if (!req) return { outcome: 'not_found' as const };
  if (req.status !== 'pending_approval') {
    return { outcome: 'already_resolved' as const, workspaceId: req.workspaceId };
  }

  // Pass 1 Fix #6 & Pass 3 Fix #5: Verify human clicker against workspace_approvers before mutation
  const authz = await verifyAuthorizedApprover(db, {
    workspaceId: req.workspaceId,
    channel: params.channel,
    externalUserId: params.externalUserId,
    reqTotalMinor: req.totalNetMinor,
  });

  if (!authz.authorized || !authz.userId) {
    return {
      outcome: 'unauthorized' as const,
      workspaceId: req.workspaceId,
      reason: authz.reason ?? 'UNAUTHORIZED_APPROVER',
    };
  }

  if (params.decision === 'approve') {
    try {
      // Pass 7 Fix #2: Atomic single-transaction approval + PO issuance (no stuck 'approved' state)
      const po = await approveAndIssueRequisitionV2(db, {
        workspaceId: req.workspaceId,
        requisitionId: req.id,
        approverUserId: authz.userId,
      });
      return {
        outcome: 'approved' as const,
        workspaceId: req.workspaceId,
        poNumber: po.poNumber,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PO_ISSUE_FAILED';
      if (msg === 'REQUISITION_ALREADY_RESOLVED_OR_NOT_FOUND') {
        return { outcome: 'already_resolved' as const, workspaceId: req.workspaceId };
      }
      return {
        outcome: 'blocked' as const,
        workspaceId: req.workspaceId,
        reason: msg,
      };
    }
  }

  const [updated] = await db
    .update(schema.requisitions)
    .set({
      status: 'rejected',
      approvedByUserId: authz.userId,
      approvedAt: new Date(),
    })
    .where(
      and(
        eq(schema.requisitions.id, req.id),
        eq(schema.requisitions.workspaceId, req.workspaceId),
        eq(schema.requisitions.status, 'pending_approval')
      )
    )
    .returning();

  if (!updated) {
    return { outcome: 'already_resolved' as const, workspaceId: req.workspaceId };
  }

  return {
    outcome: 'rejected' as const,
    workspaceId: updated.workspaceId,
    poNumber: null,
  };
}

export function createApprovalWebhookRouter(
  db: PostgresJsDatabase<typeof schema>,
  masterKeyHex = ''
) {
  const router = new Hono();

  // ── Slack Interactivity Endpoint ──────────────────────────────────────────
  router.post('/webhooks/slack/actions', async (c) => {
    const signingSecret = process.env.SLACK_SIGNING_SECRET;
    if (!signingSecret) return c.text('Slack signing secret not configured', 503);

    const rawBody = await c.req.text();
    const ts = c.req.header('x-slack-request-timestamp') ?? '';
    const sig = c.req.header('x-slack-signature') ?? '';
    const tsNum = Number(ts);
    if (!ts || !Number.isFinite(tsNum) || Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) {
      return c.text('Stale Slack timestamp', 401);
    }

    const expected = `v0=${crypto
      .createHmac('sha256', signingSecret)
      .update(`v0:${ts}:${rawBody}`)
      .digest('hex')}`;
    if (!timingSafeEqualStr(expected, sig)) {
      return c.text('Invalid Slack signature', 401);
    }

    const payloadStr = new URLSearchParams(rawBody).get('payload');
    if (!payloadStr) return c.text('Missing payload', 400);

    const payload = JSON.parse(payloadStr) as {
      user: { id: string; username?: string };
      response_url?: string;
      actions: Array<{ action_id: string; value: string }>;
    };
    const action = payload.actions?.[0];
    if (!action?.value) return c.text('Missing action', 400);
    if (action.action_id !== 'openpo_approve' && action.action_id !== 'openpo_reject') {
      return c.text('Unsupported action_id', 400);
    }

    const decision = action.action_id === 'openpo_approve' ? 'approve' : 'reject';
    const result = await resolveRequisitionDecision(db, {
      requisitionId: action.value,
      channel: 'slack',
      externalUserId: payload.user.id,
      decision,
    });

    const keepOriginalCard = result.outcome === 'unauthorized' || result.outcome === 'blocked';
    const summaryText =
      result.outcome === 'not_found'
        ? 'Requisition not found.'
        : result.outcome === 'already_resolved'
          ? 'This requisition was already resolved.'
          : result.outcome === 'unauthorized'
            ? `Action blocked for <@${payload.user.id}>: ${result.reason}`
            : result.outcome === 'blocked'
              ? `Could not issue PO: ${result.reason}`
              : result.outcome === 'approved'
                ? `Approved by <@${payload.user.id}> — Issued *${result.poNumber}*`
                : `Rejected by <@${payload.user.id}>`;

    if (payload.response_url && payload.response_url.startsWith('https://hooks.slack.com/')) {
      await fetch(payload.response_url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          replace_original: !keepOriginalCard,
          response_type: keepOriginalCard ? 'ephemeral' : 'in_channel',
          text: summaryText,
        }),
      });
    }

    return c.json({ ok: true });
  });

  // ── Telegram Callback Query Webhook ───────────────────────────────────────
  router.post('/webhooks/telegram', async (c) => {
    const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET ?? '';
    const receivedSecret = c.req.header('x-telegram-bot-api-secret-token') ?? '';
    if (!expectedSecret || !timingSafeEqualStr(expectedSecret, receivedSecret)) {
      return c.text('Unauthorized Telegram webhook', 401);
    }

    const update = await c.req.json<{
      callback_query?: {
        id: string;
        from: { id: number; username?: string };
        data?: string;
        message?: { chat: { id: number }; message_id: number; text?: string };
      };
    }>();

    const cq = update.callback_query;
    if (!cq?.data) return c.json({ ok: true });

    const [verb, requisitionId] = cq.data.split(':');
    if ((verb !== 'approve' && verb !== 'reject') || !requisitionId) {
      return c.json({ ok: true });
    }

    const result = await resolveRequisitionDecision(db, {
      requisitionId,
      channel: 'telegram',
      externalUserId: String(cq.from.id),
      decision: verb,
    });

    const actor = cq.from.username ? `@${cq.from.username}` : String(cq.from.id);
    const keepTgMessage = result.outcome === 'unauthorized' || result.outcome === 'blocked';
    const statusLine =
      result.outcome === 'not_found'
        ? 'Requisition not found'
        : result.outcome === 'already_resolved'
          ? 'Already resolved'
          : result.outcome === 'unauthorized'
            ? `Unauthorized (${result.reason})`
            : result.outcome === 'blocked'
              ? `Blocked (${result.reason})`
              : result.outcome === 'approved'
                ? `Approved by ${actor} — Issued ${result.poNumber}`
                : `Rejected by ${actor}`;

    const botToken =
      'workspaceId' in result && result.workspaceId && masterKeyHex.length === 64
        ? await resolveWorkspaceChannelBotToken(db, result.workspaceId, 'telegram', masterKeyHex)
        : (process.env.TELEGRAM_BOT_TOKEN ?? null);

    if (botToken) {
      await fetch(`https://api.telegram.org/bot${botToken}/answerCallbackQuery`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          callback_query_id: cq.id,
          text: statusLine.slice(0, 195),
          show_alert: keepTgMessage,
        }),
      });
      if (cq.message && !keepTgMessage) {
        await fetch(`https://api.telegram.org/bot${botToken}/editMessageText`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          signal: AbortSignal.timeout(10_000),
          body: JSON.stringify({
            chat_id: cq.message.chat.id,
            message_id: cq.message.message_id,
            text: `${cq.message.text ?? ''}\n\n[${statusLine}]`,
          }),
        });
      }
    }

    return c.json({ ok: true });
  });

  return router;
}
