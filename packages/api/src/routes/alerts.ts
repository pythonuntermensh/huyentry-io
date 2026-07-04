import { Elysia, t } from 'elysia';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db, schema } from '../db';
import { publishAlert } from '../db/rabbitmq';
import { requireAdmin, requireAuth } from '../middleware/auth';

const { alertChannels, alertDeliveries, alertRules, projects } = schema;

const SIMPLE_CONDITIONS = ['new_issue'];
const SUPPORTED_CHANNELS = ['telegram_chat', 'webhook'] as const;

type SupportedChannel = typeof SUPPORTED_CHANNELS[number];

type AlertFiltersInput = {
  environment?: string;
  release?: string;
  level?: string;
  minEvents?: number;
};

type AlertChannelInput = {
  type: SupportedChannel;
  config?: Record<string, unknown>;
  throttleSeconds?: number;
};

type AlertRuleBody = {
  projectId?: string;
  name?: string;
  severity?: 'info' | 'warning' | 'critical';
  enabled?: boolean;
  filters?: AlertFiltersInput;
  channels?: AlertChannelInput[];
};

const alertFiltersSchema = t.Object({
  environment: t.Optional(t.String()),
  release: t.Optional(t.String()),
  level: t.Optional(t.Union([
    t.Literal('debug'),
    t.Literal('info'),
    t.Literal('warning'),
    t.Literal('error'),
    t.Literal('fatal'),
  ])),
  minEvents: t.Optional(t.Number({ minimum: 1 })),
});

const channelSchema = t.Object({
  type: t.Union([t.Literal('telegram_chat'), t.Literal('webhook')]),
  config: t.Optional(t.Record(t.String(), t.Any())),
  throttleSeconds: t.Optional(t.Number({ minimum: 0 })),
});

function cleanString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function normalizeFilters(filters?: AlertFiltersInput | null) {
  const normalized: Record<string, string | number> = {};
  const environment = cleanString(filters?.environment);
  const release = cleanString(filters?.release);
  const level = cleanString(filters?.level)?.toLowerCase();
  const minEvents = Number(filters?.minEvents ?? 0);

  if (environment) normalized.environment = environment;
  if (release) normalized.release = release;
  if (level) normalized.level = level;
  if (Number.isFinite(minEvents) && minEvents > 1) {
    normalized.minEvents = Math.floor(minEvents);
  }

  return normalized;
}

function normalizeThrottleSeconds(value: unknown) {
  const parsed = Number(value ?? 60);
  if (!Number.isFinite(parsed)) return 60;
  return Math.max(0, Math.min(86_400, Math.floor(parsed)));
}

function normalizeChannels(channels: AlertChannelInput[] = []) {
  const normalized = [];

  for (const channel of channels) {
    if (!SUPPORTED_CHANNELS.includes(channel.type)) {
      return { error: `Unsupported channel type: ${channel.type}`, channels: [] };
    }

    const config = channel.config || {};
    const throttleSeconds = normalizeThrottleSeconds(channel.throttleSeconds);

    if (channel.type === 'telegram_chat') {
      const chatId = cleanString(config.chat_id) || cleanString(config.chatId);
      if (!chatId) return { error: 'Telegram chat channel requires chat_id', channels: [] };

      const topicId = cleanString(config.topic_id) || cleanString(config.topicId);
      normalized.push({
        type: channel.type,
        config: topicId ? { chat_id: chatId, topic_id: topicId } : { chat_id: chatId },
        throttleSeconds,
      });
      continue;
    }

    const url = cleanString(config.url);
    if (!url) return { error: 'Webhook channel requires url', channels: [] };

    const secret = cleanString(config.secret);
    normalized.push({
      type: channel.type,
      config: secret ? { url, secret } : { url },
      throttleSeconds,
    });
  }

  return { channels: normalized };
}

async function findProjectForOrg(projectId: string, organizationId: string) {
  const [project] = await db.select()
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.organizationId, organizationId)))
    .limit(1);

  return project;
}

async function findRuleForOrg(ruleId: string, organizationId: string) {
  const [row] = await db.select({ rule: alertRules, project: projects })
    .from(alertRules)
    .innerJoin(projects, eq(alertRules.projectId, projects.id))
    .where(and(eq(alertRules.id, ruleId), eq(projects.organizationId, organizationId)))
    .limit(1);

  return row;
}

async function attachChannels<T extends typeof alertRules.$inferSelect>(rules: T[]) {
  return Promise.all(
    rules.map(async (rule) => {
      const channels = await db.select()
        .from(alertChannels)
        .where(eq(alertChannels.alertRuleId, rule.id))
        .orderBy(alertChannels.createdAt);

      return { ...rule, channels };
    })
  );
}

export const alertRoutes = new Elysia({ prefix: '/api/alerts' })
  .get('/', async ({ request, query, set }) => {
    const auth = await requireAuth(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    if (query?.projectId) {
      const project = await findProjectForOrg(query.projectId, auth.user.organizationId);
      if (!project) { set.status = 404; return { error: 'Project not found' }; }

      const rules = await db.select()
        .from(alertRules)
        .where(eq(alertRules.projectId, project.id))
        .orderBy(desc(alertRules.createdAt));

      return { rules: await attachChannels(rules) };
    }

    const orgProjects = await db.select({ id: projects.id })
      .from(projects)
      .where(eq(projects.organizationId, auth.user.organizationId));

    if (orgProjects.length === 0) return { rules: [] };

    const rules = await db.select()
      .from(alertRules)
      .where(inArray(alertRules.projectId, orgProjects.map((project) => project.id)))
      .orderBy(desc(alertRules.createdAt));

    return { rules: await attachChannels(rules) };
  })

  .get('/deliveries', async ({ request, query, set }) => {
    const auth = await requireAuth(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const limit = Math.max(1, Math.min(Number(query?.limit || 50), 100));

    if (query?.ruleId) {
      const scopedRule = await findRuleForOrg(query.ruleId, auth.user.organizationId);
      if (!scopedRule) { set.status = 404; return { error: 'Alert rule not found' }; }

      const deliveries = await db.select({
        id: alertDeliveries.id,
        alertRuleId: alertDeliveries.alertRuleId,
        alertChannelId: alertDeliveries.alertChannelId,
        projectId: alertDeliveries.projectId,
        projectName: projects.name,
        ruleName: alertRules.name,
        issueId: alertDeliveries.issueId,
        alertType: alertDeliveries.alertType,
        channelType: alertDeliveries.channelType,
        status: alertDeliveries.status,
        attempts: alertDeliveries.attempts,
        responseStatus: alertDeliveries.responseStatus,
        error: alertDeliveries.error,
        createdAt: alertDeliveries.createdAt,
      })
        .from(alertDeliveries)
        .innerJoin(projects, eq(alertDeliveries.projectId, projects.id))
        .leftJoin(alertRules, eq(alertDeliveries.alertRuleId, alertRules.id))
        .where(eq(alertDeliveries.alertRuleId, scopedRule.rule.id))
        .orderBy(desc(alertDeliveries.createdAt))
        .limit(limit);

      return { deliveries };
    }

    const deliveries = await db.select({
      id: alertDeliveries.id,
      alertRuleId: alertDeliveries.alertRuleId,
      alertChannelId: alertDeliveries.alertChannelId,
      projectId: alertDeliveries.projectId,
      projectName: projects.name,
      ruleName: alertRules.name,
      issueId: alertDeliveries.issueId,
      alertType: alertDeliveries.alertType,
      channelType: alertDeliveries.channelType,
      status: alertDeliveries.status,
      attempts: alertDeliveries.attempts,
      responseStatus: alertDeliveries.responseStatus,
      error: alertDeliveries.error,
      createdAt: alertDeliveries.createdAt,
    })
      .from(alertDeliveries)
      .innerJoin(projects, eq(alertDeliveries.projectId, projects.id))
      .leftJoin(alertRules, eq(alertDeliveries.alertRuleId, alertRules.id))
      .where(eq(projects.organizationId, auth.user.organizationId))
      .orderBy(desc(alertDeliveries.createdAt))
      .limit(limit);

    return { deliveries };
  })

  .post('/', async ({ request, body, set }) => {
    const auth = await requireAdmin(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const payload = body as AlertRuleBody;
    const project = await findProjectForOrg(payload.projectId!, auth.user.organizationId);
    if (!project) { set.status = 404; return { error: 'Project not found' }; }

    const channelResult = normalizeChannels(payload.channels || []);
    if ('error' in channelResult) { set.status = 400; return { error: channelResult.error }; }
    if (channelResult.channels.length === 0) {
      set.status = 400;
      return { error: 'Add at least one alert channel' };
    }

    const [rule] = await db.insert(alertRules).values({
      projectId: project.id,
      name: payload.name!,
      conditions: SIMPLE_CONDITIONS,
      severity: payload.severity || 'warning',
      enabled: payload.enabled ?? true,
      filters: normalizeFilters(payload.filters),
    }).returning();

    await db.insert(alertChannels).values(
      channelResult.channels.map((channel) => ({
        alertRuleId: rule.id,
        type: channel.type,
        config: channel.config,
        throttleSeconds: channel.throttleSeconds,
      }))
    );

    const [result] = await attachChannels([rule]);
    return result;
  }, {
    body: t.Object({
      projectId: t.String(),
      name: t.String({ minLength: 1 }),
      severity: t.Optional(t.Union([
        t.Literal('info'),
        t.Literal('warning'),
        t.Literal('critical'),
      ])),
      enabled: t.Optional(t.Boolean()),
      filters: t.Optional(alertFiltersSchema),
      channels: t.Array(channelSchema),
    }),
  })

  .post('/:id/test', async ({ params, request, set }) => {
    const auth = await requireAdmin(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const scopedRule = await findRuleForOrg(params.id, auth.user.organizationId);
    if (!scopedRule) { set.status = 404; return { error: 'Alert rule not found' }; }

    const filters = normalizeFilters(scopedRule.rule.filters as AlertFiltersInput);

    await publishAlert({
      type: 'new_issue',
      rule_id: scopedRule.rule.id,
      issue_id: '00000000-0000-0000-0000-000000000000',
      project_id: scopedRule.rule.projectId,
      title: `Test alert: ${scopedRule.rule.name}`,
      exception_type: 'TestAlert',
      environment: String(filters.environment || 'test'),
      release: String(filters.release || 'local'),
      level: String(filters.level || 'error'),
      event_count: Number(filters.minEvents || 1),
      is_new_issue: true,
      timestamp: new Date().toISOString(),
      test: true,
    });

    return { ok: true };
  })

  .put('/:id', async ({ params, request, body, set }) => {
    const auth = await requireAdmin(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const scopedRule = await findRuleForOrg(params.id, auth.user.organizationId);
    if (!scopedRule) { set.status = 404; return { error: 'Alert rule not found' }; }

    const payload = body as AlertRuleBody;
    const updates: Partial<typeof alertRules.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (payload.name !== undefined) updates.name = payload.name;
    if (payload.severity !== undefined) updates.severity = payload.severity;
    if (payload.enabled !== undefined) updates.enabled = payload.enabled;
    if (payload.filters !== undefined) updates.filters = normalizeFilters(payload.filters);
    updates.conditions = SIMPLE_CONDITIONS;

    const [rule] = await db.update(alertRules)
      .set(updates)
      .where(eq(alertRules.id, scopedRule.rule.id))
      .returning();

    if (payload.channels !== undefined) {
      const channelResult = normalizeChannels(payload.channels);
      if ('error' in channelResult) { set.status = 400; return { error: channelResult.error }; }

      await db.delete(alertChannels).where(eq(alertChannels.alertRuleId, rule.id));
      if (channelResult.channels.length > 0) {
        await db.insert(alertChannels).values(
          channelResult.channels.map((channel) => ({
            alertRuleId: rule.id,
            type: channel.type,
            config: channel.config,
            throttleSeconds: channel.throttleSeconds,
          }))
        );
      }
    }

    const [result] = await attachChannels([rule]);
    return result;
  }, {
    body: t.Object({
      name: t.Optional(t.String({ minLength: 1 })),
      severity: t.Optional(t.Union([
        t.Literal('info'),
        t.Literal('warning'),
        t.Literal('critical'),
      ])),
      enabled: t.Optional(t.Boolean()),
      filters: t.Optional(alertFiltersSchema),
      channels: t.Optional(t.Array(channelSchema)),
    }),
  })

  .delete('/:id', async ({ params, request, set }) => {
    const auth = await requireAdmin(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const scopedRule = await findRuleForOrg(params.id, auth.user.organizationId);
    if (!scopedRule) { set.status = 404; return { error: 'Alert rule not found' }; }

    await db.delete(alertChannels).where(eq(alertChannels.alertRuleId, scopedRule.rule.id));
    await db.delete(alertRules).where(eq(alertRules.id, scopedRule.rule.id));

    return { ok: true };
  })

  .post('/:id/toggle', async ({ params, request, set }) => {
    const auth = await requireAdmin(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const scopedRule = await findRuleForOrg(params.id, auth.user.organizationId);
    if (!scopedRule) { set.status = 404; return { error: 'Alert rule not found' }; }

    const [updated] = await db.update(alertRules)
      .set({ enabled: !scopedRule.rule.enabled, updatedAt: new Date() })
      .where(eq(alertRules.id, scopedRule.rule.id))
      .returning();

    return updated;
  });
