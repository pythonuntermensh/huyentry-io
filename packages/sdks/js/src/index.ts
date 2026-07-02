// @huyentry/js — Browser/Generic JavaScript SDK

export interface HuyentryOptions {
  dsn: string;                    // https://<key>@<host>/api/ingest/<key>
  environment?: string;           // production, staging, development
  release?: string;               // git hash, version
  sampleRate?: number;            // 0.0 - 1.0, default 1.0
  maxBreadcrumbs?: number;        // default 100
  beforeSend?: (event: HuyentryEvent) => HuyentryEvent | null;
  integrations?: HuyentryIntegration[];
}

export interface HuyentryEvent {
  event_id?: string;
  timestamp?: string;
  environment?: string;
  release?: string;
  exception?: {
    values?: {
      type: string;
      value: string;
      mechanism?: { type: string; handled?: boolean };
      stacktrace?: {
        frames: StackFrame[];
      };
    }[];
  };
  breadcrumbs?: Breadcrumb[];
  tags?: Record<string, string>;
  user?: { id?: string; email?: string; ip_address?: string };
  contexts?: Record<string, any>;
  request?: { url?: string; method?: string; headers?: Record<string, string> };
  sdk?: { name: string; version: string };
  extra?: Record<string, any>;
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
  level?: 'debug' | 'info' | 'warning' | 'error' | 'fatal';
  data?: Record<string, any>;
}

export interface HuyentryIntegration {
  name: string;
  setup?: (client: Huyentry) => void;
}

const SDK_NAME = 'huyentry.js';
const SDK_VERSION = '0.1.0';

export class Huyentry {
  private dsn: string;
  private ingestUrl: string;
  private options: HuyentryOptions;
  private breadcrumbs: Breadcrumb[] = [];
  private maxBreadcrumbs: number;

  constructor(options: HuyentryOptions) {
    this.options = options;
    this.dsn = options.dsn;
    this.maxBreadcrumbs = options.maxBreadcrumbs || 100;

    // Parse DSN: <proto>://<key>@<host>/api/ingest/<key>
    const dsnMatch = options.dsn.match(/^(https?):\/\/([^@]+)@(.+)$/);
    if (dsnMatch) {
      this.ingestUrl = `${dsnMatch[1]}://${dsnMatch[3]}`;
    } else {
      this.ingestUrl = `/api/ingest/${options.dsn}`;
    }

    // Setup integrations
    if (options.integrations) {
      for (const integration of options.integrations) {
        integration.setup?.(this);
      }
    }

    // Auto-capture unhandled errors (browser)
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('error', (e: ErrorEvent) => {
        if (e.error) {
          this.captureException(e.error, { mechanism: 'onerror' });
        }
      });
      window.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => {
        const reason = e.reason instanceof Error ? e.reason : new Error(String(e.reason));
        this.captureException(reason, { mechanism: 'onunhandledrejection' });
      });
    }

    // Auto-capture unhandled errors (Node/Bun)
    if (typeof process !== 'undefined') {
      process.on('uncaughtException', (error: Error) => {
        this.captureException(error, { mechanism: 'uncaughtException' });
      });
      process.on('unhandledRejection', (reason: any) => {
        const error = reason instanceof Error ? reason : new Error(String(reason));
        this.captureException(error, { mechanism: 'unhandledRejection' });
      });
    }
  }

  // ── Public API ──

  captureException(error: Error, options?: { mechanism?: string; tags?: Record<string, string> }): string {
    const eventId = crypto.randomUUID?.() || Math.random().toString(36).slice(2);

    const event: HuyentryEvent = {
      event_id: eventId,
      timestamp: new Date().toISOString(),
      environment: this.options.environment,
      release: this.options.release,
      exception: {
        values: [{
          type: error.name || 'Error',
          value: error.message,
          mechanism: { type: options?.mechanism || 'generic', handled: !!options?.mechanism },
          stacktrace: {
            frames: this.parseStackTrace(error.stack || ''),
          },
        }],
      },
      breadcrumbs: [...this.breadcrumbs],
      tags: { ...this.options.tags, ...options?.tags },
      request: typeof window !== 'undefined' ? {
        url: window.location.href,
        method: 'GET',
      } : undefined,
      sdk: { name: SDK_NAME, version: SDK_VERSION },
    };

    // Sample rate
    if (this.options.sampleRate !== undefined && Math.random() > this.options.sampleRate) {
      return eventId;
    }

    // beforeSend hook
    const finalEvent = this.options.beforeSend ? this.options.beforeSend(event) : event;
    if (!finalEvent) return eventId;

    this.send(finalEvent);
    return eventId;
  }

  captureMessage(message: string, options?: { level?: string; tags?: Record<string, string> }): string {
    return this.captureException(new Error(message), {
      mechanism: 'captureMessage',
      tags: options?.tags,
    });
  }

  addBreadcrumb(breadcrumb: Omit<Breadcrumb, 'timestamp'>): void {
    this.breadcrumbs.push({
      timestamp: new Date().toISOString(),
      ...breadcrumb,
    });
    if (this.breadcrumbs.length > this.maxBreadcrumbs) {
      this.breadcrumbs = this.breadcrumbs.slice(-this.maxBreadcrumbs);
    }
  }

  setUser(user: { id?: string; email?: string }): void {
    (this as any)._user = user;
  }

  setTag(key: string, value: string): void {
    if (!this.options.tags) this.options.tags = {};
    (this.options as any).tags = { ...this.options.tags, [key]: value };
  }

  // ── Internal ──

  private parseStackTrace(stack: string): StackFrame[] {
    if (!stack) return [];
    const lines = stack.split('\n').filter(l => l.trim());
    const frames: StackFrame[] = [];
    for (const line of lines) {
      const match = line.match(/^\s*at\s+(.+?)\s*\(?(.+?):(\d+):(\d+)\)?/);
      if (match) {
        frames.push({
          function: match[1]?.trim(),
          filename: match[2]?.trim(),
          lineno: parseInt(match[3]),
          colno: parseInt(match[4]),
        });
      }
    }
    return frames;
  }

  private async send(event: HuyentryEvent): Promise<void> {
    try {
      await fetch(this.ingestUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(event),
      });
    } catch (err) {
      // Silently fail — don't create error loops
      if (typeof console !== 'undefined') {
        console.debug('[huyentry] Failed to send event:', err);
      }
    }
  }
}

// Auto-capture breadcrumbs for browser events
export function browserBreadcrumbsIntegration(): HuyentryIntegration {
  return {
    name: 'breadcrumbs',
    setup: (client: Huyentry) => {
      if (typeof window === 'undefined') return;

      // Click breadcrumbs
      window.addEventListener('click', (e: MouseEvent) => {
        const target = e.target as HTMLElement;
        const tag = target?.tagName?.toLowerCase();
        if (['button', 'a', 'input'].includes(tag)) {
          client.addBreadcrumb({
            category: 'ui.click',
            message: `${tag}${target.id ? '#' + target.id : ''}${target.className ? '.' + target.className.split(' ')[0] : ''}`,
          });
        }
      });

      // Navigation breadcrumbs
      const origPushState = history.pushState;
      history.pushState = function (...args) {
        client.addBreadcrumb({
          category: 'navigation',
          message: args[2] ? `→ ${args[2]}` : 'pushState',
        });
        return origPushState.apply(this, args);
      };
    },
  };
}

// Factory function
export function init(options: HuyentryOptions): Huyentry {
  return new Huyentry(options);
}

export default Huyentry;
