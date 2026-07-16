import { db } from './index';
import { sql } from 'drizzle-orm';
import * as schema from './schema';

async function migrate() {
  console.log('[migrate] Creating extensions...');
  await db.execute(sql`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
  await db.execute(sql`CREATE EXTENSION IF NOT EXISTS "pgcrypto"`);

  console.log('[migrate] Creating enum types...');
  await db.execute(sql`
    DO $$ BEGIN
      CREATE TYPE user_role AS ENUM ('superadmin', 'admin', 'member', 'guest');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
  await db.execute(sql`
    DO $$ BEGIN
      CREATE TYPE issue_status AS ENUM ('unresolved', 'resolved', 'ignored', 'escalating');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
  await db.execute(sql`
    DO $$ BEGIN
      CREATE TYPE alert_severity AS ENUM ('info', 'warning', 'critical');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);
  await db.execute(sql`
    DO $$ BEGIN
      CREATE TYPE alert_channel_type AS ENUM ('telegram_chat', 'webhook');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  console.log('[migrate] Creating tables...');

  // Organizations
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS organizations (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      name VARCHAR(255) NOT NULL,
      slug VARCHAR(100) NOT NULL UNIQUE,
      created_at TIMESTAMP DEFAULT NOW() NOT NULL,
      updated_at TIMESTAMP DEFAULT NOW() NOT NULL
    );
  `);

  // Users
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      email VARCHAR(320) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      role user_role DEFAULT 'member' NOT NULL,
      organization_id UUID NOT NULL REFERENCES organizations(id),
      telegram_user_id VARCHAR(100),
      two_factor_enabled BOOLEAN DEFAULT FALSE NOT NULL,
      two_factor_code VARCHAR(6),
      two_factor_expires_at TIMESTAMP,
      must_change_password BOOLEAN DEFAULT FALSE NOT NULL,
      created_at TIMESTAMP DEFAULT NOW() NOT NULL,
      updated_at TIMESTAMP DEFAULT NOW() NOT NULL
    );
    CREATE INDEX IF NOT EXISTS users_org_idx ON users(organization_id);
  `);

  // Sessions
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS sessions (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token VARCHAR(500) NOT NULL UNIQUE,
      expires_at TIMESTAMP NOT NULL,
      created_at TIMESTAMP DEFAULT NOW() NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);
    CREATE UNIQUE INDEX IF NOT EXISTS sessions_token_idx ON sessions(token);
  `);

  // Invite Links
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS invite_links (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      code VARCHAR(64) NOT NULL UNIQUE,
      role user_role DEFAULT 'member' NOT NULL,
      max_uses INTEGER DEFAULT 0 NOT NULL,
      use_count INTEGER DEFAULT 0 NOT NULL,
      expires_at TIMESTAMP,
      created_by UUID NOT NULL REFERENCES users(id),
      created_at TIMESTAMP DEFAULT NOW() NOT NULL
    );
  `);

  // Projects
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS projects (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      name VARCHAR(255) NOT NULL,
      slug VARCHAR(100) NOT NULL,
      platform VARCHAR(50),
      dsn_public VARCHAR(100) NOT NULL UNIQUE,
      dsn_secret UUID DEFAULT uuid_generate_v4() NOT NULL,
      rate_limit_per_min INTEGER DEFAULT 1000 NOT NULL,
      created_at TIMESTAMP DEFAULT NOW() NOT NULL,
      updated_at TIMESTAMP DEFAULT NOW() NOT NULL
    );
    CREATE INDEX IF NOT EXISTS projects_org_idx ON projects(organization_id);
    CREATE UNIQUE INDEX IF NOT EXISTS projects_slug_org_idx ON projects(organization_id, slug);
  `);

  // API Keys
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS api_keys (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name VARCHAR(255) NOT NULL,
      key_hash VARCHAR(255) NOT NULL,
      key_prefix VARCHAR(16) NOT NULL,
      scopes JSONB DEFAULT '["read"]' NOT NULL,
      last_used_at TIMESTAMP,
      created_at TIMESTAMP DEFAULT NOW() NOT NULL
    );
    CREATE INDEX IF NOT EXISTS api_keys_project_idx ON api_keys(project_id);
  `);

  // Issues
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS issues (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      fingerprint VARCHAR(64) NOT NULL,
      title TEXT NOT NULL,
      culprit TEXT,
      level VARCHAR(20) DEFAULT 'error' NOT NULL,
      status issue_status DEFAULT 'unresolved' NOT NULL,
      priority INTEGER,
      first_seen TIMESTAMP DEFAULT NOW() NOT NULL,
      last_seen TIMESTAMP DEFAULT NOW() NOT NULL,
      event_count INTEGER DEFAULT 1 NOT NULL,
      user_count INTEGER DEFAULT 0 NOT NULL,
      assigned_to UUID REFERENCES users(id),
      resolved_at TIMESTAMP,
      resolved_by UUID REFERENCES users(id),
      created_at TIMESTAMP DEFAULT NOW() NOT NULL,
      updated_at TIMESTAMP DEFAULT NOW() NOT NULL
    );
    CREATE INDEX IF NOT EXISTS issues_project_idx ON issues(project_id);
    CREATE UNIQUE INDEX IF NOT EXISTS issues_project_fingerprint_unique_idx ON issues(project_id, fingerprint);
    CREATE INDEX IF NOT EXISTS issues_status_idx ON issues(status);
    CREATE INDEX IF NOT EXISTS issues_last_seen_idx ON issues(last_seen);
  `);

  // Issue Events
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS issue_events (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      issue_id UUID NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
      event_id UUID DEFAULT uuid_generate_v4() NOT NULL,
      timestamp TIMESTAMP DEFAULT NOW() NOT NULL,
      environment VARCHAR(50),
      release VARCHAR(255),
      user_id VARCHAR(255),
      user_email VARCHAR(320),
      ip_address VARCHAR(45),
      os VARCHAR(100),
      browser VARCHAR(100),
      runtime VARCHAR(100),
      sdk_name VARCHAR(100),
      sdk_version VARCHAR(50),
      service VARCHAR(100),
      component VARCHAR(100),
      mechanism VARCHAR(100),
      handled BOOLEAN DEFAULT TRUE NOT NULL,
      symbolication_status VARCHAR(30) DEFAULT 'not_applicable' NOT NULL,
      clickhouse_event_id UUID,
      created_at TIMESTAMP DEFAULT NOW() NOT NULL
    );
    CREATE INDEX IF NOT EXISTS issue_events_issue_idx ON issue_events(issue_id);
    CREATE INDEX IF NOT EXISTS issue_events_ts_idx ON issue_events(timestamp);
    CREATE UNIQUE INDEX IF NOT EXISTS issue_events_event_id_idx ON issue_events(event_id);
  `);

  // Transactional event outbox
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS event_outbox (
      event_id UUID PRIMARY KEY,
      event_payload JSONB NOT NULL,
      alert_payload JSONB,
      event_published_at TIMESTAMP,
      alert_published_at TIMESTAMP,
      attempts INTEGER DEFAULT 0 NOT NULL,
      created_at TIMESTAMP DEFAULT NOW() NOT NULL
    );
    CREATE INDEX IF NOT EXISTS event_outbox_pending_idx ON event_outbox(event_published_at, alert_published_at);
  `);

  // Alert Rules
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS alert_rules (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name VARCHAR(255) NOT NULL,
      conditions JSONB DEFAULT '["new_issue"]' NOT NULL,
      filters JSONB DEFAULT '{}' NOT NULL,
      severity alert_severity DEFAULT 'warning' NOT NULL,
      enabled BOOLEAN DEFAULT TRUE NOT NULL,
      created_at TIMESTAMP DEFAULT NOW() NOT NULL,
      updated_at TIMESTAMP DEFAULT NOW() NOT NULL
    );
    CREATE INDEX IF NOT EXISTS alert_rules_project_idx ON alert_rules(project_id);
  `);
  await db.execute(sql`
    DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'alert_rules' AND column_name = 'filters'
      ) THEN
        ALTER TABLE alert_rules ADD COLUMN filters JSONB DEFAULT '{}' NOT NULL;
      END IF;
    END $$;
  `);

  // Alert Channels
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS alert_channels (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      alert_rule_id UUID NOT NULL REFERENCES alert_rules(id) ON DELETE CASCADE,
      type alert_channel_type NOT NULL,
      config JSONB DEFAULT '{}' NOT NULL,
      throttle_seconds INTEGER DEFAULT 60 NOT NULL,
      created_at TIMESTAMP DEFAULT NOW() NOT NULL
    );
    CREATE INDEX IF NOT EXISTS alert_channels_rule_idx ON alert_channels(alert_rule_id);
  `);
  await db.execute(sql`
    DELETE FROM alert_channels WHERE type::text NOT IN ('telegram_chat', 'webhook');
    UPDATE alert_rules SET conditions = '["new_issue"]'::jsonb
      WHERE conditions IS DISTINCT FROM '["new_issue"]'::jsonb;
    UPDATE alert_rules SET filters = '{}'::jsonb WHERE filters IS NULL;
  `);

  // Alert Delivery History
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS alert_deliveries (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      alert_rule_id UUID REFERENCES alert_rules(id) ON DELETE SET NULL,
      alert_channel_id UUID REFERENCES alert_channels(id) ON DELETE SET NULL,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      issue_id UUID,
      alert_type VARCHAR(50) NOT NULL,
      channel_type VARCHAR(50) NOT NULL,
      status VARCHAR(20) NOT NULL,
      attempts INTEGER DEFAULT 1 NOT NULL,
      response_status INTEGER,
      error TEXT,
      created_at TIMESTAMP DEFAULT NOW() NOT NULL
    );
    CREATE INDEX IF NOT EXISTS alert_deliveries_project_idx ON alert_deliveries(project_id);
    CREATE INDEX IF NOT EXISTS alert_deliveries_rule_idx ON alert_deliveries(alert_rule_id);
    CREATE INDEX IF NOT EXISTS alert_deliveries_created_at_idx ON alert_deliveries(created_at);
  `);

  // Source Maps
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS source_maps (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      release VARCHAR(255) NOT NULL,
      filename VARCHAR(500) NOT NULL,
      minio_path VARCHAR(1000) NOT NULL,
      created_at TIMESTAMP DEFAULT NOW() NOT NULL
    );
    CREATE INDEX IF NOT EXISTS source_maps_project_idx ON source_maps(project_id);
    CREATE INDEX IF NOT EXISTS source_maps_release_idx ON source_maps(project_id, release);
  `);

  // Global Settings
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS global_settings (
      key VARCHAR(100) PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMP DEFAULT NOW() NOT NULL
    );
  `);

  // ── Migration 002: Full-text Search ──
  console.log('[migrate] Applying migration 002: Full-text Search...');
  await db.execute(sql`
    DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'issues' AND column_name = 'search_vector'
      ) THEN
        ALTER TABLE issues
          ADD COLUMN search_vector tsvector
          GENERATED ALWAYS AS (
            to_tsvector('english', coalesce(title, '') || ' ' || coalesce(culprit, ''))
          ) STORED;
      END IF;
    END $$;
    CREATE INDEX IF NOT EXISTS issues_search_vector_idx ON issues USING GIN (search_vector);
  `);

  // ── Migration 003: Huyentry event contract 0.2 ──
  console.log('[migrate] Applying migration 003: Event contract 0.2...');
  await db.execute(sql`
    ALTER TABLE api_keys ALTER COLUMN key_prefix TYPE VARCHAR(16);
    ALTER TABLE issue_events ADD COLUMN IF NOT EXISTS service VARCHAR(100);
    ALTER TABLE issue_events ADD COLUMN IF NOT EXISTS component VARCHAR(100);
    ALTER TABLE issue_events ADD COLUMN IF NOT EXISTS mechanism VARCHAR(100);
    ALTER TABLE issue_events ADD COLUMN IF NOT EXISTS handled BOOLEAN DEFAULT TRUE NOT NULL;
    ALTER TABLE issue_events ADD COLUMN IF NOT EXISTS symbolication_status VARCHAR(30) DEFAULT 'not_applicable' NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS issue_events_event_id_idx ON issue_events(event_id);
    CREATE UNIQUE INDEX IF NOT EXISTS issues_project_fingerprint_unique_idx ON issues(project_id, fingerprint);
    CREATE TABLE IF NOT EXISTS event_outbox (
      event_id UUID PRIMARY KEY,
      event_payload JSONB NOT NULL,
      alert_payload JSONB,
      event_published_at TIMESTAMP,
      alert_published_at TIMESTAMP,
      attempts INTEGER DEFAULT 0 NOT NULL,
      created_at TIMESTAMP DEFAULT NOW() NOT NULL
    );
    CREATE INDEX IF NOT EXISTS event_outbox_pending_idx ON event_outbox(event_published_at, alert_published_at);
  `);

  console.log('[migrate] Migration complete!');
}

migrate()
  .then(() => {
    console.log('[migrate] Done');
    process.exit(0);
  })
  .catch((err) => {
    console.error('[migrate] Error:', err);
    process.exit(1);
  });
