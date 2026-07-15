import { expect, test } from 'bun:test';
import { symbolicateFrame } from './symbolicate';

test('maps a generated frame to its original source', () => {
  const map = JSON.stringify({
    version: 3,
    file: 'app.min.js',
    sources: ['src/app.ts'],
    names: [],
    mappings: 'AAAA',
  });

  const frame = symbolicateFrame({ filename: 'https://app.test/app.min.js', function: 'a', lineno: 1, colno: 1 }, map);
  expect(frame?.filename).toBe('src/app.ts');
  expect(frame?.lineno).toBe(1);
  expect(frame?.original_filename).toBe('https://app.test/app.min.js');
});
