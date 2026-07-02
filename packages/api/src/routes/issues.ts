import { Elysia, t } from 'elysia';
import { eq, and, desc, count, sql, inArray } from 'drizzle-orm';
import { db, schema } from '../db';
import { getClickhouse } from '../db/clickhouse';
import { requireAuth } from '../middleware/auth';

const { issues, issueEvents, projects } = schema;
const issueStatuses = ['unresolved', 'resolved', 'ignored', 'escalating'] as const;

export const issueRoutes = new Elysia({ prefix: '/api/issues' })
  // ── List Issues ──
  .get('/', async ({ request, headers, set, query }) => {
    const auth = await requireAuth(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const conditions = [];
    const searchTerm = query?.search as string | undefined;
    const limit = Number(query?.limit || 25);
    const offset = Number(query?.offset || 0);

    // Filter by project
    if (query?.projectId) {
      conditions.push(eq(issues.projectId, query.projectId));
    } else {
      // Only projects in user's org
      const orgProjects = await db.select({ id: projects.id })
        .from(projects)
        .where(eq(projects.organizationId, auth.user.organizationId));
      if (orgProjects.length === 0) return { issues: [], total: 0 };
      conditions.push(inArray(issues.projectId, orgProjects.map(p => p.id)));
    }

    if (query?.status && issueStatuses.includes(query.status as any)) {
      conditions.push(eq(issues.status, query.status as typeof issueStatuses[number]));
    }
    if (query?.level) conditions.push(eq(issues.level, query.level));
    if (query?.assignedTo) conditions.push(eq(issues.assignedTo, query.assignedTo));

    // Full-text search using ts_query
    if (searchTerm && searchTerm.trim().length > 0) {
      const sanitized = searchTerm.trim().replace(/[^\w\s-]/g, '').split(/\s+/).filter(Boolean).join(' & ');
      if (sanitized.length > 0) {
        conditions.push(
          sql`${issues.searchVector} @@ to_tsquery('english', ${sanitized + ':*'})`
        );
      }
    }

    const where = and(...conditions);

    const [list, total] = await Promise.all([
      db.select()
        .from(issues)
        .where(where)
        .orderBy(desc(issues.lastSeen))
        .limit(limit)
        .offset(offset),
      db.select({ count: count() }).from(issues).where(where),
    ]);

    return { issues: list, total: total[0]?.count || 0 };
  })

  // ── Get Issue Detail ──
  .get('/:id', async ({ params, request, headers, set }) => {
    const auth = await requireAuth(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const [issue] = await db.select().from(issues).where(eq(issues.id, params.id)).limit(1);
    if (!issue) { set.status = 404; return { error: 'Issue not found' }; }

    // Get recent events metadata from PG
    const events = await db.select()
      .from(issueEvents)
      .where(eq(issueEvents.issueId, issue.id))
      .orderBy(desc(issueEvents.timestamp))
      .limit(50);

    // Get full event data from ClickHouse
    const ch = getClickhouse();
    const chEvents = await ch.query({
      query: `
        SELECT * FROM huyentry.events
        WHERE issue_id = {issueId:UUID}
        ORDER BY timestamp DESC
        LIMIT 20
      `,
      query_params: { issueId: issue.id },
    });
    const fullEvents = await chEvents.json();

    // Get hourly stats
    const stats = await ch.query({
      query: `
        SELECT hour, event_count, unique_users
        FROM huyentry.event_hourly_stats
        WHERE issue_id = {issueId:UUID}
          AND hour >= now() - INTERVAL 30 DAY
        ORDER BY hour
      `,
      query_params: { issueId: issue.id },
    });
    const hourlyStats = await stats.json();

    return {
      issue,
      events,
      fullEvents,
      hourlyStats: hourlyStats.data || [],
    };
  })

  // ── Update Issue Status ──
  .put('/:id', async ({ params, request, headers, body, set }) => {
    const auth = await requireAuth(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const updateData: Record<string, any> = { updatedAt: new Date() };
    if (body.status) updateData.status = body.status;
    if (body.assignedTo !== undefined) updateData.assignedTo = body.assignedTo;
    if (body.priority !== undefined) updateData.priority = body.priority;

    if (body.status === 'resolved') {
      updateData.resolvedAt = new Date();
      updateData.resolvedBy = auth.user.id;
    } else if (body.status === 'unresolved') {
      updateData.resolvedAt = null;
      updateData.resolvedBy = null;
    }

    const [updated] = await db.update(issues)
      .set(updateData)
      .where(eq(issues.id, params.id))
      .returning();

    if (!updated) { set.status = 404; return { error: 'Issue not found' }; }
    return updated;
  }, {
    body: t.Object({
      status: t.Optional(t.Union([
        t.Literal('unresolved'),
        t.Literal('resolved'),
        t.Literal('ignored'),
        t.Literal('escalating'),
      ])),
      assignedTo: t.Optional(t.Union([t.String(), t.Null()])),
      priority: t.Optional(t.Number({ minimum: 1, maximum: 10 })),
    }),
  })

  // ── Bulk Update Issues ──
  .post('/bulk', async ({ request, headers, body, set }) => {
    const auth = await requireAuth(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const updateData: Record<string, any> = { updatedAt: new Date() };
    if (body.status) {
      updateData.status = body.status;
      if (body.status === 'resolved') {
        updateData.resolvedAt = new Date();
        updateData.resolvedBy = auth.user.id;
      }
    }

    await db.update(issues)
      .set(updateData)
      .where(inArray(issues.id, body.issueIds));

    return { ok: true, count: body.issueIds.length };
  }, {
    body: t.Object({
      issueIds: t.Array(t.String()),
      status: t.Union([
        t.Literal('unresolved'),
        t.Literal('resolved'),
        t.Literal('ignored'),
        t.Literal('escalating'),
      ]),
    }),
  })

  // ── Issue Stats (for dashboard) ──
  .get('/stats/overview', async ({ request, headers, set, query }) => {
    const auth = await requireAuth(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const projectId = query?.projectId;
    const projectFilter = projectId
      ? eq(issues.projectId, projectId)
      : inArray(issues.projectId,
          (await db.select({ id: projects.id })
            .from(projects)
            .where(eq(projects.organizationId, auth.user.organizationId))
          ).map(p => p.id));

    const [unresolved, resolved, ignored, escalating] = await Promise.all([
      db.select({ count: count() }).from(issues).where(and(projectFilter, eq(issues.status, 'unresolved'))),
      db.select({ count: count() }).from(issues).where(and(projectFilter, eq(issues.status, 'resolved'))),
      db.select({ count: count() }).from(issues).where(and(projectFilter, eq(issues.status, 'ignored'))),
      db.select({ count: count() }).from(issues).where(and(projectFilter, eq(issues.status, 'escalating'))),
    ]);

    // Get total event count from ClickHouse
    const ch = getClickhouse();
    const totalEvents = await ch.query({
      query: `
        SELECT count() as total
        FROM huyentry.events
        WHERE timestamp >= now() - INTERVAL 30 DAY
        ${projectId ? 'AND project_id = {pid:UUID}' : ''}
      `,
      query_params: projectId ? { pid: projectId } : {},
    });
    const eventsData = await totalEvents.json() as { data?: { total?: string | number }[] };

    return {
      unresolved: unresolved[0]?.count || 0,
      resolved: resolved[0]?.count || 0,
      ignored: ignored[0]?.count || 0,
      escalating: escalating[0]?.count || 0,
      totalEvents30d: eventsData.data?.[0]?.total || 0,
    };
  });
