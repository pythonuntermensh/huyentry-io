import { expect, test } from 'bun:test';
import { huyentryPlugin } from './index';

test('chains the Vue error handler and captures once', async () => {
  const sent: unknown[] = [];
  let originalCalls = 0;
  const app: any = {
    config: {
      globalProperties: {},
      errorHandler: () => { originalCalls += 1; },
    },
    provide: () => {},
  };

  (huyentryPlugin.install as Function)(app, {
    dsn: 'https://key@example.test/api/ingest/key',
    retries: 0,
    transport: async (event: unknown) => { sent.push(event); },
  });
  app.config.errorHandler(new Error('render failed'), null, 'render');
  await app.config.globalProperties.$huyentry.flush(1000);

  expect(sent).toHaveLength(1);
  expect(originalCalls).toBe(1);
});
