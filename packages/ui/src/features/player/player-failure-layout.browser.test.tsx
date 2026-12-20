// A failure's panel over the player's bottom row (US-51c; OD-14 item 3) in a real Chromium with the
// real stylesheets: the panel sits between the top bar and the bottom row, just above the row, and
// never covers either; the row and the panel's first action stay on screen, on TV (1920 × 1080),
// the desktop (1366 × 768), a phone held upright (412 × 915, the Fold's cover screen 344 × 882) and
// one held sideways (915 × 412, where the panel gives up its icon, takes the width and scrolls
// rather than push the row off the screen). ⋯ More (US-45d), in the phone's top bar or at the end
// of the row under the panel, stays on screen and clear of the panel. happy-dom lays nothing out,
// so player-failure.test.tsx checks the behaviour and this file the boxes. Placeholders only.
import { appError } from '@salon/core/domain';
import type { ExternalKind, UiMode } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page as browser } from 'vitest/browser';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import { labelFor } from '../errors/test-support.ts';
import kit from '../../components/feedback.module.css';
import { playerFr } from './messages.fr.ts';
import styles from './player.module.css';
import {
  FILM,
  liveChannels,
  startPlayer,
  stopPlayers,
  zapContextOf,
  type Player,
} from './test-support.tsx';

beforeAll(() => {
  // The global stylesheet ahead of the CSS Modules, as the composition root has it.
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
});
afterEach(() => {
  stopPlayers();
  document.documentElement.removeAttribute('data-ui');
});

/** Lets the renders and the controls' fade (05 §2.9) finish. */
async function still(): Promise<void> {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
  await new Promise((resolve) => setTimeout(resolve, 400));
}

const box = (element: Element): DOMRect => element.getBoundingClientRect();

function part(p: Player, name: string): HTMLElement {
  const found = p.host.querySelector<HTMLElement>(`.${styles[name] ?? 'none'}`);
  if (found === null) throw new Error(`no .${name}`);
  return found;
}

/**
 * The player in `mode` at `width` × `height`, its channel (or film) failed; `external`: what the
 * device offers besides playing here (⋯ More), none by default.
 */
async function failed(
  mode: UiMode,
  width: number,
  height: number,
  live = true,
  external: readonly ExternalKind[] = [],
) {
  await browser.viewport(width, height);
  // The root keeps the attribute the stylesheets read in step with the mode (03 §3.4.10).
  document.documentElement.setAttribute('data-ui', mode);
  const p = await startPlayer({ uiMode: mode, locale: 'fr-FR' });
  p.playback.externalOptions.mockReturnValue(external);
  const ctx = live ? await p.openContext(zapContextOf(liveChannels(6), 3)) : await p.open(FILM);
  p.act(() => p.playback.playing());
  // The controller gives up: the release, then `failed`.
  p.act(() => p.playback.state.set({ s: 'releasing', reason: 'error' }));
  p.act(() =>
    p.playback.state.set({
      s: 'failed',
      ctx,
      error: appError('STREAM_FAILED', 'play'),
      external: [],
    }),
  );
  await still();
  const retry = p.button(labelFor('retry', 'fr'));
  return { p, card: part(p, 'failure'), top: part(p, 'top'), retry };
}

/** The whole box shows: from the screen's top to its bottom. */
function expectOnScreen(rect: DOMRect): void {
  expect(rect.top).toBeGreaterThanOrEqual(-0.5);
  expect(rect.bottom).toBeLessThanOrEqual(window.innerHeight + 0.5);
}

describe('a failed live channel: the panel between the bars, never over them', () => {
  for (const [mode, width, height] of [
    ['tv', 1920, 1080],
    ['desktop', 1366, 768],
    ['touch', 412, 915],
    ['touch', 344, 882],
    ['touch', 915, 412],
  ] as const) {
    it(`${mode} ${String(width)}×${String(height)}`, async () => {
      const { p, card, top, retry } = await failed(mode, width, height);
      const row = part(p, 'liveRow');
      const panel = box(card);
      expect(panel.top).toBeGreaterThanOrEqual(box(top).bottom - 0.5);
      expect(panel.bottom).toBeLessThanOrEqual(box(row).top + 0.5);
      // Just above the row: the space under the panel is the row's scrim, no more.
      expect(box(row).top - panel.bottom).toBeLessThanOrEqual(80);
      // In the middle, inside the side margins.
      expect(Math.abs(panel.left + panel.right - width)).toBeLessThanOrEqual(1);
      expectOnScreen(box(row));
      for (const button of row.querySelectorAll('button')) expectOnScreen(box(button));
      // The first action shows whole, in the panel.
      const first = box(retry);
      expectOnScreen(first);
      expect(first.top).toBeGreaterThanOrEqual(panel.top - 0.5);
      expect(first.bottom).toBeLessThanOrEqual(panel.bottom + 0.5);
    });
  }

  it('a phone held sideways: no icon, and the sentence in two lines at most', async () => {
    const { card } = await failed('touch', 915, 412);
    const icon = card.querySelector('svg');
    expect(icon === null || box(icon).height === 0).toBe(true);
    const sentence = card.querySelector<HTMLElement>(`.${kit.panelSentence ?? 'none'}`);
    if (sentence === null) throw new Error('no sentence');
    const line = Number.parseFloat(getComputedStyle(sentence).lineHeight);
    expect(box(sentence).height).toBeLessThanOrEqual(2 * line + 1);
  });
});

describe('a failed film: the panel above the safe area’s foot', () => {
  for (const [mode, width, height] of [
    ['tv', 1920, 1080],
    ['desktop', 1366, 768],
  ] as const) {
    it(`${mode} ${String(width)}×${String(height)}`, async () => {
      const { card, top, retry } = await failed(mode, width, height, false);
      const panel = box(card);
      expect(panel.top).toBeGreaterThanOrEqual(box(top).bottom - 0.5);
      expectOnScreen(panel);
      // The safe area's foot under it (the page margin), not the screen's edge.
      expect(height - panel.bottom).toBeGreaterThanOrEqual(16);
      expectOnScreen(box(retry));
    });
  }
});

describe('⋯ More in a failure’s controls: on screen, clear of the panel', () => {
  for (const [mode, width, height, live, kind] of [
    ['tv', 1920, 1080, true, 'android-intent'],
    ['desktop', 1366, 768, true, 'copy-link'],
    ['tv', 1920, 1080, false, 'android-intent'],
    ['desktop', 1366, 768, false, 'copy-link'],
    ['touch', 344, 882, true, 'android-intent'],
    ['touch', 915, 412, false, 'android-intent'],
  ] as const) {
    it(`${mode} ${String(width)}×${String(height)}, ${live ? 'a channel' : 'a film'}`, async () => {
      const { p, card, top, retry } = await failed(mode, width, height, live, [kind]);
      const more = p.button(playerFr['player.more']);
      const panel = box(card);
      const rect = box(more);
      expectOnScreen(rect);
      expect(rect.left).toBeGreaterThanOrEqual(-0.5);
      expect(rect.right).toBeLessThanOrEqual(width + 0.5);
      // In the phone's top bar, above the panel; in the row under it on TV and the desktop.
      const holder = mode === 'touch' ? top : part(p, 'liveRow');
      expect(holder.contains(more)).toBe(true);
      expect(
        mode === 'touch' ? rect.bottom <= panel.top + 0.5 : rect.top >= panel.bottom - 0.5,
      ).toBe(true);
      expectOnScreen(box(retry));
    });
  }
});
