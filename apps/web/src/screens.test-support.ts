// The UI's lazy chunks, loaded before the root's tests (CHORE-FLAKE-9), and the name of the screen that
// shows. Imported by tests only.
//
// Each screen of @salon/ui is a lazy chunk that loads on its route's first `import()` (03 §3.4.9).
// The first import in a test file is cold: Vitest fetches, transforms and runs the chunk and what
// it imports (in a real Chromium, one request to Vite per module). With the whole suite running
// on a loaded machine that took over a second, longer than a screen's wait (Vitest's 1 s), and
// the first test in the file to open that screen failed. The warm-up makes those imports before
// the tests, in a hook with a limit of its own; the tests still open every screen through the
// app's routes, whose `import()` then answers from the module cache (the same files, so the same
// modules).
import { beforeAll } from 'vitest';

/**
 * What @salon/ui loads lazily: screens, the switcher, the header’s stand-in, the catalogues; and
 * the root's own part that Settings waits for (CHORE-SIZE-17).
 */
const CHUNKS = import.meta.glob([
  '../../../packages/ui/src/features/*/*-screen.tsx',
  '../../../packages/ui/src/features/{live/tv-live,browse/tv-browse}.tsx',
  '../../../packages/ui/src/features/accounts/switcher.tsx',
  '../../../packages/ui/src/shell/header/coming-soon.tsx',
  '../../../packages/ui/src/i18n/{en,fr}.ts',
  './data-privacy.ts',
]);

/**
 * The warm-up's limit: every chunk, cold, with the whole suite running beside it. The work is
 * legitimately slow, so it has the `tools` project's 30 s.
 */
const WARM_UP_MS = 30_000;

/** Registers a `beforeAll` in the calling test file that loads every chunk once. */
export function warmUpScreens(): void {
  beforeAll(async () => {
    const loads = Object.values(CHUNKS);
    // A moved folder would leave the warm-up empty, and the tests cold again.
    if (loads.length === 0) throw new Error('no chunk found to load');
    await Promise.all(loads.map((load) => load()));
  }, WARM_UP_MS);
}

/** The welcome (US-01), whose title is the hour's greeting. */
export const WELCOME = 'Welcome';

/**
 * The screen's name. Some say theirs on the wall, or the wall says something else there (a film's name, an
 * account's, the greeting): the page has it. Without the marks that isolate a provider's name (i18n/bidi.ts).
 */
export function screenName(): string | undefined {
  const named = [...document.querySelectorAll('#app main section[aria-label]')]
    .map((section) => section.getAttribute('aria-label') ?? '')
    .find((name) => /^(Home|Accounts|Account check)$/.test(name));
  const title = document.querySelector('#app h1')?.textContent?.replace(/[\u2068\u2069]/g, '');
  if (named !== undefined) return named;
  return title !== undefined && /^Good (morning|afternoon|evening)$/.test(title) ? WELCOME : title;
}
