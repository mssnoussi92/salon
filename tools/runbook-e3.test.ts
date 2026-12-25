// Tests of runbook step E3 (CMP-06 PR 3; docs/06 §6.1, §8.5): infra/runbook/v0.2/E3a-tmdb-backup.sh
// (the host's half) and E3b-tmdb.sh (the container's). Each payload is the one infra-push.sh builds
// (--dry-run, in a copy of infra/), with its PATH and its few absolute folders turned to a temporary
// one. Nothing is connected to and nothing runs as root. The stand-ins, in front of PATH:
//   pvesh, pvesm, vzdump, pct   a Proxmox host with one job and one container. vzdump makes a real
//                               archive with tar's own patterns, as Proxmox does ("--anchored
//                               --exclude=.<path>"); FAKE_VZDUMP and FAKE_PVESH make them go wrong
//   curl, systemctl, install, stat, hostname   the container
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const INFRA = fileURLToPath(new URL('../infra', import.meta.url));
/** Documentation addresses (RFC 5737), as in local.env.example. */
const CT_IP = '192.0.2.11';
const PVE_HOST = '192.0.2.10';
const TAILNET = 'tailnet-example';
const KEY = 'stand-in.for-a.key';

const STUBS: Readonly<Record<string, string>> = {
  // ---- the Proxmox host ----
  pct: `#!/usr/bin/env bash
case $1 in
status) echo "status: \${FAKE_CT:-running}" ;;
exec)
	shift 3 # exec 110 --
	args=()
	for a in "$@"; do
		a=\${a//\\/etc\\/salon/$ROOT/etc/salon}
		args+=("\${a//\\/var\\/lib\\/salon/$ROOT/var/lib/salon}")
	done
	exec "\${args[@]}"
	;;
esac
`,
  pvesh: `#!${process.execPath}
const { readFileSync, writeFileSync } = require('node:fs');
const jobs = JSON.parse(readFileSync(process.env.JOBS, 'utf8'));
const [verb, path, ...args] = process.argv.slice(2);
const mode = process.env.FAKE_PVESH;
if (verb === 'get') {
  for (const job of jobs) job['next-run'] = Date.now();
  process.stdout.write(JSON.stringify(jobs));
} else if (verb === 'create') {
  // Every option has a value; --exclude-path is the one that comes more than once.
  const job = { id: 'backup-new', type: 'vzdump' };
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i].slice(2);
    if (name === 'exclude-path') (job[name] ??= []).push(args[i + 1]);
    else job[name] = args[i + 1];
  }
  writeFileSync(process.env.JOBS, JSON.stringify([...jobs, job]));
} else {
  const job = jobs.find((one) => path === '/cluster/backup/' + one.id);
  const paths = [];
  while (args.length > 0) {
    if (args.shift() !== '--exclude-path') process.exit(2);
    paths.push(args.shift());
  }
  if (mode !== 'forgets') job['exclude-path'] = mode === 'one-line' ? paths.join(' ') : paths;
  if (mode === 'changes-more') job.schedule = '04:00';
  writeFileSync(process.env.JOBS, JSON.stringify(jobs));
}
`,
  pvesm: `#!/usr/bin/env bash
case $1 in
status) printf 'Name Type Status\\nlocal dir active\\n' ;;
path) echo "$DUMP/\${2#local:backup/}" ;;
list)
	echo 'Volid Format Type Size VMID'
	for f in "$DUMP"/vzdump-*; do [ ! -e "$f" ] || echo "local:backup/\${f##*/} tar.zst backup 1 110"; done
	;;
esac
`,
  vzdump: `#!/usr/bin/env bash
echo "vzdump $*" >>"$STUB_LOG"
[ "\${FAKE_VZDUMP:-}" != fails ] || exit 1
patterns=()
while [ $# -gt 0 ]; do
	if [ "$1" = --exclude-path ]; then patterns+=("--exclude=.$2"); fi
	shift
done
[ "\${FAKE_VZDUMP:-}" != ignores ] || patterns=()
n=$(ls "$DUMP" | wc -l)
tar -cf "$DUMP/vzdump-lxc-110-2026_12_26-10_00_0$n.tar.zst" --directory="$ROOT" --anchored "\${patterns[@]}" -- ./
`,
  // ---- the container ----
  hostname: '#!/usr/bin/env bash\necho salon\n',
  curl: `#!/usr/bin/env bash
case \${!#} in
*themoviedb*)
	[ "\${FAKE_TMDB:-up}" = up ] || { printf 000; exit 7; }
	if [[ $* == *'-H @-'* ]] && grep -qF '${KEY}'; then printf 200; else printf 401; fi
	;;
*/api/v1/health) if [ -s "$ROOT/etc/salon/secrets/staging/tmdb.token" ]; then echo '{"tmdbKey":"present"}'; else echo '{"tmdbKey":"missing"}'; fi ;;
esac
`,
  systemctl: `#!/usr/bin/env bash
if [ "$1" = is-active ]; then [[ $* == *staging* ]]; exit; fi
echo "systemctl $*" >>"$STUB_LOG"
`,
  install: `#!/usr/bin/env bash
args=()
while [ $# -gt 0 ]; do
	case $1 in -o | -g) shift 2 ;; *) args+=("$1"); shift ;; esac
done
exec /usr/bin/install "\${args[@]}"
`,
  stat: `#!/usr/bin/env bash
case \${!#} in */prod/*) group=salon-prod ;; *) group=salon-staging ;; esac
echo "root:$group $(/usr/bin/stat -c %a "\${!#}")"
`,
};

let base: string;
let root: string;
let dump: string;
let jobs: string;
let env: Record<string, string>;

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}
const inRoot = (path: string) => join(root, path);
const PASSED = 'var/lib/salon/backup-check/tmdb/passed';

interface Job {
  schedule: string;
  comment?: string;
  vmid?: string;
  all?: number;
  exclude?: string;
  'exclude-path'?: string[];
}
const readJobs = () => JSON.parse(readFileSync(jobs, 'utf8')) as [Job, ...Job[]];
const DAILY = {
  ...{ id: 'backup-0a1b2c3d-4e5f', type: 'vzdump', enabled: 1, schedule: '03:15', vmid: '110' },
  ...{ storage: 'local', mode: 'snapshot', compress: 'zstd', comment: 'Salon daily' },
  'prune-backups': { 'keep-daily': '7', 'keep-weekly': '4', 'keep-monthly': '3' },
};

interface Run {
  readonly status: number | null;
  /** What the step prints, from its first line on: what the transcript would keep. */
  readonly said: string;
}

type StepName = 'E3a-tmdb-backup' | 'E3b-tmdb' | '11-backups';

const LOCAL_ENV = `PVE_HOST=${PVE_HOST}
CTID=110
CT_IP=${CT_IP}
LAN_CIDR=192.0.2.0/24
GW=192.0.2.1
CT_MEM=1536
CT_CORES=2
SALON_TS_FQDN=${['salon', TAILNET, 'ts', 'net'].join('.')}
SALON_PROBE=0
SALON_COMPANION=1
NODE_MAJOR=26
`;

/** A copy of infra/ with its own local.env, so that the work tree's out/ isn't touched. */
let infra: string;
const inInfra = (command: string, ...args: string[]) =>
  spawnSync(join(infra, command), args, {
    encoding: 'utf8',
    env: { ...process.env, SALON_DEPLOY_PUBKEY: join(infra, 'none.pub') },
  });

/** The payloads, as infra-push.sh sends them: made once, they are the slow part. */
const payloads = new Map<StepName, string>();
beforeAll(() => {
  infra = join(mkdtempSync(join(tmpdir(), 'salon-e3-infra-')), 'infra');
  const ofTheWorkTree = ['out', 'transcripts', 'local.env'].map((name) => join(INFRA, name));
  cpSync(INFRA, infra, { recursive: true, filter: (path) => !ofTheWorkTree.includes(path) });
  writeFileSync(join(infra, 'local.env'), `${LOCAL_ENV}SALON_TMDB=1\n`);
  for (const [name, folder, ...target] of [
    ['E3a-tmdb-backup', 'v0.2/'],
    ['E3b-tmdb', 'v0.2/', '--ct', '110'],
    ['11-backups', ''],
  ] as const) {
    const script = join(infra, `runbook/${folder}${name}.sh`);
    const { stdout, stderr } = inInfra('bin/infra-push.sh', ...target, '--dry-run', name, script);
    const payload = /payload: infra\/(\S+)/.exec(stdout)?.[1];
    if (payload === undefined || stderr !== '') throw new Error(`${name}: ${stdout}${stderr}`);
    payloads.set(name, readFileSync(join(infra, payload), 'utf8'));
  }
}, 60_000);
afterAll(() => {
  rmSync(dirname(infra), { recursive: true, force: true });
});

/** The step as infra-push.sh sends it, run here. */
function step(name: StepName, more: Record<string, string> = {}): Run {
  let text = (payloads.get(name) ?? '')
    .replace(/export PATH=\S+ HOME=\/root/, `export PATH=${env['PATH'] ?? ''} HOME=${base}`)
    .replaceAll('/etc/pve', inRoot('etc/pve'));
  if (name === 'E3b-tmdb') {
    // The bundle's own paths (ct/salon/etc/salon/…) stay.
    text = text.replaceAll(
      /(?<=[\s"'=])\/(etc\/salon|var\/lib\/salon|usr\/local\/sbin)\//g,
      (_all, folder: string) => `${inRoot(folder)}/`,
    );
  }
  if (more['SALON_TMDB'] === '0') text = text.replace('export SALON_TMDB=1', 'export SALON_TMDB=0');
  const file = join(base, `${name}.sh`);
  writeFileSync(file, text);
  const { status, stdout, stderr } = spawnSync('bash', ['-c', `bash ${file} 2>&1 </dev/null`], {
    encoding: 'utf8',
    env: { ...env, ...more },
  });
  expect(stderr).toBe('');
  return { status, said: stdout.replaceAll(root, '') };
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'salon-e3-'));
  root = join(base, 'root');
  dump = join(base, 'dump');
  jobs = join(base, 'jobs.json');
  mkdirSync(dump);
  const bin = join(base, 'bin');
  for (const [name, body] of Object.entries(STUBS)) {
    write(join(bin, name), body);
    chmodSync(join(bin, name), 0o755);
  }
  write(jobs, JSON.stringify([DAILY, { id: 'backup-other', vmid: '112', comment: 'Build' }]));
  mkdirSync(inRoot('etc/pve'), { recursive: true });
  mkdirSync(inRoot('usr/local/sbin'), { recursive: true });
  for (const instance of ['prod', 'staging']) {
    write(inRoot(`etc/salon/${instance}.env`), 'NODE_ENV=production\n');
    write(inRoot(`etc/salon/secrets/${instance}/index-hmac.key`), 'a key of the indexes');
    write(inRoot(`var/lib/salon/${instance}/index/a.rows`), 'rows');
  }
  env = {
    PATH: `${bin}:${inRoot('usr/local/sbin')}:${process.env['PATH'] ?? ''}`,
    HOME: base,
    LC_ALL: 'C',
    SALON_TMDB_KEY_ROOT: root,
    STUB_LOG: join(base, 'calls.log'),
    ...{ ROOT: root, DUMP: dump, JOBS: jobs },
  };
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

const LEFT_OUT = [
  '/etc/salon/secrets/*/tmdb.token*',
  '/var/lib/salon/*/tmdb',
  '/var/lib/salon/*/index',
];

/** What the repository's rule 2 keeps out of a transcript that may be quoted. */
function expectNothingPrivate({ said }: Run): void {
  for (const text of [CT_IP, PVE_HOST, '192.0.2.', TAILNET, KEY]) expect(said).not.toContain(text);
}

const archives = () => readdirSync(dump).sort();
/** The night's own: made by the job, with what the job has. */
function night(more: Record<string, string> = {}): void {
  const paths = readJobs()[0]['exclude-path'] ?? [];
  const args = paths.flatMap((path) => ['--exclude-path', path]);
  spawnSync(join(base, 'bin/vzdump'), ['110', ...args], { env: { ...env, ...more } });
}

describe('E3a: the backups leave the key out', () => {
  it('sets the job, looks into an archive, and says to go on', () => {
    const run = step('E3a-tmdb-backup');
    expect(run.said).toContain('GO ON  with E3b');
    expect(run.status).toBe(0);
    const [daily, other] = readJobs();
    expect(daily).toEqual({ ...DAILY, 'exclude-path': LEFT_OUT });
    expect(other).toEqual({ id: 'backup-other', vmid: '112', comment: 'Build' });
    // The archive has the settings and the file to keep, and none of the three.
    const list = spawnSync('tar', ['-tf', join(dump, archives()[0] ?? '')], { encoding: 'utf8' });
    expect(list.stdout).toContain('./etc/salon/prod.env\n');
    expect(list.stdout).toContain('./etc/salon/secrets/prod/index-hmac.key\n');
    expect(list.stdout).toContain('./var/lib/salon/backup-check/kept\n');
    expect(list.stdout).not.toMatch(/tmdb|\/index\//);
    // Only the word that a backup passed is left in the container, and it isn't in a backup.
    expect(readdirSync(inRoot('var/lib/salon/backup-check'))).toEqual(['tmdb']);
    expect(readFileSync(inRoot(PASSED), 'utf8')).toBe(`local:backup/${archives()[0] ?? ''}\n`);
    expect(existsSync(inRoot('etc/salon/secrets/backup-check'))).toBe(false);
    expect(existsSync(inRoot('var/lib/salon/staging/index/a.rows'))).toBe(true);
    expectNothingPrivate(run);
  });

  it('makes no second backup, and looks into the night’s own', () => {
    step('E3a-tmdb-backup');
    const again = step('E3a-tmdb-backup');
    expect(again.said).toContain('looked into already');
    expect(again.status).toBe(0);
    expect(archives()).toHaveLength(1);

    write(inRoot('etc/salon/secrets/prod/tmdb.token'), KEY);
    night();
    const after = step('E3a-tmdb-backup');
    expect(after.said).toContain('made since the last time, has none of the three');
    expect(after.status).toBe(0);
    expect(archives()).toHaveLength(2);
    expect(readFileSync(inRoot(PASSED), 'utf8')).toBe(`local:backup/${archives()[1] ?? ''}\n`);
    expectNothingPrivate(after);
  });

  it('stops, and shuts the way to the key, when the night’s archive has it after all', () => {
    step('E3a-tmdb-backup');
    write(inRoot('etc/salon/secrets/prod/tmdb.token'), KEY);
    night({ FAKE_VZDUMP: 'ignores' });
    const run = step('E3a-tmdb-backup');
    expect(run.said).toMatch(/STOP {2}the newest archive has \d+ thing/);
    expect(run.status).toBe(3);
    expect(existsSync(inRoot(PASSED))).toBe(false);
    expect(step('E3b-tmdb').said).toContain('run E3a first');
    expectNothingPrivate(run);

    // Its own archive made by hand would pass: only a later one of the job's opens the way again.
    const again = step('E3a-tmdb-backup');
    expect(again.said).toContain('STOP  the archive looked into last had');
    expect(again.status).toBe(3);
    rmSync(inRoot('etc/salon/secrets/prod/tmdb.token')); // taken away, as the step says
    for (const instance of ['prod', 'staging']) {
      rmSync(inRoot(`var/lib/salon/${instance}/index`), { recursive: true });
    }
    night({ FAKE_VZDUMP: 'ignores' }); // the step's own word in the container is a mark for this one
    expect(step('E3a-tmdb-backup').said).toMatch(/STOP {2}the newest archive has \d+ thing/);
    expect(archives()).toHaveLength(3);
    expect(existsSync(inRoot(PASSED))).toBe(false);
    night();
    const after = step('E3a-tmdb-backup');
    expect(after.said).toContain('GO ON  with E3b');
    expect(after.status).toBe(0);
    expect(archives()).toHaveLength(4);
    expect(readdirSync(inRoot('var/lib/salon/backup-check/tmdb'))).toEqual(['passed']);
  });

  it('step 11, run again later, leaves them out of the archive that it makes by hand', () => {
    write(inRoot('etc/salon/secrets/prod/tmdb.token'), KEY);
    write(inRoot('var/lib/salon/prod/tmdb/facts'), 'numbers');
    expect(step('11-backups').status).toBe(0);
    const list = spawnSync('tar', ['-tf', join(dump, archives()[0] ?? '')], { encoding: 'utf8' });
    expect(list.stdout).toContain('./etc/salon/secrets/prod/index-hmac.key\n');
    expect(list.stdout).not.toMatch(/tmdb|\/index\//);
  });

  it('step 11 makes a lost job again with the same paths, and E3a has to look again', () => {
    step('E3a-tmdb-backup');
    write(inRoot('etc/salon/secrets/prod/tmdb.token'), KEY);
    const other = readJobs().slice(1);
    writeFileSync(jobs, JSON.stringify(other)); // "Salon daily" was deleted
    const run = step('11-backups');
    expect(run.said).toContain("job 'Salon daily' created");
    expect(run.said.trimEnd().split('\n').slice(-2).join('\n')).toMatch(/^NEXT.*run E3a again/m);
    expect(run.status).toBe(0);
    const made = readJobs().find((job) => job.comment === 'Salon daily');
    expect(made).toMatchObject({ schedule: '03:15', vmid: '110', 'exclude-path': LEFT_OUT });
    writeFileSync(jobs, JSON.stringify([made, ...other]));
    night();
    const list = spawnSync('tar', ['-tf', join(dump, archives().at(-1) ?? '')], {
      encoding: 'utf8',
    });
    expect(list.stdout).toContain('./etc/salon/prod.env\n');
    expect(list.stdout).not.toMatch(/tmdb|\/index\//);
    // The word of an archive of the lost job is gone, until E3a has looked into one of this job's.
    expect(step('E3b-tmdb').said).toContain('run E3a first');
    expect(step('E3a-tmdb-backup').said).toContain('GO ON  with E3b');
    expect(existsSync(inRoot(PASSED))).toBe(true);
    // Run again with the job there, step 11 leaves that word and the job alone.
    const before = readFileSync(jobs, 'utf8');
    expect(step('11-backups').said).toContain("job 'Salon daily' exists");
    expect(existsSync(inRoot(PASSED))).toBe(true);
    expect(readFileSync(jobs, 'utf8')).toBe(before);
    expectNothingPrivate(run);
  });

  it('step 11 makes the job also while the container is off', () => {
    writeFileSync(jobs, '[]');
    expect(step('11-backups', { FAKE_CT: 'stopped' }).status).toBe(0);
    expect(readJobs()[0]['exclude-path']).toEqual(LEFT_OUT);
  });

  it('keeps the paths that the job had, and says when a key was there without them', () => {
    writeFileSync(jobs, JSON.stringify([{ ...DAILY, 'exclude-path': ['/srv/big one'] }]));
    write(inRoot('etc/salon/secrets/prod/tmdb.token'), KEY);
    const run = step('E3a-tmdb-backup');
    expect(run.said).toContain('WARN  a key is there already');
    expect(run.status).toBe(0);
    expect(readJobs()[0]['exclude-path']).toEqual(['/srv/big one', ...LEFT_OUT]);
    expect(readFileSync(inRoot('etc/salon/secrets/prod/tmdb.token'), 'utf8')).toBe(KEY);
    expectNothingPrivate(run);
  });

  it.each([
    ['--exclude-path does nothing', { FAKE_VZDUMP: 'ignores' }, "--exclude-path doesn't work here"],
    ['the backup fails', { FAKE_VZDUMP: 'fails' }, 'the backup failed'],
    ['the job forgets the paths', { FAKE_PVESH: 'forgets' }, "the job doesn't give back"],
    ['the job gives them back as one text', { FAKE_PVESH: 'one-line' }, 'as a list'],
    ['the job changes elsewhere', { FAKE_PVESH: 'changes-more' }, 'something else of the job'],
    ['the container is off', { FAKE_CT: 'stopped' }, "isn't running"],
  ])('stops before the key can be typed when %s', (_name, more, words) => {
    const run = step('E3a-tmdb-backup', more);
    expect(run.said).toContain('STOP');
    expect(run.said).toContain(words);
    expect(run.said).not.toContain('GO ON');
    expect(run.status).toBe(3);
    expect(existsSync(inRoot('var/lib/salon/backup-check'))).toBe(false);
    expect(existsSync(inRoot('etc/salon/secrets/backup-check'))).toBe(false);
    expect(step('E3b-tmdb')).toMatchObject({ status: 3 });
    expect(existsSync(inRoot('usr/local/sbin/salon-tmdb-key'))).toBe(false);
  });

  it('stops without the job of step 11, or with another that saves the container too', () => {
    writeFileSync(jobs, '[]');
    expect(step('E3a-tmdb-backup').said).toContain('run step 11 first');
    writeFileSync(jobs, JSON.stringify([DAILY, { id: 'backup-all', all: 1 }]));
    const run = step('E3a-tmdb-backup');
    expect(run.said).toContain('1 other backup job(s) may save CT 110 too');
    expect(run.status).toBe(3);
    writeFileSync(jobs, JSON.stringify([DAILY, { id: 'backup-all', all: 1, exclude: '110,112' }]));
    expect(step('E3a-tmdb-backup').status).toBe(0);
  });
});

describe('E3b: the settings and the command', () => {
  beforeEach(() => {
    write(inRoot(PASSED), 'an archive\n');
  });

  it('ends with STOP and the owner’s line while there is no key', () => {
    const run = step('E3b-tmdb');
    expect(run.said).toContain(
      '  ssh -t root@<pve-host> pct exec 110 -- /usr/local/sbin/salon-tmdb-key\n',
    );
    expect(run.said).toContain("STOP  the key isn't there yet");
    expect(run.said).toContain('the staging companion says: missing');
    expect(run.status).toBe(3);
    for (const instance of ['prod', 'staging']) {
      const settings = readFileSync(inRoot(`etc/salon/${instance}.env`), 'utf8').split('\n');
      expect(settings).toContain('SALON_TMDB=1');
      expect(settings).toContain(`SALON_TMDB_TOKEN_FILE=/etc/salon/secrets/${instance}/tmdb.token`);
    }
    expect(existsSync(inRoot('usr/local/sbin/salon-tmdb-key'))).toBe(true);
    // Production has no release yet: only staging is restarted.
    expect(readFileSync(join(base, 'calls.log'), 'utf8')).toBe(
      'systemctl restart salon-companion@staging.service\n',
    );
    expectNothingPrivate(run);
  });

  it('says that E3 is finished once the key is there, and restarts nothing again', () => {
    step('E3b-tmdb');
    for (const instance of ['prod', 'staging']) {
      write(inRoot(`etc/salon/secrets/${instance}/tmdb.token`), `${KEY}\n`);
      chmodSync(inRoot(`etc/salon/secrets/${instance}/tmdb.token`), 0o640);
    }
    const run = step('E3b-tmdb');
    expect(run.said).toContain('GO ON  E3 is finished');
    expect(run.said).toContain('the staging companion says: present');
    expect(run.status).toBe(0);
    expect(readFileSync(join(base, 'calls.log'), 'utf8').match(/restart/g)).toHaveLength(1);
    expectNothingPrivate(run);
  });

  it('stops on a key that TMDB refuses, or that others may read', () => {
    for (const instance of ['prod', 'staging']) {
      write(inRoot(`etc/salon/secrets/${instance}/tmdb.token`), 'another.stand.in\n');
      chmodSync(inRoot(`etc/salon/secrets/${instance}/tmdb.token`), 0o640);
    }
    const refused = step('E3b-tmdb');
    expect(refused.said).toContain('STOP  TMDB refuses the key that is there');
    expect(refused.said).not.toContain('another.stand.in');
    expect(refused.status).toBe(3);
    chmodSync(inRoot('etc/salon/secrets/prod/tmdb.token'), 0o644);
    expect(step('E3b-tmdb').said).toContain("FAIL  the prod key is root's");
  });

  it('changes nothing without its switch, E2, E3a, or a way out to TMDB', () => {
    const before = readFileSync(inRoot('etc/salon/prod.env'), 'utf8');
    const stops = (words: string, more: Record<string, string> = {}) => {
      const run = step('E3b-tmdb', more);
      expect(run.said).toContain(words);
      expect(run.status).toBe(3);
      expect(existsSync(inRoot('usr/local/sbin/salon-tmdb-key'))).toBe(false);
    };
    stops("TMDB can't be reached from the container", { FAKE_TMDB: 'down' });
    rmSync(inRoot('var/lib/salon/backup-check'), { recursive: true });
    stops('run E3a first');
    rmSync(inRoot('etc/salon/secrets/staging'), { recursive: true });
    stops('run E2 first');
    stops('set SALON_TMDB=1 in infra/local.env first', { SALON_TMDB: '0' });
    expect(readFileSync(inRoot('etc/salon/prod.env'), 'utf8')).toBe(before);
  });
});

describe('the switch in infra/local.env', () => {
  const render = (settings: string) => {
    writeFileSync(join(infra, 'local.env'), settings);
    return inInfra('render.sh');
  };

  it('is off unless it says 1, and refuses anything else', () => {
    expect(render(LOCAL_ENV).status).toBe(0);
    const settings = readFileSync(join(infra, 'out/ct/salon/etc/salon/prod.env'), 'utf8');
    expect(settings.split('\n')).toContain('SALON_TMDB=0');
    expect(render(`${LOCAL_ENV}SALON_TMDB=${KEY}\n`).stderr).not.toContain(KEY);
    expect(render(`${LOCAL_ENV}SALON_TMDB=yes\n`).stderr).toContain('SALON_TMDB must be 0 or 1');
    const alone = LOCAL_ENV.replace('SALON_COMPANION=1', 'SALON_COMPANION=0');
    expect(render(`${alone}SALON_TMDB=1\n`).stderr).toContain('SALON_TMDB=1 needs');
  });
});
