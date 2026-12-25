// infra/bin/build-box.sh --free without a container (CHORE-PUSH-21; docs/06 §1.8): a stand-in for ssh
// runs the container's side here, in a temporary home folder, with real locks.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const REPO = fileURLToPath(new URL('..', import.meta.url));
/** An address of the example's network (RFC 5737): it must never appear in the output. */
const BUILD_IP = '192.0.2.12';

let base: string;
let home: string;
let holders: ChildProcess[];

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'salon-build-box-'));
  home = join(base, 'home');
  holders = [];
  mkdirSync(home);
  mkdirSync(join(base, 'bin'));
  writeFileSync(join(base, 'slots'), '2\n');
  writeEnv(BUILD_IP);
  // The command is the last argument. STUB_SSH: "down" never answers, "stuck" never ends.
  writeFileSync(
    join(base, 'bin/ssh'),
    `#!/usr/bin/env bash
cmd="\${!#}"
[ "$STUB_SSH" != down ] || exit 255
[ "$STUB_SSH" != stuck ] || exec sleep 60
cd "$STUB_HOME" && exec sh -c "\${cmd//\\/etc\\/salon-build-slots/$STUB_SLOTS}"
`,
  );
  chmodSync(join(base, 'bin/ssh'), 0o755);
  // The script's 20 s, in 1 s.
  const timeout = spawnSync('sh', ['-c', 'command -v timeout'], { encoding: 'utf8' }).stdout.trim();
  writeFileSync(
    join(base, 'bin/timeout'),
    `#!/bin/sh\n[ "$1" = 20 ] || exit 99\nshift\nexec "${timeout}" 1 "$@"\n`,
  );
  chmodSync(join(base, 'bin/timeout'), 0o755);
});

afterEach(() => {
  for (const holder of holders) holder.stdin?.end();
  rmSync(base, { recursive: true, force: true });
});

function writeEnv(buildIp: string) {
  const example = readFileSync(join(REPO, 'infra/local.env.example'), 'utf8');
  writeFileSync(join(base, 'local.env'), example.replace(/^BUILD_IP=.*$/m, `BUILD_IP=${buildIp}`));
}

/** Takes a slot as salon-build-run does, until the test ends. */
async function take(slot: number) {
  mkdirSync(join(home, '.salon-build'), { recursive: true });
  const lock = join(home, '.salon-build', `slot.${String(slot)}`);
  const holder = spawn('flock', ['-n', lock, 'sh', '-c', 'echo held; cat'], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  holders.push(holder);
  await new Promise<void>((resolve, reject) => {
    holder.stdout.once('data', () => resolve());
    holder.once('error', reject);
    holder.once('exit', () => reject(new Error('the lock was not taken')));
  });
}

function free(ssh = 'up') {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  );
  const run = spawnSync('bash', [join(REPO, 'infra/bin/build-box.sh'), '--free'], {
    cwd: REPO,
    encoding: 'utf8',
    env: {
      ...env,
      PATH: `${join(base, 'bin')}${delimiter}${process.env['PATH'] ?? ''}`,
      SALON_ENV_FILE: join(base, 'local.env'),
      STUB_SSH: ssh,
      STUB_HOME: home,
      STUB_SLOTS: join(base, 'slots'),
    },
  });
  expect(`${run.stdout}${run.stderr}`).not.toContain(BUILD_IP);
  return run.status;
}

describe('build-box.sh --free', () => {
  it('says yes on a container that never ran a command, and leaves nothing there', () => {
    expect(free()).toBe(0);
    expect(existsSync(join(home, '.salon-build'))).toBe(false);
  });

  it('says yes while one slot is left, its lock made or not', async () => {
    await take(1);
    expect(free()).toBe(0);
    writeFileSync(join(home, '.salon-build/slot.2'), '');
    expect(free()).toBe(0);
  });

  it('answers 76 when every slot is taken', async () => {
    await take(1);
    await take(2);
    expect(free()).toBe(76);
  });

  it("counts the container's slots, not two", async () => {
    await take(1);
    await take(2);
    writeFileSync(join(base, 'slots'), '3\n');
    expect(free()).toBe(0);
  });

  it.each(['down', 'stuck'])('answers 75 when the container is %s', (ssh) => {
    expect(free(ssh)).toBe(75);
  });

  it('answers 75 when no container is set up', () => {
    writeEnv('');
    expect(free()).toBe(75);
  });
});
