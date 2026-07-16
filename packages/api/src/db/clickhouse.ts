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
        schema_version String,
        project_id UUID,
        issue_id UUID,
        timestamp DateTime64(3),
        environment String,
        release String,
        service String,
        component String,
        level String,
        handled UInt8,
        mechanism String,
        message String,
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
        request_id String,
        correlation_id String,
        trace_id String,
        custom_fingerprint Array(String),
        symbolication_status String,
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
      ALTER TABLE ${database}.events
        ADD COLUMN IF NOT EXISTS schema_version String AFTER event_id,
        ADD COLUMN IF NOT EXISTS service String AFTER release,
        ADD COLUMN IF NOT EXISTS component String AFTER service,
        ADD COLUMN IF NOT EXISTS level String AFTER component,
        ADD COLUMN IF NOT EXISTS handled UInt8 AFTER level,
        ADD COLUMN IF NOT EXISTS mechanism String AFTER handled,
        ADD COLUMN IF NOT EXISTS message String AFTER mechanism,
        ADD COLUMN IF NOT EXISTS request_id String AFTER sdk_version,
        ADD COLUMN IF NOT EXISTS correlation_id String AFTER request_id,
        ADD COLUMN IF NOT EXISTS trace_id String AFTER correlation_id,
        ADD COLUMN IF NOT EXISTS custom_fingerprint Array(String) AFTER trace_id,
        ADD COLUMN IF NOT EXISTS symbolication_status String AFTER custom_fingerprint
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
