import { Elysia, t } from 'elysia';
import { eq, and, count, sql } from 'drizzle-orm';
import { db, schema } from '../db';
import { requireAuth, requireAdmin } from '../middleware/auth';
import { uploadFile, getFile } from '../db/minio';

const { projects, sourceMaps } = schema;

export const sourcemapRoutes = new Elysia({ prefix: '/api/projects' })

  // ── List source map releases for a project ──
  .get('/:id/sourcemaps', async ({ params, request, set }) => {
    const auth = await requireAuth(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    // Verify project belongs to user's org
    const [project] = await db.select({ id: projects.id })
      .from(projects)
      .where(and(
        eq(projects.id, params.id),
        eq(projects.organizationId, auth.user.organizationId),
      ))
      .limit(1);

    if (!project) { set.status = 404; return { error: 'Project not found' }; }

    const releases = await db.select({
      release: sourceMaps.release,
      count: count(sourceMaps.id),
      createdAt: sql<string>`MAX(${sourceMaps.createdAt})`,
    })
      .from(sourceMaps)
      .where(eq(sourceMaps.projectId, params.id))
      .groupBy(sourceMaps.release)
      .orderBy(sql`MAX(${sourceMaps.createdAt}) DESC`);

    return { releases };
  })

  // ── Upload source maps (multipart: files + release field) ──
  .post('/:id/sourcemaps', async ({ params, request, body, set }) => {
    const auth = await requireAdmin(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    // Verify project belongs to user's org
    const [project] = await db.select({ id: projects.id, slug: projects.slug })
      .from(projects)
      .where(and(
        eq(projects.id, params.id),
        eq(projects.organizationId, auth.user.organizationId),
      ))
      .limit(1);

    if (!project) { set.status = 404; return { error: 'Project not found' }; }

    const release = body.release || 'default';
    const files: any[] = Array.isArray(body.files) ? body.files : body.files ? [body.files] : [];

    if (files.length === 0) {
      set.status = 400;
      return { error: 'No files provided' };
    }

    const uploaded: Array<{ filename: string; release: string }> = [];
    const errors: Array<{ filename: string; error: string }> = [];

    for (const file of files) {
      try {
        // Validate file extension
        const fname = file.name || 'unknown.map';
        if (!fname.endsWith('.map')) {
          errors.push({ filename: fname, error: 'Not a .map file' });
          continue;
        }

        // Sanitize filename: prevent path traversal
        const safeFilename = fname.replace(/[^a-zA-Z0-9._\-]/g, '_').slice(-255);
        const safeRelease = release.replace(/[^a-zA-Z0-9._\-]/g, '_').slice(0, 255);

        const minioPath = `sourcemaps/${project.slug}/${safeRelease}/${safeFilename}`;

        // Read file buffer
        let buffer: Buffer;
        if (typeof file.arrayBuffer === 'function') {
          buffer = Buffer.from(await file.arrayBuffer());
        } else if (file.data) {
          buffer = Buffer.from(file.data);
        } else if (Buffer.isBuffer(file)) {
          buffer = file;
        } else {
          throw new Error('Unsupported file format');
        }

        // Upload to MinIO
        await uploadFile(minioPath, buffer, 'application/json');

        // Record in DB
        await db.insert(sourceMaps).values({
          projectId: params.id,
          release: safeRelease,
          filename: safeFilename,
          minioPath,
        });

        uploaded.push({ filename: safeFilename, release: safeRelease });
      } catch (err: any) {
        errors.push({ filename: file.name || 'unknown', error: err.message || 'Upload failed' });
      }
    }

    return {
      uploaded,
      errors: errors.length > 0 ? errors : undefined,
      count: uploaded.length,
    };
  }, {
    body: t.Object({
      files: t.Any(),
      release: t.Optional(t.String()),
    }),
  })

  // ── Serve a specific source map file ──
  .get('/:id/sourcemaps/:release/:filename', async ({ params, request, set }) => {
    const auth = await requireAuth(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    // Verify project belongs to user's org
    const [project] = await db.select({ id: projects.id, slug: projects.slug })
      .from(projects)
      .where(and(
        eq(projects.id, params.id),
        eq(projects.organizationId, auth.user.organizationId),
      ))
      .limit(1);

    if (!project) { set.status = 404; return { error: 'Project not found' }; }

    const safeRelease = params.release.replace(/[^a-zA-Z0-9._\-]/g, '_');
    const safeFilename = params.filename.replace(/[^a-zA-Z0-9._\-]/g, '_');

    // Look up in DB
    const [record] = await db.select()
      .from(sourceMaps)
      .where(and(
        eq(sourceMaps.projectId, params.id),
        eq(sourceMaps.release, safeRelease),
        eq(sourceMaps.filename, safeFilename),
      ))
      .limit(1);

    if (!record) {
      set.status = 404;
      return { error: 'Source map not found' };
    }

    // Fetch from MinIO
    const buffer = await getFile(record.minioPath);
    if (!buffer) {
      set.status = 404;
      return { error: 'Source map file not found in storage' };
    }

    set.headers['Content-Type'] = 'application/json';
    set.headers['Cache-Control'] = 'public, max-age=31536000, immutable';
    return new Response(buffer as BodyInit);
  })

  // ── Delete all source maps for a release ──
  .delete('/:id/sourcemaps/:release', async ({ params, request, set }) => {
    const auth = await requireAdmin(request.headers);
    if ('error' in auth) { set.status = auth.status; return { error: auth.error }; }

    // Verify project belongs to user's org
    const [project] = await db.select({ id: projects.id })
      .from(projects)
      .where(and(
        eq(projects.id, params.id),
        eq(projects.organizationId, auth.user.organizationId),
      ))
      .limit(1);

    if (!project) { set.status = 404; return { error: 'Project not found' }; }

    const safeRelease = params.release.replace(/[^a-zA-Z0-9._\-]/g, '_');

    // Get all records for this release before deleting
    const records = await db.select()
      .from(sourceMaps)
      .where(and(
        eq(sourceMaps.projectId, params.id),
        eq(sourceMaps.release, safeRelease),
      ));

    // Note: MinIO objects are not deleted here to prevent accidental data loss.
    // They remain in storage and can be cleaned up manually/separately if needed.

    await db.delete(sourceMaps)
      .where(and(
        eq(sourceMaps.projectId, params.id),
        eq(sourceMaps.release, safeRelease),
      ));

    return { deleted: records.length, release: safeRelease };
  });
