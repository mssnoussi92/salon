// tools/hang-guard (CHORE-FLAKE-17): what it says and does when a file goes quiet, on a run that is
// made up (no browser: Vitest's own words, the page and its debugger are stand-ins), and once on a
// real Vitest with a test that loops for ever. The browser's side was shown on a page that loops
// (the pull request has its words).
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Reporter, TestCase, TestModule, Vitest } from 'vitest/node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HangGuard, hangGuard } from './hang-guard.ts';

const ROOT = '/repo';
const FILE = `${ROOT}/packages/ui/src/loop.browser.test.tsx`;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

type Answer = (method: string) => Promise<unknown>;

/** A page that runs `FILE` in a frame, and its debugger: `stack` is where its code is, if it runs. */
function pageOf({ stack, answer }: { stack?: readonly string[]; answer?: Answer } = {}) {
  const said = new Map<string, (event: unknown) => void>();
  const listen = (event: string, fn: (event: never) => void): void =>
    void said.set(event, fn as (event: unknown) => void);
  const send = vi.fn((method: string): Promise<unknown> => {
    if (answer !== undefined) return answer(method);
    if (method === 'Debugger.enable') {
      const url = `http://localhost:63315${FILE}?import&browserv=1`;
      said.get('Debugger.scriptParsed')?.({ scriptId: '7', url });
      const vitest = 'http://localhost:63315/node_modules/.vite/vitest/deps/plugins.js';
      said.get('Debugger.scriptParsed')?.({ scriptId: '8', url: vitest });
    }
    if (method === 'Debugger.pause' && stack !== undefined) {
      const callFrames = stack.map((functionName, i) => ({
        functionName,
        location: { scriptId: functionName === 'runTest' ? '8' : '7', lineNumber: 8 + i },
      }));
      said.get('Debugger.paused')?.({ callFrames });
    }
    if (method === 'Runtime.evaluate') {
      return stack === undefined
        ? Promise.resolve({ result: { value: 'It draws nothing, and it is hidden' } })
        : new Promise(() => undefined);
    }
    return Promise.resolve({});
  });
  let closed = false;
  return {
    send,
    frames: () => [{ url: () => `http://localhost:63315/?iframeId=${encodeURIComponent(FILE)}` }],
    context: () => ({
      newCDPSession: () => Promise.resolve({ on: listen, once: listen, send }),
    }),
    isClosed: () => closed,
    close: vi.fn(() => {
      closed = true;
      return Promise.resolve();
    }),
  };
}

/** A run of one file or more, in the browser when there is a page; a tick a second, 10 s of silence. */
function runOf(page?: ReturnType<typeof pageOf>, silentMs = 10_000, files = 1) {
  const vitest = { config: { root: ROOT, watch: false } };
  const project = {
    name: page === undefined ? 'core' : 'ui-layout',
    vitest,
    ...(page === undefined ? {} : { browser: { provider: { pages: new Map([['1', page]]) } } }),
  };
  const pending: TestCase[] = [];
  // Vitest gives a new object for the same file at each step.
  const module = (): TestModule =>
    ({
      type: 'module',
      moduleId: FILE,
      project,
      children: { allTests: () => pending },
    }) as unknown as TestModule;
  const test = (fullName: string, message?: string, timeout = 5_000): TestCase =>
    ({
      type: 'test',
      fullName,
      options: { timeout },
      module: module(),
      result: () => ({ errors: message === undefined ? undefined : [{ message }] }),
    }) as unknown as TestCase;
  const words: string[] = [];
  const end = vi.fn();
  const guard = new HangGuard({
    silentMs,
    tickMs: 1_000,
    say: (text) => words.push(text),
    end,
  });
  guard.onInit(vitest as unknown as Vitest);
  const others = Array.from({ length: files - 1 }, (_, i) => ({
    moduleId: `${ROOT}/${String(i)}.test.ts`,
    project,
  }));
  guard.onTestRunStart([module(), ...others] as unknown as Parameters<
    HangGuard['onTestRunStart']
  >[0]);
  return { guard, module, test, pending, words, end };
}
const seconds = (n: number): Promise<unknown> => vi.advanceTimersByTimeAsync(n * 1_000);

describe('a file that goes quiet in the browser', () => {
  it('is named, with its last word, what is open and where its page’s code is; its page is closed', async () => {
    const page = pageOf({ stack: ['spin', '', 'runTest'] });
    const { guard, module, test, pending, words, end } = runOf(page);
    await guard.onTestModuleQueued(module());
    guard.onTestModuleCollected(module());
    guard.onTestCaseReady(test('waits a little'));
    guard.onTestCaseResult(test('waits a little'));
    pending.push(...['loops', 'b', 'c', 'd', 'e', 'f', 'g'].map((name) => test(name)));
    await seconds(9);
    expect(words).toEqual([]);
    // Blocked, it never says whether it draws: 5 s.
    await seconds(1 + 5);
    expect(words).toEqual([
      [
        'hang-guard: packages/ui/src/loop.browser.test.tsx (ui-layout) has said nothing for 10 s.',
        '  The last it said: “waits a little” ended.',
        '  Tests without a result: “loops”, “b”, “c”, “d”, “e” and 2 more.',
        '  Its page’s code is',
        // No host and no query; Vitest's own frames are left out.
        '    at spin packages/ui/src/loop.browser.test.tsx:9',
        '    at (no name) packages/ui/src/loop.browser.test.tsx:10',
        '  It doesn’t answer: that code never ends.',
        '  The page is closed: the run fails.',
      ].join('\n'),
    ]);
    expect(page.close).toHaveBeenCalledOnce();
    // Vitest ends the run by itself.
    expect(end).not.toHaveBeenCalled();
    guard.onTestModuleEnd(module());
    guard.onTestRunEnd();
    await seconds(100);
    expect(words).toHaveLength(1);
    expect(end).not.toHaveBeenCalled();
  });

  it('is asked before it begins: the debugger is in when its page is let go on, once for each page', async () => {
    const page = pageOf();
    const { guard, module } = runOf(page);
    await guard.onTestModuleQueued(module());
    await guard.onTestModuleQueued(module());
    expect(page.send.mock.calls).toEqual([['Debugger.enable']]);
  });

  it('counts as hung too when its tests run out of their time one after the other', async () => {
    const page = pageOf();
    const { guard, module, test, words } = runOf(page);
    const late = 'Test timed out in 15000ms.\nIf this is a long-running test, pass a timeout value';
    const ends = async (name: string, message?: string): Promise<void> => {
      guard.onTestCaseReady(test(name));
      await seconds(2);
      guard.onTestCaseResult(test(name, message));
    };
    await guard.onTestModuleQueued(module());
    for (let i = 0; i < 5; i += 1) await ends('late', late);
    // One that ends, or that fails for another reason: the page still works.
    await ends('wrong', 'expected 1 to be 2');
    for (let i = 0; i < 5; i += 1) await ends('late', late);
    await seconds(1);
    expect(words).toEqual([]);
    await ends('late', late);
    await seconds(1 + 5);
    expect(words).toEqual([
      [
        'hang-guard: packages/ui/src/loop.browser.test.tsx (ui-layout) let 6 tests in a row run out of time.',
        '  The last it said: “late” ran out of time.',
        '  Tests without a result: none.',
        '  Its page’s code is',
        '    not found: none ran',
        '  It draws nothing, and it is hidden.',
        '  The page is closed: the run fails.',
      ].join('\n'),
    ]);
    expect(page.close).toHaveBeenCalledOnce();
  });

  it('says that a page waits, when no code runs', async () => {
    const page = pageOf();
    const { guard, module, words } = runOf(page);
    await guard.onTestModuleQueued(module());
    await seconds(10 + 5);
    expect(words.join()).toContain('not found: none ran\n  It draws nothing');
    expect(page.close).toHaveBeenCalledOnce();
  });

  it('is closed even when the browser never answers', async () => {
    const page = pageOf({ answer: () => new Promise(() => undefined) });
    const { guard, module, words } = runOf(page, 60_000);
    void guard.onTestModuleQueued(module());
    // Three questions, 5 s each, then given up.
    await seconds(60 + 3 * 5);
    expect(words).toHaveLength(1);
    expect(page.close).toHaveBeenCalledOnce();
  });
});

it('a file that says something now and then goes on, whatever its length', async () => {
  const page = pageOf();
  const { guard, module, test, words } = runOf(page);
  await guard.onTestModuleQueued(module());
  const hook = { entity: module(), name: 'beforeAll' };
  const steps: (() => void)[] = [
    () => guard.onTestModuleCollected(module()),
    () => guard.onHookStart(hook as unknown as Parameters<HangGuard['onHookStart']>[0]),
    () => guard.onHookEnd(hook as unknown as Parameters<HangGuard['onHookEnd']>[0]),
    () => guard.onTestCaseReady(test('one')),
    () => guard.onTestCaseResult(test('one')),
  ];
  for (const step of steps) {
    await seconds(9);
    step();
  }
  await seconds(9);
  guard.onTestModuleEnd(module());
  await seconds(9);
  expect(words).toEqual([]);
});

it('a test inside its own limit is never stopped, however long that is', async () => {
  const page = pageOf();
  const { guard, module, test, pending, words, end } = runOf(page);
  await guard.onTestModuleQueued(module());
  pending.push(test('short'), test('long', undefined, 40_000), test('last'));
  guard.onTestModuleCollected(module());
  guard.onTestCaseReady(test('short'));
  guard.onTestCaseResult(test('short'));
  // The long one keeps its page busy: nobody hears that it began.
  await seconds(42);
  // Not by the limit of the whole run either.
  expect([words, page.close.mock.calls, end.mock.calls]).toEqual([[], [], []]);
  // It had to end at 40 s: a quarter of the guard's own limit later, it hangs.
  await seconds(1 + 5);
  expect(words[0]).toContain('has said nothing for 43 s.\n  The last it said: “short” ended.');
  expect(page.close).toHaveBeenCalledOnce();
  // Vitest gets as long again to end the run by itself.
  await seconds(84 - 48);
  expect(end).not.toHaveBeenCalled();
  await seconds(1 + 5);
  expect(end).toHaveBeenCalledOnce();
});

it('a file that has ended stays so when a test’s result comes after its end', async () => {
  const { guard, module, test, words, end } = runOf(undefined, 10_000, 2);
  await guard.onTestModuleQueued(module());
  guard.onTestCaseReady(test('last'));
  guard.onTestModuleEnd(module());
  guard.onTestCaseResult(test('last'));
  // The other file, which hasn't begun, has its own limit.
  await seconds(19);
  expect([words, end.mock.calls]).toEqual([[], []]);
});

it('a file that goes quiet in Node ends the run: its worker can’t be asked', async () => {
  const { guard, module, words, end } = runOf();
  await guard.onTestModuleQueued(module());
  await seconds(10);
  expect(words[0]).toContain(
    'packages/ui/src/loop.browser.test.tsx (core) has said nothing for 10 s.',
  );
  expect(end).toHaveBeenCalledOnce();
});

describe('a run where no file says anything', () => {
  it('ends, with the files it still waits for', async () => {
    const { words, end } = runOf();
    await seconds(19);
    expect(end).not.toHaveBeenCalled();
    await seconds(1);
    expect(words).toEqual([
      [
        'hang-guard: no file has said anything for 20 s.',
        '  Files still to end: packages/ui/src/loop.browser.test.tsx (core).',
        '  The run ends here.',
      ].join('\n'),
    ]);
    expect(end).toHaveBeenCalledOnce();
  });

  it('ends soon when Vitest still waits for a page that was closed', async () => {
    const page = pageOf();
    const { guard, module, words, end } = runOf(page);
    await guard.onTestModuleQueued(module());
    await seconds(20);
    expect(page.close).toHaveBeenCalledOnce();
    expect(words[1]).toContain('no file has said anything for 20 s.\n  Files still to end: none.');
    expect(end).toHaveBeenCalledOnce();
  });

  it('says where each page is, when the last file has ended and the run hasn’t', async () => {
    const page = pageOf({ stack: ['collect'] });
    const { guard, module, words, end } = runOf(page);
    await guard.onTestModuleQueued(module());
    guard.onTestModuleEnd(module());
    // The coverage report: longer, and still with an end.
    await seconds(49);
    expect(end).not.toHaveBeenCalled();
    await seconds(1 + 5);
    expect(words[0]).toContain('Files still to end: none.\n  A page’s code is\n    at collect ');
    expect(end).toHaveBeenCalledOnce();
  });
});

describe('hangGuard()', () => {
  const addedTo = (config: object, times = 1): number => {
    const reporters: Reporter[] = [{}];
    const vitest = {
      config: { watch: false, inspector: { enabled: false }, reporters, ...config },
    };
    for (let i = 0; i < times; i += 1) {
      const { configureVitest } = hangGuard();
      if (typeof configureVitest !== 'function') throw new Error('no hook');
      configureVitest.call(
        {} as never,
        { vitest } as unknown as Parameters<typeof configureVitest>[0],
      );
    }
    return reporters.length - 1;
  };

  it('adds the guard once, whatever the number of projects', () => {
    expect(addedTo({}, 6)).toBe(1);
  });

  it('leaves a watch and a debugger’s run alone', () => {
    expect(addedTo({ watch: true })).toBe(0);
    expect(addedTo({ inspector: { enabled: true } })).toBe(0);
  });

  it('ends a real run with the name of the test file that loops', { timeout: 90_000 }, async () => {
    vi.useRealTimers();
    const folder = mkdtempSync(join(tmpdir(), 'salon-hang-'));
    try {
      const guard = fileURLToPath(new URL('./hang-guard.ts', import.meta.url));
      writeFileSync(join(folder, 'loop.test.js'), `it('loops for ever', () => { for (;;); });`);
      // Its worker has twice `silentMs` to start: 10 s, where a core with eight busy processes took
      // 2.7 s. The test's own limit is short, or the guard would wait for that.
      writeFileSync(
        join(folder, 'vitest.config.mjs'),
        `import { hangGuard } from ${JSON.stringify(guard)};
        export default {
          plugins: [hangGuard({ silentMs: 5_000, tickMs: 100 })],
          test: { projects: [{ test: { name: 'one', globals: true, testTimeout: 1_000 } }] },
        };`,
      );
      const vitest = fileURLToPath(new URL('../node_modules/vitest/vitest.mjs', import.meta.url));
      const run = spawn(process.execPath, [vitest, 'run', '--root', folder], { cwd: folder });
      let said = '';
      run.stderr.on('data', (chunk: Buffer) => (said += chunk.toString()));
      const code = await new Promise((resolve) => run.once('exit', resolve));
      expect(said).toContain('hang-guard: loop.test.js (one) has said nothing for 5 s.');
      expect(code).toBe(1);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
