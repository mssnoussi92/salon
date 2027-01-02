// scripts/android-app.sh with stand-ins for the Android and Java tools, adb and gh (INF-4a; docs/06
// §5.3): no key is real, no device is there. The stand-ins read an "app" as a text file:
// its first line is the package, its second the certificate that signed it.
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('../scripts/android-app.sh', import.meta.url));
const SERIAL = 'SERIAL-0001';
const ORIGIN = 'https://github.example/salon.git';
const PRINT = createHash('sha256').update('certificate').digest('hex');

let base: string;
let devices: string;
let log: string;

function tool(path: string, body: string) {
  writeFileSync(join(base, path), `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(join(base, path), 0o755);
}

function app(name: string, id = 'household.salon.app.staging', print = '', debug = false) {
  const path = join(base, name);
  writeFileSync(path, `${id}\n${print}\n${debug ? 'application-debuggable' : ''}\n`);
  return path;
}

function run(...args: string[]) {
  const result = spawnSync('bash', [join(base, 'repo/scripts/android-app.sh'), ...args], {
    encoding: 'utf8',
    env: {
      HOME: base,
      PATH: `${join(base, 'bin')}${delimiter}${process.env['PATH'] ?? ''}`,
      JAVA_HOME: join(base, 'jdk'),
      ANDROID_HOME: join(base, 'sdk'),
    },
  });
  const said = `${result.stdout}${result.stderr}`;
  expect(said).not.toContain(SERIAL);
  expect(said).not.toContain(base);
  return { code: result.status, said };
}

const key = () => join(base, '.local/share/salon-signing');
const calls = () => (existsSync(log) ? readFileSync(log, 'utf8') : '');

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'salon-android-app-'));
  log = join(base, 'calls');
  devices = join(base, 'devices');
  writeFileSync(devices, `${SERIAL}\tdevice\n`);
  for (const folder of ['repo/scripts', 'bin', 'jdk/bin', 'sdk/build-tools/36.0.0']) {
    mkdirSync(join(base, folder), { recursive: true });
  }
  writeFileSync(join(base, 'repo/scripts/android-app.sh'), readFileSync(SCRIPT));
  tool(
    'jdk/bin/keytool',
    `[ "$1" != "$(cat "${base}/broken" 2> /dev/null)" ] || exit 1
if [ "$1" = -exportcert ]; then printf certificate; exit; fi
while [ $# -gt 0 ]; do [ "$1" = -keystore ] && echo key > "$2"; shift; done`,
  );
  tool('sdk/build-tools/36.0.0/zipalign', `cp "\${@: -2:1}" "\${@: -1}"`);
  tool(
    'sdk/build-tools/36.0.0/aapt2',
    `[ -s "$3" ] || exit 1
echo "package: name='$(sed -n 1p "$3")' versionCode='7' versionName='20270101-2000-abcdef1'"
sed -n 3p "$3"`,
  );
  tool(
    'sdk/build-tools/36.0.0/apksigner',
    `if [ "$1" = verify ]; then
  print=$(sed -n 2p "$3"); [ -n "$print" ] || exit 1
  echo "Signer #1 certificate SHA-256 digest: $print"; exit
fi
while [ "$1" != --out ]; do shift; done
{ sed -n 1p "$3"; echo ${PRINT}; } > "$2"`,
  );
  tool(
    'bin/adb',
    `echo "adb $*" >> "${log}"
case "$*" in
devices) [ ! -e "${base}/mute" ] || { echo "cannot connect to daemon" >&2; exit 1; }
  echo "List of devices attached"; cat "${devices}" ;;
*getprop*) [ ! -e "${base}/gone" ] || { echo "error: device '${SERIAL}' not found" >&2; exit 1; }; echo "Some phone" ;;
*install*) cat "${base}/answer" 2> /dev/null || echo Success ;;
esac`,
  );
  tool('bin/git', `[ "$*" = "-C ${join(base, 'repo')} remote get-url origin" ] && echo ${ORIGIN}`);
  tool(
    'bin/gh',
    `[[ "$*" == *"--repo ${ORIGIN} "* ]] || exit 1
if [ "$2" = view ]; then cat "${base}/run"; exit; fi
echo "gh $*" >> "${log}"`,
  );
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

describe('android-app.sh', () => {
  it('makes the key once, for its owner only, and never over an existing one', () => {
    expect(run('key')).toMatchObject({ code: 0, said: expect.stringContaining(PRINT) as string });
    expect(statSync(key()).mode & 0o777).toBe(0o700);
    expect(statSync(join(key(), 'salon-staging.pass')).mode & 0o777).toBe(0o600);
    const before = readFileSync(join(key(), 'salon-staging.pass'), 'utf8');
    expect(run('key').code).toBe(1);
    expect(readFileSync(join(key(), 'salon-staging.pass'), 'utf8')).toBe(before);
  });

  it('never prints the password', () => {
    const { said } = run('key');
    expect(said).not.toContain(readFileSync(join(key(), 'salon-staging.pass'), 'utf8').trim());
  });

  it('signs "Salon staging" and leaves nothing else behind', () => {
    run('key');
    expect(run('sign', app('app.apk')).code).toBe(0);
    expect(readdirSync(join(base, 'repo/out/apk'))).toEqual(['salon-staging.apk']);
  });

  it.each([
    ['the real "Salon"', () => app('app.apk', 'household.salon.app')],
    ['a debuggable build', () => app('app.apk', undefined, '', true)],
    ['a file that is no app', () => (writeFileSync(join(base, 'x.apk'), ''), join(base, 'x.apk'))],
  ])('refuses to sign %s', (_, make) => {
    run('key');
    expect(run('sign', make()).code).toBe(1);
    expect(existsSync(join(base, 'repo/out/apk/salon-staging.apk'))).toBe(false);
  });

  it('signs nothing without the key', () => {
    expect(run('sign', app('app.apk')).said).toContain('has no key yet');
  });

  it('installs over the one before, on the only device', () => {
    run('key');
    run('sign', app('app.apk'));
    expect(run('install').code).toBe(0);
    expect(calls()).toContain(`adb -s ${SERIAL} install -r `);
  });

  it.each([
    ['an app that another key signed', 'f'.repeat(64), `${SERIAL}\tdevice\n`],
    ['an app without a signature', '', `${SERIAL}\tdevice\n`],
    ['when no device is there', PRINT, ''],
    ['on a device that has not agreed', PRINT, `${SERIAL}\tunauthorized\n`],
    ['when two devices are there', PRINT, `${SERIAL}\tdevice\nSERIAL-0002\tdevice\n`],
    ['beside one that has not agreed', PRINT, `${SERIAL}\tdevice\nSERIAL-0002\tunauthorized\n`],
  ])('does not install %s', (_, print, seen) => {
    run('key');
    writeFileSync(devices, seen);
    expect(run('install', app('app.apk', undefined, print)).code).toBe(1);
    expect(calls()).not.toContain('install');
  });

  it("says a refusal by its name, without the device's own words", () => {
    run('key');
    writeFileSync(
      join(base, 'answer'),
      `${SERIAL}: Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: x]`,
    );
    const { code, said } = run('install', app('app.apk', undefined, PRINT));
    expect(code).toBe(1);
    expect(said).toContain('not installed: INSTALL_FAILED_UPDATE_INCOMPATIBLE');
  });

  it("says nothing of adb's own error when the device is gone", () => {
    run('key');
    writeFileSync(join(base, 'gone'), '');
    expect(run('install', app('app.apk', undefined, PRINT))).toMatchObject({
      code: 1,
      said: expect.stringContaining("doesn't answer") as string,
    });
    expect(calls()).not.toContain('install');
  });

  it("says that adb doesn't answer, when it doesn't", () => {
    run('key');
    writeFileSync(join(base, 'mute'), '');
    expect(run('install', app('app.apk', undefined, PRINT))).toMatchObject({
      code: 1,
      said: "android-app.sh: adb doesn't answer\n",
    });
    expect(calls()).not.toContain('install');
  });

  it.each(['-genkeypair', '-exportcert'])('leaves nothing when keytool fails at %s', (step) => {
    writeFileSync(join(base, 'broken'), step);
    const { code, said } = run('key');
    expect(code).toBe(1);
    expect(said).not.toContain('is made');
    expect(readdirSync(key())).toEqual([]);
    rmSync(join(base, 'broken'));
    expect(run('key').code).toBe(0);
  });

  it('leaves no older app to install when it refuses a new one', () => {
    run('key');
    run('sign', app('app.apk'));
    expect(run('sign', app('other.apk', 'household.salon.app')).code).toBe(1);
    expect(run('install').said).toContain('no such file');
  });

  it('leaves no older app to install when the new one is not there', () => {
    run('key');
    run('sign', app('app.apk'));
    const unsigned = app('repo/out/apk/salon-staging-unsigned.apk');
    expect(run('sign', join(base, 'missing.apk')).said).toContain('no such file');
    // Its own output, and nothing beside it.
    expect(readdirSync(join(base, 'repo/out/apk'))).toEqual(['salon-staging-unsigned.apk']);
    expect(run('sign', unsigned).code).toBe(0);
  });

  it('refuses its own output as what to sign, and keeps it', () => {
    run('key');
    run('sign', app('app.apk'));
    const signed = join(base, 'repo/out/apk/salon-staging.apk');
    const before = readFileSync(signed, 'utf8');
    symlinkSync(signed, join(base, 'link.apk'));
    for (const same of [
      signed,
      join(base, 'repo/out/../out/apk/salon-staging.apk'),
      join(base, 'link.apk'),
    ]) {
      expect(run('sign', same)).toMatchObject({
        code: 1,
        said: expect.stringContaining('the signed app itself') as string,
      });
    }
    expect(readFileSync(signed, 'utf8')).toBe(before);
  });

  it.each([
    ['a red run', 'Android failure main push abc'],
    ['another workflow', 'CI success main push abc'],
    ['another branch', 'Android success feat/x workflow_dispatch abc'],
    [
      "a pull request's run, whatever its branch is called",
      'Android success main pull_request abc',
    ],
  ])('fetches nothing from %s', (_, facts) => {
    writeFileSync(join(base, 'run'), `${facts}\n`);
    expect(run('fetch', '12').code).toBe(1);
    expect(calls()).toBe('');
  });

  it("fetches from this repository's main, wherever it is called from", () => {
    writeFileSync(join(base, 'run'), 'Android success main push abc\n');
    expect(run('fetch', '12').code).toBe(0);
    expect(calls()).toContain(`gh run download 12 --repo ${ORIGIN} -n salon-staging-unsigned`);
    expect(run('fetch', '../x').code).toBe(2);
  });
});
