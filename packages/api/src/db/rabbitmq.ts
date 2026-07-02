import amqp from 'amqplib';
import type { Channel, Connection } from 'amqplib';

let connection: Connection | null = null;
let channel: Channel | null = null;

export const EXCHANGES = {
  EVENTS: 'events.ingested',
  ALERTS: 'alerts.pending',
} as const;

export const QUEUES = {
  EVENT_NORMALIZE: 'events.normalize',
  EVENT_STORE: 'events.store',
  ALERT_DISPATCH: 'alerts.dispatch',
} as const;

export async function getRabbitMQChannel(): Promise<Channel> {
  if (channel) return channel;

  const url = process.env.RABBITMQ_URL || 'amqp://huyentry:huyentry_dev@localhost:5672';
  connection = await amqp.connect(url);
  channel = await connection.createChannel();

  // Declare exchanges
  await channel.assertExchange(EXCHANGES.EVENTS, 'fanout', { durable: true });
  await channel.assertExchange(EXCHANGES.ALERTS, 'fanout', { durable: true });

  // Declare queues
  await channel.assertQueue(QUEUES.EVENT_NORMALIZE, { durable: true });
  await channel.assertQueue(QUEUES.EVENT_STORE, { durable: true });
  await channel.assertQueue(QUEUES.ALERT_DISPATCH, { durable: true });

  // Bind queues to exchanges
  await channel.bindQueue(QUEUES.EVENT_NORMALIZE, EXCHANGES.EVENTS, '');
  await channel.bindQueue(QUEUES.EVENT_STORE, EXCHANGES.EVENTS, '');
  await channel.bindQueue(QUEUES.ALERT_DISPATCH, EXCHANGES.ALERTS, '');

  return channel;
}

export async function publishEvent(event: Record<string, unknown>): Promise<void> {
  const ch = await getRabbitMQChannel();
  ch.publish(EXCHANGES.EVENTS, '', Buffer.from(JSON.stringify(event)), {
    persistent: true,
    contentType: 'application/json',
  });
}

export async function publishAlert(alert: Record<string, unknown>): Promise<void> {
  const ch = await getRabbitMQChannel();
  ch.publish(EXCHANGES.ALERTS, '', Buffer.from(JSON.stringify(alert)), {
    persistent: true,
    contentType: 'application/json',
  });
}
