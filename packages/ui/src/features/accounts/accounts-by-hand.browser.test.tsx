// The accounts on the TV layout without an arrow (CHORE-SCREEN-20), in a real Chromium with the
// real stylesheets and the browser's own touches and mouse: the page is as tall as the screen and its
// list turns by itself, under a finger and with the cursor held at the screen's edge. Content
// languages has the same list and the same hook. Placeholders only.
import { afterEach, beforeAll, expect, it } from 'vitest';
import { page as browser } from 'vitest/browser';
import {
  addGlobalStyles,
  mouse,
  onScreen,
  placeOn,
  swipe,
} from '../../components/press.test-support.ts';
import { EDGE_STEP_MS, EDGE_WAIT_MS } from '../../shell/pointer-scroll.ts';
import { atRest } from '../../shell/test-support.tsx';
import { manualClock } from '../player/test-support.tsx';
import { account, fakeAccounts, startAccounts, stopAccounts } from './test-support.tsx';

beforeAll(addGlobalStyles);
afterEach(async () => {
  await mouse('mouseMoved', onScreen(0.5, 0.5));
  stopAccounts();
});

for (const [width, height] of [
  [1920, 1080],
  [960, 540],
] as const) {
  it(`${String(width)} × ${String(height)}: twenty accounts, by a finger, then by the cursor`, async () => {
    await browser.viewport(width, height);
    const clock = manualClock();
    const saved = Array.from({ length: 20 }, (_, i) =>
      account(i + 1, { nickname: `Account ${String(i + 1)}`, isActive: i === 0 }),
    );
    const page = await startAccounts(fakeAccounts(saved), { uiMode: 'tv', locale: 'fr-FR', clock });
    await atRest();
    const list = page.host.querySelector('main ul[role="list"]');
    const box = list?.parentElement;
    if (list === null || box === null || box === undefined) throw new Error('no list');
    const rows = (): DOMRect => list.getBoundingClientRect();
    const first = rows().top;
    const middle = placeOn(box);
    await swipe(middle, { x: middle.x, y: middle.y - height * 0.25 });
    expect(first - rows().top).toBeGreaterThan(height * 0.1);
    expect(first - rows().top).toBeLessThanOrEqual(height * 0.25 + 0.5);
    // The lift pressed no row.
    expect(page.path()).toBe('/accounts');
    expect(page.dialog()).toBeNull();
    for (const [edge, shown] of [
      [
        0.99,
        () => expect(rows().bottom).toBeLessThanOrEqual(box.getBoundingClientRect().bottom + 1),
      ],
      [0.01, () => expect(rows().top).toBeCloseTo(first, 0)],
    ] as const) {
      await mouse('mouseMoved', onScreen(0.5, 0.5));
      await mouse('mouseMoved', onScreen(0.5, edge));
      clock.advance(EDGE_WAIT_MS);
      for (let i = 0; i < 60; i += 1) clock.advance(EDGE_STEP_MS);
      await atRest();
      shown();
    }
  });
}
