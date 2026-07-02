// @huyentry/node — Node.js / Bun SDK
// Re-exports the JS SDK with Node-specific integrations
export { Huyentry, init, type HuyentryOptions, type HuyentryEvent, type Breadcrumb } from '@huyentry/js';

import { Huyentry, type HuyentryOptions } from '@huyentry/js';

/**
 * Express/Fastify/Hono middleware — automatically captures errors
 */
export function errorHandler(huyentry: Huyentry) {
  return (err: Error, req: any, res: any, next?: () => void) => {
    huyentry.captureException(err, {
      mechanism: 'middleware',
      tags: {
        url: req?.url,
        method: req?.method,
      },
    });
    if (next) next();
  };
}

/**
 * Bun.serve / Elysia error handler
 */
export function createBunErrorHandler(huyentry: Huyentry) {
  return (error: Error & { code?: string; status?: number }) => {
    huyentry.captureException(error, {
      mechanism: 'elysia',
      tags: { code: error.code || '' },
    });
    return new Response(JSON.stringify({ error: 'Internal Server Error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  };
}

export default Huyentry;
