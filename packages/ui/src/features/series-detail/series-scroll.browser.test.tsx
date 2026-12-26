// The series page under a finger and a wheel, in a real Chromium (BUG-SHOW-1): what the browser
// decides, and happy-dom doesn't: which scroller takes a gesture, and whether it hands it on. The
// owner went down a page opened from Search and couldn't go up again: the episodes filled the screen
// and kept every gesture. Placeholders only: made-up episodes, no provider.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page as browser } from 'vitest/browser';
import {
  addGlobalStyles,
  onScreen,
  reducedMotion,
  swipe,
  wheelOver,
} from '../../components/press.test-support.ts';
import { atRest } from '../../shell/test-support.tsx';
import {
  cached,
  chosenShow,
  season,
  settle,
  showCatalogue,
  showDetail,
  startShow,
  stopShows,
} from './test-support.tsx';

type Hand = 'finger' | 'wheel';

beforeAll(async () => {
  addGlobalStyles();
  await reducedMotion(true);
});
afterEach(() => {
  stopShows();
  document.documentElement.removeAttribute('data-ui');
});

const foot = (): number => document.documentElement.scrollHeight - innerHeight;

/** One gesture over the middle of the screen, where the episodes are once one has gone down. */
async function move(by: Hand, towards: 'down' | 'up'): Promise<void> {
  const [from, to] = towards === 'down' ? [0.8, 0.3] : [0.3, 0.8];
  if (by === 'finger') await swipe(onScreen(0.6, from), onScreen(0.6, to));
  else await wheelOver(onScreen(0.6, 0.5), towards === 'down' ? 400 : -400);
  await atRest();
}

/** Gestures one way until `isThere`, however many a busy machine takes; the test's own limit ends them. */
async function until(
  by: Hand,
  towards: 'down' | 'up',
  isThere: () => boolean,
  signal: AbortSignal,
): Promise<void> {
  while (!isThere() && !signal.aborted) await move(by, towards);
}

describe('down the series page and up again (BUG-SHOW-1)', () => {
  for (const [what, uiMode, width, height, by] of [
    ['the phone', 'touch', 412, 760, 'finger'],
    ['the Fold unfolded', 'touch', 884, 700, 'finger'],
    ['the laptop', 'desktop', 1366, 620, 'wheel'],
  ] as const) {
    // 40 episodes at most lie in the page's flow; a longer season scrolls in a box of its own.
    for (const count of [10, 40, 60]) {
      it(`${what}, ${String(count)} episodes: a ${by} goes to the end and back to the top`, async ({
        signal,
      }) => {
        await browser.viewport(width, height);
        document.documentElement.setAttribute('data-ui', uiMode);
        const catalogue = showCatalogue();
        catalogue.seriesDetail.mockResolvedValue(cached(showDetail('42', season(1, count))));
        const s = await startShow({ uiMode, catalogue });
        await s.choose(chosenShow('42'));
        await settle();
        await atRest();
        window.scrollTo({ top: 0, behavior: 'instant' });
        const lists = s.host.querySelectorAll<HTMLElement>('[role="list"]');
        const list = lists.item(lists.length - 1).parentElement;
        if (list === null) throw new Error('no episodes');
        expect(foot()).toBeGreaterThan(50);

        await until(by, 'down', () => scrollY >= foot() - 1, signal);
        expect(scrollY).toBeGreaterThanOrEqual(foot() - 1);

        await until(by, 'up', () => scrollY === 0 && list.scrollTop === 0, signal);
        expect(list.scrollTop).toBe(0);
        expect(scrollY).toBe(0);
      }, 90_000);
    }
  }
});
