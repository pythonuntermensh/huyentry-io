import { expect, test } from 'bun:test';
import { NodeHuyentry, type HuyentryEvent } from './index';

test('isolates concurrent async scopes', async () => {
  const sent: HuyentryEvent[] = [];
  const client = new NodeHuyentry({
    dsn: 'https://key@example.test/api/ingest/key',
    autoCaptureUnhandled: false,
    retries: 0,
    transport: async event => { sent.push(event); },
  });

  await Promise.all(['one', 'two'].map(id => client.withScope(async () => {
    client.setUser({ id });
    await new Promise(resolve => setTimeout(resolve, id === 'one' ? 5 : 1));
    client.captureException(new Error(id));
  })));
  await client.flush(1000);

  expect(sent).toHaveLength(2);
  expect(sent.map(event => event.user?.id).sort()).toEqual(['one', 'two']);
});
