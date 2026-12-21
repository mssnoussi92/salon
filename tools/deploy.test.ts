// Tests of scripts/deploy.sh without a server (INF-2; docs/06 §5.2): the arguments, the dry-run
// plan of each channel and the working-tree rule. The script runs from a copy in a temporary git
// repository, so the tests control whether the tree is clean. ssh, rsync, pnpm and curl are stubs
// that only record a call: a dry run must make none. The live path runs here against stand-ins for
// the server (which part is uploaded, and what the smoke test asks); a real staging deploy proves
// the rest (PR of INF-2).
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
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const FILES = ['scripts/deploy.sh', 'infra/lib/env.sh', 'infra/local.env.example'];
/** CT_IP in infra/local.env.example: it must never appear in the output. */
const EXAMPLE_IP = '192.0.2.11';
const ID = '20261208-1000-abcdef1';

let base: string;
let repo: string;
let calls: string;

/**
 * process.env without git's repository variables. Run from a pre-push hook, the tests inherit
 * GIT_DIR (and more from a linked worktree); git would then act on this repository, not on the
 * temporary one.
 */
function envWithoutGit(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  );
}

function git(...args: string[]): void {
  const run = spawnSync(
    'git',
    ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', ...args],
    { cwd: repo, encoding: 'utf8', env: envWithoutGit() },
  );
  expect(run.status, run.stderr).toBe(0);
}

interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function deploy(args: readonly string[], env: Record<string, string> = {}): Run {
  const result = spawnSync(
    'bash',
    [join(repo, 'scripts/deploy.sh'), '--env', join(repo, 'infra/local.env.example'), ...args],
    {
      encoding: 'utf8',
      env: {
        ...envWithoutGit(),
        PATH: `${join(base, 'bin')}:${process.env['PATH'] ?? ''}`,
        STUB_LOG: calls,
        LC_ALL: 'C',
        ...env,
      },
    },
  );
  expect(`${result.stdout}${result.stderr}`).not.toContain(EXAMPLE_IP);
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function expectRefused(args: readonly string[], message: string, status = 1): void {
  const run = deploy(args);
  expect(run.stderr).toContain(message);
  expect(run.status).toBe(status);
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'salon-deploy-'));
  repo = join(base, 'repo');
  calls = join(base, 'calls.log');
  for (const file of FILES) {
    mkdirSync(dirname(join(repo, file)), { recursive: true });
    copyFileSync(join(REPO, file), join(repo, file));
  }
  writeFileSync(join(repo, '.gitignore'), 'dist/\n');
  for (const tool of ['ssh', 'rsync', 'pnpm', 'curl']) {
    const stub = join(base, 'bin', tool);
    mkdirSync(dirname(stub), { recursive: true });
    writeFileSync(stub, `#!/usr/bin/env bash\nprintf '${tool} %s\\n' "$*" >>"$STUB_LOG"\nexit 1\n`);
    chmodSync(stub, 0o755);
  }
  git('init', '-q');
  git('add', '.');
  git('commit', '-q', '--no-gpg-sign', '-m', 'test');
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

describe('deploy.sh --dry-run', () => {
  it('prints the staging plan and connects to nothing', () => {
    const run = deploy(['--channel', 'staging', '--dry-run']);
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
    expect(run.stdout).toContain(
      'plan for channel staging (dry run: nothing is built, uploaded or switched)',
    );
    for (const line of [
      '1. build      pnpm build (production mode)',
      '2. checks     pnpm build:check; dist/web/version.json has a buildId and mode production',
      '3. preflight  ssh salon: the user is deploy, salon-activate is installed, <buildId> is new',
      '4. upload     rsync dist/web/ -> salon:/srv/salon/.incoming/<buildId>/web/ (without .vite/)',
      '5. companion  if installed on staging: rsync dist/companion/ -> salon:/srv/salon/.incoming/<buildId>/companion/; if not, web only',
      '6. activate   ssh salon salon-activate --channel staging <buildId>',
      '7. smoke      LAN :8080, and tailnet :8080 if the laptop is on the tailnet',
    ]) {
      expect(run.stdout).toContain(line);
    }
    expect(run.stdout).toContain('dry run: done');
    expect(existsSync(calls)).toBe(false);
  });

  it('plans a test-mode build, or deploys dist/ as it is with --no-build', () => {
    const test = deploy(['--channel', 'staging', '--test-build', '--dry-run']);
    expect(test.stdout).toContain('1. build      pnpm build:test (test mode)');
    expect(test.stdout).toContain('production refuses it (ADR-0009 §4)');

    mkdirSync(join(repo, 'dist/web'), { recursive: true });
    writeFileSync(join(repo, 'dist/web/version.json'), JSON.stringify({ buildId: ID }));
    const noBuild = deploy(['--channel', 'staging', '--no-build', '--web-only', '--dry-run']);
    expect(noBuild.stdout).toContain('1. build      skipped (--no-build): dist/ as it is');
    expect(noBuild.stdout).toContain(
      '5. companion  left out (--web-only): staging keeps the companion it runs',
    );
    expect(noBuild.stdout).toContain(
      `6. activate   ssh salon salon-activate --channel staging ${ID}`,
    );
    expect(existsSync(calls)).toBe(false);
  });

  it('plans putting a release that is on the server back on staging', () => {
    const run = deploy(['--channel', 'staging', '--build-id', ID, '--dry-run'], {
      SALON_SSH: 'salon-ts',
    });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain(`1. build      none: ${ID} is already on the server`);
    expect(run.stdout).toContain(
      `3. activate   ssh salon-ts salon-activate --channel staging ${ID}`,
    );
    expect(run.stdout).not.toContain('rsync');
  });

  it('plans a promote: nothing built or uploaded, the production origins checked', () => {
    const run = deploy(['--channel', 'prod', '--build-id', ID, '--dry-run']);
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('1. checks     the working tree is clean (git status)');
    expect(run.stdout).toContain(
      `2. preflight  ssh salon: the user is deploy; salon-activate --list shows ${ID} proven on staging, not a test build`,
    );
    expect(run.stdout).toContain(
      `3. promote    ssh salon salon-activate --channel prod ${ID} (nothing built or uploaded)`,
    );
    expect(run.stdout).toContain('4. smoke      LAN :80, and tailnet :80');
    expect(existsSync(calls)).toBe(false);
  });
});

describe('deploy.sh: the companion part (CMP-01)', () => {
  let server: string;

  /** What the preflight's ssh session finds on "the server", a folder of the test. */
  function stub(name: string, body: string, dir = join(base, 'bin')): void {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), `#!/usr/bin/env bash\n${body}`);
    chmodSync(join(dir, name), 0o755);
  }

  beforeEach(() => {
    server = join(base, 'server');
    mkdirSync(join(repo, 'dist/web'), { recursive: true });
    writeFileSync(
      join(repo, 'dist/web/version.json'),
      JSON.stringify({ buildId: ID, mode: 'production' }),
    );
    // Only for the preflight's own session: the deploy user, and a unit that INF-7 installs.
    stub('id', 'echo deploy\n', join(server, 'bin'));
    stub(
      'systemctl',
      '[ "$*" = "cat salon-companion@staging.service" ] && [ -f "$STUB_SERVER/unit" ]\n',
      join(server, 'bin'),
    );
    stub(
      'salon-activate',
      `[ "$1" = --list ] && echo "${ID}  staging [proven on staging] [+companion]"\n`,
      server,
    );
    stub('pnpm', 'printf "pnpm %s\\n" "$*" >>"$STUB_LOG"\n');
    stub('rsync', 'printf "rsync %s\\n" "${*: -2}" >>"$STUB_LOG"\n');
    stub(
      'ssh',
      `while [ "$1" != salon ]; do shift; done
shift
printf 'ssh %s\\n' "$*" >>"$STUB_LOG"
[ "$1" = bash ] || exit 0
shift
sed "s#/usr/local/bin/salon-activate#$STUB_SERVER/salon-activate#g; s#/srv/salon#$STUB_SERVER#g" |
	PATH="$STUB_SERVER/bin:$PATH" bash "$@"
`,
    );
    stub(
      'curl',
      `url=\${*: -1} headers=/dev/null body=/dev/stdout code=""
printf 'curl %s\\n' "/\${url#http://*/}" >>"$STUB_LOG"
while [ $# -gt 1 ]; do
	case $1 in
	-D) headers=$2 && shift ;;
	-o) body=$2 && shift ;;
	-w) code=200 && shift ;;
	esac
	shift
done
printf "Content-Security-Policy: default-src 'none'; script-src 'self'\\r\\n" >"$headers"
case $url in
*/version.json) echo '{"buildId":"${ID}"}' >"$body" ;;
*/api/v1/health) echo "{\\"buildId\\":\\"$STUB_HEALTH\\"}" >"$body" ;;
*) echo '<script src="/r/${ID}/a.js">' >"$body" ;;
esac
printf '%s' "$code"
`,
    );
    // Off the tailnet, wherever the test runs.
    stub('getent', 'exit 2\n');
  });

  function run(args: readonly string[], health = ID): Run & { readonly calls: string } {
    const result = deploy(['--channel', ...args], { STUB_SERVER: server, STUB_HEALTH: health });
    return { ...result, calls: existsSync(calls) ? readFileSync(calls, 'utf8') : '' };
  }

  const WEB = `rsync REPO/dist/web/ salon:/srv/salon/.incoming/${ID}/web/`;
  const COMPANION = `rsync REPO/dist/companion/ salon:/srv/salon/.incoming/${ID}/companion/`;
  const inRepo = (line: string) => line.replace('REPO', repo);

  it('uploads both parts when staging has the companion, and checks the API', () => {
    mkdirSync(server, { recursive: true });
    writeFileSync(join(server, 'unit'), '');
    const { status, stdout, stderr, calls: made } = run(['staging']);
    expect(stderr).toBe('');
    expect(status).toBe(0);
    expect(made.split('\n').slice(0, 6)).toEqual([
      `pnpm --dir ${repo} build`,
      `pnpm --dir ${repo} build:check`,
      `ssh bash -s -- new ${ID}`,
      inRepo(WEB),
      inRepo(COMPANION),
      `ssh /usr/local/bin/salon-activate --channel staging ${ID}`,
    ]);
    expect(stdout).toContain(`PASS  [LAN :8080] /api/v1/health says ${ID}`);
    expect(stdout).toContain('PASS  [LAN :8080] /api/v1/capabilities answers 200');
  });

  it('deploys web only while staging has no companion, or with --web-only', () => {
    const without = run(['staging']);
    expect(without.stderr).toBe('');
    expect(without.status).toBe(0);
    expect(without.stdout).toContain("web only: the companion isn't installed on staging");

    writeFileSync(join(server, 'unit'), '');
    // An earlier upload that stopped half-way must not go live with this one.
    const stale = join(server, '.incoming', ID, 'companion');
    mkdirSync(stale, { recursive: true });
    const webOnly = run(['staging', '--no-build', '--web-only']);
    expect(webOnly.status).toBe(0);
    expect(webOnly.stdout).toContain('web only (--web-only)');
    expect(existsSync(stale)).toBe(false);

    expect(webOnly.calls).toContain(inRepo(WEB));
    expect(webOnly.calls).not.toContain('dist/companion');
    expect(webOnly.calls).not.toContain('/api/');
  });

  it('checks the API of a release that has a companion part, also on production', () => {
    mkdirSync(join(server, 'web/releases', ID), { recursive: true });
    expect(run(['staging', '--build-id', ID]).calls).not.toContain('/api/');

    mkdirSync(join(server, 'companion/releases', ID), { recursive: true });
    expect(run(['staging', '--build-id', ID]).calls).toContain('curl /api/v1/health');

    const promoted = run(['prod', '--build-id', ID], '20261207-1000-abcdef1');
    expect(promoted.status).toBe(1);
    expect(promoted.stdout).toContain(
      `FAIL  [LAN :80] /api/v1/health says ${ID} (got 20261207-1000-abcdef1)`,
    );
    expect(promoted.stdout).toContain('salon-activate --channel prod --rollback');
  });
});

describe('deploy.sh: the working tree', () => {
  it('refuses a dirty tree for production, even in a dry run', () => {
    writeFileSync(join(repo, 'scripts/notes.txt'), 'uncommitted\n');
    expectRefused(
      ['--channel', 'prod', '--build-id', ID, '--dry-run'],
      'the working tree has uncommitted changes; promote from a clean tree',
    );

    rmSync(join(repo, 'scripts/notes.txt'));
    writeFileSync(join(repo, 'infra/lib/env.sh'), '# changed\n', { flag: 'a' });
    expectRefused(['--channel', 'prod', '--build-id', ID, '--dry-run'], 'uncommitted changes');
  });

  it('only warns for a staging build, and ignores git-ignored files', () => {
    mkdirSync(join(repo, 'dist'), { recursive: true });
    writeFileSync(join(repo, 'dist/ignored.txt'), 'ignored\n');
    expect(deploy(['--channel', 'staging', '--dry-run']).stdout).not.toContain('warning');

    writeFileSync(join(repo, 'scripts/notes.txt'), 'uncommitted\n');
    const run = deploy(['--channel', 'staging', '--dry-run']);
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("warning: uncommitted changes: the buildId's git hash");
  });
});

describe('deploy.sh: arguments', () => {
  it('prints the usage without a channel or with an unknown one', () => {
    for (const args of [[], ['--channel'], ['--channel', 'beta']]) {
      const run = deploy(args);
      expect(run.stdout).toContain('scripts/deploy.sh --channel prod --build-id <id>');
      expect(run.status).toBe(2);
    }
  });

  it.each([
    [['--channel', 'prod', '--dry-run'], '--channel prod needs --build-id'],
    [
      ['--channel', 'prod', '--build-id', 'latest'],
      "a buildId looks like YYYYMMDD-HHMM-<sha> (got 'latest')",
    ],
    [['--channel', 'prod', '--build-id', ID, '--no-build'], '--channel prod builds nothing'],
    [
      ['--channel', 'staging', '--build-id', ID, '--test-build'],
      '--build-id re-activates a release',
    ],
    [['--channel', 'staging', '--build-id', ID, '--web-only'], '--web-only is for an upload'],
    [['--channel', 'staging', '--force'], 'unknown argument --force'],
  ])('refuses %j', (args, message) => {
    expectRefused(args, message);
  });

  it('refuses a user@host instead of the SSH alias', () => {
    const run = deploy(['--channel', 'staging', '--dry-run'], { SALON_SSH: 'root@salon' });
    expect(run.stderr).toContain('SALON_SSH is an alias from ~/.ssh/config (User deploy)');
    expect(run.status).toBe(1);
  });

  it('needs the household values file', () => {
    const run = deploy(['--channel', 'staging', '--dry-run', '--env', join(base, 'missing.env')]);
    expect(run.stderr).toContain('missing.env not found');
    expect(run.status).toBe(2);
    expect(readFileSync(join(repo, 'scripts/deploy.sh'), 'utf8')).not.toContain(EXAMPLE_IP);
  });
});
