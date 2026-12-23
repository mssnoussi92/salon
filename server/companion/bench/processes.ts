// The two processes of the benchmark (QA-15) and their memory, read from outside: the companion as
// its systemd unit starts it (its bundle, its Node flags), and the mock provider in a process of its
// own, so that the catalogue it generates is not counted.
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import type { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { stagingEnv } from '../src/env.test-support.ts';

const repo = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const BUNDLE = repo('dist/companion/server.mjs');
/** What the companion is asked to read, each from a program that says where it listens. */
export const PANELS = {
  /**
   * The QA-04 catalogue: 71,234 films, 8,573 series, 6,000 channels. Without the mock's extra 40 MiB
   * category, which is for the devices' byte guard and would double the film list.
   */
  'qa-04': {
    titles: 85_807,
    args: [repo('packages/test-fixtures/mock-provider/cli.ts'), '--port', '0', '--huge-mb', '0'],
  },
  /** 57,910 films, 9,421 series, 13,931 channels (large-account.ts). */
  'large-account': {
    titles: 81_262,
    args: [repo('packages/test-fixtures/bench/large-account.ts')],
  },
} as const;
/** The production instance's memory settings, from the ADR-0011 table (docs/06 §3.5). */
const LIMITS = repo('infra/ct/salon/etc/systemd/system/salon-companion@prod.service.d/limits.conf');

/** The panel's placeholder account. */
export interface Account {
  readonly baseUrl: string;
  readonly username: string;
  readonly password: string;
}

export interface Companion {
  readonly process: ChildProcess;
  readonly port: number;
}

/** NODE_OPTIONS as the unit's drop-in sets it. */
export function nodeOptionsOf(limitsConf: string): string {
  const options = /^Environment=NODE_OPTIONS=(\S+)$/m.exec(limitsConf)?.[1];
  if (options === undefined) throw new Error('no NODE_OPTIONS in the unit’s limits.conf');
  return options;
}

/** Starts a program and waits for the line that says where it listens. */
async function startUntil(
  line: RegExp,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
): Promise<{ readonly child: ChildProcess; readonly match: RegExpExecArray }> {
  const child = spawn(process.execPath, args, {
    env,
    // The channel is the way in for resident.ts; without a listener it costs nothing.
    stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
  });
  const stdout = child.stdout as Readable; // 'pipe'
  let output = '';
  // The pipe stays open: a program whose stdout is closed fails at its next line.
  for await (const chunk of stdout.iterator({ destroyOnReturn: false })) {
    output += String(chunk);
    const match = line.exec(output);
    if (match === null) continue;
    stdout.resume(); // nobody reads the rest, and a full pipe would stop the program
    return { child, match };
  }
  throw new Error(`${args.at(-1) ?? ''} did not start`);
}

export async function startPanel(
  name: keyof typeof PANELS,
): Promise<{ readonly child: ChildProcess; readonly account: Account }> {
  const { child, match } = await startUntil(
    /^mock provider: (http:\S+) .*account (\S+) \/ (\S+);/m,
    PANELS[name].args,
    {},
  );
  const [, baseUrl = '', username = '', password = ''] = match;
  return { child, account: { baseUrl, username, password } };
}

/**
 * With the production unit's Node flags, but as `dev`: the guard lets no other instance ask this
 * machine, where the panel is (03 §7.2). Its index files are in `state`.
 */
export async function startCompanion(
  state: string,
  nodeArgs: readonly string[] = [],
): Promise<Companion> {
  if (!existsSync(BUNDLE)) throw new Error('dist/companion is missing: run `pnpm build` first');
  const { child, match } = await startUntil(
    /listening at http:\/\/127\.0\.0\.1:(\d+)/,
    [...nodeArgs, BUNDLE],
    {
      ...stagingEnv(state),
      NODE_ENV: 'production',
      NODE_OPTIONS: nodeOptionsOf(readFileSync(LIMITS, 'utf8')),
      SALON_INSTANCE: 'dev',
      SALON_LISTEN_PORT: '0',
    },
  );
  return { process: child, port: Number(match[1]) };
}

export async function stop(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const ended = once(child, 'exit');
  child.kill('SIGKILL');
  await ended;
}

/** The process's resident memory now, in MB. Linux only. */
function rssMb(pid: number | undefined): number {
  const status = readFileSync(`/proc/${String(pid)}/status`, 'utf8');
  return Number(/^VmRSS:\s+(\d+) kB$/m.exec(status)?.[1]) / 1024;
}

/** ADR-0011 §6: "It samples RSS every 50 ms". */
const SAMPLE_EVERY_MS = 50;

/** The highest RSS seen while `work` runs, in MB. */
export async function peakDuring(
  { process: { pid } }: Companion,
  work: Promise<unknown>,
): Promise<number> {
  let peak = rssMb(pid);
  const timer = setInterval(() => {
    peak = Math.max(peak, rssMb(pid));
  }, SAMPLE_EVERY_MS);
  try {
    await work;
    return Math.max(peak, rssMb(pid));
  } finally {
    clearInterval(timer);
  }
}
