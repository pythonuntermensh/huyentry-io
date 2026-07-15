import { createHash } from 'node:crypto';

/**
 * Generate a stable fingerprint from an error event.
 * Based on exception type + top frames of the stack trace.
 * This determines which Issue the event belongs to.
 */
export function generateFingerprint(event: {
  exception_type: string;
  exception_value: string;
  stack_trace?: string;
  fingerprint?: string[];
}): string {
  if (event.fingerprint?.length) {
    return createHash('sha256').update(event.fingerprint.join('|')).digest('hex').slice(0, 32);
  }

  const parts: string[] = [
    event.exception_type || 'Unknown',
  ];

  if (event.stack_trace) {
    // Normalize stack trace: extract top 3 frames, strip line numbers
    const frames = event.stack_trace
      .split('\n')
      .map(line => line.trim())
      .filter(line => line.startsWith('at ') || line.includes('.js:') || line.includes('.ts:') || line.includes('.py:') || line.includes('.java:'))
      .slice(0, 3)
      .map(line => {
        // Strip file line:column numbers for stability
        return line
          .replace(/[?#].*?(?=[\s)]|$)/g, '')
          .replace(/:\d+:\d+/g, '')
          .replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, '<id>')
          .replace(/\b\d{4,}\b/g, '<n>');
      });

    parts.push(...frames);
  } else {
    // Fallback: use exception value hash
    parts.push((event.exception_value || '')
      .replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, '<id>')
      .replace(/\b\d{4,}\b/g, '<n>')
      .slice(0, 200));
  }

  const input = parts.join('|');
  return createHash('sha256').update(input).digest('hex').slice(0, 32);
}

/**
 * Normalize a title from exception type + value
 */
export function normalizeTitle(type: string, value: string): string {
  const shortValue = (value || '').split('\n')[0].slice(0, 200);
  return `${type}: ${shortValue}`;
}
