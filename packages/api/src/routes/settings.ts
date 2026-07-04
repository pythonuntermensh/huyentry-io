import { Elysia, t } from 'elysia';
import { eq } from 'drizzle-orm';
import { db, schema } from '../db';
import { requireSuperadmin } from '../middleware/auth';

const { globalSettings } = schema;

export const settingsRoutes = new Elysia({ prefix: '/api/settings' })
  // Get a setting
  .get('/:key', async ({ params, request, set }) => {
    const auth = await requireSuperadmin(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    const [row] = await db.select().from(globalSettings).where(eq(globalSettings.key, params.key)).limit(1);
    return { key: params.key, value: row?.value || null };
  })
  // Set a setting (superadmin only)
  .put('/:key', async ({ params, body, request, set }) => {
    const auth = await requireSuperadmin(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    await db.insert(globalSettings)
      .values({ key: params.key, value: body.value, updatedAt: new Date() })
      .onConflictDoUpdate({ target: globalSettings.key, set: { value: body.value, updatedAt: new Date() } });

    return { key: params.key, value: body.value };
  }, {
    body: t.Object({ value: t.String() }),
  })
  // List all settings
  .get('/', async ({ request, set }) => {
    const auth = await requireSuperadmin(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }
    const rows = await db.select().from(globalSettings);
    return { settings: Object.fromEntries(rows.map(r => [r.key, r.value])) };
  });
