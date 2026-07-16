import { pgTable, uuid, varchar, text, timestamp, boolean, integer, jsonb, uniqueIndex, index, pgEnum, customType } from 'drizzle-orm/pg-core';

// Custom tsvector type for drizzle ORM (used for querying only; column is GENERATED in Postgres)
const tsvector = customType<{ data: string; driverData: string }>({
  dataType() { return 'tsvector'; },
});

// ── Enums ──
export const userRoleEnum = pgEnum('user_role', ['superadmin', 'admin', 'member', 'guest']);
export const issueStatusEnum = pgEnum('issue_status', ['unresolved', 'resolved', 'ignored', 'escalating']);
export const alertSeverityEnum = pgEnum('alert_severity', ['info', 'warning', 'critical']);
export const alertChannelTypeEnum = pgEnum('alert_channel_type', ['telegram_chat', 'webhook']);

// ── Organizations ──
export const organizations = pgTable('organizations', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 255 }).notNull(),
  slug: varchar('slug', { length: 100 }).notNull().unique(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ── Users ──
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: varchar('email', { length: 320 }).notNull().unique(),
  passwordHash: varchar('password_hash', { length: 255 }).notNull(),
  role: userRoleEnum('role').default('member').notNull(),
  organizationId: uuid('organization_id').references(() => organizations.id).notNull(),
  telegramUserId: varchar('telegram_user_id', { length: 100 }),
  twoFactorEnabled: boolean('two_factor_enabled').default(false).notNull(),
  twoFactorCode: varchar('two_factor_code', { length: 6 }),
  twoFactorExpiresAt: timestamp('two_factor_expires_at'),
  mustChangePassword: boolean('must_change_password').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
  orgIdx: index('users_org_idx').on(table.organizationId),
}));

// ── Sessions ──
export const sessions = pgTable('sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  token: varchar('token', { length: 500 }).notNull().unique(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
  userIdx: index('sessions_user_idx').on(table.userId),
  tokenIdx: uniqueIndex('sessions_token_idx').on(table.token),
}));

// ── Invite Links ──
export const inviteLinks = pgTable('invite_links', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
  code: varchar('code', { length: 64 }).notNull().unique(),
  role: userRoleEnum('role').default('member').notNull(),
  maxUses: integer('max_uses').default(0).notNull(), // 0 = unlimited
  useCount: integer('use_count').default(0).notNull(),
  expiresAt: timestamp('expires_at'),
  createdBy: uuid('created_by').references(() => users.id).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ── Projects ──
export const projects = pgTable('projects', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }).notNull(),
  name: varchar('name', { length: 255 }).notNull(),
  slug: varchar('slug', { length: 100 }).notNull(),
  platform: varchar('platform', { length: 50 }),
  dsnPublic: varchar('dsn_public', { length: 100 }).notNull().unique(),
  dsnSecret: uuid('dsn_secret').defaultRandom().notNull(),
  rateLimitPerMin: integer('rate_limit_per_min').default(1000).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
  orgIdx: index('projects_org_idx').on(table.organizationId),
  slugOrgIdx: uniqueIndex('projects_slug_org_idx').on(table.organizationId, table.slug),
}));

// ── API Keys ──
export const apiKeys = pgTable('api_keys', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }).notNull(),
  name: varchar('name', { length: 255 }).notNull(),
  keyHash: varchar('key_hash', { length: 255 }).notNull(),
  keyPrefix: varchar('key_prefix', { length: 16 }).notNull(),
  scopes: jsonb('scopes').default('["read"]').notNull(),
  lastUsedAt: timestamp('last_used_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
  projectIdx: index('api_keys_project_idx').on(table.projectId),
}));

// ── Issues ──
export const issues = pgTable('issues', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }).notNull(),
  fingerprint: varchar('fingerprint', { length: 64 }).notNull(),
  title: text('title').notNull(),
  culprit: text('culprit'),
  level: varchar('level', { length: 20 }).default('error').notNull(),
  status: issueStatusEnum('status').default('unresolved').notNull(),
  priority: integer('priority'), // 1-10, AI-calculated or manual
  firstSeen: timestamp('first_seen').defaultNow().notNull(),
  lastSeen: timestamp('last_seen').defaultNow().notNull(),
  eventCount: integer('event_count').default(1).notNull(),
  userCount: integer('user_count').default(0).notNull(),
  assignedTo: uuid('assigned_to').references(() => users.id),
  resolvedAt: timestamp('resolved_at'),
  resolvedBy: uuid('resolved_by').references(() => users.id),
  searchVector: tsvector('search_vector'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
  projectIdx: index('issues_project_idx').on(table.projectId),
  fingerprintUniqueIdx: uniqueIndex('issues_project_fingerprint_unique_idx').on(table.projectId, table.fingerprint),
  statusIdx: index('issues_status_idx').on(table.status),
  lastSeenIdx: index('issues_last_seen_idx').on(table.lastSeen),
}));

// ── Issue Events (metadata stored in PG, full data in ClickHouse) ──
export const issueEvents = pgTable('issue_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  issueId: uuid('issue_id').references(() => issues.id, { onDelete: 'cascade' }).notNull(),
  eventId: uuid('event_id').defaultRandom().notNull(),
  timestamp: timestamp('timestamp').defaultNow().notNull(),
  environment: varchar('environment', { length: 50 }),
  release: varchar('release', { length: 255 }),
  userId: varchar('user_id', { length: 255 }),
  userEmail: varchar('user_email', { length: 320 }),
  ipAddress: varchar('ip_address', { length: 45 }),
  os: varchar('os', { length: 100 }),
  browser: varchar('browser', { length: 100 }),
  runtime: varchar('runtime', { length: 100 }),
  sdkName: varchar('sdk_name', { length: 100 }),
  sdkVersion: varchar('sdk_version', { length: 50 }),
  service: varchar('service', { length: 100 }),
  component: varchar('component', { length: 100 }),
  mechanism: varchar('mechanism', { length: 100 }),
  handled: boolean('handled').default(true).notNull(),
  symbolicationStatus: varchar('symbolication_status', { length: 30 }).default('not_applicable').notNull(),
  clickhouseEventId: uuid('clickhouse_event_id'), // reference to ClickHouse
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
  issueIdx: index('issue_events_issue_idx').on(table.issueId),
  timestampIdx: index('issue_events_ts_idx').on(table.timestamp),
  eventIdIdx: uniqueIndex('issue_events_event_id_idx').on(table.eventId),
}));

// ── Transactional event outbox ──
export const eventOutbox = pgTable('event_outbox', {
  eventId: uuid('event_id').primaryKey(),
  eventPayload: jsonb('event_payload').notNull(),
  alertPayload: jsonb('alert_payload'),
  eventPublishedAt: timestamp('event_published_at'),
  alertPublishedAt: timestamp('alert_published_at'),
  attempts: integer('attempts').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
  pendingIdx: index('event_outbox_pending_idx').on(table.eventPublishedAt, table.alertPublishedAt),
}));

// ── Alert Rules ──
export const alertRules = pgTable('alert_rules', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }).notNull(),
  name: varchar('name', { length: 255 }).notNull(),
  conditions: jsonb('conditions').default('["new_issue"]').notNull(),
  filters: jsonb('filters').default('{}').notNull(),
  // Supported trigger is intentionally simple for internal use: ["new_issue"]
  // filters: { environment?, release?, level?, minEvents? }
  severity: alertSeverityEnum('severity').default('warning').notNull(),
  enabled: boolean('enabled').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
  projectIdx: index('alert_rules_project_idx').on(table.projectId),
}));

// ── Alert Channels ──
export const alertChannels = pgTable('alert_channels', {
  id: uuid('id').primaryKey().defaultRandom(),
  alertRuleId: uuid('alert_rule_id').references(() => alertRules.id, { onDelete: 'cascade' }).notNull(),
  type: alertChannelTypeEnum('type').notNull(),
  config: jsonb('config').default('{}').notNull(),
  // telegram_chat: { chat_id, topic_id? }
  // webhook: { url, secret? }
  throttleSeconds: integer('throttle_seconds').default(60).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
  ruleIdx: index('alert_channels_rule_idx').on(table.alertRuleId),
}));

// ── Alert Delivery History ──
export const alertDeliveries = pgTable('alert_deliveries', {
  id: uuid('id').primaryKey().defaultRandom(),
  alertRuleId: uuid('alert_rule_id').references(() => alertRules.id, { onDelete: 'set null' }),
  alertChannelId: uuid('alert_channel_id').references(() => alertChannels.id, { onDelete: 'set null' }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }).notNull(),
  issueId: uuid('issue_id'),
  alertType: varchar('alert_type', { length: 50 }).notNull(),
  channelType: varchar('channel_type', { length: 50 }).notNull(),
  status: varchar('status', { length: 20 }).notNull(),
  attempts: integer('attempts').default(1).notNull(),
  responseStatus: integer('response_status'),
  error: text('error'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
  projectIdx: index('alert_deliveries_project_idx').on(table.projectId),
  ruleIdx: index('alert_deliveries_rule_idx').on(table.alertRuleId),
  createdAtIdx: index('alert_deliveries_created_at_idx').on(table.createdAt),
}));

// ── Source Maps ──
export const sourceMaps = pgTable('source_maps', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }).notNull(),
  release: varchar('release', { length: 255 }).notNull(),
  filename: varchar('filename', { length: 500 }).notNull(),
  minioPath: varchar('minio_path', { length: 1000 }).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
  projectIdx: index('source_maps_project_idx').on(table.projectId),
  releaseIdx: index('source_maps_release_idx').on(table.projectId, table.release),
}));

// ── Global Settings ──
export const globalSettings = pgTable('global_settings', {
  key: varchar('key', { length: 100 }).primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});
