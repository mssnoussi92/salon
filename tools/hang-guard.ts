// tools/hang-guard: a test file that hangs ends the run in minutes, with its name (CHORE-FLAKE-17).
//
// Vitest's limits (a test's, a hook's) are timers in the page or the worker that runs the file. A loop
// that never ends keeps them from firing, and nothing outside waits for a file with a limit of its own:
// the browser still answers for a blocked page, so Vitest's heartbeat sees nothing either. Loading a
// page, collecting its file and reading its coverage have no limit at all. Twice a run stood still like
// that until CI's 20 minutes were up, with no word on which file it was.
//
// This reporter counts how long each running file has said nothing: a test or a hook that begins or
// ends. Past its limit it says which file, what it said last and, in the browser, where its page's code
// is and whether it still draws; then it closes the page. Vitest then fails the run and names the file,
// and the other pages finish theirs. A worker of Node's own is ended with the whole process. A test
// inside its own limit, however long, is never stopped: the file's limit goes past it.
// A page that no longer draws isn't quiet: each of its tests runs out of its time in turn, for as long
// as there are tests. Some in a row count as a hang too.
import { relative } from 'node:path';
import type { CDPSession, Page } from 'playwright';
import type { Plugin } from 'vite';
import type { Reporter, TestCase, TestModule, TestSpecification, Vitest } from 'vitest/node';

/**
 * How long a file may say nothing. When one of its tests may take longer: that test's own limit and a
 * quarter of this, for a late timer and a late word. Vitest doesn't report a hook's limit: none here is
 * above 30 s.
 */
const SILENT_MS = 120_000;
/** Time is counted in ticks that ran: a laptop that slept isn't a hang. */
const TICK_MS = 5_000;
/** Tests of one browser file that run out of their time one after the other: 90 s at the least. */
const OUT_OF_TIME = 6;
/** For what a blocked page may never answer. */
const ANSWER_MS = 5_000;

export interface HangGuardOptions {
  readonly silentMs?: number;
  readonly tickMs?: number;
  /** Where the words go; the console's error stream by default. */
  readonly say?: (text: string) => void;
  /** Ends the process: a Node worker's file, or a run that goes on after its page was closed. */
  readonly end?: () => void;
}

type ReportedHookContext = Parameters<NonNullable<Reporter['onHookStart']>>[0];

interface Running {
  readonly module: TestModule;
  /** Since it said something. */
  silentMs: number;
  /** What `silentMs` may reach. */
  limitMs: number;
  last: string;
  /** Tests out of their time since the last that wasn't. */
  outOfTime: number;
}

/** `Debugger.paused`: its places are 0-based. */
interface Paused {
  readonly callFrames: readonly {
    readonly functionName: string;
    readonly location: { readonly scriptId: string; readonly lineNumber: number };
  }[];
}

/** A page the guard can ask, attached before its files begin: a blocked one lets nobody in. */
interface Watched {
  readonly cdp: CDPSession;
  /** Script ID to its address. */
  readonly scripts: Map<string, string>;
}

/** What `answer` gives, or undefined when it fails or takes more than `ANSWER_MS`. */
async function within<T>(answer: Promise<T>): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(resolve, ANSWER_MS, undefined);
  });
  try {
    return await Promise.race([answer.catch(() => undefined), late]);
  } finally {
    clearTimeout(timer);
  }
}

async function watch(page: Page): Promise<Watched | undefined> {
  const cdp = await within(page.context().newCDPSession(page));
  if (cdp === undefined) return undefined;
  const scripts = new Map<string, string>();
  cdp.on('Debugger.scriptParsed', ({ scriptId, url }) => scripts.set(scriptId, url));
  await within(cdp.send('Debugger.enable'));
  return { cdp, scripts };
}

/** Where the page's code is, innermost first: Vitest's own timers, when the page only waits. */
async function stackOf({ cdp, scripts }: Watched, root: string): Promise<string> {
  const paused = within(new Promise<Paused>((resolve) => cdp.once('Debugger.paused', resolve)));
  await within(cdp.send('Debugger.pause'));
  const places = ((await paused)?.callFrames ?? []).map(({ functionName, location }) => {
    // The path alone, from the repository's root: no host, no query.
    const path = /^[a-z]+:\/\/[^/]*([^?#]*)/.exec(scripts.get(location.scriptId) ?? '')?.[1] ?? '?';
    const at = `${path.replace(`${root}/`, '')}:${String(location.lineNumber + 1)}`;
    return `    at ${functionName === '' ? '(no name)' : functionName} ${at}`;
  });
  // The packages' frames say nothing, unless the page is in them.
  const ours = places.filter((place) => !place.includes('/node_modules/'));
  return places.length === 0
    ? '    not found: none ran'
    : (ours.length > 0 ? ours : places).slice(0, 12).join('\n');
}

/** Nearly every browser test waits for a drawn frame: does one still come? */
async function drawing(cdp: CDPSession): Promise<string> {
  // Lets the page go on, and takes back a pause that found no code to stop.
  await within(cdp.send('Debugger.disable'));
  const answer = await within(
    cdp.send('Runtime.evaluate', {
      expression: `new Promise((resolve) => {
        const say = (what) => resolve(\`\${what}, and it is \${document.visibilityState}\`);
        requestAnimationFrame(() => say('It draws'));
        setTimeout(say, 2000, 'It draws nothing');
      })`,
      awaitPromise: true,
    }),
  );
  const said: unknown = answer?.result.value;
  return typeof said === 'string' ? said : 'It doesn’t answer: that code never ends';
}

/** What a page is at, in two lines or more. */
async function stateOf(watched: Watched | undefined, root: string): Promise<string> {
  if (watched === undefined) return '    unknown: the browser didn’t let the guard in';
  return `${await stackOf(watched, root)}\n  ${await drawing(watched.cdp)}.`;
}

/** The pages of the browser this file's project runs in; none in Node. */
const pagesOf = ({ project }: TestModule): readonly Page[] => {
  const provider = project.browser?.provider as { pages?: Map<string, Page> } | undefined;
  return [...(provider?.pages?.values() ?? [])];
};
/** The page runs this file in a frame, which Vitest names by it. */
const holds = (page: Page, moduleId: string): boolean =>
  page.frames().some((frame) => decodeURIComponent(frame.url()).includes(moduleId));

const nameOf = ({ moduleId, project }: TestModule | TestSpecification): string =>
  `${relative(project.vitest.config.root, moduleId)} (${project.name})`;
const some = (all: readonly string[]): string =>
  [
    all.length === 0 ? 'none' : all.slice(0, 5).join(', '),
    ...(all.length > 5 ? [`and ${String(all.length - 5)} more`] : []),
  ].join(' ');
const minutes = (ms: number): string =>
  ms < 60_000 ? `${String(ms / 1000)} s` : `${String(Math.round(ms / 6_000) / 10)} min`;

const NAME = 'salon-hang-guard';

export class HangGuard implements Reporter {
  readonly name = NAME;
  private readonly silentMs: number;
  private readonly tickMs: number;
  private readonly say: (text: string) => void;
  private readonly end: () => void;
  private root = '';
  /** By name: Vitest has a new `TestModule` for a file once it is read. */
  private readonly running = new Map<string, Running>();
  private readonly watched = new Map<Page, Promise<Watched | undefined>>();
  private timer: NodeJS.Timeout | undefined;
  /**
   * The files of this run still to end; one closed here counts as ended. What comes for any other is
   * late, and counts for nothing: Vitest's reports overtake each other, a file's end its last test.
   */
  private readonly left = new Set<string>();
  /** A page was closed: Vitest has the run to end, and no coverage report to make first. */
  private isGivenUp = false;
  /** Since any file said something. */
  private silentMsOfAll = 0;
  /** The longest limit a file of this run has had. */
  private longestMs = 0;

  constructor(options: HangGuardOptions = {}) {
    this.silentMs = options.silentMs ?? SILENT_MS;
    this.tickMs = options.tickMs ?? TICK_MS;
    this.say = options.say ?? ((text) => process.stderr.write(`\n${text}\n`));
    this.end = options.end ?? (() => process.exit(1));
  }

  onInit(vitest: Vitest): void {
    this.root = vitest.config.root;
  }
  onTestRunStart(files: readonly TestSpecification[]): void {
    this.running.clear();
    this.left.clear();
    for (const file of files) this.left.add(nameOf(file));
    this.isGivenUp = false;
    this.silentMsOfAll = 0;
    this.longestMs = this.silentMs;
    clearInterval(this.timer);
    this.timer = setInterval(() => void this.tick(), this.tickMs);
    this.timer.unref();
  }
  onTestRunEnd(): void {
    clearInterval(this.timer);
  }

  async onTestModuleQueued(module: TestModule): Promise<void> {
    this.heard(module, 'its file was asked for');
    // Awaited: the file goes on when the guard is in.
    await Promise.all(
      pagesOf(module).map((page) => {
        const known = this.watched.get(page) ?? watch(page);
        this.watched.set(page, known);
        return known;
      }),
    );
  }
  onTestModuleCollected(module: TestModule): void {
    const each = this.heard(module, 'its tests were read');
    // Now, and not when a test begins: one that keeps its page busy from its first line never says so.
    for (const { options } of module.children.allTests()) {
      each.limitMs = Math.max(each.limitMs, (options.timeout ?? 0) + this.silentMs / 4);
    }
    this.longestMs = Math.max(this.longestMs, each.limitMs);
  }
  onTestCaseReady(test: TestCase): void {
    this.heard(test.module, `“${test.fullName}” began`);
  }
  onTestCaseResult(test: TestCase): void {
    const { errors = [] } = test.result();
    const isOut = errors.some(({ message }) => /^(Test|Hook) timed out in/.test(message));
    const each = this.heard(
      test.module,
      `“${test.fullName}” ${isOut ? 'ran out of time' : 'ended'}`,
    );
    each.outOfTime = isOut ? each.outOfTime + 1 : 0;
  }
  onHookStart({ entity, name }: ReportedHookContext): void {
    this.heard(entity.type === 'module' ? entity : entity.module, `a ${name} began`);
  }
  onHookEnd({ entity, name }: ReportedHookContext): void {
    this.heard(entity.type === 'module' ? entity : entity.module, `a ${name} ended`);
  }
  onTestModuleEnd(module: TestModule): void {
    this.running.delete(nameOf(module));
    this.left.delete(nameOf(module));
    this.silentMsOfAll = 0;
  }

  private heard(module: TestModule, last: string): Running {
    const { outOfTime = 0, limitMs = this.silentMs } = this.running.get(nameOf(module)) ?? {};
    const now = { module, silentMs: 0, limitMs, last, outOfTime };
    if (this.left.has(nameOf(module))) this.running.set(nameOf(module), now);
    this.silentMsOfAll = 0;
    return now;
  }

  private async tick(): Promise<void> {
    const hung: Running[] = [];
    for (const each of this.running.values()) {
      each.silentMs += this.tickMs;
      const isIll = each.outOfTime >= OUT_OF_TIME && pagesOf(each.module).length > 0;
      if (isIll || each.silentMs >= each.limitMs) hung.push(each);
    }
    // All of them at once: the next tick comes while their pages are asked.
    for (const { module } of hung) {
      this.running.delete(nameOf(module));
      this.left.delete(nameOf(module));
      this.isGivenUp = true;
    }
    await Promise.all(hung.map((each) => this.closeFor(each)));
    this.silentMsOfAll += this.tickMs;
    // Nothing from any file: a page that never opened its next one, or that is closed here and that
    // Vitest still waits for. The coverage report comes after the last file, and is long.
    const limit = this.left.size > 0 || this.isGivenUp ? 2 * this.longestMs : 5 * this.silentMs;
    if (this.silentMsOfAll >= limit) await this.endAll();
  }

  /** A file that hangs: says what is known of it, and closes its page. */
  private async closeFor({ module, silentMs, limitMs, last, outOfTime }: Running): Promise<void> {
    const open = [...module.children.allTests('pending')].map((test) => `“${test.fullName}”`);
    const words = [
      `hang-guard: ${nameOf(module)} ${
        silentMs >= limitMs
          ? `has said nothing for ${minutes(silentMs)}`
          : `let ${String(outOfTime)} tests in a row run out of time`
      }.`,
      `  The last it said: ${last}.`,
      `  Tests without a result: ${some(open)}.`,
    ];
    const page = pagesOf(module).find((each) => holds(each, module.moduleId));
    if (page === undefined) {
      this.say([...words, '  No page to close: the run ends here.'].join('\n'));
      this.end();
      return;
    }
    const state = await stateOf(await this.watched.get(page), this.root);
    this.say(
      [...words, '  Its page’s code is', state, '  The page is closed: the run fails.'].join('\n'),
    );
    await within(page.close());
  }

  private async endAll(): Promise<void> {
    clearInterval(this.timer);
    const words = [
      `hang-guard: no file has said anything for ${minutes(this.silentMsOfAll)}.`,
      `  Files still to end: ${some([...this.left])}.`,
    ];
    for (const [page, watched] of this.watched) {
      if (!page.isClosed())
        words.push('  A page’s code is', await stateOf(await watched, this.root));
    }
    this.say([...words, '  The run ends here.'].join('\n'));
    this.end();
  }
}

/** Adds the guard to a run, once for all its projects, whatever `--reporter` says; not to a watch. */
export function hangGuard(options: HangGuardOptions = {}): Plugin {
  return {
    name: NAME,
    configureVitest({ vitest }) {
      const { reporters, watch: isWatching, inspector } = vitest.config;
      // By name: Vitest loads the config again for the browser's server, and this module with it.
      const isThere = reporters.some((each) => (each as { name?: unknown }).name === NAME);
      if (!isThere && !isWatching && !inspector.enabled) reporters.push(new HangGuard(options));
    },
  };
}
