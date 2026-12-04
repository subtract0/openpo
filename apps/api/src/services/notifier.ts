import { and, eq } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '@openpo/db';
import { decryptSensitiveField, formatMinorBigInt } from '@openpo/core';

export interface WorkspaceApprovalCardInput {
  workspaceId: string;
  requisitionId: string;
  costCenterCode: string;
  requesterId: string;
  totalNetMinor: bigint;
  currency: string;
  justification: string;
  escalationReasons: string[];
}

async function postJsonChecked(url: string, headers: Record<string, string>, body: unknown): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify(body),
    });
    if (!res.ok) return false;
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean };
    return data.ok !== false;
  } catch {
    return false;
  }
}

/**
 * Pass 6/8 Multi-Tenant Encrypted Notifier:
 * Decrypts per-workspace Slack/Telegram tokens from workspace_notification_channels with workspace AAD,
 * verifies remote HTTP & API `ok` responses with a 10s timeout, and falls back to .env only for
 * single-tenant self-hosted deployments.
 */
export async function sendWorkspaceAlert(
  db: PostgresJsDatabase<typeof schema>,
  params: { workspaceId: string; masterKeyHex: string; title: string; bodyLines: string[] }
): Promise<number> {
  const channels = await db
    .select()
    .from(schema.workspaceNotificationChannels)
    .where(
      and(
        eq(schema.workspaceNotificationChannels.workspaceId, params.workspaceId),
        eq(schema.workspaceNotificationChannels.active, true)
      )
    );

  const text = `${params.title}\n${params.bodyLines.join('\n')}`;
  let sent = 0;

  for (const ch of channels) {
    const botToken = decryptSensitiveField(
      Buffer.from(ch.encryptedBotToken),
      params.masterKeyHex,
      params.workspaceId
    );
    if (ch.channelType === 'slack') {
      const ok = await postJsonChecked(
        'https://slack.com/api/chat.postMessage',
        { authorization: `Bearer ${botToken}`, 'content-type': 'application/json' },
        { channel: ch.targetId, text }
      );
      if (ok) sent += 1;
    } else if (ch.channelType === 'telegram') {
      const ok = await postJsonChecked(
        `https://api.telegram.org/bot${botToken}/sendMessage`,
        { 'content-type': 'application/json' },
        { chat_id: ch.targetId, text }
      );
      if (ok) sent += 1;
    }
  }

  // Self-hosted single-tenant fallback when no DB channels are registered
  if (channels.length === 0) {
    if (process.env.SLACK_BOT_TOKEN && process.env.SLACK_APPROVAL_CHANNEL_ID) {
      const ok = await postJsonChecked(
        'https://slack.com/api/chat.postMessage',
        {
          authorization: `Bearer ${process.env.SLACK_BOT_TOKEN}`,
          'content-type': 'application/json',
        },
        { channel: process.env.SLACK_APPROVAL_CHANNEL_ID, text }
      );
      if (ok) sent += 1;
    }
    if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_APPROVAL_CHAT_ID) {
      const ok = await postJsonChecked(
        `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`,
        { 'content-type': 'application/json' },
        { chat_id: process.env.TELEGRAM_APPROVAL_CHAT_ID, text }
      );
      if (ok) sent += 1;
    }
  }

  return sent;
}

/**
 * Dispatches 1-tap interactive approval cards via per-workspace encrypted Slack/Telegram channels
 * (with single-tenant .env fallback for self-hosted deployments).
 */
export async function sendWorkspaceApprovalCard(
  db: PostgresJsDatabase<typeof schema>,
  masterKeyHex: string,
  card: WorkspaceApprovalCardInput
): Promise<number> {
  const amountStr = `${formatMinorBigInt(card.totalNetMinor, '.')} ${card.currency}`;
  const reasons = card.escalationReasons.join(', ') || 'Policy threshold';

  const channels = await db
    .select()
    .from(schema.workspaceNotificationChannels)
    .where(
      and(
        eq(schema.workspaceNotificationChannels.workspaceId, card.workspaceId),
        eq(schema.workspaceNotificationChannels.active, true)
      )
    );

  const postSlack = (botToken: string, channelId: string) =>
    postJsonChecked(
      'https://slack.com/api/chat.postMessage',
      {
        authorization: `Bearer ${botToken}`,
        'content-type': 'application/json',
      },
      {
        channel: channelId,
        text: `Approval needed: ${amountStr} (${card.costCenterCode})`,
        blocks: [
          {
            type: 'section',
            text: {
              type: 'mrkdwn',
              text: `*Spend Approval Required*\n• *Amount:* ${amountStr}\n• *Cost Center:* \`${card.costCenterCode}\`\n• *Requester:* \`${card.requesterId}\`\n• *Flags:* ${reasons}\n• *Justification:* ${card.justification}`,
            },
          },
          {
            type: 'actions',
            elements: [
              {
                type: 'button',
                style: 'primary',
                text: { type: 'plain_text', text: 'Approve & Issue PO' },
                action_id: 'openpo_approve',
                value: card.requisitionId,
              },
              {
                type: 'button',
                style: 'danger',
                text: { type: 'plain_text', text: 'Reject' },
                action_id: 'openpo_reject',
                value: card.requisitionId,
              },
            ],
          },
        ],
      }
    );

  const postTelegram = (botToken: string, chatId: string) => {
    const text = [
      'Spend Approval Required',
      `Amount: ${amountStr}`,
      `Cost Center: ${card.costCenterCode}`,
      `Requester: ${card.requesterId}`,
      `Flags: ${reasons}`,
      `Reason: ${card.justification}`,
    ].join('\n');
    return postJsonChecked(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      { 'content-type': 'application/json' },
      {
        chat_id: chatId,
        text,
        reply_markup: {
          inline_keyboard: [
            [
              { text: 'Approve & Issue PO', callback_data: `approve:${card.requisitionId}` },
              { text: 'Reject', callback_data: `reject:${card.requisitionId}` },
            ],
          ],
        },
      }
    );
  };

  let sent = 0;
  for (const ch of channels) {
    const botToken = decryptSensitiveField(
      Buffer.from(ch.encryptedBotToken),
      masterKeyHex,
      card.workspaceId
    );
    if (ch.channelType === 'slack') {
      if (await postSlack(botToken, ch.targetId)) sent += 1;
    } else if (ch.channelType === 'telegram') {
      if (await postTelegram(botToken, ch.targetId)) sent += 1;
    }
  }

  if (channels.length === 0) {
    if (process.env.SLACK_BOT_TOKEN && process.env.SLACK_APPROVAL_CHANNEL_ID) {
      if (await postSlack(process.env.SLACK_BOT_TOKEN, process.env.SLACK_APPROVAL_CHANNEL_ID)) {
        sent += 1;
      }
    }
    if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_APPROVAL_CHAT_ID) {
      if (
        await postTelegram(process.env.TELEGRAM_BOT_TOKEN, process.env.TELEGRAM_APPROVAL_CHAT_ID)
      ) {
        sent += 1;
      }
    }
  }

  return sent;
}

export async function resolveWorkspaceChannelBotToken(
  db: PostgresJsDatabase<typeof schema>,
  workspaceId: string,
  channelType: 'slack' | 'telegram',
  masterKeyHex: string
): Promise<string | null> {
  const [ch] = await db
    .select()
    .from(schema.workspaceNotificationChannels)
    .where(
      and(
        eq(schema.workspaceNotificationChannels.workspaceId, workspaceId),
        eq(schema.workspaceNotificationChannels.channelType, channelType),
        eq(schema.workspaceNotificationChannels.active, true)
      )
    )
    .limit(1);

  if (ch) {
    return decryptSensitiveField(Buffer.from(ch.encryptedBotToken), masterKeyHex, workspaceId);
  }
  if (channelType === 'slack') return process.env.SLACK_BOT_TOKEN ?? null;
  return process.env.TELEGRAM_BOT_TOKEN ?? null;
}
