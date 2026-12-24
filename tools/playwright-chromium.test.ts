// Tests of .github/actions/playwright-chromium/install.sh (CHORE-CI-17): the limit on a try, the
// second try and the start. A stub in front of PATH stands in for pnpm; `timeout` is the real one.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(
  new URL('../.github/actions/playwright-chromium/install.sh', import.meta.url),
);

/** FAKE_TRIES has a word for each download: ok, fail or slow. FAKE_START=1: the browser starts. */
const PNPM = `#!/usr/bin/env bash
case "$2" in
playwright)
	printf '%s\\n' "$*" >>"$STUB_LOG"
	read -ra tries <<<"$FAKE_TRIES"
	case \${tries[$(($(wc -l <"$STUB_LOG") - 1))]} in
	ok) ;;
	fail) exit 1 ;;
	slow) sleep 30 ;;
	esac
	;;
node)
	printf 'start\\n' >>"$STUB_LOG"
	[ "$FAKE_START" = 1 ]
	;;
esac
`;
const DOWNLOAD = 'exec playwright install chromium';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'salon-chromium-'));
  writeFileSync(join(dir, 'pnpm'), PNPM);
  chmodSync(join(dir, 'pnpm'), 0o755);
  writeFileSync(join(dir, 'calls.log'), '');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function run(tries: string, starts = true) {
  const done = spawnSync(SCRIPT, {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}${delimiter}${process.env['PATH'] ?? ''}`,
      STUB_LOG: join(dir, 'calls.log'),
      FAKE_TRIES: tries,
      FAKE_START: starts ? '1' : '0',
      // Long enough for the stub on a loaded machine: only `slow` reaches it.
      CHROMIUM_TRY_SECONDS: '2',
    },
  });
  const calls = readFileSync(join(dir, 'calls.log'), 'utf8').trim().split('\n');
  return { status: done.status, out: done.stdout, calls };
}

describe('install.sh', () => {
  it('downloads the browser once, with no system package, and starts it', () => {
    expect(run('ok')).toEqual({ status: 0, out: '', calls: [DOWNLOAD, 'start'] });
  });

  it.each(['slow ok', 'fail ok'])('tries once more after a first try that is: %s', (tries) => {
    const { status, out, calls } = run(tries);
    expect(status).toBe(0);
    expect(calls).toEqual([DOWNLOAD, DOWNLOAD, 'start']);
    expect(out).toMatch(/^::warning .*cdn\.playwright\.dev/);
  });

  it('gives up after the second try, and names the server', () => {
    const { status, out, calls } = run('slow slow');
    expect(status).toBe(1);
    expect(calls).toEqual([DOWNLOAD, DOWNLOAD]);
    expect(out).toMatch(/^::error .*cdn\.playwright\.dev failed twice/m);
  });

  it('fails here, not in the middle of the tests, when the browser does not start', () => {
    const { status, out, calls } = run('ok', false);
    expect(status).toBe(1);
    expect(calls).toEqual([DOWNLOAD, 'start']);
    expect(out).toMatch(/^::error .*doesn't start/m);
  });
});
