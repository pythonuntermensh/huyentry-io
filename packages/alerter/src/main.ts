import amqp, { type ConsumeMessage } from 'amqplib';
import { Redis } from 'ioredis';
import { Pool } from 'pg';

const pool = new Pool({ connectionString: process.env.DATABASE_URL || 'postgresql://huyentry:huyentry_dev@localhost:5432/huyentry' });
const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');

const EXCHANGES = { ALERTS: 'alerts.pending' } as const;
const QUEUES = { ALERT_DISPATCH: 'alerts.dispatch' } as const;
const APP_PUBLIC_URL = process.env.APP_PUBLIC_URL || 'http://localhost:8080';
const MAX_SEND_ATTEMPTS = 3;

interface AlertPayload {
  type: 'new_issue';
  rule_id?: string;
  issue_id: string;
  project_id: string;
  title: string;
  exception_type: string;
  environment?: string;
  release?: string;
  level?: string;
  event_count?: number;
  is_new_issue?: boolean;
  timestamp: string;
  test?: boolean;
}

type DeliveryStatus = 'sent' | 'failed' | 'throttled';

type SendAttemptResult = {
  ok: boolean;
  status?: number;
  error?: string;
};

type SendResult = SendAttemptResult & {
  attempts: number;
};

function cleanString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function shortError(err: unknown) {
  if (err instanceof Error) return err.message.slice(0, 1000);
  return String(err).slice(0, 1000);
}

function parseJsonMaybe<T>(value: unknown, fallback: T): T {
  if (!value) return fallback;
  if (typeof value !== 'string') return value as T;

  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

async function getMatchingRules(payload: AlertPayload): Promise<any[]> {
  if (payload.rule_id) {
    const { rows } = await pool.query(
      `SELECT ar.*, ac.id as channel_id, ac.type as channel_type, ac.config as channel_config, ac.throttle_seconds
       FROM alert_rules ar
       JOIN alert_channels ac ON ac.alert_rule_id = ar.id
       WHERE ar.id = $1
         AND ar.project_id = $2
         AND ($3::boolean = true OR ar.enabled = true)`,
      [payload.rule_id, payload.project_id, Boolean(payload.test)]
    );
    return rows;
  }

  const { rows } = await pool.query(
    `SELECT ar.*, ac.id as channel_id, ac.type as channel_type, ac.config as channel_config, ac.throttle_seconds
     FROM alert_rules ar
     JOIN alert_channels ac ON ac.alert_rule_id = ar.id
     WHERE ar.project_id = $1
       AND ar.enabled = true
       AND ar.conditions::jsonb ? $2`,
    [payload.project_id, payload.type]
  );
  return rows;
}

function matchesFilters(payload: AlertPayload, filters: Record<string, unknown>) {
  if (payload.test) return true;

  const minEvents = Number(filters.minEvents || 0);
  if (Number.isFinite(minEvents) && minEvents > 1) {
    if (Number(payload.event_count || 1) < minEvents) return false;
  } else if (payload.is_new_issue === false) {
    return false;
  }

  const environment = cleanString(filters.environment);
  if (environment && payload.environment !== environment) return false;

  const release = cleanString(filters.release);
  if (release && payload.release !== release) return false;

  const level = cleanString(filters.level)?.toLowerCase();
  if (level && (payload.level || '').toLowerCase() !== level) return false;

  return true;
}

async function getTelegramBotToken(channelConfig: Record<string, unknown>) {
  const perChannelToken = cleanString(channelConfig.bot_token) || cleanString(channelConfig.botToken);
  if (perChannelToken) return perChannelToken;

  const { rows } = await pool.query('SELECT value FROM global_settings WHERE key = $1', ['telegram_bot_token']);
  return cleanString(rows[0]?.value) || cleanString(process.env.TELEGRAM_BOT_TOKEN) || '';
}

async function recordDelivery(rule: any, payload: AlertPayload, status: DeliveryStatus, result: SendResult) {
  try {
    await pool.query(
      `INSERT INTO alert_deliveries (
        alert_rule_id,
        alert_channel_id,
        project_id,
        issue_id,
        alert_type,
        channel_type,
        status,
        attempts,
        response_status,
        error
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        rule.id,
        rule.channel_id,
        payload.project_id,
        payload.issue_id,
        payload.type,
        rule.channel_type,
        status,
        result.attempts,
        result.status || null,
        result.error || null,
      ]
    );
  } catch (err) {
    console.error('[alerter] Failed to record delivery:', err);
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withRetry(send: () => Promise<SendAttemptResult>): Promise<SendResult> {
  let lastResult: SendAttemptResult = { ok: false, error: 'Not attempted' };

  for (let attempt = 1; attempt <= MAX_SEND_ATTEMPTS; attempt++) {
    lastResult = await send();
    if (lastResult.ok) return { ...lastResult, attempts: attempt };
    if (attempt < MAX_SEND_ATTEMPTS) await sleep(500 * attempt);
  }

  return { ...lastResult, attempts: MAX_SEND_ATTEMPTS };
}

async function sendTelegramMessage(botToken: string, chatId: string, text: string, topicId?: string): Promise<SendAttemptResult> {
  if (!botToken) return { ok: false, error: 'Telegram bot token is not configured' };

  const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
  const body: Record<string, unknown> = {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
  };

  if (topicId) {
    const messageThreadId = Number(topicId);
    if (Number.isFinite(messageThreadId)) body.message_thread_id = messageThreadId;
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const responseText = await res.text();

    return {
      ok: res.ok,
      status: res.status,
      error: res.ok ? undefined : responseText.slice(0, 1000),
    };
  } catch (err) {
    return { ok: false, error: shortError(err) };
  }
}

async function sendWebhook(url: string, payload: AlertPayload, secret?: string): Promise<SendAttemptResult> {
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (secret) headers['X-Webhook-Secret'] = secret;

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const responseText = await res.text();

    return {
      ok: res.ok,
      status: res.status,
      error: res.ok ? undefined : responseText.slice(0, 1000),
    };
  } catch (err) {
    return { ok: false, error: shortError(err) };
  }
}

function formatAlertMessage(payload: AlertPayload, severity: string): string {
  const severityEmoji = severity === 'critical' ? '🚨 CRITICAL' : severity === 'warning' ? '⚠️' : 'ℹ️';
  const heading = payload.test ? 'Test alert' : payload.is_new_issue === false ? 'Issue threshold reached' : payload.title;
  const issueLink = payload.test ? `${APP_PUBLIC_URL}/alerts` : `${APP_PUBLIC_URL}/issues/${payload.issue_id}`;

  return [
    `${severityEmoji} <b>${heading}</b>`,
    '',
    `<b>${payload.title}</b>`,
    `📁 Project: <code>${payload.project_id.slice(0, 8)}</code>`,
    `🌍 Environment: ${payload.environment || 'unknown'}`,
    payload.release ? `🏷 Release: ${payload.release}` : '',
    payload.level ? `📌 Level: ${payload.level}` : '',
    `🔴 Type: ${payload.exception_type}`,
    `#️⃣ Events: ${payload.event_count || 1}`,
    `🕐 Time: ${new Date(payload.timestamp).toISOString()}`,
    '',
    `<a href="${issueLink}">View in Huyentry</a>`,
  ].filter(Boolean).join('\n');
}

function formatCriticalMessage(payload: AlertPayload): string {
  const issueLink = payload.test ? `${APP_PUBLIC_URL}/alerts` : `${APP_PUBLIC_URL}/issues/${payload.issue_id}`;

  return [
    `🚨🚨 <b>CRITICAL ERROR</b> 🚨🚨`,
    '',
    `<b>${payload.title}</b>`,
    '',
    `📁 Project: <code>${payload.project_id.slice(0, 8)}</code>`,
    `🌍 Environment: ${payload.environment || 'unknown'}`,
    payload.release ? `🏷 Release: ${payload.release}` : '',
    payload.level ? `📌 Level: ${payload.level}` : '',
    `🔴 Type: ${payload.exception_type}`,
    `#️⃣ Events: ${payload.event_count || 1}`,
    `🕐 Time: ${new Date(payload.timestamp).toISOString()}`,
    '',
    `<a href="${issueLink}">View in Huyentry</a>`,
  ].filter(Boolean).join('\n');
}

async function dispatchAlert(payload: AlertPayload) {
  console.log(`[alerter] Dispatching alert: ${payload.type} for issue ${payload.issue_id.slice(0, 8)}`);

  const rules = await getMatchingRules(payload);
  if (rules.length === 0) {
    console.log(`[alerter] No matching rules for project ${payload.project_id.slice(0, 8)}`);
    return;
  }

  for (const rule of rules) {
    const filters = parseJsonMaybe<Record<string, unknown>>(rule.filters, {});
    if (!matchesFilters(payload, filters)) {
      console.log(`[alerter] Filters skipped rule ${rule.id.slice(0, 8)}`);
      continue;
    }

    const throttleKey = `alert_throttle:${payload.project_id}:${rule.id}:${rule.channel_id}:${payload.issue_id}:${payload.type}`;
    if (!payload.test) {
      const lastSent = await redis.get(throttleKey);
      if (lastSent) {
        console.log(`[alerter] Throttled: rule ${rule.id} for issue ${payload.issue_id.slice(0, 8)}`);
        await recordDelivery(rule, payload, 'throttled', { ok: false, attempts: 0, error: 'Throttled' });
        continue;
      }
    }

    const message = rule.severity === 'critical'
      ? formatCriticalMessage(payload)
      : formatAlertMessage(payload, rule.severity);

    const config = parseJsonMaybe<Record<string, unknown>>(rule.channel_config, {});
    let result: SendResult;

    switch (rule.channel_type) {
      case 'telegram_chat': {
        const botToken = await getTelegramBotToken(config);
        const chatId = cleanString(config.chat_id);

        if (!chatId) {
          result = { ok: false, attempts: 0, error: 'Telegram chat_id is not configured' };
          break;
        }

        result = await withRetry(() => sendTelegramMessage(
          botToken,
          chatId,
          message,
          cleanString(config.topic_id)
        ));
        break;
      }
      case 'webhook': {
        const url = cleanString(config.url);
        if (!url) {
          result = { ok: false, attempts: 0, error: 'Webhook url is not configured' };
          break;
        }

        result = await withRetry(() => sendWebhook(url, payload, cleanString(config.secret)));
        break;
      }
      default:
        result = { ok: false, attempts: 0, error: `Unsupported channel type: ${rule.channel_type}` };
    }

    const status: DeliveryStatus = result.ok ? 'sent' : 'failed';
    await recordDelivery(rule, payload, status, result);

    if (result.ok) {
      if (!payload.test) {
        const ttl = Number(rule.throttle_seconds || 60);
        if (ttl > 0) await redis.setex(throttleKey, ttl, '1');
      }
      console.log(`[alerter] Alert sent: ${rule.channel_type} (${rule.id.slice(0, 8)})`);
    } else {
      console.log(`[alerter] Alert failed: ${rule.channel_type} (${rule.id.slice(0, 8)}) ${result.error || ''}`);
    }
  }
}

async function retryMessage(channel: any, msg: ConsumeMessage, err: unknown) {
  const headers = msg.properties.headers || {};
  const attempts = Number(headers['x-alert-attempts'] || 0) + 1;

  if (attempts >= MAX_SEND_ATTEMPTS) {
    console.error('[alerter] Dropping alert after retries:', shortError(err));
    channel.ack(msg);
    return;
  }

  console.error(`[alerter] Requeueing alert after dispatcher error, attempt ${attempts}:`, shortError(err));
  await sleep(1000 * attempts);
  channel.sendToQueue(QUEUES.ALERT_DISPATCH, msg.content, {
    persistent: true,
    headers: { ...headers, 'x-alert-attempts': attempts },
  });
  channel.ack(msg);
}

async function main() {
  console.log('[alerter] Starting alert dispatcher...');

  const conn = await amqp.connect(process.env.RABBITMQ_URL || 'amqp://localhost:5672');
  const channel = await conn.createChannel();
  channel.prefetch(5);

  await channel.assertExchange(EXCHANGES.ALERTS, 'fanout', { durable: true });
  await channel.assertQueue(QUEUES.ALERT_DISPATCH, { durable: true });
  await channel.bindQueue(QUEUES.ALERT_DISPATCH, EXCHANGES.ALERTS, '');

  console.log('[alerter] Waiting for alerts...');

  channel.consume(QUEUES.ALERT_DISPATCH, async (msg) => {
    if (!msg) return;

    let alert: AlertPayload;
    try {
      alert = JSON.parse(msg.content.toString());
    } catch (err) {
      console.error('[alerter] Invalid alert payload:', err);
      channel.ack(msg);
      return;
    }

    try {
      await dispatchAlert(alert);
      channel.ack(msg);
    } catch (err) {
      await retryMessage(channel, msg, err);
    }
  });

  process.on('SIGINT', async () => {
    console.log('[alerter] Shutting down...');
    await channel.close();
    await conn.close();
    await pool.end();
    await redis.quit();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error('[alerter] Fatal:', err);
  process.exit(1);
});
