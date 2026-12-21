// A film's controls with Previous film and Next film (US-70; 05 §4.11.8), and the end card (US-35;
// 05 §4.11.2), in a real Chromium with the real stylesheets: with both menus, in French, the two
// buttons share the row with the menus and the transport and nothing overlaps or leaves the
// screen; they drop their words when the row is short of room (film-steps.tsx measures), and keep
// them when it isn't; on the phone they share the seek row; the card stays on screen with its
// first button whole. happy-dom lays nothing out: player-films.test.tsx checks the behaviour and
// this file the boxes. Placeholders only.
import type { PlaybackTracks, UiMode } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page as browser } from 'vitest/browser';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import { playerFr } from './messages.fr.ts';
import styles from './player.module.css';
import {
  filmContextOf,
  filmList,
  settle,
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
  await settle();
  await still();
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
    ['desktop', 1366, 768],
    ['desktop', 1024, 700],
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
    const wide = await playing('desktop', 1920, 1000);
    expect(part(wide, 'transport').hasAttribute('data-tight')).toBe(false);
    expect(words(wide)).toHaveLength(2);
    // The window gets narrower: the row measures again.
    await browser.viewport(960, 700);
    await still();
    expect(part(wide, 'transport').hasAttribute('data-tight')).toBe(true);
    expect(words(wide)).toEqual([]);
    expectApart(part(wide, 'transport'));
  });
});

describe('the phone’s seek row', () => {
  for (const [width, height] of [
    [412, 915],
    [344, 882],
    [884, 1104],
    [915, 412],
  ] as const) {
    it(`${String(width)}×${String(height)}: the times, the two and Full screen on one line`, async () => {
      const p = await playing('touch', width, height, 'fr-FR');
      const row = part(p, 'seekRow');
      expectApart(row);
      const buttons = [...row.querySelectorAll('button')].map(box);
      expect(buttons).toHaveLength(3);
      for (const button of buttons) {
        expect(button.width).toBeGreaterThanOrEqual(47.5);
        expect(button.height).toBeGreaterThanOrEqual(47.5);
        expect(button.top).toBeCloseTo(buttons[0]?.top ?? -1, 0);
      }
    });
  }
});

describe('the end card (AC6)', () => {
  for (const [mode, width, height] of [
    ['tv', 1920, 1080],
    ['desktop', 1366, 768],
    ['touch', 412, 915],
    ['touch', 344, 882],
    ['touch', 915, 412],
  ] as const) {
    it(`${mode} ${String(width)}×${String(height)}, in French: whole on screen`, async () => {
      const p = await playing(mode, width, height, 'fr-FR');
      p.act(() => p.playback.state.set({ s: 'releasing', reason: 'ended' }));
      p.act(() => p.playback.state.set({ s: 'idle' }));
      await still();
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
