import amqp from 'amqplib';
import { createClient } from '@clickhouse/client';

const ch = createClient({
  url: process.env.CLICKHOUSE_URL || 'http://localhost:8123',
  username: process.env.CLICKHOUSE_USER || 'huyentry',
  password: process.env.CLICKHOUSE_PASSWORD || 'huyentry_dev',
  database: process.env.CLICKHOUSE_DATABASE || 'huyentry',
});

const EXCHANGES = { EVENTS: 'events.ingested' } as const;
const QUEUES = { EVENT_STORE: 'events.store' } as const;
const CLICKHOUSE_DATABASE = process.env.CLICKHOUSE_DATABASE || 'huyentry';

async function storeEvent(event: any) {
  const timestamp = new Date(event.timestamp);
  const existing = await ch.query({
    query: `SELECT count() AS count FROM ${CLICKHOUSE_DATABASE}.events WHERE event_id = {eventId:UUID}`,
    query_params: { eventId: event.event_id },
    format: 'JSONEachRow',
  });
  const rows = await existing.json<{ count: string }>();
  if (Number(rows[0]?.count || 0) > 0) {
    console.log(`[worker] Duplicate skipped: ${event.event_id?.slice(0, 8)}`);
    return;
  }

  await ch.insert({
    table: `${CLICKHOUSE_DATABASE}.events`,
    values: [{
      event_id: event.event_id,
      schema_version: event.schema_version || '0.1',
      project_id: event.project_id,
      issue_id: event._issue_id || '00000000-0000-0000-0000-000000000000',
      timestamp: timestamp.toISOString().replace('T', ' ').slice(0, 23),
      environment: event.environment || 'production',
      release: event.release || '',
      service: event.service || '',
      component: event.component || '',
      level: event.level || 'error',
      handled: event.handled === false ? 0 : 1,
      mechanism: event.mechanism || event.exception_mechanism || 'generic',
      message: event.message || '',
      exception_type: event.exception_type || 'Unknown',
      exception_value: event.exception_value || '',
      exception_mechanism: event.exception_mechanism || '',
      stack_trace: event.stack_trace || '[]',
      breadcrumbs: event.breadcrumbs || '[]',
      tags: event.tags || {},
      user_id: event.user_id || '',
      user_email: event.user_email || '',
      user_ip: event.user_ip || '',
      contexts: event.contexts || '{}',
      request_url: event.request_url || '',
      request_method: event.request_method || '',
      request_headers: event.request_headers || '{}',
      sdk_name: event.sdk_name || '',
      sdk_version: event.sdk_version || '',
      request_id: event.request_id || '',
      correlation_id: event.correlation_id || '',
      trace_id: event.trace_id || '',
      custom_fingerprint: event.custom_fingerprint || [],
      symbolication_status: event.symbolication_status || 'not_applicable',
      extra: event.extra || '{}',
    }],
    format: 'JSONEachRow',
  });

  // Update hourly stats
  const hourStart = new Date(timestamp);
  hourStart.setMinutes(0, 0, 0);
  await ch.insert({
    table: `${CLICKHOUSE_DATABASE}.event_hourly_stats`,
    values: [{
      project_id: event.project_id,
      issue_id: event._issue_id || '00000000-0000-0000-0000-000000000000',
      hour: hourStart.toISOString().replace('T', ' ').slice(0, 19),
      event_count: 1,
      unique_users: event.user_id ? 1 : 0,
    }],
    format: 'JSONEachRow',
  });

  console.log(`[worker] Stored to ClickHouse: ${event.event_id?.slice(0, 8)}`);
}

async function main() {
  console.log('[worker] Starting ClickHouse writer...');

  const conn = await amqp.connect(process.env.RABBITMQ_URL || 'amqp://localhost:5672');
  const channel = await conn.createChannel();
  channel.prefetch(10);

  await channel.assertExchange(EXCHANGES.EVENTS, 'fanout', { durable: true });
  await channel.assertQueue(QUEUES.EVENT_STORE, { durable: true });
  await channel.bindQueue(QUEUES.EVENT_STORE, EXCHANGES.EVENTS, '');

  console.log('[worker] Waiting for events...');

  channel.consume(QUEUES.EVENT_STORE, async (msg) => {
    if (!msg) return;
    try {
      const event = JSON.parse(msg.content.toString());
      await storeEvent(event);
      channel.ack(msg);
    } catch (err) {
      console.error('[worker] ClickHouse error:', (err as Error).message);
      channel.nack(msg, false, false); // dead letter
    }
  });

  process.on('SIGINT', async () => {
    console.log('[worker] Shutting down...');
    await channel.close();
    await conn.close();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error('[worker] Fatal:', err);
  process.exit(1);
});
