// The pre-push hook, run the way git runs it: remote name and URL as arguments, refs on stdin.
// A stub `pnpm` first on PATH records what the hook would run, so no real verify:fast starts. With
// SALON_BUILD_BOX=1 a copy of it runs in a temporary repository, with a stand-in for
// infra/bin/build-box.sh beside the copy.
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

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
    env: {
      ...process.env,
      // Set when these tests run from a hook that found no build container.
      SALON_BUILD_BOX: '',
      ...env,
      PATH: `${stubDir}${delimiter}${process.env['PATH'] ?? ''}`,
    },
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

describe('tools/git-hooks/pre-push with SALON_BUILD_BOX=1', () => {
  const BRANCH = `refs/heads/feat/x ${SHA} refs/heads/feat/x ${ZERO}`;
  const SEC08 = ['pnpm sec08:repo', 'pnpm sec08:fixtures'];
  const FREE = 'build-box --free';
  const THERE = 'build-box -- pnpm verify:fast';
  const HERE = 'pnpm verify:fast';

  let base: string;
  let repo: string;
  let hook: string;
  let log: string;

  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'salon-pre-push-box-'));
    repo = join(base, 'repo');
    log = join(base, 'calls');
    // As core.hooksPath may have it: the hook of another checkout than the one that pushes.
    hook = join(base, 'main checkout/tools/git-hooks/pre-push');
    mkdirSync(dirname(hook), { recursive: true });
    copyFileSync(HOOK, hook);
    mkdirSync(repo);
    script(
      join(base, 'main checkout/infra/bin/build-box.sh'),
      'echo "build-box $*" >>"$STUB_LOG"\n[ "$1" = --free ] && exit "$STUB_FREE"\nexit "$STUB_RUN"\n',
    );
    // One line per call: the first two words of a script, every argument of prettier between bars.
    script(
      join(base, 'bin/pnpm'),
      'if [ "$1" = exec ]; then shift; printf "%s|" "$@" >>"$STUB_LOG"; echo >>"$STUB_LOG"; what=$1\n' +
        'else echo "pnpm $*" >>"$STUB_LOG"; what=$1; fi\n[ "$what" != "$STUB_FAILS" ] || exit 3\n',
    );
    write('kept.ts', 'edited.ts', 'deleted.ts');
    git('init', '-q');
    commit();
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));

  function script(path: string, body: string) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `#!/bin/sh\n${body}`);
    chmodSync(path, 0o755);
  }
  function write(...names: string[]) {
    for (const name of names) writeFileSync(join(repo, name), `${name} ${String(Math.random())}\n`);
  }
  function envWithoutGit() {
    return Object.fromEntries(
      Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
    );
  }
  function git(...args: string[]) {
    const identity = ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid'];
    const run = spawnSync('git', [...identity, ...args], {
      cwd: repo,
      encoding: 'utf8',
      env: envWithoutGit(),
    });
    expect(run.status, run.stderr).toBe(0);
  }
  function commit() {
    git('add', '-A');
    git('-c', 'core.hooksPath=/dev/null', 'commit', '-q', '--no-gpg-sign', '-m', 'test');
  }

  /** `free` and `run`: what the stand-in answers to --free and to the command. */
  function pushToBox(box: { free: number; run?: number; fails?: string }, line = BRANCH) {
    const result = spawnSync('sh', [hook, 'origin', 'git@example.invalid:salon.git'], {
      cwd: repo,
      input: `${line}\n`,
      encoding: 'utf8',
      env: {
        ...envWithoutGit(),
        // As git does: the hook must look at the repository it runs in.
        GIT_DIR: '/nonexistent/.git',
        SALON_BUILD_BOX: '1',
        STUB_LOG: log,
        STUB_FREE: String(box.free),
        STUB_RUN: String(box.run ?? 0),
        STUB_FAILS: box.fails ?? '',
        PATH: `${join(base, 'bin')}${delimiter}${process.env['PATH'] ?? ''}`,
      },
    });
    const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
    return { status: result.status, stderr: result.stderr, calls };
  }

  it('still refuses main first, and asks nobody', () => {
    const { status, stderr, calls } = pushToBox(
      { free: 0 },
      `refs/heads/main ${SHA} refs/heads/main ${ZERO}`,
    );
    expect(status).toBe(1);
    expect(stderr).toContain('refusing to push to main');
    expect(calls).toEqual([]);
  });

  it('runs all of verify:fast on the container when a slot is free, SEC-08 with it', () => {
    const { status, calls } = pushToBox({ free: 0 });
    expect(status).toBe(0);
    expect(calls).toEqual([FREE, THERE]);
    const manifest = JSON.parse(
      readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8'),
    ) as { scripts: Record<string, string> };
    for (const scan of SEC08) expect(manifest.scripts['verify:fast']).toContain(scan);
  });

  it('fails the push when verify:fast fails on the container', () => {
    const { status, calls } = pushToBox({ free: 0, run: 1 });
    expect(status).toBe(1);
    expect(calls).toEqual([FREE, THERE]);
  });

  it('runs all of verify:fast here when there is no container', () => {
    const { status, calls } = pushToBox({ free: 75 });
    expect(status).toBe(0);
    expect(calls).toEqual([FREE, HERE]);
  });

  it('runs all of verify:fast here when the container goes away after it said yes', () => {
    const { status, calls } = pushToBox({ free: 0, run: 75 });
    expect(status).toBe(0);
    expect(calls).toEqual([FREE, THERE, HERE]);
  });

  it('refuses the push when the question itself fails', () => {
    const { status, calls } = pushToBox({ free: 2 });
    expect(status).toBe(2);
    expect(calls).toEqual([FREE]);
  });

  it('runs SEC-08 and Prettier on the changed files here when every slot is taken', () => {
    write('edited.ts', 'new one.ts');
    rmSync(join(repo, 'deleted.ts'));
    commit();
    const { status, stderr, calls } = pushToBox({ free: 76 });
    expect(status).toBe(0);
    expect(calls).toEqual([
      FREE,
      ...SEC08,
      'prettier|--check|--ignore-unknown|--|edited.ts|new one.ts|',
    ]);
    const said = stderr.trim().split('\n');
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/container is busy.*SEC-08 and Prettier.*CI runs the rest/);
  });

  it("leaves out what origin/main got since the branch left it: that isn't this push's", () => {
    git('checkout', '-q', '-b', 'feat/x');
    write('edited.ts');
    commit();
    git('checkout', '-q', '--detach', 'refs/remotes/origin/main');
    write('kept.ts');
    commit();
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('checkout', '-q', 'feat/x');
    expect(pushToBox({ free: 76 }).calls.at(-1)).toBe(
      'prettier|--check|--ignore-unknown|--|edited.ts|',
    );
  });

  it('runs SEC-08 alone when nothing changed against origin/main', () => {
    const { status, calls } = pushToBox({ free: 76 });
    expect(status).toBe(0);
    expect(calls).toEqual([FREE, ...SEC08]);
  });

  it.each([
    ['the repository', 'sec08:repo', 2],
    ['the fixtures', 'sec08:fixtures', 3],
  ])('refuses the push when SEC-08 finds something in %s', (_, fails, asked) => {
    write('edited.ts');
    commit();
    const { status, calls } = pushToBox({ free: 76, fails });
    expect(status).toBe(3);
    expect(calls).toHaveLength(asked);
  });

  it('refuses the push when Prettier does', () => {
    write('edited.ts');
    commit();
    expect(pushToBox({ free: 76, fails: 'prettier' }).status).not.toBe(0);
  });

  it("refuses the push when git can't say what changed", () => {
    git('update-ref', '-d', 'refs/remotes/origin/main');
    const { status, calls } = pushToBox({ free: 76 });
    expect(status).not.toBe(0);
    expect(calls).toEqual([FREE, ...SEC08]);
  });
});
