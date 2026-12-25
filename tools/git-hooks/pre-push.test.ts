// The pre-push hook, run by git itself: real pushes from a throwaway repository to a local bare
// remote. As core.hooksPath may have it, the hook is a copy in another checkout than the one that
// pushes, with the real SEC-08 scanner and a stand-in for infra/bin/build-box.sh beside it. A stub
// `pnpm` first on PATH records what the hook would run, so no real verify:fast starts; it only
// passes `pnpm exec node …` on.
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  cpSync,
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
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
/** An invented LAN address, put together here so that this file holds none. */
const PLANTED = ['192', '168', '7', '23'].join('.');

// What the hook runs, as the stand-ins record it.
const PUSHED = 'sec08 push ../remote.git';
const HERE = 'pnpm verify:fast';
const FREE = 'build-box --free';
const THERE = 'build-box -- pnpm verify:fast';
const SEC08 = ['pnpm sec08:repo', 'pnpm sec08:fixtures'];

let template: string;
let base: string;
let repo: string;

beforeAll(() => {
  template = mkdtempSync(join(tmpdir(), 'salon-pre-push-template-'));
  base = template;
  repo = join(base, 'repo');
  const checkout = join(base, 'main checkout');
  for (const file of ['tools/git-hooks/pre-push', 'tools/sec08-scan.ts']) {
    mkdirSync(dirname(join(checkout, file)), { recursive: true });
    copyFileSync(join(REPO, file), join(checkout, file));
  }
  writeFileSync(join(checkout, 'package.json'), '{"type":"module"}');
  script(
    join(checkout, 'infra/bin/build-box.sh'),
    'echo "build-box $*" >>"$STUB_LOG"\n[ "$1" = --free ] && exit "$STUB_FREE"\nexit "$STUB_RUN"\n',
  );
  // Every argument of prettier between bars. STUB_FAILS names the command that fails.
  script(
    join(base, 'bin/pnpm'),
    `env | grep -E '^GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY)=' >>"$STUB_LOG.env"
if [ "$1 $2" = "exec node" ]; then
  scanner=$3; shift 3; echo "sec08 $*" >>"$STUB_LOG"; exec "${process.execPath}" "$scanner" "$@"
elif [ "$1" = exec ]; then shift; printf "%s|" "$@" >>"$STUB_LOG"; echo >>"$STUB_LOG"
else echo "pnpm $*" >>"$STUB_LOG"; fi
[ "$1" != "$STUB_FAILS" ] || exit 3
`,
  );
  mkdirSync(repo);
  git('init', '-q', '--bare', '../remote.git');
  git('init', '-q', '-b', 'main');
  git('remote', 'add', 'origin', '../remote.git');
  commit({ 'kept.ts': 'kept', 'edited.ts': 'edited', 'deleted.ts': 'deleted' });
  git('push', '-q', 'origin', 'main');
  git('checkout', '-q', '-b', 'feat/x');
});
afterAll(() => rmSync(template, { recursive: true, force: true }));

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'salon-pre-push-'));
  repo = join(base, 'repo');
  cpSync(template, base, { recursive: true });
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

function script(path: string, body: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `#!/bin/sh\n${body}`);
  chmodSync(path, 0o755);
}

/** Without git's variables, nor SALON_BUILD_BOX: these tests may themselves run from a hook. */
function cleanEnv() {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !name.startsWith('GIT_') && name !== 'SALON_BUILD_BOX',
    ),
  );
}

/** Git without any hook, as a person nobody is. */
function git(...args: string[]): string {
  const settings = [
    'user.name=test',
    'user.email=test@example.invalid',
    'core.hooksPath=/dev/null',
  ];
  const run = spawnSync('git', [...settings.flatMap((setting) => ['-c', setting]), ...args], {
    cwd: repo,
    encoding: 'utf8',
    env: cleanEnv(),
  });
  expect(run.status, run.stderr).toBe(0);
  return run.stdout.trim();
}

/** Commits these files (null: deleted) and gives the commit's id. */
function commit(files: Record<string, string | null>, message = 'test'): string {
  for (const [name, text] of Object.entries(files)) {
    if (text === null) rmSync(join(repo, name));
    else writeFileSync(join(repo, name), `${text}\n`);
  }
  git('add', '-A');
  git('commit', '-q', '--no-gpg-sign', '-m', message);
  return git('rev-parse', 'HEAD');
}

/** `free` and `run`: with SALON_BUILD_BOX=1, what the container answers to --free and the command. */
interface World {
  readonly free?: number;
  readonly run?: number;
  readonly fails?: string;
}

function run(command: string, args: string[], world: World, input = '', env = {}) {
  const log = join(base, 'calls');
  rmSync(log, { force: true });
  const result = spawnSync(command, args, {
    cwd: repo,
    input,
    encoding: 'utf8',
    env: {
      ...cleanEnv(),
      ...env,
      ...(world.free === undefined ? {} : { SALON_BUILD_BOX: '1' }),
      STUB_LOG: log,
      STUB_FREE: String(world.free ?? 99),
      STUB_RUN: String(world.run ?? 0),
      STUB_FAILS: world.fails ?? '',
      PATH: `${join(base, 'bin')}${delimiter}${process.env['PATH'] ?? ''}`,
    },
  });
  const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, calls };
}

/** `git push origin <args>` with the hook, or to another name or address of the same remote. */
function push(args: string[], world: World = {}, remote = 'origin') {
  const hooks = `core.hooksPath=${join(base, 'main checkout/tools/git-hooks')}`;
  return run('git', ['-c', hooks, 'push', remote, ...args], world);
}

/** The commit a ref has on the remote, or ''. */
function published(ref: string): string {
  return git('ls-remote', 'origin', ref).split('\t')[0] ?? '';
}

function expectRefused(result: ReturnType<typeof run>, ref: string, finding: string) {
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain(finding);
  expect(result.stderr).not.toContain(PLANTED);
  expect(result.calls).toEqual([PUSHED]);
  expect(published(ref)).toBe('');
}

/** Without SALON_BUILD_BOX, and with a container that is free, busy or not there. */
const EVERY_WAY: [string, World][] = [
  ['no build container asked for', {}],
  ['a free slot', { free: 0 }],
  ['every slot taken', { free: 76 }],
  ['no container', { free: 75 }],
];

describe('tools/git-hooks/pre-push: SEC-08 on what is pushed', () => {
  it.each(EVERY_WAY)(
    'refuses an address in one commit that the next one removes (%s)',
    (_, world) => {
      const id = commit({ 'edited.ts': `peer ${PLANTED}` });
      commit({ 'edited.ts': 'edited again' });
      const result = push(['feat/x'], world);
      expectRefused(result, 'feat/x', `${id.slice(0, 12)}  edited.ts:1:6  private-address`);
    },
  );

  it.each(EVERY_WAY)("refuses a branch that isn't checked out (%s)", (_, world) => {
    const id = commit({ 'new.ts': `peer ${PLANTED}` });
    git('checkout', '-q', 'main');
    const result = push(['feat/x'], world);
    expectRefused(result, 'feat/x', `${id.slice(0, 12)}  new.ts:1:6  private-address`);
  });

  it('refuses all of several refs when one of them holds a finding', () => {
    commit({ 'edited.ts': 'fine' });
    git('checkout', '-q', '-b', 'feat/y', 'main');
    const id = commit({ 'edited.ts': `peer ${PLANTED}` });
    const result = push(['feat/x', 'feat/y']);
    expectRefused(result, 'feat/x', `${id.slice(0, 12)}  edited.ts:1:6  private-address`);
    expect(published('feat/y')).toBe('');
  });

  it('lets a new branch and several refs through, each with its commits', () => {
    const x = commit({ 'edited.ts': 'x' });
    git('checkout', '-q', '-b', 'feat/y', 'main');
    const y = commit({ 'edited.ts': 'y' });
    const { status, calls } = push(['feat/x', 'feat/y']);
    expect(status).toBe(0);
    expect(calls).toEqual([PUSHED, HERE]);
    expect([published('feat/x'), published('feat/y')]).toEqual([x, y]);
  });

  it('reads what a force-push of a branch puts in its place', () => {
    commit({ 'edited.ts': 'x' });
    expect(push(['feat/x']).status).toBe(0);
    const before = published('feat/x');
    git('reset', '-q', '--hard', 'main');
    commit({ 'edited.ts': `peer ${PLANTED}` });
    commit({ 'edited.ts': 'fine' });
    expect(push(['--force', 'feat/x']).stderr).toContain('edited.ts:1:6  private-address');
    expect(published('feat/x')).toBe(before);
    git('reset', '-q', '--hard', 'main');
    const after = commit({ 'edited.ts': 'fine' });
    expect(push(['--force', 'feat/x']).status).toBe(0);
    expect(published('feat/x')).toBe(after);
  });

  it('lets a branch be deleted', () => {
    commit({ 'edited.ts': 'x' });
    expect(push(['feat/x']).status).toBe(0);
    const { status, calls } = push([':feat/x']);
    expect(status).toBe(0);
    expect(calls).toEqual([PUSHED, HERE]);
    expect(published('feat/x')).toBe('');
  });

  it("doesn't read again what the remote has: a merge of main brings nothing new", () => {
    commit({ 'edited.ts': 'x' });
    git('checkout', '-q', 'main');
    commit({ 'kept.ts': `peer ${PLANTED}` });
    git('push', '-q', 'origin', 'main'); // out already, and not this push's doing
    git('checkout', '-q', 'feat/x');
    git('merge', '-q', '--no-edit', 'main');
    expect(push(['feat/x']).status).toBe(0);
  });

  it.each(['with some spaces.ts', 'with a\nnewline.ts'])('reads a file named %j', (name) => {
    commit({ [name]: `peer ${PLANTED}` });
    commit({ [name]: null });
    expectRefused(push(['feat/x']), 'feat/x', `${name.replace('\n', '?')}:1:6  private-address`);
    git('reset', '-q', '--hard', 'main');
    commit({ [name]: 'fine' });
    expect(push(['feat/x']).status).toBe(0);
  });

  it("refuses what a folder's clone calls its origin, once origin is the public remote", () => {
    // The clone's origin/main and origin/feat/x are the folder's own branches, never pushed.
    const id = commit({ 'edited.ts': `peer ${PLANTED}` });
    commit({ 'edited.ts': 'fine' });
    git('clone', '-q', '.', '../clone');
    repo = join(base, 'clone');
    git('remote', 'set-url', 'origin', '../remote.git');
    const result = push(['feat/x']);
    expectRefused(result, 'feat/x', `${id.slice(0, 12)}  edited.ts:1:6  private-address`);
  });

  it.each(['refs/remotes/origin/feat/x', 'refs/remotes/origin/other/main'])(
    'refuses what %s names here and the remote never had',
    (tracking) => {
      const id = commit({ 'edited.ts': `peer ${PLANTED}` });
      git('update-ref', tracking, id);
      const result = push(['feat/x']);
      expectRefused(result, 'feat/x', `${id.slice(0, 12)}  edited.ts:1:6  private-address`);
    },
  );

  it('reads only what is new in a push by address, and without tracking refs', () => {
    git('update-ref', '-d', 'refs/remotes/origin/main');
    git('remote', 'remove', 'origin');
    commit({ 'edited.ts': 'fine' });
    const result = push(['feat/x'], {}, '../remote.git');
    expect(result.status).toBe(0);
    expect(result.stdout + result.stderr).toContain('clean (1 new commits, 1 versions of files)');
  });

  it("lets a push through when the remote's main is newer than here", () => {
    git('clone', '-q', '-b', 'main', '../remote.git', '../other');
    repo = join(base, 'other');
    commit({ 'kept.ts': 'newer' });
    git('push', '-q', 'origin', 'main');
    repo = join(base, 'repo');
    commit({ 'edited.ts': 'fine' });
    const result = push(['feat/x']);
    expect(result.status).toBe(0);
    // Nothing that the remote has is here: the first commit is read again.
    expect(result.stdout + result.stderr).toContain('clean (2 new commits, 4 versions of files)');
  });

  it("refuses the push when the remote doesn't answer", () => {
    commit({ 'edited.ts': 'fine' });
    const { status, stderr, calls } = run(
      'sh',
      [join(base, 'main checkout/tools/git-hooks/pre-push'), 'origin', '../gone.git'],
      {},
      `refs/heads/feat/x ${git('rev-parse', 'HEAD')} refs/heads/feat/x ${'0'.repeat(40)}\n`,
    );
    expect(status).toBe(2);
    expect(stderr).toContain('git ls-remote failed');
    expect(calls).toEqual(['sec08 push ../gone.git']);
  });
});

describe('tools/git-hooks/pre-push', () => {
  it.each([
    ['main', ['main']],
    ['a branch pushed onto main', ['feat/x:main']],
    ['a commit found by its words', ['HEAD^{/some words}:refs/heads/main']],
    ['a deleted main', [':main']],
    ['main among several refs', ['feat/x', 'feat/x:main']],
  ])('refuses %s and runs nothing', (_, args) => {
    commit({ 'edited.ts': 'x' }, 'some words');
    git('branch', '-f', 'main');
    const before = published('main');
    for (const world of [{}, { free: 0 }]) {
      const { status, stderr, calls } = push(args, world);
      expect(status).toBe(1);
      expect(stderr).toContain('refusing to push to main');
      expect(calls).toEqual([]);
    }
    expect(published('main')).toBe(before);
    expect(published('feat/x')).toBe('');
  });

  it.each([
    ['a work branch', 'feat/x'],
    ['a branch whose name contains main', 'feat/x:fix/main-menu'],
    ['a tag', 'v0.1.0'],
  ])('lets %s through after pnpm verify:fast', (_, ref) => {
    commit({ 'edited.ts': 'x' });
    git('tag', 'v0.1.0');
    const { status, calls } = push([ref]);
    expect(status).toBe(0);
    expect(calls).toEqual([PUSHED, HERE]);
  });

  it("clears git's repository variables before anything runs", () => {
    // Git exports these to hooks; a test that runs git in a temporary repository must not inherit them.
    const id = commit({ 'edited.ts': 'x' });
    const zero = '0'.repeat(40);
    const { status, calls } = run(
      'sh',
      [join(base, 'main checkout/tools/git-hooks/pre-push'), 'origin', '../remote.git'],
      {},
      `refs/heads/feat/x ${id} refs/heads/feat/x ${zero}\n`,
      {
        GIT_DIR: '/nonexistent/.git/worktrees/x',
        GIT_WORK_TREE: '/nonexistent',
        GIT_INDEX_FILE: '/nonexistent/index',
        GIT_COMMON_DIR: '/nonexistent/.git',
        GIT_OBJECT_DIRECTORY: '/nonexistent/.git/objects',
      },
    );
    expect(status).toBe(0);
    expect(calls).toEqual([PUSHED, HERE]);
    expect(readFileSync(join(base, 'calls.env'), 'utf8')).toBe('');
  });

  it('fails the push when verify:fast fails', () => {
    commit({ 'edited.ts': 'x' });
    expect(push(['feat/x'], { fails: 'verify:fast' }).status).not.toBe(0);
    expect(published('feat/x')).toBe('');
  });
});

describe('tools/git-hooks/pre-push with SALON_BUILD_BOX=1', () => {
  it('runs all of verify:fast on the container when a slot is free, SEC-08 with it', () => {
    commit({ 'edited.ts': 'x' });
    const { status, calls } = push(['feat/x'], { free: 0 });
    expect(status).toBe(0);
    expect(calls).toEqual([PUSHED, FREE, THERE]);
    const manifest = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    for (const scan of SEC08) expect(manifest.scripts['verify:fast']).toContain(scan);
  });

  it.each<[string, World, string[]]>([
    ['verify:fast fails on the container', { free: 0, run: 1 }, [FREE, THERE]],
    ['the question itself fails', { free: 2 }, [FREE]],
    [
      'SEC-08 finds something in the repository',
      { free: 76, fails: 'sec08:repo' },
      [FREE, ...SEC08.slice(0, 1)],
    ],
    [
      'SEC-08 finds something in the fixtures',
      { free: 76, fails: 'sec08:fixtures' },
      [FREE, ...SEC08],
    ],
    [
      'Prettier does',
      { free: 76, fails: 'prettier' },
      [FREE, ...SEC08, 'prettier|--check|--ignore-unknown|--|edited.ts|'],
    ],
  ])('refuses the push when %s', (_, world, expected) => {
    commit({ 'edited.ts': 'x' });
    const { status, calls } = push(['feat/x'], world);
    expect(status).not.toBe(0);
    expect(calls).toEqual([PUSHED, ...expected]);
    expect(published('feat/x')).toBe('');
  });

  it.each<[string, World, string[]]>([
    ['there is no container', { free: 75 }, [FREE, HERE]],
    ['the container goes away after it said yes', { free: 0, run: 75 }, [FREE, THERE, HERE]],
  ])('runs all of verify:fast here when %s', (_, world, expected) => {
    commit({ 'edited.ts': 'x' });
    const { status, calls } = push(['feat/x'], world);
    expect(status).toBe(0);
    expect(calls).toEqual([PUSHED, ...expected]);
  });

  it('runs SEC-08 and Prettier on the changed files here when every slot is taken', () => {
    commit({ 'edited.ts': 'x', 'new one.ts': 'new', 'deleted.ts': null });
    const { status, stderr, calls } = push(['feat/x'], { free: 76 });
    expect(status).toBe(0);
    expect(calls).toEqual([
      PUSHED,
      FREE,
      ...SEC08,
      'prettier|--check|--ignore-unknown|--|edited.ts|new one.ts|',
    ]);
    const said = stderr.split('\n').filter((line) => line.startsWith('pre-push:'));
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/container is busy.*SEC-08 and Prettier.*CI runs the rest/);
  });

  it("leaves out what origin/main got since the branch left it: that isn't this push's", () => {
    commit({ 'edited.ts': 'x' });
    git('checkout', '-q', 'main');
    commit({ 'kept.ts': 'main' });
    git('push', '-q', 'origin', 'main');
    git('checkout', '-q', 'feat/x');
    expect(push(['feat/x'], { free: 76 }).calls.at(-1)).toBe(
      'prettier|--check|--ignore-unknown|--|edited.ts|',
    );
  });

  it('runs SEC-08 alone when nothing changed against origin/main', () => {
    const { status, calls } = push(['feat/x'], { free: 76 });
    expect(status).toBe(0);
    expect(calls).toEqual([PUSHED, FREE, ...SEC08]);
  });

  it("refuses the push when git can't say what changed", () => {
    git('update-ref', '-d', 'refs/remotes/origin/main');
    const { status, calls } = push(['feat/x'], { free: 76 });
    expect(status).not.toBe(0);
    expect(calls).toEqual([PUSHED, FREE, ...SEC08]);
  });
});
