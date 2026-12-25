// Diagnostics with keys in a real Chromium with the real stylesheets (US-52a review): the page
// moves with the focus (TV: one transform; the desktop by keys: the window scrolls) from places
// measured outside `reveal`. They were measured on the first render only, so once the Keys tab's
// list took the place of the Timings tab's empty line, its rows had no measured place, the page's
// end was stale, and Down into the list left the focus under the screen's bottom. happy-dom lays
// nothing out, so diagnostics.test.tsx checks the page's contents and this file its boxes.
// The owner's first visit: a fresh login, nothing played yet. Then the device report (US-52b): what
// one picture must hold is on one screen. Placeholders only. The page moved without the arrows is
// diagnostics-by-hand.browser.test.tsx's.
import { appError } from '@salon/core/domain';
import type { InputAction, UiMode } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page as browser } from 'vitest/browser';
import { atRest } from '../../shell/test-support.tsx';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import { REFRESH_MS } from './diagnostics-model.ts';
import styles from './diagnostics.module.css';
import { startDiagnostics, stopDiagnostics, type DiagnosticsHarness } from './test-support.tsx';

beforeAll(() => {
  // The global stylesheet (`@salon/ui/styles.css`, its four parts in its order), ahead of the CSS
  // Modules as the composition root has it; Vite injects the modules themselves.
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
});
afterEach(() => {
  stopDiagnostics();
  window.scrollTo(0, 0);
});

/** A key press, and an error that arrives meanwhile: the Errors log grows as the focus moves. */
function press(page: DiagnosticsHarness, action: InputAction): void {
  page.press(action);
  page.service.recordError(appError('PROVIDER_DOWN', 'load-category'));
  page.advance(REFRESH_MS);
}

const focusedBox = (): DOMRect => {
  const element = document.activeElement;
  if (element === null || element === document.body) throw new Error('nothing focused');
  return element.getBoundingClientRect();
};

/** The box around the list: its rows' viewport, the parent of the list's track. */
function listBox(): DOMRect {
  const track = document.querySelector('[data-focus-id$="/log.errors"]');
  const viewport = track?.parentElement;
  if (viewport === null || viewport === undefined) throw new Error('no Errors list');
  return viewport.getBoundingClientRect();
}

/** The whole box shows: from the screen's top to its bottom. */
function expectOnScreen(box: DOMRect): void {
  expect(box.top).toBeGreaterThanOrEqual(-0.5);
  expect(box.bottom).toBeLessThanOrEqual(window.innerHeight + 0.5);
}

/** TV: the page is at its top, not moved by its transform. */
function expectPageAtTop(): void {
  expect(document.querySelector(`.${styles.page ?? 'none'}`)?.getBoundingClientRect().top).toBe(0);
}

async function start(mode: UiMode, width: number, height: number): Promise<DiagnosticsHarness> {
  await browser.viewport(width, height);
  const page = await startDiagnostics({ uiMode: mode });
  await atRest();
  return page;
}

describe('the Errors tab by keys, on a first visit (nothing played): the focus stays on screen', () => {
  for (const [mode, width, height, formats] of [
    ['tv', 1920, 1080, 'formats.list'],
    ['desktop', 1366, 768, 'keytest'],
  ] as const) {
    it(`${mode} ${String(width)}×${String(height)}: Down to the tabs, Errors, Down ×3`, async () => {
      const page = await start(mode, width, height);
      expect(page.focused()).toBe('report');
      press(page, 'down');
      await atRest();
      expect(page.focused()).toBe(formats);
      expectOnScreen(focusedBox());
      press(page, 'down');
      await atRest();
      expect(page.focused()).toBe('timings');
      press(page, 'right');
      press(page, 'right');
      press(page, 'ok');
      await atRest();
      expect(page.focused()).toBe('errors');
      for (let i = 0; i < 3; i += 1) {
        press(page, 'down');
        await atRest();
        expect(page.engine.focused.get()?.index).toBe(i);
        expectOnScreen(focusedBox());
      }
      // The whole list box shows once the focus is in it, so the next rows are seen coming.
      expectOnScreen(listBox());
      // Up to the tabs, then to the top: each on screen, the page back at its top.
      for (let i = 0; i < 3; i += 1) press(page, 'up');
      await atRest();
      expect(page.focused()).toBe('errors');
      expectOnScreen(focusedBox());
      press(page, 'up');
      press(page, 'up');
      await atRest();
      expect(page.focused()).toBe('report');
      expectOnScreen(focusedBox());
    });
  }
});

describe("tv: the title's line by keys (CHORE-SCREEN-20 review)", () => {
  for (const [width, height] of [
    [1920, 1080],
    [960, 540],
  ] as const) {
    it(`${String(width)}×${String(height)}: Left, Right and the key test leave the page at its top`, async () => {
      const page = await start('tv', width, height);
      const stays = async (id: string): Promise<void> => {
        await atRest();
        expect(page.focused()).toBe(id);
        expectOnScreen(focusedBox());
        expectPageAtTop();
      };
      await stays('report');
      page.press('left');
      await stays('keytest');
      page.press('right');
      await stays('report');
      page.press('left');
      page.press('ok');
      await atRest();
      expect(page.dialog()).not.toBeNull();
      page.press('back');
      await stays('keytest');
      expect(page.dialog()).toBeNull();
    });
  }
});

describe('a log that fills while the page is open', () => {
  it('tv: a first error turns the empty line into the list; Down into it stays on screen', async () => {
    const page = await start('tv', 1920, 1080);
    for (const action of ['down', 'down', 'right', 'right', 'ok'] as const) page.press(action);
    await atRest();
    expect(page.focused()).toBe('errors');
    // The first errors arrive after the tab showed its empty line (05 §4.15.2).
    for (let i = 0; i < 6; i += 1) {
      page.service.recordError(appError('PROVIDER_UNREACHABLE', 'load-category'));
      page.clock.advance(1_000);
    }
    page.advance(REFRESH_MS);
    await atRest();
    expect(page.rows()).toHaveLength(6);
    for (let i = 0; i < 4; i += 1) {
      press(page, 'down');
      await atRest();
      expectOnScreen(focusedBox());
    }
    expect(page.engine.focused.get()?.index).toBe(3);
  });
});

describe('the device report: one picture has it all (US-52b)', () => {
  const boxOf = (selector: string): DOMRect => {
    const element = document.querySelector(selector);
    if (element === null) throw new Error(`no ${selector}`);
    return element.getBoundingClientRect();
  };

  for (const [mode, width, height, formats, keys] of [
    ['tv', 1920, 1080, 'formats.list', 28],
    ['desktop', 1366, 768, 'keytest', 20],
  ] as const) {
    it(`${mode} ${String(width)}×${String(height)}: the formats by one Down, then the last ${String(keys)} keys`, async () => {
      const page = await start(mode, width, height);
      page.press('down');
      await atRest();
      expect(page.focused()).toBe(formats);
      expectOnScreen(focusedBox());
      expectOnScreen(boxOf('section h2'));
      expectOnScreen(boxOf('section dl'));
      if (mode === 'tv') {
        // It is on the title's line there: the page goes back to its top for it.
        for (const action of ['up', 'left'] as const) page.press(action);
        await atRest();
        expectOnScreen(focusedBox());
        expectPageAtTop();
      }
      expect(page.focused()).toBe('keytest');
      page.press('ok');
      await atRest();
      for (let i = 0; i < 40; i += 1) {
        page.key({
          key: 'MediaTrackPrevious',
          code: 'MediaTrackPrevious',
          keyCode: 177,
          phase: i % 2 === 0 ? 'down' : 'repeat',
        });
      }
      await atRest();
      const list = document.querySelector('[role="dialog"] dl');
      expect(list?.children).toHaveLength(keys);
      // Every key is inside the box that holds them, which clips what is too much.
      const box = boxOf('[role="dialog"] [data-focus-id$="keytest.keys"]');
      expectOnScreen(box);
      for (const line of list?.children ?? []) {
        const { top, bottom } = line.getBoundingClientRect();
        expect(top).toBeGreaterThanOrEqual(box.top - 0.5);
        expect(bottom).toBeLessThanOrEqual(box.bottom + 0.5);
      }
    });
  }
});
