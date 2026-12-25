// Tests of infra/ct/salon/usr/local/sbin/salon-tmdb-key (CMP-06 PR 3; docs/06 §3.8, §8.5), the
// command with which the owner types the film database's key. It runs in a real terminal (`script`
// of util-linux makes one), with SALON_TMDB_KEY_ROOT pointing at a temporary folder. No key here is
// real, and nothing leaves the machine: stand-ins in front of PATH answer for the server.
//   curl       reads the header from its standard input as the real one does, says 200 to the good
//              key, 401 to another, nothing with FAKE_TMDB=down; and looks for the key in what `ps`
//              could show at that moment: every argument and every environment on the machine
//   systemctl  is-active answers from FAKE_ACTIVE; the rest is written down, and fails if FAKE_FAILS
//              names it
//   chown      is written down: the test isn't root
// Every call goes to calls.log, which must never hold the key.
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const COMMAND = fileURLToPath(
  new URL('../infra/ct/salon/usr/local/sbin/salon-tmdb-key', import.meta.url),
);
const PROMPT = 'Nothing shows while you paste: ';

const STUBS: Readonly<Record<string, string>> = {
  curl: `#!/usr/bin/env bash
set +eo pipefail # a test hands SHELLOPTS down, and not every /proc file can be read
printf 'curl %s\\n' "$*" >>"$STUB_LOG"
header=$(cat)
key=\${header#Authorization: Bearer }
if cat /proc/[0-9]*/cmdline /proc/[0-9]*/environ 2>/dev/null | grep -aqF -f <(printf '%s' "$key"); then
	echo 'ps shows the key' >>"$STUB_LOG"
fi
[ "\${FAKE_TMDB:-up}" = up ] || exit 7
if [ "$(printf '%s' "$key" | sha256sum | cut -d' ' -f1)" = "$GOOD_SHA" ]; then printf 200; else printf 401; fi
`,
  systemctl: `#!/usr/bin/env bash
if [ "$1" = is-active ]; then
	case " $FAKE_ACTIVE " in *" \${!#} "*) exit 0 ;; *) exit 3 ;; esac
fi
printf 'systemctl %s\\n' "$*" >>"$STUB_LOG"
[[ " \${FAKE_FAILS:-} " != *" $1 "* ]]
`,
  chown: `#!/usr/bin/env bash
printf 'chown %s\\n' "$*" >>"$STUB_LOG"
`,
};

const PROD = 'salon-companion@prod.service';
const STAGING = 'salon-companion@staging.service';

let base: string;
let root: string;
let log: string;
let good: string;
let env: Record<string, string>;

/** Three parts with a dot between them, as TMDB's, and another one each time. */
const standIn = (): string =>
  ['stand-in', randomBytes(24).toString('hex'), randomBytes(8).toString('hex')].join('.');

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

const keyFile = (instance: string) => join(root, 'etc/salon/secrets', instance, 'tmdb.token');
const envFile = (instance: string) => join(root, 'etc/salon', `${instance}.env`);
const switchOf = (instance: string) =>
  /^SALON_TMDB=(.*)$/m.exec(readFileSync(envFile(instance), 'utf8'))?.[1];
const calls = () => (existsSync(log) ? readFileSync(log, 'utf8') : '');
const place = (key: string, ...instances: string[]) => {
  for (const instance of instances) write(keyFile(instance), `${key}\n`);
};

/** The files that hold `text`, anywhere in the test's folder. */
function filesWith(text: string): string[] {
  return readdirSync(base, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => readFileSync(path, 'utf8').includes(text))
    .map((path) => relative(root, path))
    .sort();
}

interface Run {
  readonly status: number | null;
  /** All that the terminal shows, or both outputs without one. */
  readonly shown: string;
}

/** The owner's terminal: `typed` is pasted as soon as the question shows. */
async function inTerminal(typed: string, command = `bash ${COMMAND}`): Promise<Run> {
  const child = spawn('script', ['-qec', command, '/dev/null'], { env });
  let shown = '';
  let sent = false;
  child.stderr.on('data', (chunk: Buffer) => (shown += chunk.toString()));
  child.stdout.on('data', (chunk: Buffer) => {
    shown += chunk.toString();
    if (sent || !shown.includes(PROMPT)) return;
    sent = true;
    child.stdin.write(`${typed}\n`);
  });
  const status = await new Promise<number | null>((done) => child.on('close', done));
  return { status, shown };
}

/** Without a terminal, as a step of the runbook or a pipe runs it. */
function withoutTerminal(args: readonly string[], input = ''): Run {
  const { status, stdout, stderr } = spawnSync('bash', [COMMAND, ...args], {
    encoding: 'utf8',
    env,
    input,
  });
  return { status, shown: stdout + stderr };
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'salon-tmdb-key-'));
  root = join(base, 'root');
  log = join(base, 'calls.log');
  const bin = join(base, 'bin');
  for (const [name, body] of Object.entries(STUBS)) {
    write(join(bin, name), body);
    chmodSync(join(bin, name), 0o755);
  }
  for (const instance of ['prod', 'staging']) {
    write(envFile(instance), `NODE_ENV=production\nSALON_TMDB=0\nSALON_TMDB_TOKEN_FILE=/x\n`);
    chmodSync(envFile(instance), 0o640);
    mkdirSync(join(root, 'etc/salon/secrets', instance), { recursive: true });
    write(join(root, 'var/lib/salon', instance, 'index/a.rows'), 'rows');
    write(join(root, 'var/lib/salon', instance, 'tmdb/facts'), 'numbers');
    write(join(root, 'var/lib/salon', instance, 'later'), 'something else');
  }
  write(join(root, 'var/lib/salon/backup-check/tmdb/passed'), 'an archive\n');
  good = standIn();
  env = {
    PATH: `${bin}:${process.env['PATH'] ?? ''}`,
    SALON_TMDB_KEY_ROOT: root,
    STUB_LOG: log,
    GOOD_SHA: createHash('sha256').update(good).digest('hex'),
    FAKE_ACTIVE: STAGING,
    LC_ALL: 'C',
  };
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

describe('the owner types the key', () => {
  it('asks TMDB, puts it in the two files, turns the switch on and restarts', async () => {
    const { status, shown } = await inTerminal(good);
    expect(shown).toContain('accepted: the key is in place');
    expect(status).toBe(0);
    for (const instance of ['prod', 'staging']) {
      expect(readFileSync(keyFile(instance), 'utf8')).toBe(`${good}\n`);
      expect(statSync(keyFile(instance)).mode & 0o777).toBe(0o640);
      expect(calls()).toContain(`chown root:salon-${instance} ${keyFile(instance)}.new\n`);
      expect(calls()).toContain(`systemctl try-restart salon-companion@${instance}.service\n`);
      expect(switchOf(instance)).toBe('1');
      expect(statSync(envFile(instance)).mode & 0o777).toBe(0o640);
    }
  });

  it('shows it nowhere: the screen, an argument, ps, a log, a file but the two', async () => {
    const { shown } = await inTerminal(`  ${good} `);
    expect(shown).not.toContain(good.slice(9, 40));
    expect(calls()).toContain('curl -q -s -o /dev/null');
    expect(calls()).toContain('-H @- https://api.themoviedb.org/3/authentication\n');
    expect(calls()).not.toContain('ps shows the key');
    expect(filesWith(good.slice(9, 40))).toEqual([
      'etc/salon/secrets/prod/tmdb.token',
      'etc/salon/secrets/staging/tmdb.token',
    ]);
  });

  it('would be caught by these tests: a terminal shows what is typed, and ps an argument', async () => {
    const echoed = await inTerminal(good, `printf '${PROMPT}'; read -r line`);
    expect(echoed.shown).toContain(good);
    spawnSync('bash', ['-c', `printf 'Authorization: Bearer %s' '${good}' | curl; true`], { env });
    expect(calls()).toContain('ps shows the key');
  });

  it('stays hidden from `bash -x`', async () => {
    const { status, shown } = await inTerminal(good, `bash -x ${COMMAND}`);
    expect(status).toBe(0);
    expect(shown).not.toContain(good);
  });

  it.each([
    ['exported a `token`', { token: 'of the caller' }],
    ['exports everything', { SHELLOPTS: 'allexport' }],
  ])('stays out of what it runs when the caller %s', async (_name, more) => {
    env = { ...env, ...more };
    const { status } = await inTerminal(good);
    expect(status).toBe(0);
    expect(calls()).not.toContain('ps shows the key');
  });

  it('takes the place of an older one, a second time too', async () => {
    place(standIn(), 'prod', 'staging');
    expect((await inTerminal(good)).status).toBe(0);
    expect((await inTerminal(good)).status).toBe(0);
    expect(filesWith(good)).toHaveLength(2);
    expect(readdirSync(dirname(keyFile('prod')))).toEqual(['tmdb.token']);
  });

  it.each([
    ['refused by TMDB', () => standIn(), {}, 5, 'refused'],
    ['when TMDB doesn’t answer', () => good, { FAKE_TMDB: 'down' }, 6, 'no answer from TMDB'],
    ['of another shape', () => 'a-short-api-key', {}, 1, 'three parts with a dot between them'],
    ['when nothing is typed', () => '', {}, 1, 'nothing was typed'],
  ])('changes nothing %s', async (_name, key, more, code, words) => {
    const old = standIn();
    place(old, 'prod', 'staging');
    env = { ...env, ...more };
    const typed = key();
    const { status, shown } = await inTerminal(typed);
    expect(shown).toContain(words);
    expect(status).toBe(code);
    const traces = shown.includes(typed) ? ['the terminal'] : [];
    expect(typed === '' ? [] : [...traces, ...filesWith(typed)]).toEqual([]);
    expect(filesWith(old)).toHaveLength(2);
    expect(readdirSync(dirname(keyFile('prod')))).toEqual(['tmdb.token']);
    expect(switchOf('prod')).toBe('0');
    expect(calls()).not.toContain('systemctl');
  });

  it('asks nothing before a backup was seen to leave the key out, nor before step E3b', async () => {
    rmSync(join(root, 'var/lib/salon/backup-check'), { recursive: true });
    let run = await inTerminal(good);
    expect(run.shown).toContain('run step E3a, then E3b, first');
    expect(run.shown).not.toContain(PROMPT);
    expect(run.status).toBe(1);
    write(envFile('staging'), 'NODE_ENV=production\n');
    run = await inTerminal(good);
    expect(run.shown).toContain('run step E3b first');
    expect(run.status).toBe(1);
    expect(calls()).toBe('');
  });

  it('takes no key from a pipe, and none as an argument', () => {
    const piped = withoutTerminal([], `${good}\n`);
    expect(piped.shown).toContain('this needs a terminal');
    expect(piped.status).toBe(1);
    const argument = withoutTerminal([good]);
    expect(argument.shown).toContain('Usage:');
    expect(argument.shown).not.toContain(good);
    expect(argument.status).toBe(2);
    expect(filesWith(good)).toEqual([]);
  });
});

describe('--check', () => {
  it('says accepted, asking once for one key in both places', () => {
    place(good, 'prod', 'staging');
    const { status, shown } = withoutTerminal(['--check']);
    expect(shown).toBe('salon-tmdb-key: production: accepted\nsalon-tmdb-key: staging: accepted\n');
    expect(status).toBe(0);
    expect(calls().match(/^curl/gm)).toHaveLength(1);
    expect(calls()).not.toContain('ps shows the key');
  });

  it('says missing, refused, or that TMDB didn’t answer', () => {
    expect(withoutTerminal(['--check'])).toEqual({
      status: 4,
      shown: 'salon-tmdb-key: production: missing\nsalon-tmdb-key: staging: missing\n',
    });
    place(good, 'prod');
    place(standIn(), 'staging');
    expect(withoutTerminal(['--check'])).toEqual({
      status: 5,
      shown: 'salon-tmdb-key: production: accepted\nsalon-tmdb-key: staging: refused\n',
    });
    env = { ...env, FAKE_TMDB: 'down' };
    const down = withoutTerminal(['--check']);
    expect(down.shown).toContain('production: no answer from TMDB');
    expect(down.status).toBe(6);
    expect(calls()).not.toContain('systemctl');
  });
});

describe('--remove', () => {
  it('takes away the key and all that came from TMDB, and nothing else', () => {
    place(good, 'prod', 'staging');
    for (const instance of ['prod', 'staging']) {
      write(envFile(instance), readFileSync(envFile(instance), 'utf8').replace('=0', '=1'));
    }
    const { status, shown } = withoutTerminal(['--remove']);
    expect(shown).toContain('salon-tmdb-key: removed\n');
    expect(status).toBe(0);
    expect(filesWith(good)).toEqual([]);
    for (const instance of ['prod', 'staging']) {
      expect(switchOf(instance)).toBe('0');
      expect(readdirSync(join(root, 'var/lib/salon', instance))).toEqual(['later']);
    }
    // Production doesn't run yet: it isn't started.
    expect(calls()).toBe(
      [`stop ${PROD}`, `stop ${STAGING}`, `start ${STAGING}`]
        .map((line) => `systemctl ${line}\n`)
        .join(''),
    );
    expect(withoutTerminal(['--remove']).status).toBe(0);
  });

  it('says what it did, one line for each step', () => {
    place(good, 'prod');
    write(envFile('prod'), 'SALON_TMDB=1\n');
    const { shown } = withoutTerminal(['--remove']);
    expect(shown.split('\n').map((line) => line.replace('salon-tmdb-key: ', ''))).toEqual([
      'production: the key is deleted',
      'staging: there was no key',
      'production: SALON_TMDB is 0 in the settings',
      'staging: SALON_TMDB is 0 in the settings',
      expect.stringMatching(/^production: all that came from TMDB is deleted/),
      expect.stringMatching(/^staging: all that came from TMDB is deleted/),
      expect.stringMatching(/^now set SALON_TMDB=0 in infra\/local.env/),
      'removed',
      '',
    ]);
    expect(shown).not.toContain(good);
  });

  it.each<[string, string | undefined, string | undefined, string]>([
    ['no SALON_TMDB line', 'A=1\n', 'A=1\n', 'have no SALON_TMDB, which is off'],
    ['an empty switch', 'SALON_TMDB=\n', 'SALON_TMDB=0\n', 'SALON_TMDB is 0'],
    ['another word in it', 'SALON_TMDB=yes\nA=1\n', 'SALON_TMDB=0\nA=1\n', 'SALON_TMDB is 0'],
    ['spaces around it', ' SALON_TMDB = 1 \n', 'SALON_TMDB=0\n', 'SALON_TMDB is 0'],
    ['no settings file', undefined, undefined, 'there is no settings file'],
  ])('takes the key away with %s', (_name, settings, after, words) => {
    place(good, 'prod', 'staging');
    write(`${keyFile('prod')}.new`, good); // what an interrupted run could leave
    if (settings === undefined) rmSync(envFile('prod'));
    else writeFileSync(envFile('prod'), settings);
    const { status, shown } = withoutTerminal(['--remove']);
    expect(filesWith(good)).toEqual([]);
    expect(shown).toContain(
      `production: ${words.startsWith('have') ? 'the settings ' : ''}${words}`,
    );
    expect(status).toBe(0);
    expect(existsSync(envFile('prod')) ? readFileSync(envFile('prod'), 'utf8') : undefined).toBe(
      after,
    );
    expect(switchOf('staging')).toBe('0');
    expect(readdirSync(join(root, 'var/lib/salon/prod'))).toEqual(['later']);
  });

  it('takes it away from one instance when the other has no place for a key', () => {
    place(good, 'staging');
    rmSync(dirname(keyFile('prod')), { recursive: true });
    env = { ...env, FAKE_FAILS: 'stop', FAKE_ACTIVE: '' }; // units that aren't installed
    expect(withoutTerminal(['--remove']).status).toBe(0);
    expect(filesWith(good)).toEqual([]);
  });

  it('goes on after what it can’t do, says it, and doesn’t say removed', () => {
    place(good, 'staging');
    write(join(keyFile('prod'), 'in-the-way'), ''); // a folder: rm -f refuses it
    env = { ...env, FAKE_FAILS: 'stop start' };
    const { status, shown } = withoutTerminal(['--remove']);
    expect(shown).toContain('production: the key could NOT be deleted');
    expect(shown).toContain('staging: the key is deleted');
    expect(shown).toContain('staging: the companion could NOT be stopped');
    expect(shown).toContain('staging: the companion could NOT be started again');
    expect(shown).toContain('NOT finished');
    expect(shown).not.toContain('salon-tmdb-key: removed');
    expect(status).toBe(1);
    expect(filesWith(good)).toEqual([]);
    expect(existsSync(join(root, 'var/lib/salon/staging/tmdb'))).toBe(false);
  });
});
