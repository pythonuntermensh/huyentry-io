import amqp from 'amqplib';
import { Redis } from 'ioredis';
import { Pool } from 'pg';

const pool = new Pool({ connectionString: process.env.DATABASE_URL || 'postgresql://huyentry:huyentry_dev@localhost:5432/huyentry' });
const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');

const EXCHANGES = { ALERTS: 'alerts.pending' } as const;
const QUEUES = { ALERT_DISPATCH: 'alerts.dispatch' } as const;
const APP_PUBLIC_URL = process.env.APP_PUBLIC_URL || 'http://localhost:8080';

interface AlertPayload {
  type: 'new_issue' | 're_opened' | 'escalating' | 'error_spike';
  issue_id: string;
  project_id: string;
  title: string;
  exception_type: string;
  environment: string;
  timestamp: string;
}

async function getMatchingRules(projectId: string, alertType: string): Promise<any[]> {
  const { rows } = await pool.query(
    `SELECT ar.*, ac.id as channel_id, ac.type as channel_type, ac.config as channel_config, ac.throttle_seconds
     FROM alert_rules ar
     JOIN alert_channels ac ON ac.alert_rule_id = ar.id
     WHERE ar.project_id = $1
       AND ar.enabled = true
       AND ar.conditions::jsonb ? $2`,
    [projectId, alertType]
  );
  return rows;
}

async function sendTelegramMessage(botToken: string, chatId: string, text: string, topicId?: string) {
  const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
  const body: any = {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
  };
  if (topicId) {
    body.message_thread_id = parseInt(topicId);
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      console.error(`[alerter] Telegram send failed: ${res.status} ${await res.text()}`);
    }
    return res.ok;
  } catch (err) {
    console.error('[alerter] Telegram send error:', err);
    return false;
  }
}

async function sendWebhook(url: string, payload: any, secret?: string) {
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (secret) {
      headers['X-Webhook-Secret'] = secret;
    }
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch (err) {
    console.error('[alerter] Webhook send error:', err);
    return false;
  }
}

function formatAlertMessage(payload: AlertPayload, severity: string): string {
  const severityEmoji = severity === 'critical' ? '🚨 CRITICAL' : severity === 'warning' ? '⚠️' : 'ℹ️';
  return [
    `${severityEmoji} <b>${payload.title}</b>`,
    '',
    `📁 Project: <code>${payload.project_id.slice(0, 8)}</code>`,
    `🌍 Environment: ${payload.environment}`,
    `🔴 Type: ${payload.exception_type}`,
    `🕐 Time: ${new Date(payload.timestamp).toISOString()}`,
    '',
    `<a href="${APP_PUBLIC_URL}/issues/${payload.issue_id}">View in Huyentry →</a>`,
  ].join('\n');
}

function formatCriticalMessage(payload: AlertPayload): string {
  return [
    `🚨🚨 <b>CRITICAL ERROR — Immediate Attention Required</b> 🚨🚨`,
    '',
    `<b>${payload.title}</b>`,
    '',
    `📁 Project: <code>${payload.project_id.slice(0, 8)}</code>`,
    `🌍 Environment: ${payload.environment}`,
    `🔴 Type: ${payload.exception_type}`,
    `🕐 Time: ${new Date(payload.timestamp).toISOString()}`,
    '',
    `<a href="${APP_PUBLIC_URL}/issues/${payload.issue_id}">View in Huyentry →</a>`,
  ].join('\n');
}

async function dispatchAlert(payload: AlertPayload) {
  console.log(`[alerter] Dispatching alert: ${payload.type} for issue ${payload.issue_id.slice(0, 8)}`);

  const rules = await getMatchingRules(payload.project_id, payload.type);
  if (rules.length === 0) {
    console.log(`[alerter] No matching rules for project ${payload.project_id.slice(0, 8)}`);
    return;
  }

  const botToken = process.env.TELEGRAM_BOT_TOKEN;

  for (const rule of rules) {
    // Throttle check
    const throttleKey = `alert_throttle:${rule.id}:${payload.issue_id}`;
    const lastSent = await redis.get(throttleKey);
    if (lastSent) {
      console.log(`[alerter] Throttled: rule ${rule.id} for issue ${payload.issue_id.slice(0, 8)}`);
      continue;
    }

    const message = rule.severity === 'critical'
      ? formatCriticalMessage(payload)
      : formatAlertMessage(payload, rule.severity);

    let sent = false;

    switch (rule.channel_type) {
      case 'telegram_chat': {
        if (!botToken) { console.log('[alerter] No TELEGRAM_BOT_TOKEN configured'); break; }
        const config = typeof rule.channel_config === 'string'
          ? JSON.parse(rule.channel_config)
          : rule.channel_config;
        sent = await sendTelegramMessage(botToken, config.chat_id, message, config.topic_id);
        break;
      }
      case 'telegram_dm': {
        if (!botToken) break;
        const config = typeof rule.channel_config === 'string'
          ? JSON.parse(rule.channel_config)
          : rule.channel_config;

        // Look up user's telegram_user_id
        const { rows } = await pool.query(
          `SELECT telegram_user_id FROM users WHERE id = $1 AND telegram_user_id IS NOT NULL`,
          [config.user_id]
        );
        if (rows.length > 0) {
          sent = await sendTelegramMessage(botToken, rows[0].telegram_user_id, message);
        }
        break;
      }
      case 'webhook': {
        const config = typeof rule.channel_config === 'string'
          ? JSON.parse(rule.channel_config)
          : rule.channel_config;
        sent = await sendWebhook(config.url, payload, config.secret);
        break;
      }
      default:
        console.log(`[alerter] Unknown channel type: ${rule.channel_type}`);
    }

    if (sent) {
      // Set throttle
      const ttl = rule.throttle_seconds || 60;
      await redis.setex(throttleKey, ttl, '1');
      console.log(`[alerter] Alert sent: ${rule.channel_type} (${rule.id.slice(0, 8)})`);
    }
  }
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
    try {
      const alert: AlertPayload = JSON.parse(msg.content.toString());
      await dispatchAlert(alert);
      channel.ack(msg);
    } catch (err) {
      console.error('[alerter] Error dispatching alert:', err);
      channel.nack(msg, false, false); // dead letter
    }
  });

  process.on('SIGINT', async () => {
    console.log('[alerter] Shutting down...');
    await channel.close();
    await conn.close();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error('[alerter] Fatal:', err);
  process.exit(1);
});
