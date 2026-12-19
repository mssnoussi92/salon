// Tests of infra/ct/salon/usr/local/bin/salon-activate against a local tree (INF-2; docs/06 §5.2,
// §3.9, §3.3). The script runs as it does on CT 110, rendered with a documentation address, with
// SALON_ROOT pointing at a temporary /srv/salon. Stubs in front of PATH stand in for the server:
//   curl       answers like the Caddy sites: /version.json from web/<link>/, /api/v1/health from the
//              companion link (FAKE_CADDY=down: nothing answers)
//   systemctl  `cat` succeeds only with FAKE_UNIT=1 (the v0.2 companion units); `restart` is logged
//   sudo       runs the command it is given, through PATH
//   sleep      returns at once, so the health waits cost nothing
// Every stub call is appended to calls.log, so a test can check the order and the Host headers.
import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SOURCE = fileURLToPath(
  new URL('../infra/ct/salon/usr/local/bin/salon-activate', import.meta.url),
);
/** A documentation address (RFC 5737), rendered in place of @@CT_IP@@ as render.sh would. */
const LAN = '192.0.2.11';

const STUBS: Record<string, string> = {
  curl: `#!/usr/bin/env bash
printf 'curl %s\\n' "$*" >>"$STUB_LOG"
[ "\${FAKE_CADDY:-up}" = up ] || exit 7
url=\${!#}
rest=\${url#http://127.0.0.1:}
port=\${rest%%/*}
path=/\${rest#*/}
if [ "$port" = 80 ]; then link=current; else link=staging; fi
case $path in
/version.json) exec cat "$SALON_ROOT/web/$link/version.json" ;;
/api/v1/health)
	t=$(readlink "$SALON_ROOT/companion/$link") || exit 22
	[ ! -e "$SALON_ROOT/companion/$link/broken" ] || exit 22
	printf '{"buildId":"%s"}\\n' "\${t#releases/}"
	;;
*) exit 22 ;;
esac
`,
  systemctl: `#!/usr/bin/env bash
printf 'systemctl %s\\n' "$*" >>"$STUB_LOG"
[ "$1" != cat ] || [ "\${FAKE_UNIT:-0}" = 1 ]
`,
  sudo: `#!/usr/bin/env bash
[ "$1" != -n ] || shift
cmd=$(basename "$1")
shift
exec "$cmd" "$@"
`,
  sleep: '#!/usr/bin/env bash\nexit 0\n',
};

let base: string;
let root: string;
let script: string;
let bin: string;
let log: string;

/** A buildId: `20261208-10NN-abcdefN`, sorted by n (n < 10). */
const id = (n: number) => `20261208-10${String(n).padStart(2, '0')}-abcdef${n}`;

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

function versionJson(buildId: string, mode = 'production'): string {
  return `${JSON.stringify({ version: '0.0.0', buildId, builtAt: '2026-12-08T10:00:00.000Z', mode })}\n`;
}

/** A release folder as the build writes it. */
function release(dir: string, buildId: string, mode = 'production'): void {
  write(join(dir, 'index.html'), `<!doctype html><title>${buildId}</title>\n`);
  write(join(dir, 'version.json'), versionJson(buildId, mode));
  write(join(dir, 'assets/app.js'), 'export {};\n');
}

interface Upload {
  readonly mode?: 'production' | 'test';
  readonly companion?: 'ok' | 'broken' | 'no-server';
}

/** What deploy.sh leaves in .incoming/<buildId>/ before it calls salon-activate. */
function upload(buildId: string, options: Upload = {}): void {
  const dir = join(root, '.incoming', buildId);
  release(join(dir, 'web'), buildId, options.mode);
  if (options.companion !== undefined) {
    write(join(dir, 'companion/README'), 'companion part\n');
    if (options.companion !== 'no-server') write(join(dir, 'companion/server.mjs'), '\n');
    if (options.companion === 'broken') write(join(dir, 'companion/broken'), '\n');
  }
}

interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function activate(args: readonly string[], env: Record<string, string> = {}): Run {
  const result = spawnSync('bash', [script, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${bin}:${process.env['PATH'] ?? ''}`,
      SALON_ROOT: root,
      STUB_LOG: log,
      LC_ALL: 'C',
      ...env,
    },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** Runs salon-activate and expects success. */
function ok(...args: string[]): string {
  const run = activate(args);
  expect(run.stderr, run.stderr).toBe('');
  expect(run.status).toBe(0);
  return run.stdout;
}

/** Runs salon-activate and expects it to refuse with exit 1 and this message. */
function expectRefused(
  args: readonly string[],
  message: string,
  env?: Record<string, string>,
): void {
  const run = activate(args, env);
  expect(run.stderr).toContain(message);
  expect(run.status).toBe(1);
}

const link = (tree: 'web' | 'companion', name: 'current' | 'staging') =>
  readlinkSync(join(root, tree, name));
const channels = (file: string) => readFileSync(join(root, '.channels', file), 'utf8');
const releases = () => readdirSync(join(root, 'web/releases')).sort();
const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []);

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'salon-activate-'));
  root = join(base, 'srv/salon');
  bin = join(base, 'bin');
  log = join(base, 'calls.log');
  script = join(base, 'salon-activate');
  writeFileSync(script, readFileSync(SOURCE, 'utf8').replaceAll('@@CT_IP@@', LAN));
  for (const [name, body] of Object.entries(STUBS)) {
    write(join(bin, name), body);
    chmodSync(join(bin, name), 0o755);
  }
  // The tree after runbook steps 5 and 9: both channels on the bootstrap placeholder.
  release(join(root, 'web/releases/bootstrap'), 'bootstrap');
  symlinkSync('releases/bootstrap', join(root, 'web/current'));
  symlinkSync('releases/bootstrap', join(root, 'web/staging'));
  for (const dir of ['companion/releases', '.incoming', '.channels']) {
    mkdirSync(join(root, dir), { recursive: true });
  }
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

describe('salon-activate: deploy to staging', () => {
  it('takes an upload from .incoming/, switches only the staging link and records it', () => {
    upload(id(1));
    const out = ok('--channel', 'staging', id(1));

    expect(out).toContain(`release ${id(1)} taken from .incoming/`);
    expect(out).toContain(`done: staging serves ${id(1)} (previous: bootstrap)`);
    expect(link('web', 'staging')).toBe(`releases/${id(1)}`);
    expect(link('web', 'current')).toBe('releases/bootstrap');
    expect(existsSync(join(root, '.incoming', id(1)))).toBe(false);
    expect(existsSync(join(root, 'web/releases', id(1), 'assets/app.js'))).toBe(true);
    expect(channels('staging.previous')).toBe('bootstrap\n');
    expect(channels('staging.history')).toBe(`${id(1)}\n`);
    expect(channels('staging.log')).toMatch(
      new RegExp(`^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\dZ deploy ${id(1)}\\n$`),
    );
    expect(existsSync(join(root, '.channels/prod.log'))).toBe(false);
    // The check goes through the staging site, with the staging Host, after the switch.
    expect(calls()).toEqual([
      `curl -fsS -m 2 -H Host: ${LAN}:8080 http://127.0.0.1:8080/version.json`,
    ]);
    // No temporary link is left behind.
    expect(readdirSync(join(root, 'web')).sort()).toEqual(['current', 'releases', 'staging']);
  });

  it('switches with one rename: a reader of version.json never finds the link missing', async () => {
    upload(id(1));
    ok('--channel', 'staging', id(1));
    upload(id(2));
    ok('--channel', 'staging', id(2));

    // A bash loop reads the staging version.json through the link as fast as it can, while the
    // channel flips between the two releases. A switch that removes the link and then makes a new
    // one leaves a moment with no link, which this loop catches hundreds of times over 16 flips
    // (checked by hand on the laptop); the rename never does.
    const reader = spawn(
      'bash',
      [
        '-c',
        `n=0; miss=0; : >"$1/started"
while [ ! -e "$1/stop" ]; do
	if IFS= read -r line <"$1/srv/salon/web/staging/version.json"; then n=$((n + 1)); else miss=$((miss + 1)); fi
done 2>/dev/null
echo "$n $miss"`,
        'reader',
        base,
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    );
    let output = '';
    reader.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString();
    });
    const done = new Promise<void>((resolve) => reader.on('close', () => resolve()));
    while (!existsSync(join(base, 'started'))) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    for (let i = 0; i < 16; i++) ok('--channel', 'staging', '--rollback');
    writeFileSync(join(base, 'stop'), '');
    await done;

    const [reads, misses] = output.trim().split(' ').map(Number);
    expect(reads).toBeGreaterThan(0);
    expect(misses).toBe(0);
    expect(link('web', 'staging')).toBe(`releases/${id(2)}`);
  });

  it('refuses a malformed buildId, a reused one and one that is nowhere', () => {
    expectRefused(
      ['--channel', 'staging', 'latest'],
      "a buildId looks like YYYYMMDD-HHMM-<sha> (got 'latest')",
    );
    expectRefused(['--channel', 'staging', '20261208-1000-ABCDEF1'], 'a buildId looks like');
    expectRefused(
      ['--channel', 'staging', id(5)],
      `no release ${id(5)} (upload it to .incoming/${id(5)}/ first)`,
    );

    upload(id(1));
    ok('--channel', 'staging', id(1));
    upload(id(1));
    expectRefused(
      ['--channel', 'staging', id(1)],
      `release ${id(1)} already exists; a buildId is never reused`,
    );
    expect(link('web', 'staging')).toBe(`releases/${id(1)}`);
  });

  it.each([
    ['index.html', 'upload incomplete: .incoming/ID/web/ needs index.html and version.json'],
    ['version.json', 'upload incomplete: .incoming/ID/web/ needs index.html and version.json'],
  ])('refuses an upload without %s and changes nothing', (missing, message) => {
    upload(id(1));
    rmSync(join(root, '.incoming', id(1), 'web', missing));
    expectRefused(['--channel', 'staging', id(1)], message.replace('ID', id(1)));

    expect(link('web', 'staging')).toBe('releases/bootstrap');
    expect(existsSync(join(root, 'web/releases', id(1)))).toBe(false);
    expect(existsSync(join(root, '.incoming', id(1), 'web'))).toBe(true);
    expect(existsSync(join(root, '.channels/staging.history'))).toBe(false);
  });

  it('refuses an upload whose version.json names another build, or a companion without server.mjs', () => {
    upload(id(1));
    writeFileSync(join(root, '.incoming', id(1), 'web/version.json'), versionJson(id(2)));
    expectRefused(
      ['--channel', 'staging', id(1)],
      `version.json in the upload doesn't say buildId ${id(1)}`,
    );

    upload(id(3), { companion: 'no-server' });
    expectRefused(
      ['--channel', 'staging', id(3)],
      'the upload has companion/ but no companion/server.mjs',
    );

    expect(link('web', 'staging')).toBe('releases/bootstrap');
    expect(releases()).toEqual(['bootstrap']);
  });

  it('puts the channel back when the site does not serve the new build', () => {
    upload(id(1));
    ok('--channel', 'staging', id(1));
    upload(id(2));
    expectRefused(
      ['--channel', 'staging', id(2)],
      `staging doesn't serve ${id(2)}: channel put back to ${id(1)}`,
      { FAKE_CADDY: 'down' },
    );

    expect(link('web', 'staging')).toBe(`releases/${id(1)}`);
    expect(channels('staging.previous')).toBe('bootstrap\n');
    expect(channels('staging.history')).toBe(`${id(1)}\n`);
    // WEB_WAIT: five tries, one a second.
    expect(calls().filter((c) => c.endsWith(':8080/version.json'))).toHaveLength(1 + 5);
  });
});

describe('salon-activate: rollback', () => {
  it('keeps the previous release and goes back to it; the first rollback finds bootstrap', () => {
    upload(id(1));
    ok('--channel', 'staging', id(1));
    expect(ok('--channel', 'staging', '--rollback')).toContain(
      `done: staging serves bootstrap (previous: ${id(1)})`,
    );
    expect(link('web', 'staging')).toBe('releases/bootstrap');

    ok('--channel', 'staging', id(1));
    upload(id(2));
    ok('--channel', 'staging', id(2));
    expect(channels('staging.previous')).toBe(`${id(1)}\n`);

    ok('--channel', 'staging', '--rollback');
    expect(link('web', 'staging')).toBe(`releases/${id(1)}`);
    expect(channels('staging.previous')).toBe(`${id(2)}\n`);
    expect(channels('staging.log').trim().split('\n').at(-1)).toMatch(
      new RegExp(` rollback ${id(1)}$`),
    );
    expect(link('web', 'current')).toBe('releases/bootstrap');

    // A second rollback goes forward again: previous is whatever the channel served before.
    ok('--channel', 'staging', '--rollback');
    expect(link('web', 'staging')).toBe(`releases/${id(2)}`);
  });

  it('rolls production back without touching staging', () => {
    for (const n of [1, 2]) {
      upload(id(n));
      ok('--channel', 'staging', id(n));
      ok('--channel', 'prod', id(n));
    }
    expect(link('web', 'current')).toBe(`releases/${id(2)}`);

    ok('--channel', 'prod', '--rollback');
    expect(link('web', 'current')).toBe(`releases/${id(1)}`);
    expect(link('web', 'staging')).toBe(`releases/${id(2)}`);
    expect(channels('prod.previous')).toBe(`${id(2)}\n`);
  });

  it('refuses a rollback with nowhere to go, or with a buildId', () => {
    expectRefused(['--channel', 'prod', '--rollback'], 'prod has no previous release');
    expectRefused(['--channel', 'staging', '--rollback', id(1)], '--rollback takes no buildId');

    writeFileSync(join(root, '.channels/staging.previous'), `${id(9)}\n`);
    expectRefused(
      ['--channel', 'staging', '--rollback'],
      `the previous release ${id(9)} is no longer on disk`,
    );
  });
});

describe('salon-activate: promote to production', () => {
  it('takes only a buildId staging has shown, switches only the production link', () => {
    upload(id(1));
    expectRefused(
      ['--channel', 'prod', id(1)],
      'uploads go to staging first; promote to prod after testing',
    );
    expect(existsSync(join(root, '.incoming', id(1), 'web/index.html'))).toBe(true);

    ok('--channel', 'staging', id(1));
    upload(id(2));
    ok('--channel', 'staging', id(2));
    const out = ok('--channel', 'prod', id(1));

    expect(out).toContain(`done: prod serves ${id(1)} (previous: bootstrap)`);
    expect(link('web', 'current')).toBe(`releases/${id(1)}`);
    expect(link('web', 'staging')).toBe(`releases/${id(2)}`);
    expect(channels('prod.previous')).toBe('bootstrap\n');
    expect(channels('prod.log')).toMatch(new RegExp(` promote ${id(1)}\\n$`));
    expect(calls().at(-1)).toBe(`curl -fsS -m 2 -H Host: ${LAN} http://127.0.0.1:80/version.json`);
    expect(ok('--channel', 'prod', id(1))).toContain(`prod already serves ${id(1)}`);
  });

  it('refuses a release that was never live on staging', () => {
    release(join(root, 'web/releases', id(3)), id(3));
    expectRefused(['--channel', 'prod', id(3)], `${id(3)} has never been live on staging`);
    expect(link('web', 'current')).toBe('releases/bootstrap');
  });

  it('refuses a test-mode build, which runs on staging only', () => {
    upload(id(4), { mode: 'test' });
    ok('--channel', 'staging', id(4));
    expectRefused(
      ['--channel', 'prod', id(4)],
      `${id(4)} is not a production-mode build (version.json mode)`,
    );
    expect(link('web', 'current')).toBe('releases/bootstrap');
  });
});

describe('salon-activate: pruning, the lock, the list', () => {
  it('keeps the 5 newest releases plus anything a channel or a .previous points at', () => {
    upload(id(1));
    ok('--channel', 'staging', id(1));
    ok('--channel', 'prod', id(1));
    let out = '';
    for (let n = 2; n <= 7; n++) {
      upload(id(n));
      out += ok('--channel', 'staging', id(n));
    }

    // 7 down to 3 are the newest five; 1 is production's; 2 goes; bootstrap is no buildId.
    expect(releases()).toEqual([id(1), id(3), id(4), id(5), id(6), id(7), 'bootstrap']);
    expect(out).toContain(`pruned web/releases/${id(2)}`);
    expect(channels('staging.previous')).toBe(`${id(6)}\n`);
  });

  it('runs one at a time', async () => {
    const lock = join(root, '.channels/activate.lock');
    // bash takes the lock, then becomes `sleep`, so killing it releases the lock.
    const holder = spawn('bash', ['-c', 'exec 9>"$1"; flock 9; exec sleep 30', 'holder', lock], {
      stdio: 'ignore',
    });
    try {
      while (spawnSync('flock', ['-n', lock, 'true']).status === 0) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      upload(id(1));
      expectRefused(['--channel', 'staging', id(1)], 'another salon-activate is running');
      expect(link('web', 'staging')).toBe('releases/bootstrap');
    } finally {
      holder.kill();
    }
  });

  it('lists every release and what each channel serves', () => {
    upload(id(1));
    ok('--channel', 'staging', id(1));
    ok('--channel', 'prod', id(1));
    upload(id(2), { mode: 'test' });
    ok('--channel', 'staging', id(2));

    const lines = ok('--list').trim().split('\n');
    expect(lines[0]).toMatch(/^BUILD +SERVED$/);
    expect(lines.slice(1).map((line) => line.replace(/ +/, ' | '))).toEqual([
      `${id(1)} | prod staging-previous [proven on staging]`,
      `${id(2)} | staging [proven on staging] [test build]`,
      'bootstrap | prod-previous',
    ]);
  });
});

describe('salon-activate: arguments and the user', () => {
  it('prints the usage for a missing or unknown channel', () => {
    for (const args of [[], ['--channel'], ['--channel', 'beta', id(1)]]) {
      const run = activate(args);
      expect(run.stdout).toContain('salon-activate --channel staging <buildId>');
      expect(run.status).toBe(2);
    }
    expectRefused(['--channel', 'staging', '--force'], 'unknown option --force');
    expectRefused(['--channel', 'staging', id(1), id(2)], 'one buildId at a time');
  });

  it('refuses a tree without .channels/ (runbook step 5 not run)', () => {
    rmSync(join(root, '.channels'), { recursive: true });
    expectRefused(['--list'], '.channels is missing (runbook step 5)');
  });

  it.skipIf(userInfo().username === 'deploy')('runs only as the deploy user on the server', () => {
    // Without SALON_ROOT the script is in production mode: it stops before touching /srv/salon.
    expectRefused(['--list'], 'run as the deploy user', { SALON_ROOT: '' });
  });
});

describe('salon-activate: the companion part (v0.2)', () => {
  it('switches the companion first and checks its health before the web app', () => {
    upload(id(1), { companion: 'ok' });
    const run = activate(['--channel', 'staging', id(1)], { FAKE_UNIT: '1' });
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);

    expect(link('companion', 'staging')).toBe(`releases/${id(1)}`);
    expect(link('web', 'staging')).toBe(`releases/${id(1)}`);
    expect(calls()).toEqual([
      'systemctl cat salon-companion@staging.service',
      'systemctl restart salon-companion@staging.service',
      `curl -fsS -m 2 -H Host: ${LAN}:8080 http://127.0.0.1:8080/api/v1/health`,
      `curl -fsS -m 2 -H Host: ${LAN}:8080 http://127.0.0.1:8080/version.json`,
    ]);
  });

  it('puts a broken companion back and leaves the web app untouched', () => {
    upload(id(1), { companion: 'ok' });
    activate(['--channel', 'staging', id(1)], { FAKE_UNIT: '1' });
    upload(id(2), { companion: 'broken' });
    expectRefused(
      ['--channel', 'staging', id(2)],
      `companion ${id(2)} isn't healthy on staging after 20s: companion put back to ${id(1)}, web untouched`,
      { FAKE_UNIT: '1' },
    );
    expect(link('companion', 'staging')).toBe(`releases/${id(1)}`);
    expect(link('web', 'staging')).toBe(`releases/${id(1)}`);
    expect(calls().at(-1)).toBe('systemctl restart salon-companion@staging.service');
  });

  it('refuses a companion part when the unit is not installed (v0.1)', () => {
    upload(id(1), { companion: 'ok' });
    expectRefused(
      ['--channel', 'staging', id(1)],
      `${id(1)} has a companion part but salon-companion@staging.service isn't installed`,
    );
    expect(link('web', 'staging')).toBe('releases/bootstrap');
  });
});
