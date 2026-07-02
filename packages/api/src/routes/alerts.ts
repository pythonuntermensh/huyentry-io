import { Elysia, t } from 'elysia';
import { eq, and } from 'drizzle-orm';
import { db, schema } from '../db';
import { requireAuth, requireAdmin } from '../middleware/auth';

const { alertRules, alertChannels, projects } = schema;

export const alertRoutes = new Elysia({ prefix: '/api/alerts' })
  // ── List Alert Rules (per project or all) ──
  .get('/', async ({ request, headers, set, query }) => {
    const auth = await requireAuth(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    let rules;
    if (query?.projectId) {
      rules = await db.select().from(alertRules)
        .where(eq(alertRules.projectId, query.projectId))
        .orderBy(alertRules.createdAt);
    } else {
      const orgProjects = await db.select({ id: projects.id })
        .from(projects)
        .where(eq(projects.organizationId, auth.user.organizationId));

      if (orgProjects.length === 0) return { rules: [] };

      // Get all rules for all org projects
      const allRules: typeof alertRules.$inferSelect[] = [];
      for (const p of orgProjects) {
        const pr = await db.select().from(alertRules)
          .where(eq(alertRules.projectId, p.id));
        allRules.push(...pr);
      }
      rules = allRules;
    }

    // Attach channels to each rule
    const rulesWithChannels = await Promise.all(
      rules.map(async (rule) => {
        const channels = await db.select().from(alertChannels)
          .where(eq(alertChannels.alertRuleId, rule.id));
        return { ...rule, channels };
      })
    );

    return { rules: rulesWithChannels };
  })

  // ── Create Alert Rule ──
  .post('/', async ({ request, headers, body, set }) => {
    const auth = await requireAdmin(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const [rule] = await db.insert(alertRules).values({
      projectId: body.projectId,
      name: body.name,
      conditions: body.conditions || ['new_issue'],
      severity: body.severity || 'warning',
      enabled: body.enabled ?? true,
    }).returning();

    // Create channels
    if (body.channels?.length) {
      await db.insert(alertChannels).values(
        body.channels.map((ch: any) => ({
          alertRuleId: rule.id,
          type: ch.type,
          config: ch.config || {},
          throttleSeconds: ch.throttleSeconds || 60,
        }))
      );
    }

    const channels = await db.select().from(alertChannels)
      .where(eq(alertChannels.alertRuleId, rule.id));

    return { ...rule, channels };
  }, {
    body: t.Object({
      projectId: t.String(),
      name: t.String({ minLength: 1 }),
      conditions: t.Optional(t.Array(t.String())),
      severity: t.Optional(t.Union([
        t.Literal('info'),
        t.Literal('warning'),
        t.Literal('critical'),
      ])),
      enabled: t.Optional(t.Boolean()),
      channels: t.Optional(t.Array(t.Object({
        type: t.Union([
          t.Literal('telegram_chat'),
          t.Literal('telegram_dm'),
          t.Literal('webhook'),
          t.Literal('email'),
        ]),
        config: t.Optional(t.Record(t.String(), t.Any())),
        throttleSeconds: t.Optional(t.Number()),
      }))),
    }),
  })

  // ── Update Alert Rule ──
  .put('/:id', async ({ params, request, headers, body, set }) => {
    const auth = await requireAdmin(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const [rule] = await db.update(alertRules)
      .set({
        name: body.name,
        conditions: body.conditions,
        severity: body.severity,
        enabled: body.enabled,
        updatedAt: new Date(),
      })
      .where(eq(alertRules.id, params.id))
      .returning();

    if (!rule) { set.status = 404; return { error: 'Alert rule not found' }; }

    // Replace channels if provided
    if (body.channels) {
      await db.delete(alertChannels).where(eq(alertChannels.alertRuleId, rule.id));
      if (body.channels.length > 0) {
        await db.insert(alertChannels).values(
          body.channels.map((ch: any) => ({
            alertRuleId: rule.id,
            type: ch.type,
            config: ch.config || {},
            throttleSeconds: ch.throttleSeconds || 60,
          }))
        );
      }
    }

    const channels = await db.select().from(alertChannels)
      .where(eq(alertChannels.alertRuleId, rule.id));

    return { ...rule, channels };
  }, {
    body: t.Object({
      name: t.Optional(t.String()),
      conditions: t.Optional(t.Array(t.String())),
      severity: t.Optional(t.Union([
        t.Literal('info'), t.Literal('warning'), t.Literal('critical'),
      ])),
      enabled: t.Optional(t.Boolean()),
      channels: t.Optional(t.Array(t.Object({
        type: t.Union([
          t.Literal('telegram_chat'), t.Literal('telegram_dm'),
          t.Literal('webhook'), t.Literal('email'),
        ]),
        config: t.Optional(t.Record(t.String(), t.Any())),
        throttleSeconds: t.Optional(t.Number()),
      }))),
    }),
  })

  // ── Delete Alert Rule ──
  .delete('/:id', async ({ params, request, headers, set }) => {
    const auth = await requireAdmin(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    await db.delete(alertChannels).where(eq(alertChannels.alertRuleId, params.id));
    await db.delete(alertRules).where(eq(alertRules.id, params.id));

    return { ok: true };
  })

  // ── Toggle Alert Rule ──
  .post('/:id/toggle', async ({ params, request, headers, set }) => {
    const auth = await requireAdmin(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const [rule] = await db.select().from(alertRules).where(eq(alertRules.id, params.id)).limit(1);
    if (!rule) { set.status = 404; return { error: 'Alert rule not found' }; }

    const [updated] = await db.update(alertRules)
      .set({ enabled: !rule.enabled, updatedAt: new Date() })
      .where(eq(alertRules.id, params.id))
      .returning();

    return updated;
  });
