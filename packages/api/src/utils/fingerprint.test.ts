import { expect, test } from 'bun:test';
import { generateFingerprint } from './fingerprint';

test('custom fingerprint wins and volatile values are normalized', () => {
  const custom = generateFingerprint({ exception_type: 'A', exception_value: 'one', fingerprint: ['provider', 'timeout'] });
  expect(custom).toBe(generateFingerprint({ exception_type: 'B', exception_value: 'two', fingerprint: ['provider', 'timeout'] }));

  const first = generateFingerprint({ exception_type: 'Error', exception_value: '', stack_trace: 'at run (/app/a.ts:12345:9)' });
  const second = generateFingerprint({ exception_type: 'Error', exception_value: '', stack_trace: 'at run (/app/a.ts:98765:2)' });
  expect(first).toBe(second);
});
