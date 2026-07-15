import { and, asc, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { db, schema } from '../db';
import { publishAlert, publishEvent } from '../db/rabbitmq';

const { eventOutbox } = schema;
let timer: ReturnType<typeof setInterval> | undefined;
let draining = false;

export async function drainEventOutbox(eventId?: string): Promise<boolean> {
  if (draining) return false;
  draining = true;
  try {
    const pending = await db.select().from(eventOutbox)
      .where(eventId
        ? eq(eventOutbox.eventId, eventId)
        : or(
          isNull(eventOutbox.eventPublishedAt),
          and(isNotNull(eventOutbox.alertPayload), isNull(eventOutbox.alertPublishedAt)),
        ))
      .orderBy(asc(eventOutbox.createdAt))
      .limit(eventId ? 1 : 100);

    let delivered = true;
    for (const row of pending) {
      try {
        if (!row.eventPublishedAt) {
          await publishEvent(row.eventPayload as Record<string, unknown>);
          await db.update(eventOutbox)
            .set({ eventPublishedAt: new Date() })
            .where(eq(eventOutbox.eventId, row.eventId));
        }
        if (row.alertPayload && !row.alertPublishedAt) {
          await publishAlert(row.alertPayload as Record<string, unknown>);
          await db.update(eventOutbox)
            .set({ alertPublishedAt: new Date() })
            .where(eq(eventOutbox.eventId, row.eventId));
        }
      } catch {
        delivered = false;
        await db.update(eventOutbox)
          .set({ attempts: sql`${eventOutbox.attempts} + 1` })
          .where(eq(eventOutbox.eventId, row.eventId));
      }
    }
    return delivered;
  } finally {
    draining = false;
  }
}

export function startEventOutboxPublisher(intervalMs = 5000): void {
  if (timer) return;
  timer = setInterval(() => { void drainEventOutbox(); }, intervalMs);
  timer.unref?.();
}

export async function stopEventOutboxPublisher(): Promise<void> {
  if (timer) clearInterval(timer);
  timer = undefined;
  await drainEventOutbox();
}
