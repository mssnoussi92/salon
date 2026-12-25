// A build in its own worker, started and stopped from here (CMP-03a; DESIGN.md §6; B10 to B14, B16
// and B17): the limits of its heap and its time, and nothing left of it, however it ends. What it reads
// and writes is in build.test.ts. Invented names only.
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { BlockList } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { setFlagsFromString } from 'node:v8';
import { Worker, type WorkerOptions } from 'node:worker_threads';
import type { Clock, LogFields } from '@salon/core/ports';
import { build as bundle } from 'rolldown';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serverConfig, workerConfig } from '../../../rolldown.config.ts';
import {
  ACTIONS,
  actionsOf,
  film,
  FILMS,
  foundIn,
  startLists,
  textOfFile,
  type Action,
  type Lists,
} from './build.test-support.ts';
import { systemClock } from './clock.ts';
import type { Panel } from './outbound.test-support.ts';
import { BUILD_TIMEOUT_MS, createStartBuild } from './run-build.ts';
import type * as Threads from 'node:worker_threads';
import {
  BUILD_STEPS,
  HEAP_MB,
  type BuildInput,
  type BuildStep,
  type WorkerMessage,
} from './types.ts';

/** Another program for the worker, where the real one does nothing to look at. */
const program = vi.hoisted((): { file: URL | undefined } => ({ file: undefined }));
vi.mock(import('node:worker_threads'), async (original) => {
  const real: typeof Threads = await original();
  class Started extends real.Worker {
    constructor(file: string | URL, options?: WorkerOptions) {
      super(program.file ?? file, options);
    }
  }
  return { ...real, Worker: Started };
});

const LOGIN = { username: 'USERNAME-ONE', password: 'PASS word/é&1' };
const WORDS = ['127.0.0.1', LOGIN.username, LOGIN.password];

vi.setConfig({ testTimeout: 120_000 });
/** Until it is so: the time only ends a hang. A worker from source took 20 s on a busy machine. */
const SOON = { timeout: 50_000 };
const undo: (() => unknown)[] = [];
let folder: string;
let partFile: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'salon-run-build-'));
  undo.push(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  partFile = join(folder, 'x.part');
  program.file = undefined;
});
afterEach(async () => {
  for (const one of undo.splice(0).reverse()) await one();
});

async function panelOf(lists: Lists): Promise<Panel> {
  const panel = await startLists(lists);
  undo.push(panel.close);
  return panel;
}

const inputFor = ({ port }: Pick<Panel, 'port'>): BuildInput => ({
  type: 'xtream',
  config: { baseUrl: `http://127.0.0.1:${port}` },
  secrets: LOGIN,
  partFile,
  index: '3f2a9c01',
  ownNetworks: [new BlockList()],
  allowLoopback: true,
});

interface Line {
  readonly message: string;
  readonly fields: LogFields | undefined;
}

function start(
  panel: Pick<Panel, 'port'>,
  clock: Pick<Clock, 'after'> = systemClock,
  createStart = createStartBuild,
) {
  const lines: Line[] = [];
  const steps: BuildStep[] = [];
  const line = (message: string, fields?: LogFields): void => {
    lines.push({ message, fields });
  };
  const running = createStart({ clock, log: { info: line, warn: line } })(inputFor(panel), (step) =>
    steps.push(step),
  );
  return { ...running, lines, steps };
}

/** A worker of the test's own, in place of the build. */
async function run(source: string) {
  program.file = pathToFileURL(join(folder, 'program.mjs'));
  writeFileSync(
    program.file,
    `import { parentPort, workerData } from 'node:worker_threads';${source}`,
  );
  const { ended, lines } = start({ port: 9 });
  return { end: await ended, lines };
}

/** What a program says as the real build does. */
const say = (step: BuildStep): string =>
  `parentPort.postMessage(${JSON.stringify({ type: 'step', step } satisfies WorkerMessage)});`;
const TAKES_ALL = 'const all = []; for (;;) all.push({ title: [all.length] });';

const hang = (): void => undefined;
const inFolder = (): string[] => readdirSync(folder);

describe('a build in its worker', () => {
  it('writes the part file, tells its steps, and says nothing of the login or the host', async () => {
    const films = [...(FILMS.get_vod_streams as object[]), film(3, `${LOGIN.password} 127.0.0.1`)];
    const panel = await panelOf({ ...FILMS, get_vod_streams: [...films, null] });
    const { ended, steps, lines } = start(panel);
    const end = await ended;
    expect(end).toMatchObject({ ok: true, counts: { live: 0, movie: 2, series: 0 }, skipped: 2 });
    expect(steps).toEqual(['categories', 'movie', 'saving']);
    expect(lines.map(({ message }) => message)).toEqual([
      'skipped broken provider entries',
      'index titles read',
    ]);
    expect(inFolder()).toEqual([basename(partFile)]);
    expect(foundIn(textOfFile(partFile), WORDS)).toEqual([]);
    expect(foundIn(JSON.stringify([end, steps, lines]), WORDS)).toEqual([]);
    await expect.poll(() => panel.connections().open, SOON).toBe(0);
  });

  it('B7 leaves no part when it fails, one from before included', async () => {
    writeFileSync(partFile, 'the start of another one');
    const panel = await panelOf({ ...FILMS, get_vod_streams: (res) => res.writeHead(401).end() });
    const { ended, lines } = start(panel);
    const end = await ended;
    expect(end).toEqual({
      ok: false,
      error: { code: 'AUTH_REFUSED', op: 'load-category', httpStatus: 401 },
    });
    expect(inFolder()).toEqual([]);
    expect(foundIn(JSON.stringify([end, lines]), WORDS)).toEqual([]);
  });
});

describe('its memory', () => {
  it('B10 15 MB of empty lists, which would end the companion, fail that build alone', async () => {
    const panel = await panelOf({
      ...FILMS,
      get_vod_streams(res) {
        res.end(`[${'[],'.repeat(5_000_000)}[]]`);
      },
    });
    const { ended, steps } = start(panel);
    const end = await ended;
    expect(end).toMatchObject({
      ok: false,
      error: { code: 'CATEGORY_TOO_LARGE', op: 'load-category', details: 'too-heavy' },
    });
    // It didn't wait for the rest of it: 3 MB of these are too many.
    expect(end !== 'stopped' && !end.ok && end.error.approxBytes).toBeLessThan(5_000_000);
    expect(steps).toEqual(['categories', 'movie']);
    expect(inFolder()).toEqual([]);
    // This process is the companion here: the next build is as good as any.
    expect(await start(await panelOf(FILMS)).ended).toMatchObject({ ok: true });
  });

  it('B10 a worker that runs out of memory all the same is a failed build, and no more', async () => {
    // Titles that are light in the list and heavy in the build are found by no weight: a program
    // that only takes more, and more, stands for them.
    const { end } = await run(`${say('movie')}${TAKES_ALL}`);
    expect(end).toEqual({
      ok: false,
      error: { code: 'UNKNOWN', op: 'load-category', details: 'out-of-memory' },
    });
    program.file = undefined;
    expect(await start(await panelOf(FILMS)).ended).toMatchObject({ ok: true });
    // Seconds, most of it V8's last tries to find room.
  }, 120_000);

  it('B17 the failure names what the worker was reading when it ran out, or crashed', async () => {
    const outOfMemory = { code: 'UNKNOWN', details: 'out-of-memory' };
    const errorAfter = async (source: string) => {
      const { end } = await run(source);
      return end === 'stopped' || end.ok ? undefined : end.error;
    };
    expect(await errorAfter(`${say('categories')}${TAKES_ALL}`)).toEqual({
      ...outOfMemory,
      op: 'load-categories',
    });
    for (const [step, op] of [
      ['categories', 'load-categories'],
      ['series', 'load-category'],
      ['saving', 'load-category'],
    ] as const) {
      expect(await errorAfter(`${say(step)}throw null;`), step).toEqual({ code: 'UNKNOWN', op });
    }
  }, 120_000);

  it('B11 refuses to start when its heap could grow past its limit', async () => {
    const panel = await panelOf(FILMS);
    const limits = { maxOldGenerationSizeMb: HEAP_MB.old, maxYoungGenerationSizeMb: HEAP_MB.young };
    const said = async (options: WorkerOptions): Promise<WorkerMessage[]> => {
      const messages: WorkerMessage[] = [];
      const worker = new Worker(new URL('./index-worker.ts', import.meta.url), {
        workerData: inputFor(panel),
        ...options,
      });
      worker.on('message', (message: WorkerMessage) => messages.push(message));
      await new Promise((resolve) => worker.once('exit', resolve));
      return messages;
    };
    const error = { code: 'UNKNOWN', op: 'start', details: 'heap-limit' };
    const refusal = [{ type: 'end', end: { ok: false, error } }];
    expect(await said({})).toEqual(refusal);
    // As the unit sets it, for the main thread: V8 then forgets the worker's own limits.
    setFlagsFromString('--max-old-space-size=512');
    expect(await said({ resourceLimits: limits })).toEqual(refusal);
    expect(panel.asked).toEqual([]);
    expect(existsSync(partFile)).toBe(false);
    // The companion clears it before it starts one.
    expect(await start(panel).ended).toMatchObject({ ok: true });
  });
});

describe('its end', () => {
  const lists: Lists = {
    get_live_categories: [{ category_id: '1', category_name: 'Lanterns' }],
    get_live_streams: [film(9, 'Lantern')],
    ...FILMS,
    get_series_categories: [{ category_id: '1', category_name: 'Moths' }],
    get_series: [{ series_id: 5, name: 'Moth Season' }],
  };
  /** The request that a step waits for; a build that saves waits for none. */
  const WAITS_FOR: Record<BuildStep, Action | undefined> = {
    categories: 'get_series_categories',
    live: 'get_live_streams',
    movie: 'get_vod_streams',
    series: 'get_series',
    saving: undefined,
  };

  it.each(BUILD_STEPS)('B12 stopped at %s: no part file, no open connection', async (step) => {
    const action = WAITS_FOR[step];
    const panel = await panelOf(action === undefined ? lists : { ...lists, [action]: hang });
    writeFileSync(partFile, 'the start of one');
    const { ended, stop, steps } = start(panel);
    await expect
      .poll(() => steps.at(-1) === step && actionsOf(panel).at(-1) === (action ?? 'get_series'), {
        ...SOON,
        interval: 1,
      })
      .toBe(true);
    stop();
    expect(await ended).toBe('stopped');
    expect(inFolder()).toEqual([]);
    await expect.poll(() => panel.connections().open, SOON).toBe(0);
    const asked = panel.asked.length;
    expect(asked).toBe(ACTIONS.indexOf(action ?? 'get_series') + 1);
  });

  it('B12 stops within a second, in the middle of a list too, and closes its connection', async () => {
    let isSent = false;
    const panel = await panelOf({
      ...FILMS,
      get_vod_streams(res) {
        const half = Array.from({ length: 50_000 }, (_, at) => film(at, 'Le Phare Gris'));
        res.write(JSON.stringify(half).slice(0, -1), () => (isSent = true));
      },
    });
    const { ended, stop } = start(panel);
    await expect.poll(() => isSent, SOON).toBe(true);
    expect(panel.connections().open).toBe(1);
    const from = performance.now();
    stop();
    stop();
    expect(await ended).toBe('stopped');
    expect(performance.now() - from).toBeLessThan(1_000);
    await expect.poll(() => panel.connections().open, SOON).toBe(0);
    expect(inFolder()).toEqual([]);
  });

  it.each(['stop', 'the limit'] as const)(
    'B18 lets the worker finish the stream that it makes: %s',
    async (how) => {
      const made = join(folder, 'made');
      const module = JSON.stringify(new URL('./worker-end.ts', import.meta.url));
      program.file = pathToFileURL(join(folder, 'program.mjs'));
      writeFileSync(
        program.file,
        `import { writeFileSync } from 'node:fs';
        import { parentPort, workerData } from 'node:worker_threads';
        import { createUnbroken } from ${module};
        const unbroken = createUnbroken(workerData.endSwitch, { end: () => process.exit(), checkRoom() {} });
        unbroken(() => {
          ${say('movie')}
          for (const from = Date.now(); Date.now() < from + 300; );
          writeFileSync(${JSON.stringify(made)}, '');
        });
        writeFileSync(${JSON.stringify(partFile)}, 'it went on');
        for (;;);`,
      );
      let reach: () => void = () => undefined;
      const clock = {
        after(_ms: number, reached: () => void) {
          reach = reached;
          return () => undefined;
        },
      };
      const { ended, stop, steps } = start({ port: 9 }, clock);
      await expect.poll(() => steps, { ...SOON, interval: 1 }).toEqual(['movie']);
      expect(inFolder()).not.toContain(basename(made));
      if (how === 'stop') stop();
      else reach();
      const end = await ended;
      expect(end === 'stopped' || (!end.ok && end.error.details)).toBe(
        how === 'stop' ? true : 'timeout',
      );
      expect(inFolder().sort()).toEqual([basename(made), 'program.mjs']);
    },
  );

  it('B13 stops by itself after 5 minutes', async () => {
    const panel = await panelOf({ ...FILMS, get_vod_streams: hang });
    const limits: { readonly ms: number; readonly reach: () => void }[] = [];
    let cancelled = 0;
    const clock = {
      after(ms: number, reach: () => void) {
        limits.push({ ms, reach });
        return () => {
          cancelled += 1;
        };
      },
    };
    const late = start(panel, clock);
    expect(limits.map(({ ms }) => ms)).toEqual([5 * 60_000]);
    expect(BUILD_TIMEOUT_MS).toBe(5 * 60_000);
    await expect.poll(() => actionsOf(panel).at(-1), SOON).toBe('get_vod_streams');
    limits[0]?.reach();
    expect(await late.ended).toEqual({
      ok: false,
      error: { code: 'PROVIDER_UNREACHABLE', op: 'load-category', details: 'timeout' },
    });
    expect(inFolder()).toEqual([]);
    await expect.poll(() => panel.connections().open, SOON).toBe(0);

    const early = start(await panelOf({ get_live_categories: hang }), clock);
    await expect.poll(() => early.steps, SOON).toEqual(['categories']);
    limits.at(-1)?.reach();
    expect(await early.ended).toMatchObject({ error: { op: 'load-categories' } });

    // One that ended has no limit left to reach.
    cancelled = 0;
    await start(await panelOf(FILMS), clock).ended;
    expect(cancelled).toBe(1);
  });
});

describe('what the worker has, and what it leaves', () => {
  it('B14 has no environment variable, and what it prints goes nowhere', async () => {
    vi.stubEnv('SALON_TEST_WORD', 'a word of the environment');
    const printed: string[] = [];
    const print = (text: unknown): boolean => printed.push(String(text)) > 0;
    vi.spyOn(process.stdout, 'write').mockImplementation(print);
    vi.spyOn(process.stderr, 'write').mockImplementation(print);
    const { lines } = await run(`
      console.log('printed', workerData.secrets.username.repeat(10_000));
      console.error('printed');
      const fields = { env: JSON.stringify(process.env), args: process.execArgv.length };
      parentPort.postMessage({ type: 'log', level: 'info', message: 'here', fields });
    `);
    await new Promise((resolve) => setTimeout(resolve, 50));
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    expect(lines).toEqual([{ message: 'here', fields: { env: '{}', args: 0 } }]);
    expect(printed.filter((text) => text.includes('printed'))).toEqual([]);
  });

  it.each([
    ['throws', 'throw new Error(workerData.secrets.password);'],
    ['throws nothing at all', 'throw null;'],
    ['ends without a word', 'process.exit(0);'],
    ['is not there', undefined],
  ])(
    'a worker that %s is a failed build, and its message is not repeated',
    async (_how, source) => {
      if (source === undefined) program.file = pathToFileURL(join(folder, LOGIN.username));
      const { end, lines } =
        source === undefined
          ? { end: await start({ port: 9 }).ended, lines: [] }
          : await run(source);
      // It had said no step: the categories are the first.
      expect(end).toEqual({ ok: false, error: { code: 'UNKNOWN', op: 'load-categories' } });
      expect(lines).toEqual([]);
    },
  );

  it('leaves no login in the memory of the companion, not even while it runs', async () => {
    const panel = await panelOf({ ...FILMS, get_vod_streams: hang });
    const url = (file: string) => JSON.stringify(new URL(file, import.meta.url));
    // A process of its own: this one's memory holds the words of the test. The login is made there,
    // and kept as bytes: they are not in a heap snapshot, where any string is.
    const script = join(folder, 'companion.mjs');
    writeFileSync(
      script,
      `import { randomBytes } from 'node:crypto';
      import { getHeapSnapshot } from 'node:v8';
      import { createStartBuild } from ${url('./run-build.ts')};
      import { systemClock } from ${url('./clock.ts')};
      const bytes = randomBytes(24);
      const login = () => ({
        username: bytes.toString('hex', 0, 12),
        password: bytes.toString('hex', 12),
      });
      const kept = 'a string that is kept'.toUpperCase();
      const count = async () => {
        let text = '';
        for await (const chunk of getHeapSnapshot()) text += chunk;
        const has = (word) => text.includes(word);
        return { kept: has(kept), username: has(login().username), password: has(login().password) };
      };
      const ignore = () => {};
      const startBuild = createStartBuild({ clock: systemClock, log: { info: ignore, warn: ignore } });
      const reached = Promise.withResolvers();
      const input = ${JSON.stringify({ ...inputFor(panel), ownNetworks: [] })};
      const running = startBuild({ ...input, secrets: login() }, (step) => {
        if (step === 'movie') reached.resolve();
      });
      await reached.promise;
      const during = await count();
      running.stop();
      const end = await running.ended;
      console.log(JSON.stringify({ during, end, after: await count() }), kept.length);`,
    );
    const { stdout } = await promisify(execFile)(process.execPath, [script]);
    const nothingOfIt = { kept: true, username: false, password: false };
    expect(JSON.parse(stdout.slice(0, stdout.lastIndexOf('}') + 1))).toEqual({
      during: nothingOfIt,
      end: 'stopped',
      after: nothingOfIt,
    });
  });
});

describe('B16 runs from the built bundle, where it is one file of its own', () => {
  it('two files, and the one finds the other', async () => {
    const out = mkdtempSync(join(tmpdir(), 'salon-run-build-bundle-'));
    undo.push(() => {
      rmSync(out, { recursive: true, force: true });
    });
    const config = serverConfig(false);
    const inOut = ({ output }: typeof config) => {
      const { file = '' } = Array.isArray(output) ? {} : (output ?? {});
      return { ...output, file: join(out, basename(file)) };
    };
    await bundle({ ...workerConfig, output: inOut(workerConfig) });
    const input = join(dirname(new URL(import.meta.url).pathname), 'run-build.ts');
    await bundle({ ...config, input, output: inOut(config) });
    expect(readdirSync(out).sort()).toEqual(['index-worker.mjs', 'server.mjs']);

    const server = (await import(pathToFileURL(join(out, 'server.mjs')).href)) as {
      createStartBuild: typeof createStartBuild;
    };
    const { ended } = start(await panelOf(FILMS), systemClock, server.createStartBuild);
    expect(await ended).toMatchObject({ ok: true, counts: { live: 0, movie: 2, series: 0 } });
    expect(inFolder()).toEqual([basename(partFile)]);
  });
});
