// What the shell's and the features' tests share about lazy screens (CHORE-FLAKE-9): the one
// `settle()`, and the warm-up that loads a file's screen chunks before its tests. Imported by tests
// only.
//
// A screen's chunk loads on its route's first `import()` (03 §3.4.9). The first import in a test
// file is cold: Vitest fetches, transforms and runs the chunk and everything it imports. Under the
// coverage run on a loaded machine that took over a second, longer than `settle()` waited (Vitest's
// default 1 s), and the file's first test failed with "Error: loading" (CHORE-FLAKE-8, -9). Now the
// cold imports run before the tests, in a hook with a limit of its own, and every route's import
// in the tests answers from the module cache. The tests still open each screen through its route.
import { act } from 'preact/test-utils';
import { beforeAll, vi } from 'vitest';

const tick = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

/**
 * How long `settle()` waits for a screen still loading. A warm chunk takes a few milliseconds; this
 * is the margin for a machine running the whole suite, kept under the 5 s test limit, so a screen
 * that never loads still fails with "loading".
 */
const SCREEN_WAIT = { timeout: 4_000, interval: 20 };

/**
 * Lets promises settle and Preact render, and waits for a screen whose lazy chunk is still loading
 * (`aria-busy` on the shell's `<main>`).
 */
export async function settle(): Promise<void> {
  await tick();
  await vi.waitFor(() => {
    if (document.querySelector('main[aria-busy="true"]') !== null) throw new Error('loading');
  }, SCREEN_WAIT);
  await tick();
}

const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/**
 * A transition or an animation still to end by itself: not a spinner's, which never does, nor one
 * that has ended and stays listed because it keeps its last state (`forwards`: the spinner's own
 * late start, CHORE-FORM-17).
 */
const ends = (each: Animation): boolean =>
  each.playState !== 'finished' &&
  Number.isFinite(Number(each.effect?.getComputedTiming().endTime));

/**
 * In a real browser: waits until nothing moves any more. What was rendered is drawn, and every
 * transition it started has ended, however long this machine takes for a frame. A wait in
 * milliseconds is over too soon on a busy one: a transition's time starts with its first frame
 * (CHORE-FORM-16: 300 ms after the key, the header's slide hadn't begun).
 */
export async function atRest(): Promise<void> {
  await settle();
  for (;;) {
    // The render's frame, then the one of what it measured (a resize observer, a shift).
    for (let i = 0; i < 3; i += 1) await frame();
    // eslint-disable-next-line compat/compat -- the tests' own Chromium has it (84), not the floor's
    const moving = document.getAnimations().filter(ends);
    if (moving.length === 0) break;
    await Promise.allSettled(moving.map((each) => each.finished));
  }
  await settle();
}

/**
 * The warm-up's limit: every chunk named, cold, with the whole suite running beside it (in a real
 * Chromium too, where each module is a request to Vite). The work is legitimately slow, so it has
 * the `tools` project's 30 s.
 */
const WARM_UP_MS = 30_000;

/**
 * Registers a `beforeAll` in the test file being collected that loads `chunks` (and the English
 * catalogue, which every shell's `createI18n` loads, and touch's frame and the laptop's, which every
 * screen waits for there) once, before the file's tests. A feature's
 * test support calls it at its top level with the chunks its tests open, so every test file that
 * imports the support gets the warm-up; a second registration in the same file loads from cache.
 */
export function warmUp(...chunks: readonly (() => Promise<unknown>)[]): void {
  beforeAll(async () => {
    await Promise.all([
      import('../i18n/en.ts'),
      import('./touch/touch-stage.tsx'),
      import('./desktop/desktop-stage.tsx'),
      ...chunks.map((load) => load()),
    ]);
  }, WARM_UP_MS);
}

/** An upright phone: no width that a query asks for (happy-dom's window is a tablet's). */
export function phone(): void {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}
