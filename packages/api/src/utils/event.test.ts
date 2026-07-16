import { describe, expect, test } from 'bun:test';
import { normalizeIncomingEvent, scrubValue } from './event';

describe('event normalization', () => {
  test('keeps safe contexts and removes secrets and PII', () => {
    const event = normalizeIncomingEvent({
      event_id: 'b963f3d3-25ba-4a59-837c-c675ef6ad08f',
      level: 'fatal',
      handled: false,
      mechanism: 'unhandledrejection',
      contexts: { job: { id: 'job-1', token: 'secret' } },
      request: {
        url: 'https://example.test/releases/42?token=secret#fragment',
        headers: { Authorization: 'Bearer secret', 'X-Request-Id': 'request-1' },
      },
      user: { id: 'user-1', email: 'person@example.test' },
      exception: { values: [{ type: 'Error', value: 'failed for person@example.test at +1 (555) 123-4567' }] },
    }, 'project-1', { browser: 'Test', os: 'Test' });

    expect(event.level).toBe('fatal');
    expect(event.handled).toBeFalse();
    expect(event.mechanism).toBe('unhandledrejection');
    expect(event.request_url).toBe('https://example.test/releases/42');
    expect(event.request_headers).toContain('request-1');
    expect(event.request_headers).not.toContain('Bearer');
    expect(event.contexts).toContain('job-1');
    expect(event.contexts).not.toContain('secret');
    expect(event.exception_value).not.toContain('person@example.test');
    expect(event.exception_value).not.toContain('555');
    expect(event.user_id).toBe('user-1');
    expect(event.user_email).toBeUndefined();
  });

  test('bounds nested values', () => {
    const scrubbed = scrubValue({ safe: 'ok', password: 'secret', nested: [[[[[[['too deep']]]]]]] });
    expect(JSON.stringify(scrubbed)).not.toContain('secret');
    expect(JSON.stringify(scrubbed)).toContain('[Truncated]');
  });
});
