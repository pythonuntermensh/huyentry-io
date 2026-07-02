import { Elysia } from 'elysia';
import { eq, desc, inArray, and } from 'drizzle-orm';
import { db, schema } from '../db';
import { getClickhouse } from '../db/clickhouse';
import { requireAuth } from '../middleware/auth';

const { issues, projects } = schema;

export const analyticsRoutes = new Elysia({ prefix: '/api/analytics' })
  .get('/overview', async ({ request, headers, set, query }) => {
    const auth = await requireAuth(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const projectId = query?.projectId || null;
    const since = query?.since || '30d';

    // Determine the ClickHouse time filter
    const intervalMap: Record<string, string> = {
      '24h': "now() - INTERVAL 24 HOUR",
      '7d': "now() - INTERVAL 7 DAY",
      '30d': "now() - INTERVAL 30 DAY",
    };
    const sinceClause = intervalMap[since] || intervalMap['30d'];

    const projectCondition = projectId ? `AND project_id = {projectId:UUID}` : '';
    const projectParams: Record<string, string> = {};
    if (projectId) projectParams.projectId = projectId;

    // Get user's organization projects for scoping (when no projectId filter)
    let orgProjectIds: string[] = [];
    if (!projectId) {
      const orgProjects = await db.select({ id: projects.id })
        .from(projects)
        .where(eq(projects.organizationId, auth.user.organizationId));
      orgProjectIds = orgProjects.map(p => p.id);
      if (orgProjectIds.length === 0) {
        return {
          events_by_day: [],
          events_by_hour: [],
          top_issues: [],
          by_environment: [],
        };
      }
    }

    const ch = getClickhouse();

    // ── Events by Day ──
    const eventsByDayQuery = `
      SELECT
        toDate(timestamp) AS date,
        count() AS count
      FROM huyentry.events
      WHERE timestamp >= ${sinceClause}
      ${projectId ? "AND project_id = {projectId:UUID}" : ""}
      GROUP BY date
      ORDER BY date
    `;
    const eventsByDayResult = await ch.query({
      query: eventsByDayQuery,
      query_params: projectParams,
    });
    const eventsByDayData = await eventsByDayResult.json();
    const events_by_day = (eventsByDayData.data || []).map((row: any) => ({
      date: row.date,
      count: Number(row.count),
    }));

    // ── Events by Hour (last 24h) ──
    const eventsByHourQuery = `
      SELECT
        toStartOfHour(timestamp) AS hour,
        count() AS count
      FROM huyentry.events
      WHERE timestamp >= now() - INTERVAL 24 HOUR
      ${projectId ? "AND project_id = {projectId:UUID}" : ""}
      GROUP BY hour
      ORDER BY hour
    `;
    const eventsByHourResult = await ch.query({
      query: eventsByHourQuery,
      query_params: projectParams,
    });
    const eventsByHourData = await eventsByHourResult.json();
    const events_by_hour = (eventsByHourData.data || []).map((row: any) => ({
      hour: row.hour,
      count: Number(row.count),
    }));

    // ── Top Issues ──
    const projectFilter = projectId
      ? eq(issues.projectId, projectId)
      : inArray(issues.projectId, orgProjectIds);

    const topIssues = await db.select({
      title: issues.title,
      count: issues.eventCount,
    })
      .from(issues)
      .where(and(projectFilter))
      .orderBy(desc(issues.eventCount))
      .limit(10);

    // ── By Environment ──
    const byEnvQuery = `
      SELECT
        environment,
        count() AS count
      FROM huyentry.events
      WHERE timestamp >= ${sinceClause}
      ${projectId ? "AND project_id = {projectId:UUID}" : ""}
      GROUP BY environment
      ORDER BY count DESC
    `;
    const byEnvResult = await ch.query({
      query: byEnvQuery,
      query_params: projectParams,
    });
    const byEnvData = await byEnvResult.json();
    const by_environment = (byEnvData.data || []).map((row: any) => ({
      env: row.environment || 'unknown',
      count: Number(row.count),
    }));

    return {
      events_by_day,
      events_by_hour,
      top_issues: topIssues.map(i => ({ title: i.title, count: i.count })),
      by_environment,
    };
  });
