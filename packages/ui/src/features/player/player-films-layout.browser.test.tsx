// The TV's controls of a film with Previous film and Next film (US-70; 05 §4.11.8), and its end card
// (US-35; 05 §4.11.2), in a real Chromium with the real stylesheets: with both menus, in French, the two
// buttons share the row with the menus and the transport and nothing overlaps or leaves the screen; they
// drop their words when the row is short of room (film-steps.tsx measures), and keep them when it isn't;
// the card stays on screen with its first button whole. The phone, the Fold and the laptop have their
// table: film-table.browser.test.tsx. Placeholders only.
import { appError } from '@salon/core/domain';
import type { PlaybackTracks, UiMode } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page as browser } from 'vitest/browser';
import { atRest } from '../../shell/test-support.tsx';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import { playerFr } from './messages.fr.ts';
import styles from './player.module.css';
import {
  filmContextOf,
  filmList,
  NO_TRACKS,
  startPlayer,
  stopPlayers,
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

const FILMS = filmList(4);
const TRACKS: PlaybackTracks = {
  audio: [
    { id: 'audio-0', kind: 'audio', lang: 'fr', label: 'Français', isDefault: true },
    { id: 'audio-1', kind: 'audio', lang: 'ar', label: 'العربية', isDefault: false },
  ],
  text: [{ id: 'text-0', kind: 'text', lang: 'ar' }],
  audioId: 'audio-0',
  textId: null,
  audioBy: 'auto',
  textBy: 'auto',
};

const box = (element: Element): DOMRect => element.getBoundingClientRect();

function part(p: Player, name: string): HTMLElement {
  const found = p.host.querySelector<HTMLElement>(`.${styles[name] ?? 'none'}`);
  if (found === null) throw new Error(`no .${name}`);
  return found;
}

/** The second film of the grid, playing with both menus, in `mode` at `width` × `height`. */
async function playing(mode: UiMode, width: number, height: number, locale?: 'fr-FR') {
  await browser.viewport(width, height);
  // The root keeps the attribute the stylesheets read in step with the mode (03 §3.4.10).
  document.documentElement.setAttribute('data-ui', mode);
  const p = await startPlayer({ uiMode: mode, ...(locale === undefined ? {} : { locale }) });
  await p.openContext(filmContextOf(FILMS, 1));
  p.act(() => {
    p.playback.tracks.set(TRACKS);
    p.playback.position.set({ current: 600, duration: 6000 });
    p.playback.playing();
  });
  await atRest();
  return p;
}

/** The buttons of `row` in reading order: each on screen, none over the next. */
function expectApart(row: HTMLElement): void {
  const boxes = [...row.querySelectorAll('button')].map(box).sort((a, b) => a.left - b.left);
  expect(boxes.length).toBeGreaterThanOrEqual(3);
  for (const [i, one] of boxes.entries()) {
    expect(one.left).toBeGreaterThanOrEqual(-0.5);
    expect(one.right).toBeLessThanOrEqual(window.innerWidth + 0.5);
    expect(one.bottom).toBeLessThanOrEqual(window.innerHeight + 0.5);
    const next = boxes[i + 1];
    if (next !== undefined) expect(next.left).toBeGreaterThanOrEqual(one.right - 0.5);
  }
}

const words = (p: Player): string[] =>
  [...p.host.querySelectorAll<HTMLElement>(`.${styles.step ?? 'none'}`)]
    .filter((button) => [...button.children].some((c) => box(c).width > 0 && c.tagName === 'SPAN'))
    .map((button) => button.textContent ?? '');

describe('the button row, with both menus', () => {
  for (const [mode, width, height] of [
    ['tv', 1920, 1080],
    ['tv', 1280, 720],
  ] as const) {
    it(`${mode} ${String(width)}×${String(height)}, in French: nothing overlaps`, async () => {
      const p = await playing(mode, width, height, 'fr-FR');
      const row = part(p, 'transport');
      expectApart(row);
      // One line: no word wraps in a button.
      const [previous, next] = [...row.querySelectorAll(`.${styles.step ?? 'none'}`)].map(box);
      expect(previous?.top).toBeCloseTo(next?.top ?? -1, 0);
      expect(row.hasAttribute('data-measuring')).toBe(false);
    });
  }

  it('the two keep their words with room for them, and drop them without it', async () => {
    const wide = await playing('tv', 1920, 1080);
    // The menus go: room for both words.
    wide.act(() => wide.playback.tracks.set(NO_TRACKS));
    await atRest();
    expect(part(wide, 'transport').hasAttribute('data-tight')).toBe(false);
    expect(words(wide)).toHaveLength(2);
    // They are back: the row measures again.
    wide.act(() => wide.playback.tracks.set(TRACKS));
    await atRest();
    expect(part(wide, 'transport').hasAttribute('data-tight')).toBe(true);
    expect(words(wide)).toEqual([]);
    expectApart(part(wide, 'transport'));
  });
});

describe('a failed film’s row (US-51c)', () => {
  it('Previous and Next at the row’s end, on one line', async () => {
    const p = await playing('tv', 1920, 1080, 'fr-FR');
    const ctx = p.playback.last();
    const error = appError('STREAM_FAILED', 'play');
    p.act(() => p.playback.state.set({ s: 'failed', ctx, error, external: [] }));
    await atRest();
    const row = part(p, 'liveRow');
    const keys = [...row.querySelectorAll('button')].map(box);
    expect(keys).toHaveLength(2);
    expect(Math.abs((keys[1]?.right ?? 0) - box(row).right)).toBeLessThanOrEqual(1);
    expect(keys[0]?.top).toBeCloseTo(keys[1]?.top ?? -1, 0);
  });
});

describe('the end card (AC6)', () => {
  for (const [mode, width, height] of [
    ['tv', 1920, 1080],
    ['tv', 1280, 720],
  ] as const) {
    it(`${mode} ${String(width)}×${String(height)}, in French: whole on screen`, async () => {
      const p = await playing(mode, width, height, 'fr-FR');
      p.act(() => p.playback.state.set({ s: 'releasing', reason: 'ended' }));
      p.act(() => p.playback.state.set({ s: 'idle' }));
      await atRest();
      const card = box(part(p, 'card'));
      expect(card.top).toBeGreaterThanOrEqual(box(part(p, 'top')).bottom - 0.5);
      expect(card.bottom).toBeLessThanOrEqual(height + 0.5);
      expect(card.left).toBeGreaterThanOrEqual(-0.5);
      expect(card.right).toBeLessThanOrEqual(width + 0.5);
      for (const name of ['player.card.film', 'player.again', 'player.back'] as const) {
        const button = box(p.button(playerFr[name]));
        expect(button.bottom).toBeLessThanOrEqual(card.bottom + 0.5);
        expect(button.right).toBeLessThanOrEqual(card.right + 0.5);
      }
    });
  }
});
