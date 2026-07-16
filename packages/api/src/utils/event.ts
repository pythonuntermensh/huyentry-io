const FILTERED = '[Filtered]';
const MAX_DEPTH = 6;
const MAX_ARRAY = 100;
const MAX_STRING = 4096;

const SENSITIVE_KEY = /(^|[_-])(authorization|cookie|set-cookie|password|passwd|secret|token|api[_-]?key|dsn|private[_-]?key|signature|otp|mfa|body|payload|document|attachment|prompt|response|email|phone)([_-]|$)/i;
const BEARER = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const JWT = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;
const EMAIL = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE = /\+?\d[\d\s().-]{8,}\d/g;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LEVELS = new Set(['debug', 'info', 'warning', 'error', 'fatal']);

export type EventLevel = 'debug' | 'info' | 'warning' | 'error' | 'fatal';

export interface EventFrame {
  filename?: string;
  function?: string;
  lineno?: number;
  colno?: number;
  context_line?: string;
  pre_context?: string[];
  post_context?: string[];
  original_filename?: string;
  original_lineno?: number;
  original_colno?: number;
}

export interface NormalizedEvent {
  schema_version: string;
  event_id: string;
  project_id: string;
  timestamp: string;
  environment: string;
  release?: string;
  service?: string;
  component?: string;
  level: EventLevel;
  handled: boolean;
  mechanism: string;
  message?: string;
  exception_type: string;
  exception_value: string;
  exception_mechanism: string;
  stack_trace: string;
  breadcrumbs: string;
  tags: Record<string, string>;
  user_id?: string;
  user_email?: string;
  user_ip?: string;
  contexts: string;
  request_url?: string;
  request_method?: string;
  request_headers: string;
  request_id?: string;
  correlation_id?: string;
  trace_id?: string;
  sdk_name?: string;
  sdk_version?: string;
  extra: string;
  custom_fingerprint?: string[];
  symbolication_status: 'not_applicable' | 'missing' | 'failed' | 'symbolicated';
  _frames: EventFrame[];
  _raw_exception_type: string;
  _raw_exception_value: string;
  _raw_stack_text: string;
}

function cleanUrl(value: string): string {
  return value.replace(/https?:\/\/[^\s"'<>]+/gi, raw => {
    try {
      const url = new URL(raw);
      return `${url.origin}${url.pathname}`;
    } catch {
      return raw.split(/[?#]/, 1)[0];
    }
  });
}

export function scrubValue(value: unknown, key = '', depth = 0): unknown {
  if (SENSITIVE_KEY.test(key)) return FILTERED;
  if (depth > MAX_DEPTH) return '[Truncated]';
  if (value == null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') {
    return cleanUrl(value.slice(0, MAX_STRING))
      .replace(BEARER, FILTERED)
      .replace(JWT, FILTERED)
      .replace(EMAIL, FILTERED)
      .replace(PHONE, FILTERED);
  }
  if (Array.isArray(value)) return value.slice(0, MAX_ARRAY).map(item => scrubValue(item, key, depth + 1));
  if (typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [childKey, childValue] of Object.entries(value).slice(0, MAX_ARRAY)) {
      result[childKey.slice(0, 100)] = scrubValue(childValue, childKey, depth + 1);
    }
    return result;
  }
  return String(value).slice(0, MAX_STRING);
}

function safeString(value: unknown, max = 255): string | undefined {
  if (typeof value !== 'string' || value.length === 0) return undefined;
  return String(scrubValue(value)).slice(0, max);
}

function safeTimestamp(value: unknown): string {
  const timestamp = typeof value === 'string' ? new Date(value) : new Date();
  return Number.isNaN(timestamp.getTime()) ? new Date().toISOString() : timestamp.toISOString();
}

function safeUuid(value: unknown): string {
  return typeof value === 'string' && UUID.test(value) ? value : crypto.randomUUID();
}

function safeTags(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value).slice(0, 50)) {
    const cleaned = scrubValue(raw, key);
    if (typeof cleaned === 'string' || typeof cleaned === 'number' || typeof cleaned === 'boolean') {
      result[key.slice(0, 100)] = String(cleaned).slice(0, 200);
    }
  }
  return result;
}

function safeFingerprint(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const parts = value
    .slice(0, 10)
    .filter((part): part is string => typeof part === 'string')
    .map(part => String(scrubValue(part)).slice(0, 200))
    .filter(part => part.length > 0
      && !UUID.test(part)
      && !part.includes('://')
      && !/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(part));
  return parts.length > 0 ? parts : undefined;
}

function stackText(frames: EventFrame[]): string {
  return frames
    .map(frame => `at ${frame.function || 'anonymous'} (${frame.filename || 'unknown'}:${frame.lineno || 0}:${frame.colno || 0})`)
    .join('\n');
}

export function applyFrames(event: NormalizedEvent, frames: EventFrame[]): NormalizedEvent {
  return {
    ...event,
    _frames: frames,
    stack_trace: JSON.stringify(frames),
    _raw_stack_text: stackText(frames),
  };
}

export function normalizeIncomingEvent(payload: any, projectId: string, detected: { browser: string; os: string }): NormalizedEvent {
  const exception = payload?.exception?.values?.[0] || payload?.exception || {};
  const frames = Array.isArray(exception?.stacktrace?.frames)
    ? scrubValue(exception.stacktrace.frames) as EventFrame[]
    : [];
  const mechanism = safeString(payload?.mechanism || exception?.mechanism?.type, 100) || 'generic';
  const contexts = scrubValue({
    ...(payload?.contexts || {}),
    os: payload?.contexts?.os || { name: detected.os },
    browser: payload?.contexts?.browser || { name: detected.browser },
  }) as Record<string, unknown>;
  const requestHeaders = payload?.request?.headers && typeof payload.request.headers === 'object'
    ? Object.fromEntries(Object.entries(payload.request.headers)
      .filter(([key]) => ['x-request-id', 'x-correlation-id', 'traceparent'].includes(key.toLowerCase())))
    : {};
  const requestUrl = safeString(payload?.request?.url, 2000);
  const level = LEVELS.has(payload?.level) ? payload.level as EventLevel : 'error';
  const event: NormalizedEvent = {
    schema_version: safeString(payload?.schema_version, 10) || '0.1',
    event_id: safeUuid(payload?.event_id),
    project_id: projectId,
    timestamp: safeTimestamp(payload?.timestamp),
    environment: safeString(payload?.environment || payload?.tags?.environment, 50) || 'production',
    release: safeString(payload?.release || payload?.tags?.release),
    service: safeString(payload?.service, 100),
    component: safeString(payload?.component, 100),
    level,
    handled: typeof payload?.handled === 'boolean'
      ? payload.handled
      : typeof exception?.mechanism?.handled === 'boolean' ? exception.mechanism.handled : true,
    mechanism,
    message: safeString(payload?.message, MAX_STRING),
    exception_type: safeString(exception?.type, 300) || 'Unknown',
    exception_value: safeString(exception?.value || payload?.message, MAX_STRING) || '',
    exception_mechanism: mechanism,
    stack_trace: JSON.stringify(frames),
    breadcrumbs: JSON.stringify(scrubValue(payload?.breadcrumbs || [])),
    tags: safeTags(payload?.tags),
    user_id: safeString(payload?.user?.id),
    contexts: JSON.stringify(contexts),
    request_url: requestUrl ? cleanUrl(requestUrl) : undefined,
    request_method: safeString(payload?.request?.method, 16),
    request_headers: JSON.stringify(scrubValue(requestHeaders)),
    request_id: safeString(payload?.request_id || payload?.contexts?.request?.id),
    correlation_id: safeString(payload?.correlation_id || payload?.contexts?.request?.correlation_id),
    trace_id: safeString(payload?.trace_id || payload?.contexts?.trace?.trace_id),
    sdk_name: safeString(payload?.sdk?.name, 100),
    sdk_version: safeString(payload?.sdk?.version, 50),
    extra: JSON.stringify(scrubValue(payload?.extra || {})),
    custom_fingerprint: safeFingerprint(payload?.fingerprint),
    symbolication_status: 'not_applicable',
    _frames: frames,
    _raw_exception_type: safeString(exception?.type, 300) || '',
    _raw_exception_value: safeString(exception?.value || payload?.message, MAX_STRING) || '',
    _raw_stack_text: stackText(frames),
  };
  return event;
}
