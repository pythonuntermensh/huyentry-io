// @huyentry/node — Node.js / Bun SDK
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  Huyentry,
  Scope,
  type CaptureHint,
  type HuyentryEvent,
  type HuyentryOptions,
} from '@huyentry/js';

export * from '@huyentry/js';

export interface NodeHuyentryOptions extends HuyentryOptions {
  autoCaptureUnhandled?: boolean;
  fatalFlushTimeoutMs?: number;
}

export class NodeHuyentry extends Huyentry {
  private readonly storage = new AsyncLocalStorage<Scope>();

  constructor(protected readonly nodeOptions: NodeHuyentryOptions) {
    super(nodeOptions);
    if (nodeOptions.autoCaptureUnhandled !== false) setupProcessHandlers(this, nodeOptions.fatalFlushTimeoutMs);
  }

  protected currentScope(): Scope {
    return this.storage.getStore() || this.baseScope;
  }

  protected sdkInfo(): { name: string; version: string } {
    return { name: 'huyentry.node', version: '0.2.1' };
  }

  withScope<T>(callback: (scope: Scope) => T): T {
    const scope = this.currentScope().clone();
    return this.storage.run(scope, () => callback(scope));
  }
}

let handlersInstalled = false;

export function setupProcessHandlers(client: NodeHuyentry, flushTimeoutMs = 2000): void {
  if (handlersInstalled) return;
  handlersInstalled = true;

  const fatal = async (error: Error, mechanism: string) => {
    client.captureException(error, { mechanism, handled: false, level: 'fatal' });
    await client.flush(flushTimeoutMs);
    process.exit(1);
  };
  process.once('uncaughtException', error => { void fatal(error, 'uncaughtException'); });
  process.once('unhandledRejection', reason => {
    void fatal(reason instanceof Error ? reason : new Error(String(reason)), 'unhandledRejection');
  });
}

export function errorHandler(client: NodeHuyentry) {
  return (error: Error, request: any, _response: any, next?: () => void) => {
    const route = request?.routeOptions?.url || request?.route?.path;
    client.captureException(error, {
      mechanism: 'http.middleware',
      handled: false,
      tags: { method: request?.method || '', ...(route ? { route } : {}) },
      contexts: { request: { id: request?.id } },
    });
    next?.();
  };
}

export function createBunErrorHandler(client: NodeHuyentry) {
  return (error: Error & { code?: string; status?: number }) => {
    const status = error.status && error.status >= 400 && error.status < 600 ? error.status : 500;
    if (status >= 500) {
      client.captureException(error, {
        mechanism: 'http.middleware',
        handled: false,
        tags: error.code ? { code: error.code } : undefined,
      });
    }
    return new Response(JSON.stringify({ error: status >= 500 ? 'Internal Server Error' : error.message }), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  };
}

export function wrapTask<TArgs extends unknown[], TResult>(
  client: NodeHuyentry,
  mechanism: 'rabbitmq' | 'kafka' | 'scheduler',
  task: (...args: TArgs) => Promise<TResult>,
  hint: CaptureHint = {},
): (...args: TArgs) => Promise<TResult> {
  return (...args) => client.withScope(async () => {
    try {
      return await task(...args);
    } catch (error) {
      client.captureException(error instanceof Error ? error : new Error(String(error)), {
        ...hint,
        mechanism,
        handled: true,
      });
      throw error;
    }
  });
}

export function setupGracefulShutdown(
  client: NodeHuyentry,
  close: () => Promise<void>,
  timeoutMs = 2000,
): void {
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    try {
      await close();
    } finally {
      await client.shutdown(timeoutMs);
    }
  };
  process.once('SIGINT', () => { void shutdown(); });
  process.once('SIGTERM', () => { void shutdown(); });
}

let defaultClient: NodeHuyentry | undefined;

export function init(options: NodeHuyentryOptions): NodeHuyentry {
  defaultClient ||= new NodeHuyentry(options);
  return defaultClient;
}

export type { HuyentryEvent };
export default NodeHuyentry;
