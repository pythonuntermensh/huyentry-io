import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeInitialPasswordFile } from './auth';

let directory: string | undefined;

afterEach(async () => {
  delete process.env.INITIAL_PASSWORD_FILE;
  if (directory) await rm(directory, { recursive: true, force: true });
  directory = undefined;
});

describe('initial superadmin credentials', () => {
  test('writes the password only to a mode 0600 file', async () => {
    directory = await mkdtemp(join(tmpdir(), 'huyentry-auth-'));
    const path = join(directory, 'credentials.txt');
    process.env.INITIAL_PASSWORD_FILE = path;

    await writeInitialPasswordFile('admin@example.test', 'test-password', 'generated');

    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect(await readFile(path, 'utf8')).toBe(
      'Email: admin@example.test\nPassword: test-password\nSource: generated\n',
    );
  });
});
