// The pre-push hook, run the way git runs it: remote name and URL as arguments, refs on stdin.
// A stub `pnpm` first on PATH records what the hook would run, so no real verify:fast starts.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const HOOK = fileURLToPath(new URL('./pre-push', import.meta.url));
const ZERO = '0000000000000000000000000000000000000000';
const SHA = '1111111111111111111111111111111111111111';

const stubDir = mkdtempSync(join(tmpdir(), 'salon-pre-push-'));
const stubLog = join(stubDir, 'pnpm-args');
writeFileSync(join(stubDir, 'pnpm'), `#!/bin/sh\necho "$@" > "${stubLog}"\n`);
chmodSync(join(stubDir, 'pnpm'), 0o755);
afterAll(() => rmSync(stubDir, { recursive: true, force: true }));

function push(...refLines: string[]) {
  return pushWithEnv({}, ...refLines);
}

function pushWithEnv(env: Record<string, string>, ...refLines: string[]) {
  rmSync(stubLog, { force: true });
  const result = spawnSync('sh', [HOOK, 'origin', 'git@example.invalid:salon.git'], {
    input: refLines.map((line) => `${line}\n`).join(''),
    encoding: 'utf8',
    env: { ...process.env, ...env, PATH: `${stubDir}${delimiter}${process.env['PATH'] ?? ''}` },
  });
  let ran: string | null = null;
  try {
    ran = readFileSync(stubLog, 'utf8').trim();
  } catch {
    ran = null;
  }
  return { status: result.status, stderr: result.stderr, ran };
}

describe('tools/git-hooks/pre-push', () => {
  it.each([
    ['a push of main', `refs/heads/main ${SHA} refs/heads/main ${ZERO}`],
    ['a branch pushed onto main (HEAD:main)', `refs/heads/feat/x ${SHA} refs/heads/main ${SHA}`],
    ['deleting main', `(delete) ${ZERO} refs/heads/main ${SHA}`],
  ])('refuses %s and runs nothing', (_, line) => {
    const { status, stderr, ran } = push(line);
    expect(status).toBe(1);
    expect(stderr).toContain('refusing to push to main');
    expect(ran).toBeNull();
  });

  it('refuses when main is one of several refs', () => {
    const { status, ran } = push(
      `refs/heads/feat/x ${SHA} refs/heads/feat/x ${ZERO}`,
      `refs/heads/main ${SHA} refs/heads/main ${SHA}`,
    );
    expect(status).toBe(1);
    expect(ran).toBeNull();
  });

  it.each([
    ['a work branch', `refs/heads/chore/fnd-04-06-quality-gates ${SHA} refs/heads/chore/x ${ZERO}`],
    [
      'a branch whose name contains main',
      `refs/heads/fix/main-menu ${SHA} refs/heads/fix/main-menu ${ZERO}`,
    ],
    ['a tag', `refs/tags/v0.1.0 ${SHA} refs/tags/v0.1.0 ${ZERO}`],
  ])('lets %s through after pnpm verify:fast', (_, line) => {
    const { status, ran } = push(line);
    expect(status).toBe(0);
    expect(ran).toBe('verify:fast');
  });

  it("clears git's repository variables before verify:fast runs", () => {
    // Git exports these to hooks; a test that runs git in a temporary repository must not inherit them.
    const envLog = join(stubDir, 'pnpm-env');
    writeFileSync(
      join(stubDir, 'pnpm'),
      `#!/bin/sh\nenv | grep -E '^GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY)=' > "${envLog}"\necho "$@" > "${stubLog}"\n`,
    );
    const { status, ran } = pushWithEnv(
      {
        GIT_DIR: '/nonexistent/.git/worktrees/x',
        GIT_WORK_TREE: '/nonexistent',
        GIT_INDEX_FILE: '/nonexistent/index',
        GIT_COMMON_DIR: '/nonexistent/.git',
        GIT_OBJECT_DIRECTORY: '/nonexistent/.git/objects',
      },
      `refs/heads/feat/x ${SHA} refs/heads/feat/x ${ZERO}`,
    );
    expect(status).toBe(0);
    expect(ran).toBe('verify:fast');
    expect(readFileSync(envLog, 'utf8')).toBe('');
  });

  it('fails the push when verify:fast fails', () => {
    writeFileSync(join(stubDir, 'pnpm'), '#!/bin/sh\nexit 3\n');
    const { status } = push(`refs/heads/feat/x ${SHA} refs/heads/feat/x ${ZERO}`);
    expect(status).toBe(3);
  });
});
