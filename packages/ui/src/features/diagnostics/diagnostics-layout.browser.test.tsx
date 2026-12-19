// Diagnostics with keys in a real Chromium with the real stylesheets (US-52a review): the page
// moves with the focus (TV: one transform; the desktop by keys: the window scrolls) from places
// measured outside `reveal`. They were measured on the first render only, so once the Keys tab's
// list took the place of the Timings tab's empty line, its rows had no measured place, the page's
// end was stale, and Down into the list left the focus under the screen's bottom. happy-dom lays
// nothing out, so diagnostics.test.tsx checks the page's contents and this file its boxes.
// The owner's first visit: a fresh login, nothing played yet. Placeholders only.
import { appError } from '@salon/core/domain';
import type { InputAction, UiMode } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page as browser } from 'vitest/browser';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import { REFRESH_MS } from './diagnostics-model.ts';
import {
  settle,
  startDiagnostics,
  stopDiagnostics,
  type DiagnosticsHarness,
} from './test-support.tsx';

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

/** As the root wires it: every key the page gets is logged (down and up), and shows 250 ms on. */
function press(page: DiagnosticsHarness, action: InputAction): void {
  page.press(action);
  for (const phase of ['down', 'up'] as const) {
    page.service.recordKey({
      phase,
      key: 'Arrow',
      code: 'Arrow',
      keyCode: 40,
      action,
      consumed: true,
    });
  }
  page.advance(REFRESH_MS);
}

/** Lets the renders, the resize observers and the page's slide (05 §2.9: 150 ms on TV) finish. */
async function still(): Promise<void> {
  await settle();
  await new Promise((resolve) => setTimeout(resolve, 400));
  await settle();
}

const focusedBox = (): DOMRect => {
  const element = document.activeElement;
  if (element === null || element === document.body) throw new Error('nothing focused');
  return element.getBoundingClientRect();
};

/** The box around the list: its rows' viewport, the parent of the list's track. */
function listBox(): DOMRect {
  const track = document.querySelector('[data-focus-id$="/log.keys"]');
  const viewport = track?.parentElement;
  if (viewport === null || viewport === undefined) throw new Error('no Keys list');
  return viewport.getBoundingClientRect();
}

/** The whole box shows: from the screen's top to its bottom. */
function expectOnScreen(box: DOMRect): void {
  expect(box.top).toBeGreaterThanOrEqual(-0.5);
  expect(box.bottom).toBeLessThanOrEqual(window.innerHeight + 0.5);
}

async function start(mode: UiMode, width: number, height: number): Promise<DiagnosticsHarness> {
  await browser.viewport(width, height);
  const page = await startDiagnostics({ uiMode: mode });
  await still();
  return page;
}

describe('the Keys tab by keys, on a first visit (nothing played): the focus stays on screen', () => {
  for (const [mode, width, height] of [
    ['tv', 1920, 1080],
    ['desktop', 1366, 768],
  ] as const) {
    it(`${mode} ${String(width)}×${String(height)}: Down to the tabs, Keys, Down ×3`, async () => {
      const page = await start(mode, width, height);
      expect(page.focused()).toBe('report');
      press(page, 'down');
      await still();
      expect(page.focused()).toBe('timings');
      press(page, 'right');
      press(page, 'ok');
      await still();
      expect(page.focused()).toBe('keys');
      for (let i = 0; i < 3; i += 1) {
        press(page, 'down');
        await still();
        expect(page.engine.focused.get()?.index).toBe(i);
        expectOnScreen(focusedBox());
      }
      // The whole list box shows once the focus is in it, so the next rows are seen coming.
      expectOnScreen(listBox());
      // Up to the tabs, then to the top: each on screen, the page back at its top.
      for (let i = 0; i < 3; i += 1) press(page, 'up');
      await still();
      expect(page.focused()).toBe('keys');
      expectOnScreen(focusedBox());
      press(page, 'up');
      await still();
      expect(page.focused()).toBe('report');
      expectOnScreen(focusedBox());
    });
  }
});

describe('a log that fills while the page is open', () => {
  it('tv: a first error turns the empty line into the list; Down into it stays on screen', async () => {
    const page = await start('tv', 1920, 1080);
    press(page, 'down');
    press(page, 'right');
    press(page, 'right');
    press(page, 'ok');
    await still();
    expect(page.focused()).toBe('errors');
    // The first errors arrive after the tab showed its empty line (05 §4.15.2).
    for (let i = 0; i < 6; i += 1) {
      page.service.recordError(appError('PROVIDER_UNREACHABLE', 'load-category'));
      page.clock.advance(1_000);
    }
    page.advance(REFRESH_MS);
    await still();
    expect(page.rows()).toHaveLength(6);
    for (let i = 0; i < 4; i += 1) {
      press(page, 'down');
      await still();
      expectOnScreen(focusedBox());
    }
    expect(page.engine.focused.get()?.index).toBe(3);
  });
});
