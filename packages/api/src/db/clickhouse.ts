import { createClient } from '@clickhouse/client';
import type { ClickHouseClient } from '@clickhouse/client';

let client: ClickHouseClient | null = null;

export function getClickhouse(): ClickHouseClient {
  if (!client) {
    client = createClient({
      url: process.env.CLICKHOUSE_URL || 'http://localhost:8123',
      username: process.env.CLICKHOUSE_USER || 'huyentry',
      password: process.env.CLICKHOUSE_PASSWORD || 'huyentry_dev',
      database: process.env.CLICKHOUSE_DATABASE || 'huyentry',
    });
  }
  return client;
}

export async function initClickhouse(): Promise<void> {
  const ch = getClickhouse();
  const database = process.env.CLICKHOUSE_DATABASE || 'huyentry';
  await ch.exec({ query: `CREATE DATABASE IF NOT EXISTS ${database}` });

  await ch.exec({
    query: `
      CREATE TABLE IF NOT EXISTS ${database}.events (
        event_id UUID,
        project_id UUID,
        issue_id UUID,
        timestamp DateTime64(3),
        environment String,
        release String,
        exception_type String,
        exception_value String,
        exception_mechanism String,
        stack_trace String,
        breadcrumbs String,
        tags Map(String, String),
        user_id String,
        user_email String,
        user_ip String,
        contexts String,
        request_url String,
        request_method String,
        request_headers String,
        sdk_name String,
        sdk_version String,
        extra String
      )
      ENGINE = MergeTree()
      PARTITION BY toYYYYMM(timestamp)
      ORDER BY (project_id, issue_id, timestamp)
      SETTINGS index_granularity = 8192
    `,
  });

  await ch.exec({
    query: `
      CREATE TABLE IF NOT EXISTS ${database}.event_hourly_stats (
        project_id UUID,
        issue_id UUID,
        hour DateTime,
        event_count UInt64,
        unique_users UInt64
      )
      ENGINE = SummingMergeTree()
      PARTITION BY toYYYYMM(hour)
      ORDER BY (project_id, issue_id, hour)
    `,
  });
}
