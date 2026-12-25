// Diagnostics on the TV layout without an arrow (CHORE-SCREEN-20), in a real Chromium with the real
// stylesheets and the browser's own touches, wheel and mouse. From the owner's test: their TV's
// browser moves a cursor or sends touches, no arrow reaches the page, and what was under the first
// screen, Test the keys included, was out of reach. The other pages move by the same code
// (shell/pointer-scroll.ts, tracks/page-scroll.ts). Placeholders only.
import { appError } from '@salon/core/domain';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page as browser } from 'vitest/browser';
import {
  addGlobalStyles,
  dragTo,
  letGo,
  mouse,
  onScreen,
  placeOn,
  pressDown,
  swipe,
  wheelOver,
} from '../../components/press.test-support.ts';
import { EDGE_STEP_MS, EDGE_WAIT_MS } from '../../shell/pointer-scroll.ts';
import { atRest } from '../../shell/test-support.tsx';
import { fr } from '../../i18n/fr.ts';
import styles from './diagnostics.module.css';
import { startDiagnostics, stopDiagnostics, type DiagnosticsHarness } from './test-support.tsx';

beforeAll(addGlobalStyles);
afterEach(async () => {
  // Off the edges, for the next page.
  await mouse('mouseMoved', placeOn(document.documentElement));
  stopDiagnostics();
});

const SIZES = [
  [1920, 1080],
  [960, 540],
] as const;

/** What moves. */
function moved(page: DiagnosticsHarness): HTMLElement {
  const found = page.host.querySelector<HTMLElement>(`.${styles.page ?? 'none'}`);
  if (found === null) throw new Error('no page');
  return found;
}

const top = (page: DiagnosticsHarness): number => moved(page).getBoundingClientRect().top;
const bottom = (page: DiagnosticsHarness): number => moved(page).getBoundingClientRect().bottom;

/** The Errors tab, the last of the row over the log. */
function tab(page: DiagnosticsHarness): Element {
  const found = page.host.querySelector('[data-focus-id$="/errors"]');
  if (found === null) throw new Error('no Errors tab');
  return found;
}

/** The first screen holds the whole of it. */
function expectOnScreen(element: Element): void {
  const box = element.getBoundingClientRect();
  expect(box.top).toBeGreaterThanOrEqual(-0.5);
  expect(box.bottom).toBeLessThanOrEqual(window.innerHeight + 0.5);
}

async function start(width: number, height: number): Promise<DiagnosticsHarness> {
  await browser.viewport(width, height);
  const page = await startDiagnostics({
    uiMode: 'tv',
    locale: 'fr-FR',
    before: (service) => {
      for (let i = 0; i < 20; i += 1) {
        service.recordError(appError('PROVIDER_DOWN', 'load-category'));
      }
    },
  });
  await atRest();
  return page;
}

/** The wheel, over the page's margin, until the page has no more. */
async function toTheEnd(): Promise<void> {
  await wheelOver(onScreen(0.95, 0.5), 4_000);
  await atRest();
}

describe('TV: Diagnostics without an arrow', () => {
  for (const [width, height] of SIZES) {
    describe(`${String(width)} × ${String(height)}`, () => {
      it('Test the keys is in sight as the page opens, over the facts; a tap opens it', async () => {
        const page = await start(width, height);
        const button = page.button(fr['diagnostics.test']);
        expectOnScreen(button);
        const facts = page.host.querySelector('main dl');
        expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(
          facts?.getBoundingClientRect().top ?? 0,
        );
        const place = placeOn(button);
        await pressDown('finger', place);
        await letGo('finger', place);
        await atRest();
        expect(page.dialog()).not.toBeNull();
        // Nothing moves under a dialog.
        await swipe(onScreen(0.05, 0.8), onScreen(0.05, 0.3));
        await wheelOver(onScreen(0.05, 0.5), 300);
        await atRest();
        expect(top(page)).toBe(0);
      });

      it('a finger drags the page to its end and back, and presses nothing', async () => {
        const page = await start(width, height);
        const button = page.button(fr['diagnostics.test']);
        const from = placeOn(button);
        // From a button: the page follows the finger to the px, and the lift isn't a click.
        await pressDown('finger', from);
        const step = -height * 0.05;
        await dragTo(from, { x: from.x, y: from.y + step });
        await atRest();
        expect(top(page)).toBeCloseTo(step, 0);
        await letGo('finger', { x: from.x, y: from.y + step });
        await atRest();
        expect(top(page)).toBeCloseTo(step, 0);
        expect(page.dialog()).toBeNull();
        // In long strokes, to the page's end and not further.
        for (let i = 0; i < 2; i += 1) await swipe(onScreen(0.95, 0.9), onScreen(0.95, 0.1));
        expect(bottom(page)).toBeCloseTo(window.innerHeight, 0);
        expectOnScreen(tab(page));
        for (let i = 0; i < 2; i += 1) await swipe(onScreen(0.95, 0.1), onScreen(0.95, 0.9));
        expect(top(page)).toBe(0);
      });

      it.each([
        ['down', 0.05, 0.8],
        ['across', 0.6, 0.3],
      ])('a tap right after a flick %s is a press (CHORE-FLAKE-22)', async (_way, x, y) => {
        const page = await start(width, height);
        const from = onScreen(0.05, 0.3);
        const to = onScreen(x, y);
        // Lifted while it moves, unlike `swipe`.
        await pressDown('finger', from);
        await dragTo(from, to);
        await letGo('finger', to);
        const place = placeOn(page.button(fr['diagnostics.test']));
        await pressDown('finger', place);
        await letGo('finger', place);
        await atRest();
        expect(page.dialog()).not.toBeNull();
      });

      it('the wheel moves it by its own px; the next arrow goes on from the focus', async () => {
        const page = await start(width, height);
        await wheelOver(onScreen(0.5, 0.5), 100);
        await atRest();
        expect(top(page)).toBeCloseTo(-100, 0);
        await toTheEnd();
        expect(bottom(page)).toBeCloseTo(window.innerHeight, 0);
        // The focus stayed on Show report, out of the screen: Down shows where it goes.
        expect(page.focused()).toBe('report');
        page.press('up');
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
        await atRest();
        // Nowhere to go, but it shows again.
        expect(top(page)).toBe(0);
        expect(page.focused()).toBe('report');
        await toTheEnd();
        page.press('down');
        await atRest();
        expect(page.focused()).toBe('formats.list');
        if (document.activeElement === null) throw new Error('nothing focused');
        expectOnScreen(document.activeElement);
      });

      it('the log under the finger or the wheel turns to its end, then the page goes on', async () => {
        const page = await start(width, height);
        await toTheEnd();
        await page.click(tab(page));
        await atRest();
        // The log is longer than the empty line it replaces: the rest of it comes the same way.
        await toTheEnd();
        const list = document.querySelector('[data-focus-id$="/log.errors"]');
        const box = list?.parentElement;
        if (list === null || box === null || box === undefined) throw new Error('no log');
        const rows = (): number =>
          list.getBoundingClientRect().top - box.getBoundingClientRect().top;
        const first = rows();
        const still = top(page);
        const middle = placeOn(box);
        await swipe(middle, { x: middle.x, y: middle.y - height * 0.25 });
        // As far as the finger, by whole rows.
        expect(first - rows()).toBeGreaterThan(height * 0.15);
        expect(first - rows()).toBeLessThanOrEqual(height * 0.25 + 0.5);
        await wheelOver(middle, -300);
        await atRest();
        expect(rows()).toBeCloseTo(first, 0);
        expect(top(page)).toBeCloseTo(still, 0);
        await swipe(middle, { x: middle.x, y: middle.y + height * 0.25 });
        expect(rows()).toBeCloseTo(first, 0);
        expect(top(page)).toBeCloseTo(still + height * 0.25, 0);
      });

      it('the cursor held at the lower edge makes it glide to its end; at the upper, back', async () => {
        const page = await start(width, height);
        await mouse('mouseMoved', onScreen(0.5, 0.5));
        // One that only passes the edge moves nothing.
        await mouse('mouseMoved', onScreen(0.5, 0.99));
        await mouse('mouseMoved', onScreen(0.5, 0.6));
        page.clock.advance(EDGE_WAIT_MS);
        expect(top(page)).toBe(0);
        // Held there: a step at a time, until a key.
        await mouse('mouseMoved', onScreen(0.5, 0.99));
        page.clock.advance(EDGE_WAIT_MS);
        await atRest();
        const first = top(page);
        expect(first).toBeLessThan(0);
        page.clock.advance(EDGE_STEP_MS);
        await atRest();
        expect(top(page)).toBeCloseTo(2 * first, 0);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
        page.clock.advance(EDGE_STEP_MS);
        await atRest();
        expect(top(page)).toBeCloseTo(2 * first, 0);
        for (const [edge, end] of [
          [0.99, () => expect(bottom(page)).toBeCloseTo(window.innerHeight, 0)],
          [0.01, () => expect(top(page)).toBe(0)],
        ] as const) {
          await mouse('mouseMoved', onScreen(0.5, 0.5));
          await mouse('mouseMoved', onScreen(0.5, edge));
          page.clock.advance(EDGE_WAIT_MS);
          for (let i = 0; i < 60; i += 1) page.clock.advance(EDGE_STEP_MS);
          await atRest();
          end();
        }
      });
    });
  }
});
