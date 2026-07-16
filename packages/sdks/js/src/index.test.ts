import { describe, expect, test } from 'bun:test';
import { Huyentry, type HuyentryEvent } from './index';

describe('@huyentry/js', () => {
  test('preserves level and scope while redacting PII', async () => {
    const sent: HuyentryEvent[] = [];
    const client = new Huyentry({
      dsn: 'https://key@example.test/api/ingest/key',
      service: 'frontend',
      component: 'user',
      retries: 0,
      beforeSend: event => ({ ...event, extra: { token: 'injected-secret' } }),
      transport: async event => { sent.push(event); },
    });
    client.setUser({ id: 'user-1' });
    client.setContext('job', { id: 'job-1', token: 'secret' });
    client.captureMessage('failed for person@example.test', 'warning', { mechanism: 'manual' });

    expect(await client.flush(1000)).toBeTrue();
    expect(sent).toHaveLength(1);
    expect(sent[0].level).toBe('warning');
    expect(sent[0].user?.id).toBe('user-1');
    expect(sent[0].timestamp).not.toContain('[Filtered]');
    expect(typeof sent[0].exception?.values?.[0]?.stacktrace?.frames?.[0]?.lineno).toBe('number');
    expect(JSON.stringify(sent[0])).not.toContain('person@example.test');
    expect(JSON.stringify(sent[0])).not.toContain('secret');
  });

  test('drops beyond the bounded queue without blocking capture', async () => {
    let releaseTransport: (() => void) | undefined;
    const client = new Huyentry({
      dsn: 'https://key@example.test/api/ingest/key',
      maxQueueSize: 1,
      retries: 0,
      transport: () => new Promise<void>(resolve => { releaseTransport = resolve; }),
    });
    client.captureException(new Error('first'));
    client.captureException(new Error('second'));
    expect(client.getDroppedEventCount()).toBe(1);
    releaseTransport?.();
    expect(await client.flush(1000)).toBeTrue();
  });

  test('drops recursive capture from beforeSend', async () => {
    const sent: HuyentryEvent[] = [];
    let client: Huyentry;
    client = new Huyentry({
      dsn: 'https://key@example.test/api/ingest/key',
      retries: 0,
      beforeSend: event => {
        client.captureMessage('recursive');
        return event;
      },
      transport: async event => { sent.push(event); },
    });
    client.captureMessage('outer');
    expect(await client.flush(1000)).toBeTrue();
    expect(sent).toHaveLength(1);
    expect(client.getDroppedEventCount()).toBe(1);
  });
});
