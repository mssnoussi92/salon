// A failure's panel over the player's bottom row (US-51c; OD-14 item 3) in a real Chromium with the
// real stylesheets: the panel sits between the top bar and the bottom row, just above the row, and
// never covers either; the row and the panel's first action stay on screen, on TV (1920 × 1080),
// the desktop (1366 × 768), a phone held upright (412 × 915, the Fold's cover screen 344 × 882) and
// one held sideways (915 × 412, where the panel gives up its icon, takes the width and scrolls
// rather than push the row off the screen). A stopped channel's panel sits there too (BUG-PLY-13).
// happy-dom lays nothing out, so player-failure.test.tsx and player-open-in-app.test.tsx check the
// behaviour and this file the boxes. Placeholders only.
import { appError, type AppError } from '@salon/core/domain';
import type { UiMode } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page as browser } from 'vitest/browser';
import { atRest } from '../../shell/test-support.tsx';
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

const box = (element: Element): DOMRect => element.getBoundingClientRect();

function part(p: Player, name: string): HTMLElement {
  const found = p.host.querySelector<HTMLElement>(`.${styles[name] ?? 'none'}`);
  if (found === null) throw new Error(`no .${name}`);
  return found;
}

interface Failing {
  /** False: a film. */
  readonly live?: boolean;
  readonly error?: AppError;
  readonly locale?: 'fr-FR' | null;
}

/** The player in `mode` at `width` × `height`, its channel (or film) failed. In French, or English. */
async function failed(mode: UiMode, width: number, height: number, o: Failing = {}) {
  const { live = true, error = appError('STREAM_FAILED', 'play'), locale = 'fr-FR' } = o;
  await browser.viewport(width, height);
  // The root keeps the attribute the stylesheets read in step with the mode (03 §3.4.10).
  document.documentElement.setAttribute('data-ui', mode);
  const p = await startPlayer({ uiMode: mode, ...(locale === null ? {} : { locale }) });
  const ctx = live ? await p.openContext(zapContextOf(liveChannels(6), 3)) : await p.open(FILM);
  p.act(() => p.playback.playing());
  // The controller gives up: the release, then `failed`.
  p.act(() => p.playback.state.set({ s: 'releasing', reason: 'error' }));
  p.act(() => p.playback.state.set({ s: 'failed', ctx, error, external: [] }));
  await atRest();
  return { p, card: part(p, 'failure'), top: part(p, 'top') };
}

/** How many lines the panel's sentence takes. */
function sentenceLines(card: HTMLElement): number {
  const sentence = card.querySelector<HTMLElement>(`.${kit.panelSentence ?? 'none'}`);
  if (sentence === null) throw new Error('no sentence');
  return Math.round(
    box(sentence).height / Number.parseFloat(getComputedStyle(sentence).lineHeight),
  );
}

/** The player in `mode` at `width` × `height`, its channel stopped (another app, the page hidden). */
async function stopped(mode: UiMode, width: number, height: number) {
  await browser.viewport(width, height);
  document.documentElement.setAttribute('data-ui', mode);
  const p = await startPlayer({ uiMode: mode, locale: 'fr-FR' });
  await p.openContext(zapContextOf(liveChannels(6), 3));
  p.act(() => p.playback.playing());
  p.act(() => void p.playback.stop('external'));
  await atRest();
  return { p, card: part(p, 'failure'), top: part(p, 'top') };
}

/** The whole box shows: from the screen's top to its bottom. */
function expectOnScreen(rect: DOMRect): void {
  expect(rect.top).toBeGreaterThanOrEqual(-0.5);
  expect(rect.bottom).toBeLessThanOrEqual(window.innerHeight + 0.5);
}

describe.each([
  ['failed', failed, labelFor('retry', 'fr')],
  ['stopped', stopped, playerFr['player.again']],
] as const)(
  'a %s live channel: the panel between the bars, never over them',
  (_name, ends, label) => {
    for (const [mode, width, height] of [
      ['tv', 1920, 1080],
      ['desktop', 1366, 768],
      ['touch', 412, 915],
      ['touch', 344, 882],
      ['touch', 915, 412],
      ['touch', 882, 344],
      // The Fold open, upright and turned (UI-18).
      ['touch', 884, 1104],
      ['touch', 1104, 884],
    ] as const) {
      it(`${mode} ${String(width)}×${String(height)}`, async () => {
        const { p, card, top } = await ends(mode, width, height);
        const row = part(p, 'liveRow');
        // The live table since UI-18; the TV has its row alone.
        const foot = mode === 'tv' ? row : part(p, 'slot');
        const panel = box(card);
        expect(panel.top).toBeGreaterThanOrEqual(box(top).bottom - 0.5);
        expect(panel.bottom).toBeLessThanOrEqual(box(foot).top + 0.5);
        // Just above it: the space under the panel is the row's scrim, no more.
        expect(box(foot).top - panel.bottom).toBeLessThanOrEqual(80);
        // In the middle, inside the side margins.
        expect(Math.abs(panel.left + panel.right - width)).toBeLessThanOrEqual(1);
        expectOnScreen(box(row));
        for (const button of row.querySelectorAll('button')) expectOnScreen(box(button));
        // The first action shows whole, in the panel.
        const first = box(p.button(label));
        expectOnScreen(first);
        expect(first.top).toBeGreaterThanOrEqual(panel.top - 0.5);
        expect(first.bottom).toBeLessThanOrEqual(panel.bottom + 0.5);
      });
    }

    it('a phone held sideways: no icon, and the sentence in two lines at most', async () => {
      const { card } = await failed('touch', 915, 412);
      const icon = card.querySelector('svg');
      expect(icon === null || box(icon).height === 0).toBe(true);
      expect(sentenceLines(card)).toBeLessThanOrEqual(2);
    });
  },
);

describe('a panel longer than its room (UI-18)', () => {
  it('a small phone held sideways: a chevron says there is more, until the panel’s end', async () => {
    const { card } = await failed('touch', 568, 270);
    const hint = card.querySelector<HTMLElement>(`.${styles.scrollHint ?? 'none'}`);
    if (hint === null) throw new Error('no hint');
    expect(card.scrollHeight).toBeGreaterThan(card.clientHeight + 8);
    expect(box(hint).height).toBeGreaterThan(0);
    expect(box(hint).bottom).toBeLessThanOrEqual(box(card).bottom + 0.5);
    card.scrollTop = card.scrollHeight;
    card.dispatchEvent(new Event('scroll'));
    expect(box(hint).height).toBe(0);
  });
});

describe('a failed film: the panel above the safe area’s foot', () => {
  for (const [mode, width, height] of [
    ['tv', 1920, 1080],
    ['desktop', 1366, 768],
  ] as const) {
    it(`${mode} ${String(width)}×${String(height)}`, async () => {
      const { p, card, top } = await failed(mode, width, height, { live: false });
      const panel = box(card);
      expect(panel.top).toBeGreaterThanOrEqual(box(top).bottom - 0.5);
      expectOnScreen(panel);
      // The safe area's foot under it (the page margin), not the screen's edge.
      expect(height - panel.bottom).toBeGreaterThanOrEqual(16);
      expectOnScreen(box(p.button(labelFor('retry', 'fr'))));
    });
  }
});

describe('the sound of a film without its picture (CHORE-CARDS-18): three lines at most, and the way out on screen', () => {
  const error = appError('FORMAT_UNSUPPORTED', 'play', { details: 'no picture' });
  for (const [mode, width, height] of [
    ['tv', 1920, 1080],
    ['tv', 1280, 720],
    ['desktop', 1366, 768],
    // The Fold: its cover screen, open, and held sideways; then a common phone.
    ['touch', 344, 882],
    ['touch', 884, 1104],
    ['touch', 882, 344],
    ['touch', 412, 915],
  ] as const) {
    it.each(['fr-FR', null] as const)(
      `${mode} ${String(width)}×${String(height)}, locale %s`,
      async (locale) => {
        const { p, card } = await failed(mode, width, height, { live: false, error, locale });
        expect(card.textContent).toContain(locale === null ? 'its picture' : 'l’image');
        expect(sentenceLines(card)).toBeLessThanOrEqual(3);
        expectOnScreen(box(card));
        const here = locale === null ? 'Try here anyway' : 'Essayer ici quand même';
        expectOnScreen(box(p.button(here)));
      },
    );
  }
});
