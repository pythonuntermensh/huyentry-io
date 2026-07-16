import { Elysia, t } from 'elysia';
import { eq, and, desc, count, sql } from 'drizzle-orm';
import { db, schema } from '../db';
import { requireAuth, requireAdmin } from '../middleware/auth';
import { generateDsnPublic } from '../utils/helpers';

const { projects, organizations, apiKeys } = schema;

export const projectRoutes = new Elysia({ prefix: '/api/projects' })
  // ── List Projects ──
  .get('/', async ({ request, headers, set, query }) => {
    const auth = await requireAuth(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }
    const limit = Number(query?.limit || 50);
    const offset = Number(query?.offset || 0);

    const list = await db.select()
      .from(projects)
      .where(eq(projects.organizationId, auth.user.organizationId))
      .orderBy(desc(projects.updatedAt))
      .limit(limit)
      .offset(offset);

    const total = await db.select({ count: count() })
      .from(projects)
      .where(eq(projects.organizationId, auth.user.organizationId));

    return { projects: list, total: total[0]?.count || 0 };
  })

  // ── Get Project ──
  .get('/:id', async ({ params, request, headers, set }) => {
    const auth = await requireAuth(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const [project] = await db.select()
      .from(projects)
      .where(and(
        eq(projects.id, params.id),
        eq(projects.organizationId, auth.user.organizationId)
      ))
      .limit(1);

    if (!project) { set.status = 404; return { error: 'Project not found' }; }
    return project;
  })

  // ── Create Project ──
  .post('/', async ({ request, headers, body, set }) => {
    const auth = await requireAdmin(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const dsnPublic = generateDsnPublic();

    const [project] = await db.insert(projects).values({
      organizationId: auth.user.organizationId,
      name: body.name,
      slug: body.slug || body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      platform: body.platform || 'javascript',
      dsnPublic,
    }).returning();

    return project;
  }, {
    body: t.Object({
      name: t.String({ minLength: 1 }),
      slug: t.Optional(t.String()),
      platform: t.Optional(t.String()),
    }),
  })

  // ── Update Project ──
  .put('/:id', async ({ params, request, headers, body, set }) => {
    const auth = await requireAdmin(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const [project] = await db.update(projects)
      .set({
        name: body.name,
        platform: body.platform,
        rateLimitPerMin: body.rateLimitPerMin,
        updatedAt: new Date(),
      })
      .where(and(
        eq(projects.id, params.id),
        eq(projects.organizationId, auth.user.organizationId)
      ))
      .returning();

    if (!project) { set.status = 404; return { error: 'Project not found' }; }
    return project;
  }, {
    body: t.Object({
      name: t.Optional(t.String()),
      platform: t.Optional(t.String()),
      rateLimitPerMin: t.Optional(t.Number()),
    }),
  })

  // ── Delete Project ──
  .delete('/:id', async ({ params, request, headers, set }) => {
    const auth = await requireAdmin(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    await db.delete(projects).where(and(
      eq(projects.id, params.id),
      eq(projects.organizationId, auth.user.organizationId)
    ));

    return { ok: true };
  })

  // ── Regenerate DSN Secret ──
  .post('/:id/regenerate-dsn', async ({ params, request, headers, set }) => {
    const auth = await requireAdmin(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const [project] = await db.update(projects)
      .set({ dsnSecret: crypto.randomUUID() })
      .where(and(
        eq(projects.id, params.id),
        eq(projects.organizationId, auth.user.organizationId)
      ))
      .returning();

    if (!project) { set.status = 404; return { error: 'Project not found' }; }
    return { dsnPublic: project.dsnPublic, dsnSecret: project.dsnSecret };
  })

  // ── Create API Key ──
  .post('/:id/api-keys', async ({ params, request, headers, body, set }) => {
    const auth = await requireAdmin(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const [project] = await db.select({ id: projects.id }).from(projects).where(and(
      eq(projects.id, params.id),
      eq(projects.organizationId, auth.user.organizationId),
    )).limit(1);
    if (!project) { set.status = 404; return { error: 'Project not found' }; }

    const rawKey = `hk_${crypto.randomUUID().replace(/-/g, '')}`;
    const keyHash = await Bun.password.hash(rawKey, { algorithm: 'bcrypt' });

    await db.insert(apiKeys).values({
      projectId: params.id,
      name: body.name,
      keyHash,
      keyPrefix: rawKey.slice(0, 11),
      scopes: body.scopes || ['read'],
    });

    // Return full key only once
    return { apiKey: rawKey, prefix: rawKey.slice(0, 11) };
  }, {
    body: t.Object({
      name: t.String(),
      scopes: t.Optional(t.Array(t.Union([
        t.Literal('read'),
        t.Literal('write'),
        t.Literal('sourcemaps:write'),
      ]))),
    }),
  })

  // ── List API Keys ──
  .get('/:id/api-keys', async ({ params, request, headers, set }) => {
    const auth = await requireAdmin(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const [project] = await db.select({ id: projects.id }).from(projects).where(and(
      eq(projects.id, params.id),
      eq(projects.organizationId, auth.user.organizationId),
    )).limit(1);
    if (!project) { set.status = 404; return { error: 'Project not found' }; }

    return db.select({
      id: apiKeys.id,
      name: apiKeys.name,
      keyPrefix: apiKeys.keyPrefix,
      scopes: apiKeys.scopes,
      lastUsedAt: apiKeys.lastUsedAt,
      createdAt: apiKeys.createdAt,
    }).from(apiKeys).where(eq(apiKeys.projectId, params.id));
  });
