import amqp from 'amqplib';
import type { ConfirmChannel } from 'amqplib';

let connection: any = null;
let channel: ConfirmChannel | null = null;

export const EXCHANGES = {
  EVENTS: 'events.ingested',
  ALERTS: 'alerts.pending',
} as const;

export const QUEUES = {
  EVENT_NORMALIZE: 'events.normalize',
  EVENT_STORE: 'events.store',
  ALERT_DISPATCH: 'alerts.dispatch',
} as const;

export async function getRabbitMQChannel(): Promise<ConfirmChannel> {
  if (channel) return channel;

  const url = process.env.RABBITMQ_URL || 'amqp://huyentry:huyentry_dev@localhost:5672';
  connection = await amqp.connect(url);
  const ch = await connection.createConfirmChannel() as ConfirmChannel;
  channel = ch;

  // Declare exchanges
  await ch.assertExchange(EXCHANGES.EVENTS, 'fanout', { durable: true });
  await ch.assertExchange(EXCHANGES.ALERTS, 'fanout', { durable: true });

  // Declare queues
  await ch.assertQueue(QUEUES.EVENT_NORMALIZE, { durable: true });
  await ch.assertQueue(QUEUES.EVENT_STORE, { durable: true });
  await ch.assertQueue(QUEUES.ALERT_DISPATCH, { durable: true });

  // Bind queues to exchanges
  await ch.bindQueue(QUEUES.EVENT_NORMALIZE, EXCHANGES.EVENTS, '');
  await ch.bindQueue(QUEUES.EVENT_STORE, EXCHANGES.EVENTS, '');
  await ch.bindQueue(QUEUES.ALERT_DISPATCH, EXCHANGES.ALERTS, '');

  return ch;
}

export async function publishEvent(event: Record<string, unknown>): Promise<void> {
  const ch = await getRabbitMQChannel();
  ch.publish(EXCHANGES.EVENTS, '', Buffer.from(JSON.stringify(event)), {
    persistent: true,
    contentType: 'application/json',
  });
  await ch.waitForConfirms();
}

export async function publishAlert(alert: Record<string, unknown>): Promise<void> {
  const ch = await getRabbitMQChannel();
  ch.publish(EXCHANGES.ALERTS, '', Buffer.from(JSON.stringify(alert)), {
    persistent: true,
    contentType: 'application/json',
  });
  await ch.waitForConfirms();
}
