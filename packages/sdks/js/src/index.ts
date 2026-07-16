// @huyentry/js — Browser JavaScript SDK

export type EventLevel = 'debug' | 'info' | 'warning' | 'error' | 'fatal';

export interface HuyentryOptions {
  dsn: string;
  enabled?: boolean;
  environment?: string;
  release?: string;
  service?: string;
  component?: string;
  serverName?: string;
  sampleRate?: number;
  maxBreadcrumbs?: number;
  maxQueueSize?: number;
  requestTimeoutMs?: number;
  retries?: number;
  sendDefaultPii?: boolean;
  debug?: boolean;
  tags?: Record<string, string>;
  contexts?: Record<string, unknown>;
  beforeSend?: (event: HuyentryEvent, hint?: CaptureHint) => HuyentryEvent | null;
  transport?: (event: HuyentryEvent) => Promise<Response | void>;
  integrations?: HuyentryIntegration[];
}

export interface CaptureHint {
  mechanism?: string;
  handled?: boolean;
  level?: EventLevel;
  tags?: Record<string, string>;
  contexts?: Record<string, unknown>;
  extra?: Record<string, unknown>;
  fingerprint?: string[];
  requestId?: string;
  correlationId?: string;
  traceId?: string;
  message?: string;
}

export interface HuyentryEvent {
  schema_version?: string;
  event_id?: string;
  timestamp?: string;
  environment?: string;
  release?: string;
  service?: string;
  component?: string;
  level?: EventLevel;
  handled?: boolean;
  mechanism?: string;
  fingerprint?: string[];
  request_id?: string;
  correlation_id?: string;
  trace_id?: string;
  message?: string;
  exception?: {
    values?: Array<{
      type: string;
      value: string;
      mechanism?: { type: string; handled?: boolean };
      stacktrace?: { frames: StackFrame[] };
    }>;
  };
  breadcrumbs?: Breadcrumb[];
  tags?: Record<string, string>;
  user?: { id?: string };
  contexts?: Record<string, unknown>;
  request?: { url?: string; method?: string; headers?: Record<string, string> };
  sdk?: { name: string; version: string };
  extra?: Record<string, unknown>;
}

export interface StackFrame {
  filename?: string;
  function?: string;
  lineno?: number;
  colno?: number;
  context_line?: string;
  pre_context?: string[];
  post_context?: string[];
}

export interface Breadcrumb {
  timestamp: string;
  category: string;
  message: string;
  level?: EventLevel;
  data?: Record<string, unknown>;
}

export interface HuyentryIntegration {
  name: string;
  setup?: (client: Huyentry) => void;
}

const SDK_NAME = 'huyentry.js';
const SDK_VERSION = '0.2.1';
const FILTERED = '[Filtered]';
const SENSITIVE_KEY = /(^|[_-])(authorization|cookie|password|secret|token|api[_-]?key|dsn|private[_-]?key|body|payload|document|attachment|prompt|response|email|phone)([_-]|$)/i;

function scrub(value: unknown, key = '', depth = 0): any {
  if (SENSITIVE_KEY.test(key)) return FILTERED;
  if (depth > 10) return '[Truncated]';
  if (typeof value === 'string') {
    return value.slice(0, 4096)
      .replace(/https?:\/\/[^\s"'<>]+/gi, raw => safeUrl(raw))
      .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, FILTERED)
      .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, FILTERED)
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, FILTERED)
      .replace(/(?<![:\d])\+?(?:\d[\s().-]*){9,}\d(?!\d)/g, FILTERED);
  }
  if (Array.isArray(value)) return value.slice(0, 100).map(item => scrub(item, key, depth + 1));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).slice(0, 100).map(([childKey, child]) => [
      childKey.slice(0, 100), scrub(child, childKey, depth + 1),
    ]));
  }
  return value;
}

function safeUrl(raw: string): string {
  try {
    const url = new URL(raw, typeof location !== 'undefined' ? location.origin : undefined);
    return `${url.origin}${url.pathname}`;
  } catch {
    return raw.split(/[?#]/, 1)[0];
  }
}

function eventId(): string {
  return globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

export class Scope {
  user?: { id?: string };
  tags: Record<string, string> = {};
  contexts: Record<string, unknown> = {};
  extra: Record<string, unknown> = {};
  breadcrumbs: Breadcrumb[] = [];

  clone(): Scope {
    const copy = new Scope();
    copy.user = this.user ? { ...this.user } : undefined;
    copy.tags = { ...this.tags };
    copy.contexts = { ...this.contexts };
    copy.extra = { ...this.extra };
    copy.breadcrumbs = [...this.breadcrumbs];
    return copy;
  }

  clear(): void {
    this.user = undefined;
    this.tags = {};
    this.contexts = {};
    this.extra = {};
    this.breadcrumbs = [];
  }
}

export class Huyentry {
  private readonly ingestUrl: string;
  protected readonly baseScope = new Scope();
  private readonly queue: HuyentryEvent[] = [];
  private readonly idleWaiters = new Set<() => void>();
  private sending = false;
  private closed = false;
  private dropped = 0;
  private inTransport = false;
  private inCapture = false;
  private enabled: boolean;

  constructor(protected readonly options: HuyentryOptions) {
    this.enabled = options.enabled !== false && !!options.dsn;
    this.ingestUrl = this.parseDsn(options.dsn);
    Object.assign(this.baseScope.tags, options.tags || {});
    Object.assign(this.baseScope.contexts, options.contexts || {});

    for (const integration of options.integrations || []) integration.setup?.(this);

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('error', event => {
        if (event.error) this.captureException(event.error, { mechanism: 'onerror', handled: false });
      });
      window.addEventListener('unhandledrejection', event => {
        const error = event.reason instanceof Error ? event.reason : new Error(String(event.reason));
        this.captureException(error, { mechanism: 'unhandledrejection', handled: false });
      });
    }
  }

  protected currentScope(): Scope {
    return this.baseScope;
  }

  protected sdkInfo(): { name: string; version: string } {
    return { name: SDK_NAME, version: SDK_VERSION };
  }

  captureException(error: Error, hint: CaptureHint = {}): string {
    const id = eventId();
    if (!this.enabled || this.closed || Math.random() > (this.options.sampleRate ?? 1)) return id;
    if (this.inCapture) {
      this.dropped += 1;
      return id;
    }

    this.inCapture = true;
    try {
      const scope = this.currentScope();
      const mechanism = hint.mechanism || 'manual';
      const handled = hint.handled ?? true;
      const event: HuyentryEvent = scrub({
        schema_version: '0.2',
        event_id: id,
        timestamp: new Date().toISOString(),
        environment: this.options.environment,
        release: this.options.release,
        service: this.options.service,
        component: this.options.component,
        level: hint.level || 'error',
        handled,
        mechanism,
        fingerprint: hint.fingerprint,
        request_id: hint.requestId,
        correlation_id: hint.correlationId,
        trace_id: hint.traceId,
        message: hint.message,
        exception: {
          values: [{
            type: error.name || 'Error',
            value: error.message || error.name || 'Error',
            mechanism: { type: mechanism, handled },
            stacktrace: { frames: this.parseStackTrace(error.stack || '') },
          }],
        },
        breadcrumbs: scope.breadcrumbs,
        tags: { ...scope.tags, ...hint.tags },
        user: scope.user,
        contexts: { ...scope.contexts, ...hint.contexts },
        request: typeof location !== 'undefined' ? { url: safeUrl(location.href), method: 'GET' } : undefined,
        sdk: this.sdkInfo(),
        extra: { ...scope.extra, ...hint.extra },
      });

      let finalEvent: HuyentryEvent | null = event;
      try {
        finalEvent = this.options.beforeSend ? this.options.beforeSend(event, hint) : event;
      } catch {
        finalEvent = null;
      }
      if (finalEvent) this.enqueue(scrub(finalEvent));
    } finally {
      this.inCapture = false;
    }
    return id;
  }

  captureMessage(message: string, level: EventLevel = 'info', hint: CaptureHint = {}): string {
    return this.captureException(new Error(message), {
      ...hint,
      level,
      mechanism: hint.mechanism || 'captureMessage',
      handled: hint.handled ?? true,
      message,
    });
  }

  addBreadcrumb(breadcrumb: Omit<Breadcrumb, 'timestamp'>): void {
    const scope = this.currentScope();
    scope.breadcrumbs.push(scrub({ timestamp: new Date().toISOString(), ...breadcrumb }));
    const max = this.options.maxBreadcrumbs ?? 100;
    if (scope.breadcrumbs.length > max) scope.breadcrumbs.splice(0, scope.breadcrumbs.length - max);
  }

  setUser(user: { id?: string } | null): void {
    this.currentScope().user = user ? scrub(user) : undefined;
  }

  setTag(key: string, value: string): void {
    this.currentScope().tags[key] = String(scrub(value, key)).slice(0, 200);
  }

  setTags(tags: Record<string, string>): void {
    for (const [key, value] of Object.entries(tags)) this.setTag(key, value);
  }

  setContext(key: string, value: unknown): void {
    this.currentScope().contexts[key] = scrub(value, key);
  }

  setExtra(key: string, value: unknown): void {
    this.currentScope().extra[key] = scrub(value, key);
  }

  configureScope(callback: (scope: Scope) => void): void {
    callback(this.currentScope());
  }

  withScope<T>(callback: (scope: Scope) => T): T {
    const previous = this.baseScope.clone();
    const restore = () => Object.assign(this.baseScope, previous);
    try {
      const result = callback(this.baseScope);
      if (result instanceof Promise) return result.finally(restore) as T;
      restore();
      return result;
    } catch (error) {
      restore();
      throw error;
    }
  }

  async flush(timeoutMs = 2000): Promise<boolean> {
    if (!this.sending && this.queue.length === 0) return true;
    return new Promise(resolve => {
      let settled = false;
      const finish = (result: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.idleWaiters.delete(onIdle);
        resolve(result);
      };
      const onIdle = () => finish(true);
      const timer = setTimeout(() => finish(false), Math.max(0, timeoutMs));
      this.idleWaiters.add(onIdle);
    });
  }

  async shutdown(timeoutMs = 2000): Promise<boolean> {
    this.closed = true;
    const flushed = await this.flush(timeoutMs);
    this.enabled = false;
    return flushed;
  }

  getDroppedEventCount(): number {
    return this.dropped;
  }

  private parseDsn(dsn: string): string {
    const match = dsn?.match(/^(https?):\/\/[^@]+@(.+)$/);
    if (match) return `${match[1]}://${match[2]}`;
    if (/^https?:\/\//.test(dsn || '')) return dsn;
    if (dsn) return `/api/ingest/${dsn}`;
    this.enabled = false;
    return '';
  }

  private parseStackTrace(stack: string): StackFrame[] {
    const frames: StackFrame[] = [];
    for (const line of stack.split('\n')) {
      const match = line.match(/^\s*at\s+(.+?)\s*\(?(.+?):(\d+):(\d+)\)?/);
      if (match) frames.push({
        function: match[1]?.trim(),
        filename: match[2]?.trim(),
        lineno: Number(match[3]),
        colno: Number(match[4]),
      });
    }
    return frames.slice(0, 50);
  }

  private enqueue(event: HuyentryEvent): void {
    const max = Math.max(1, this.options.maxQueueSize ?? 100);
    if (this.queue.length + (this.sending ? 1 : 0) >= max) {
      this.dropped += 1;
      return;
    }
    this.queue.push(event);
    void this.drain();
  }

  private async drain(): Promise<void> {
    if (this.sending) return;
    this.sending = true;
    try {
      while (this.queue.length > 0 && !this.inTransport) {
        const event = this.queue.shift();
        if (!event) break;
        this.inTransport = true;
        try {
          await this.sendWithRetries(event);
        } finally {
          this.inTransport = false;
        }
      }
    } finally {
      this.sending = false;
      if (this.queue.length === 0) {
        for (const waiter of this.idleWaiters) waiter();
        this.idleWaiters.clear();
      }
    }
  }

  private async sendWithRetries(event: HuyentryEvent): Promise<void> {
    if (this.inTransport && !this.enabled) return;
    const attempts = Math.max(1, (this.options.retries ?? 2) + 1);
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        const response = this.options.transport
          ? await this.options.transport(event)
          : await this.fetchEvent(event);
        if (!response || response.ok || (response.status !== 429 && response.status < 500)) return;
        if (attempt + 1 < attempts) await this.backoff(response.headers.get('retry-after'), attempt);
      } catch {
        if (attempt + 1 < attempts) await this.backoff(null, attempt);
      }
    }
    if (this.options.debug && typeof console !== 'undefined') console.debug('[huyentry] event delivery failed');
  }

  private async fetchEvent(event: HuyentryEvent): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.options.requestTimeoutMs ?? 2000);
    try {
      return await fetch(this.ingestUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(event),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private backoff(retryAfter: string | null, attempt: number): Promise<void> {
    const retryAfterMs = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : 0;
    const delay = Math.min(5000, retryAfterMs || 100 * 2 ** attempt + Math.floor(Math.random() * 100));
    return new Promise(resolve => setTimeout(resolve, delay));
  }
}

export function browserBreadcrumbsIntegration(): HuyentryIntegration {
  return {
    name: 'breadcrumbs',
    setup: client => {
      if (typeof window === 'undefined') return;
      window.addEventListener('click', event => {
        const target = event.target as HTMLElement;
        const tag = target?.tagName?.toLowerCase();
        if (tag && ['button', 'a'].includes(tag)) {
          const testId = target.getAttribute?.('data-testid');
          client.addBreadcrumb({ category: 'ui.click', message: testId ? `${tag}[data-testid=${testId}]` : tag });
        }
      });
      const originalPushState = history.pushState;
      history.pushState = function (...args) {
        client.addBreadcrumb({ category: 'navigation', message: args[2] ? safeUrl(String(args[2])) : 'pushState' });
        return originalPushState.apply(this, args);
      };
    },
  };
}

let defaultClient: Huyentry | undefined;

export function init(options: HuyentryOptions): Huyentry {
  defaultClient ||= new Huyentry(options);
  return defaultClient;
}

export function getClient(): Huyentry | undefined {
  return defaultClient;
}

export default Huyentry;
