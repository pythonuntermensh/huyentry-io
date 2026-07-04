import { Elysia, t } from 'elysia';
import { eq, and } from 'drizzle-orm';
import { db, schema } from '../db';
import { checkRateLimit } from '../db/redis';
import { publishEvent, publishAlert } from '../db/rabbitmq';
import { parseUserAgent, generateDsnPublic } from '../utils/helpers';
import { generateFingerprint, normalizeTitle } from '../utils/fingerprint';
import { broadcast } from '../wsBroadcaster';

const { projects, issues, issueEvents } = schema;

export const ingestRoutes = new Elysia({ prefix: '/api/ingest' })
  // ── Ingest error event (called by SDKs) ──
  .post('/:dsnKey', async ({ params, body, request, set }) => {
    const { dsnKey } = params;
    const payload = body as any;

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
    const { allowed } = await checkRateLimit(limitKey, project.rateLimitPerMin);
    if (!allowed) {
      set.status = 429;
      return { error: 'Rate limit exceeded' };
    }

    const ua = request.headers.get('user-agent') || '';
    const { browser, os } = parseUserAgent(ua);
    const clientIp = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
      || request.headers.get('x-real-ip')
      || 'unknown';

    // Normalize incoming event
    const event = {
      event_id: payload.event_id || crypto.randomUUID(),
      project_id: project.id,
      timestamp: payload.timestamp || new Date().toISOString(),
      environment: payload.environment || payload.tags?.environment || 'production',
      release: payload.release || payload.tags?.release,
      level: payload.level || payload.tags?.level || 'error',
      exception_type: payload.exception?.values?.[0]?.type || payload.exception?.type || 'Unknown',
      exception_value: payload.exception?.values?.[0]?.value || payload.exception?.value || '',
      exception_mechanism: payload.exception?.values?.[0]?.mechanism?.type || payload.exception?.mechanism?.type,
      stack_trace: payload.exception?.values?.[0]?.stacktrace?.frames
        ? JSON.stringify(payload.exception.values[0].stacktrace.frames)
        : JSON.stringify(payload.exception?.stacktrace?.frames || []),
      breadcrumbs: JSON.stringify(payload.breadcrumbs || []),
      tags: payload.tags || {},
      user_id: payload.user?.id,
      user_email: payload.user?.email,
      user_ip: payload.user?.ip_address || clientIp,
      contexts: JSON.stringify({
        os: payload.contexts?.os || { name: os },
        browser: payload.contexts?.browser || { name: browser },
        runtime: payload.contexts?.runtime,
        device: payload.contexts?.device,
      }),
      request_url: payload.request?.url,
      request_method: payload.request?.method,
      request_headers: JSON.stringify(payload.request?.headers || {}),
      sdk_name: payload.sdk?.name,
      sdk_version: payload.sdk?.version,
      extra: JSON.stringify(payload.extra || {}),
      // Raw for fingerprinting
      _raw_exception_type: payload.exception?.values?.[0]?.type || payload.exception?.type || '',
      _raw_exception_value: payload.exception?.values?.[0]?.value || payload.exception?.value || '',
      _raw_stack_text: payload.exception?.values?.[0]?.stacktrace?.frames
        ?.map((f: any) => `at ${f.function || 'anonymous'} (${f.filename || 'unknown'}:${f.lineno || 0})`)
        .join('\n') || '',
    };

    // ── Direct DB write (issues created/updated immediately) ──
    const fingerprint = generateFingerprint({
      exception_type: event._raw_exception_type,
      exception_value: event._raw_exception_value,
      stack_trace: event._raw_stack_text,
    });
    const title = normalizeTitle(event.exception_type, event.exception_value);
    const ts = new Date(event.timestamp);

    // Find existing issue or create new (must run BEFORE publishEvent for _issue_id)
    let issueId: string;
    let isNewIssue = false;
    let eventCount = 1;
    const [existingIssue] = await db.select({ id: issues.id, eventCount: issues.eventCount })
      .from(issues)
      .where(and(eq(issues.projectId, project.id), eq(issues.fingerprint, fingerprint)))
      .limit(1);

    if (existingIssue) {
      issueId = existingIssue.id;
      eventCount = (existingIssue.eventCount || 0) + 1;
      await db.update(issues)
        .set({
          lastSeen: ts,
          eventCount,
          title,
          updatedAt: new Date(),
        })
        .where(eq(issues.id, issueId));
    } else {
      isNewIssue = true;
      const [newIssue] = await db.insert(issues).values({
        projectId: project.id,
        fingerprint,
        title,
        culprit: event.exception_type,
        level: event.level,
        firstSeen: ts,
        lastSeen: ts,
        eventCount: 1,
        userCount: event.user_id ? 1 : 0,
      }).returning();
      issueId = newIssue.id;

      // Broadcast to WebSocket clients
      broadcast({
        type: 'new_issue',
        issue: {
          id: newIssue.id,
          fingerprint: newIssue.fingerprint,
          title: newIssue.title,
          culprit: newIssue.culprit,
          level: newIssue.level,
          status: newIssue.status,
          eventCount: newIssue.eventCount,
          userCount: newIssue.userCount,
          firstSeen: newIssue.firstSeen,
          lastSeen: newIssue.lastSeen,
        },
      });
    }

    // Publish to queue (for ClickHouse + alerts) with issue_id attached
    await publishEvent({ ...event, _issue_id: issueId });
    if (isNewIssue || eventCount > 1) {
      await publishAlert({
        type: 'new_issue',
        issue_id: issueId,
        project_id: project.id,
        event_id: event.event_id,
        title,
        timestamp: event.timestamp,
        exception_type: event.exception_type,
        environment: event.environment,
        release: event.release,
        level: event.level,
        event_count: eventCount,
        is_new_issue: isNewIssue,
      });
    }

    // Write event metadata
    await db.insert(issueEvents).values({
      issueId,
      eventId: event.event_id,
      timestamp: ts,
      environment: event.environment,
      release: event.release,
      userId: event.user_id,
      userEmail: event.user_email,
      ipAddress: event.user_ip,
      os: event.contexts ? (() => { try { return JSON.parse(event.contexts).os?.name; } catch { return ''; } })() : '',
      browser: event.contexts ? (() => { try { return JSON.parse(event.contexts).browser?.name; } catch { return ''; } })() : '',
      runtime: event.contexts ? (() => { try { return JSON.parse(event.contexts).runtime?.name; } catch { return ''; } })() : '',
      sdkName: event.sdk_name,
      sdkVersion: event.sdk_version,
    });

    return { id: event.event_id };
  }, {
    body: t.Object({
      event_id: t.Optional(t.String()),
      timestamp: t.Optional(t.String()),
      environment: t.Optional(t.String()),
      release: t.Optional(t.String()),
      level: t.Optional(t.String()),
      exception: t.Optional(t.Object({
        values: t.Optional(t.Array(t.Object({
          type: t.Optional(t.String()),
          value: t.Optional(t.String()),
          mechanism: t.Optional(t.Object({ type: t.Optional(t.String()) })),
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
        mechanism: t.Optional(t.Object({ type: t.Optional(t.String()) })),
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
