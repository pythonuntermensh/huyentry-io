import { Elysia, t } from 'elysia';
import { eq, and, sql } from 'drizzle-orm';
import { db, schema } from '../db';
import { checkRateLimit } from '../db/redis';
import { parseUserAgent } from '../utils/helpers';
import { generateFingerprint, normalizeTitle } from '../utils/fingerprint';
import { broadcast } from '../wsBroadcaster';
import { applyFrames, normalizeIncomingEvent } from '../utils/event';
import { symbolicateFrames } from '../services/symbolicate';
import { drainEventOutbox } from '../services/outbox';

const { projects, issues, issueEvents, eventOutbox } = schema;

export const ingestRoutes = new Elysia({ prefix: '/api/ingest' })
  // ── Ingest error event (called by SDKs) ──
  .post('/:dsnKey', async ({ params, body, request, set }) => {
    const { dsnKey } = params;
    const payload = body as any;

    const contentLength = Number(request.headers.get('content-length') || 0);
    if (contentLength > 200_000 || JSON.stringify(payload).length > 200_000) {
      set.status = 413;
      return { error: 'Event payload too large' };
    }
    if (payload.schema_version && !['0.1', '0.2'].includes(payload.schema_version)) {
      set.status = 400;
      return { error: 'Unsupported event schema version' };
    }

    // Resolve project by DSN public key
    const [project] = await db
      .select()
      .from(projects)
      .where(eq(projects.dsnPublic, dsnKey))
      .limit(1);

    if (!project) {
      set.status = 401;
      return { error: 'Invalid DSN key' };
    }

    // Rate limit check
    const limitKey = `ingest:${project.id}`;
    const { allowed, remaining } = await checkRateLimit(limitKey, project.rateLimitPerMin);
    set.headers['X-RateLimit-Remaining'] = String(remaining);
    if (!allowed) {
      set.status = 429;
      set.headers['Retry-After'] = '60';
      return { error: 'Rate limit exceeded' };
    }

    const ua = request.headers.get('user-agent') || '';
    const { browser, os } = parseUserAgent(ua);
    let event = normalizeIncomingEvent(payload, project.id, { browser, os });

    // Source maps change function/file identity, so symbolication must happen before fingerprinting.
    const symbolication = await symbolicateFrames(project.id, event.release, event._frames);
    event = applyFrames(event, symbolication.frames);
    event.symbolication_status = symbolication.status;

    const fingerprint = generateFingerprint({
      exception_type: event._raw_exception_type,
      exception_value: event._raw_exception_value,
      stack_trace: event._raw_stack_text,
      fingerprint: event.custom_fingerprint,
    });
    const title = normalizeTitle(event.exception_type, event.exception_value);
    const ts = new Date(event.timestamp);
    const contexts = JSON.parse(event.contexts || '{}');
    const result = await db.transaction(async tx => {
      const [createdIssue] = await tx.insert(issues).values({
        projectId: project.id,
        fingerprint,
        title,
        culprit: event.exception_type,
        level: event.level,
        firstSeen: ts,
        lastSeen: ts,
        eventCount: 0,
        userCount: event.user_id ? 1 : 0,
      }).onConflictDoNothing({ target: [issues.projectId, issues.fingerprint] }).returning();
      const isNewIssue = !!createdIssue;
      const issue = createdIssue || (await tx.select().from(issues)
        .where(and(eq(issues.projectId, project.id), eq(issues.fingerprint, fingerprint)))
        .limit(1))[0];
      if (!issue) throw new Error('Issue grouping failed');

      const [insertedEvent] = await tx.insert(issueEvents).values({
        issueId: issue.id,
        eventId: event.event_id,
        timestamp: ts,
        environment: event.environment,
        release: event.release,
        userId: event.user_id,
        os: contexts.os?.name || '',
        browser: contexts.browser?.name || '',
        runtime: contexts.runtime?.name || '',
        sdkName: event.sdk_name,
        sdkVersion: event.sdk_version,
        service: event.service,
        component: event.component,
        mechanism: event.mechanism,
        handled: event.handled,
        symbolicationStatus: event.symbolication_status,
      }).onConflictDoNothing({ target: issueEvents.eventId }).returning({ id: issueEvents.id });
      if (!insertedEvent) return { duplicate: true, issue, isNewIssue: false };

      const [updatedIssue] = await tx.update(issues).set({
        lastSeen: ts,
        eventCount: sql`${issues.eventCount} + 1`,
        title,
        updatedAt: new Date(),
      }).where(eq(issues.id, issue.id)).returning();

      const { _frames, _raw_exception_type, _raw_exception_value, _raw_stack_text, ...publicEvent } = event;
      const enrichedEvent = { ...publicEvent, _issue_id: issue.id };
      const alertPayload = {
        type: 'new_issue',
        issue_id: issue.id,
        project_id: project.id,
        event_id: event.event_id,
        title,
        timestamp: event.timestamp,
        exception_type: event.exception_type,
        environment: event.environment,
        release: event.release,
        level: event.level,
        event_count: updatedIssue.eventCount,
        is_new_issue: isNewIssue,
      };
      await tx.insert(eventOutbox).values({
        eventId: event.event_id,
        eventPayload: enrichedEvent,
        alertPayload,
      });

      return { duplicate: false, issue: updatedIssue, isNewIssue };
    });

    if (result.duplicate) return { id: event.event_id, duplicate: true };
    if (result.isNewIssue) {
      broadcast({ type: 'new_issue', issue: result.issue });
    }

    const delivered = await drainEventOutbox(event.event_id);
    if (!delivered) set.status = 202;
    return { id: event.event_id, queued: !delivered };
  }, {
    body: t.Object({
      event_id: t.Optional(t.String()),
      schema_version: t.Optional(t.String()),
      timestamp: t.Optional(t.String()),
      environment: t.Optional(t.String()),
      release: t.Optional(t.String()),
      service: t.Optional(t.String()),
      component: t.Optional(t.String()),
      level: t.Optional(t.String()),
      message: t.Optional(t.String()),
      handled: t.Optional(t.Boolean()),
      mechanism: t.Optional(t.String()),
      fingerprint: t.Optional(t.Array(t.String())),
      request_id: t.Optional(t.String()),
      correlation_id: t.Optional(t.String()),
      trace_id: t.Optional(t.String()),
      exception: t.Optional(t.Object({
        values: t.Optional(t.Array(t.Object({
          type: t.Optional(t.String()),
          value: t.Optional(t.String()),
          mechanism: t.Optional(t.Object({ type: t.Optional(t.String()), handled: t.Optional(t.Boolean()) })),
          stacktrace: t.Optional(t.Object({
            frames: t.Optional(t.Array(t.Object({
              filename: t.Optional(t.String()),
              function: t.Optional(t.String()),
              lineno: t.Optional(t.Number()),
              colno: t.Optional(t.Number()),
              context_line: t.Optional(t.String()),
              pre_context: t.Optional(t.Array(t.String())),
              post_context: t.Optional(t.Array(t.String())),
            }))),
          })),
        }))),
        type: t.Optional(t.String()),
        value: t.Optional(t.String()),
        mechanism: t.Optional(t.Object({ type: t.Optional(t.String()), handled: t.Optional(t.Boolean()) })),
        stacktrace: t.Optional(t.Object({
          frames: t.Optional(t.Array(t.Any())),
        })),
      })),
      breadcrumbs: t.Optional(t.Array(t.Object({
        timestamp: t.Optional(t.String()),
        category: t.Optional(t.String()),
        message: t.Optional(t.String()),
        level: t.Optional(t.String()),
        data: t.Optional(t.Record(t.String(), t.Any())),
      }))),
      tags: t.Optional(t.Record(t.String(), t.String())),
      user: t.Optional(t.Object({
        id: t.Optional(t.String()),
        email: t.Optional(t.String()),
        ip_address: t.Optional(t.String()),
      })),
      contexts: t.Optional(t.Record(t.String(), t.Any())),
      request: t.Optional(t.Object({
        url: t.Optional(t.String()),
        method: t.Optional(t.String()),
        headers: t.Optional(t.Record(t.String(), t.String())),
      })),
      sdk: t.Optional(t.Object({
        name: t.Optional(t.String()),
        version: t.Optional(t.String()),
      })),
      extra: t.Optional(t.Record(t.String(), t.Any())),
    }),
  });
