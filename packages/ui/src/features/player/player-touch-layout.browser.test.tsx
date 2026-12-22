// The player's controls and the finger in a real Chromium with the real stylesheets
// (CHORE-PLAYER-12): what a tap reaches is the browser's hit-test, which happy-dom doesn't do.
// Controls fading out take no tap from the moment they start to hide, in every mode (the layer
// stays visible through its fade, so on main a tap 120 ms after they hid pressed Pause); the
// controls a side tap has just shown leave the next tap to the picture while a slow double-tap may
// still come, then take taps again; keys move the focus as before. The live title keeps "En
// direct" on one line in French (on main it wrapped at 344, 412 and 700 px wide on touch), the
// provider's name cut instead. The double-tap's plain arrow points the way the head went in both
// writing directions (CHORE-PLAYER-13). Placeholders only.
import type { UiMode } from '@salon/core/ports';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page as browser } from 'vitest/browser';
import baseCss from '../../styles/base.css?raw';
import focusRingCss from '../../styles/focus-ring.css?raw';
import statesCss from '../../styles/states.css?raw';
import tokensCss from '../../styles/tokens.css?raw';
import { DOUBLE_TAP_MS, SEEK_RUN_MS } from './gestures.ts';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import styles from './player.module.css';
import { FILM, liveChannels, startPlayer, stopPlayers, zapContextOf } from './test-support.tsx';
import type { Player } from './test-support.tsx';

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

const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/** Lets the renders and the controls' fade (05 §2.9: 200 ms at most) finish. */
async function still(): Promise<void> {
  for (let i = 0; i < 3; i++) await frame();
  await new Promise((resolve) => setTimeout(resolve, 300));
}

/** The player in `mode` at `width` × `height`. */
async function start(mode: UiMode, width: number, height: number, locale?: 'fr-FR') {
  await browser.viewport(width, height);
  // The root keeps the attribute the stylesheets read in step with the mode (03 §3.4.10).
  document.documentElement.setAttribute('data-ui', mode);
  return startPlayer({ uiMode: mode, ...(locale === undefined ? {} : { locale }) });
}

/** A film playing at 10:00 of 1:40:00, its controls shown and settled. */
async function film(mode: UiMode, width: number, height: number): Promise<Player> {
  const p = await start(mode, width, height);
  await p.open(FILM);
  p.act(() => {
    p.playback.position.set({ current: 600, duration: 6000 });
    p.playback.playing();
  });
  await still();
  return p;
}

/** What a tap at the middle of `target` reaches now: the button there, or the picture. */
function reached(target: Element): Element | null {
  const rect = target.getBoundingClientRect();
  const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  return hit?.closest('button') ?? null;
}

let pointer = 0;

/** A finger's tap on the picture at (x, y), as Chrome on Android sends it, then its click. */
function tapPicture(p: Player, x: number, y: number): void {
  pointer += 1;
  const init = {
    bubbles: true,
    button: 0,
    pointerId: pointer,
    pointerType: 'touch',
    isPrimary: true,
  };
  const at = { ...init, clientX: x, clientY: y };
  p.act(() => p.picture().dispatchEvent(new PointerEvent('pointerdown', at)));
  p.clock.advance(80);
  p.act(() => p.picture().dispatchEvent(new PointerEvent('pointerup', at)));
  p.act(() => p.picture().dispatchEvent(new PointerEvent('click', { ...at, cancelable: true })));
}

describe('controls fading out take no tap (CHORE-PLAYER-12)', () => {
  for (const [mode, width, height] of [
    ['touch', 412, 915],
    ['touch', 344, 882],
    ['desktop', 1366, 768],
    ['tv', 1920, 1080],
  ] as const) {
    it(`${mode} ${String(width)}×${String(height)}: Pause takes a tap while shown, none from the moment they hide`, async () => {
      const p = await film(mode, width, height);
      const pause = p.button(playerEn['player.pause']);
      const close = p.button(playerEn['player.close']);
      expect(reached(pause)).toBe(pause);
      expect(reached(close)).toBe(close);
      // A tap on the picture hides them: still drawn while they fade, but a tap there is the
      // picture's at once.
      p.act(() => p.picture().click());
      expect(p.shown()).toBe(false);
      expect(getComputedStyle(pause).visibility).toBe('visible');
      expect(reached(pause)).toBe(p.picture());
      expect(reached(close)).toBe(p.picture());
      await still();
      expect(reached(pause)).toBe(p.picture());
      // Shown again, they take taps again.
      p.act(() => p.picture().click());
      expect(reached(pause)).toBe(pause);
    });
  }

  it('desktop keys still reach them: the focus moves into the row while they show', async () => {
    const p = await film('desktop', 1366, 768);
    p.press('down');
    expect(p.focused()).toBe('toggle');
    p.press('ok');
    expect(p.playback.togglePause).toHaveBeenCalledOnce();
  });
});

describe('a side tap’s controls while a slow double-tap may still come (CHORE-PLAYER-12)', () => {
  it('touch 412×915: Back and Pause leave the tap to the picture; then they take it again', async () => {
    const p = await film('touch', 412, 915);
    // Hidden first, by a tap in the middle.
    tapPicture(p, 206, 600);
    expect(p.shown()).toBe(false);
    await still();
    // A tap at the top left, where Back will show.
    const close = p.button(playerEn['player.close']);
    const pause = p.button(playerEn['player.pause']);
    tapPicture(p, 40, 120);
    p.clock.advance(DOUBLE_TAP_MS);
    expect(p.shown()).toBe(true);
    await frame();
    expect(reached(close)).toBe(p.picture());
    expect(reached(pause)).toBe(p.picture());
    await still();
    // Fully shown, and still the picture's until the window has passed.
    expect(reached(close)).toBe(p.picture());
    p.clock.advance(SEEK_RUN_MS - DOUBLE_TAP_MS);
    await frame();
    expect(reached(close)).toBe(close);
    expect(reached(pause)).toBe(pause);
  });

  it('touch 344×882: the second tap on Back’s place seeks −10 s; nothing leaves', async () => {
    const p = await film('touch', 344, 882);
    tapPicture(p, 172, 600);
    await still();
    const close = p.button(playerEn['player.close']);
    const box = close.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    tapPicture(p, x, y);
    p.clock.advance(DOUBLE_TAP_MS);
    await frame();
    // The finger lands where Back now is: the picture takes it.
    const hit = document.elementFromPoint(x, y)?.closest('button');
    expect(hit).toBe(p.picture());
    p.clock.advance(80);
    tapPicture(p, x, y);
    expect(p.shown()).toBe(false);
    p.clock.advance(500);
    expect(p.playback.seekTo).toHaveBeenCalledExactlyOnceWith(590);
    expect(p.playback.stop).not.toHaveBeenCalled();
  });
});

describe('the double-tap’s arrow (CHORE-PLAYER-13)', () => {
  /** Whether `element` draws turned over sideways: its own transform and its ancestors' up to `top`. */
  function turned(element: Element, top: Element): boolean {
    let flips = 0;
    for (let at: Element | null = element; at !== null && at !== top; at = at.parentElement) {
      const transform = getComputedStyle(at).transform;
      if (transform !== 'none' && new DOMMatrix(transform).a < 0) flips += 1;
    }
    return flips % 2 === 1;
  }

  /** The bubble's arrow after a double-tap at `x`: whether it points right, the way time runs. */
  function arrowAfter(p: Player, x: number): boolean {
    tapPicture(p, x, 600);
    tapPicture(p, x, 600);
    const arrow = p.host.querySelector(`[data-shown] .${styles.arrow ?? 'none'} svg`);
    if (arrow === null) throw new Error('no arrow');
    // The back arrow is drawn pointing left: turned, it points right.
    return turned(arrow, p.host);
  }

  for (const dir of ['ltr', 'rtl'] as const) {
    it(`touch 412×915, ${dir}: left for −10 s, right for +10 s, as the seek bar runs`, async () => {
      document.documentElement.setAttribute('dir', dir);
      try {
        const left = await film('touch', 412, 915);
        expect(arrowAfter(left, 60)).toBe(false);
        stopPlayers();
        const right = await film('touch', 412, 915);
        expect(arrowAfter(right, 350)).toBe(true);
      } finally {
        document.documentElement.removeAttribute('dir');
      }
    });
  }
});

describe('the live title (CHORE-PLAYER-12)', () => {
  for (const [mode, width, height] of [
    ['touch', 344, 882],
    ['touch', 412, 915],
    // A tablet's width: the title shares the top bar with ‹, Audio, Subtitles and ⋯.
    ['touch', 700, 900],
    ['desktop', 1366, 768],
    ['tv', 1920, 1080],
  ] as const) {
    it(`${mode} ${String(width)}×${String(height)}, French: "En direct" on one line, the long name cut`, async () => {
      const p = await start(mode, width, height, 'fr-FR');
      const channels = liveChannels(6).map((item) => ({
        ...item,
        title: `${item.title} Example Long Channel Name For The Title Bar`,
      }));
      await p.openContext(zapContextOf(channels, 3));
      p.act(() => p.playback.playing());
      // Live opens with its banner alone: a tap brings the controls and the title.
      p.act(() => p.picture().click());
      await still();
      const title = p.host.querySelector<HTMLElement>(`.${styles.title ?? 'none'}`);
      if (title === null) throw new Error('no title');
      const tag = [...title.children].find(
        (child) => child.textContent === playerFr['player.live'],
      );
      if (tag === undefined) throw new Error('no Live tag');
      const line = Number.parseFloat(getComputedStyle(tag).lineHeight);
      const tagBox = tag.getBoundingClientRect();
      expect(tagBox.height).toBeLessThanOrEqual(line + 1);
      expect(tagBox.right).toBeLessThanOrEqual(title.getBoundingClientRect().right + 0.5);
      expect(tagBox.right).toBeLessThanOrEqual(window.innerWidth);
      // On the phone the name gives way, cut with an ellipsis; TV and the desktop have room.
      const name = title.querySelector<HTMLElement>(`.${styles.name ?? 'none'}`);
      if (name === null) throw new Error('no name');
      expect(name.scrollWidth > name.clientWidth).toBe(mode === 'touch');
    });
  }
});
