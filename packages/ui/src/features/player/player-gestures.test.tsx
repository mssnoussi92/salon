// The player's touch gestures (US-42c; OD-14 item 2) in the real shell and focus engine, with a
// stand-in controller and a manual Clock: in touch mode a double-tap on a side of a film seeks ±10 s
// through the skip buttons' 500-ms commit with "+10 s" on that side, further taps add up, a single
// tap still shows or hides the controls, inside the browser's click and never at the finger's lift
// (a control shown under the finger would take that click); a vertical swipe on the right half sets the volume with its
// bar, turns a muted start's sound on at the lift, does nothing where the volume is read-only, and
// the level comes back on the next screen; a sideways swipe on live zaps with the banner, a failed
// channel's too (US-51c). TV and the desktop ignore the same touch events. A slow double-tap seeks
// too, the controls its first tap showed taking no tap meanwhile (`data-settling`), and the
// "+10 s" says what a double-tap held at the film's start or end really did (CHORE-PLAYER-12),
// after a plain arrow that points the way, never the skip buttons' "10" (CHORE-PLAYER-13).
// Placeholders only.
import { appError } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { DOUBLE_TAP_MS, SEEK_RUN_MS } from './gestures.ts';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import styles from './player.module.css';
import {
  CHANNEL,
  FILM,
  HOME_TITLE,
  liveChannels,
  settle,
  startPlayer,
  stopPlayers,
  zapContextOf,
  type Player,
  type PlayerOptions,
} from './test-support.tsx';
import { VOLUME_BAR_MS } from './touch.ts';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopPlayers();
  dom.restore();
});

/** The picture of a phone held upright, 412 × 915. */
const WIDTH = 412;
const HEIGHT = 915;
const LEFT = 60;
const MIDDLE = 206;
const RIGHT = 350;

/** The picture measures as a phone's screen (happy-dom lays nothing out). */
function measure(p: Player): void {
  const box = { left: 0, top: 0, width: WIDTH, height: HEIGHT, right: WIDTH, bottom: HEIGHT };
  p.picture().getBoundingClientRect = () => ({ ...box, x: 0, y: 0, toJSON: () => box });
}

/** A film playing at 10:00 of 1:40:00, its controls shown. */
async function film(uiMode: PlayerOptions['uiMode'] = 'touch', locale?: 'fr-FR'): Promise<Player> {
  const p = await startPlayer({ uiMode, ...(locale === undefined ? {} : { locale }) });
  await p.open(FILM);
  p.act(() => {
    p.playback.position.set({ current: 600, duration: 6000 });
    p.playback.playing();
  });
  measure(p);
  return p;
}

/** Channel 14 of six playing, opened from its category. */
async function live(uiMode: PlayerOptions['uiMode'] = 'touch'): Promise<Player> {
  const p = await startPlayer({ uiMode });
  await p.openContext(zapContextOf(liveChannels(6), 3));
  p.act(() => p.playback.playing());
  measure(p);
  return p;
}

let pointer = 0;

/** A finger on the picture at (x, y), as Chrome on Android sends it. */
function finger(p: Player, x: number, y = 450) {
  pointer += 1;
  const id = pointer;
  const send = (type: string, dx: number, dy: number): void =>
    p.act(() => {
      p.picture().dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          button: 0,
          pointerId: id,
          pointerType: 'touch',
          isPrimary: true,
          clientX: x + dx,
          clientY: y + dy,
        }),
      );
    });
  send('pointerdown', 0, 0);
  return {
    move: (dx: number, dy: number) => send('pointermove', dx, dy),
    up: (dx = 0, dy = 0) => send('pointerup', dx, dy),
  };
}

/** The click on the picture, with the `pointerType` Chrome 92 and later give it. */
function click(p: Player, pointerType?: string): void {
  p.act(() => {
    p.picture().dispatchEvent(
      new PointerEvent('click', {
        bubbles: true,
        cancelable: true,
        ...(pointerType === undefined ? {} : { pointerType }),
      }),
    );
  });
}

/** A tap at x: pressed, lifted 80 ms later, then the click the browser sends after it. */
function tap(p: Player, x: number): void {
  const one = finger(p, x);
  p.clock.advance(80);
  one.up();
  click(p);
}

/** A swipe from (x, y) by (dx, dy), in four moves, lifted at its end (no click follows). */
function swipe(p: Player, x: number, y: number, dx: number, dy: number): void {
  const one = finger(p, x, y);
  for (const part of [0.25, 0.5, 0.75, 1]) {
    p.clock.advance(16);
    one.move(dx * part, dy * part);
  }
  one.up(dx, dy);
}

/** The gestures' feedback layers shown now (they are hidden from screen readers). */
const shownFeedback = (p: Player): HTMLElement[] => [
  ...p.host.querySelectorAll<HTMLElement>('[aria-hidden="true"][data-shown]'),
];
const seekWords = (p: Player): string | null => {
  const layer = shownFeedback(p).find(
    (el) => el.querySelector(`.${styles.level ?? 'none'}`) === null,
  );
  return layer === undefined ? null : (layer.textContent ?? '');
};
/**
 * The bubble's icon (CHORE-PLAYER-13): its symbol, and whether its box turns it to point ahead.
 * A plain arrow, never the skip buttons' "10" beside a "−4 s" or a "+30 s".
 */
function seekIcon(
  p: Player,
): { readonly name: string | undefined; readonly ahead: boolean } | null {
  const layer = shownFeedback(p).find(
    (el) => el.querySelector(`.${styles.level ?? 'none'}`) === null,
  );
  const use = layer?.querySelector('use');
  if (layer === undefined || use == null) return null;
  return {
    name: use.getAttribute('href')?.split('#')[1],
    ahead: layer.querySelector(`.${styles.ahead ?? 'none'}`) !== null,
  };
}
/** The controls a side tap just showed take no tap: a slow double-tap may still come. */
const settling = (p: Player): boolean =>
  p.host.querySelector(`.${styles.player ?? 'none'}`)?.hasAttribute('data-settling') === true;
const volumeShown = (p: Player): boolean =>
  shownFeedback(p).some((el) => el.querySelector(`.${styles.level ?? 'none'}`) !== null);
/** The side the "+10 s" sits on: its layer keeps a third of the width free on the other side. */
function seekSide(p: Player): 'left' | 'right' | null {
  const layer = shownFeedback(p).find(
    (el) => el.querySelector(`.${styles.level ?? 'none'}`) === null,
  );
  const place = layer?.firstElementChild as HTMLElement | null | undefined;
  if (place?.style.right === '66.667%') return 'left';
  return place?.style.left === '66.667%' ? 'right' : null;
}

describe('a double-tap on a film (touch)', () => {
  it('right third: +10 s through the 500-ms commit, "+10 s" on that side, the controls hidden', async () => {
    const p = await film();
    expect(p.shown()).toBe(true);
    tap(p, RIGHT);
    tap(p, RIGHT);
    expect(seekWords(p)).toBe(playerEn['player.gesture.forward']('10'));
    expect(seekIcon(p)).toEqual({ name: 'back', ahead: true });
    expect(seekSide(p)).toBe('right');
    expect(p.shown()).toBe(false);
    expect(p.playback.seekTo).not.toHaveBeenCalled();
    p.clock.advance(500);
    expect(p.playback.seekTo).toHaveBeenCalledExactlyOnceWith(610);
    // The feedback fades out once no further tap can add to it.
    p.clock.advance(SEEK_RUN_MS);
    expect(seekWords(p)).toBeNull();
    expect(p.playback.togglePause).not.toHaveBeenCalled();
  });

  it('left third: −10 s, on the left', async () => {
    const p = await film();
    tap(p, LEFT);
    tap(p, LEFT);
    expect(seekWords(p)).toBe(playerEn['player.gesture.back']('10'));
    expect(seekIcon(p)).toEqual({ name: 'back', ahead: false });
    expect(seekSide(p)).toBe('left');
    p.clock.advance(500);
    expect(p.playback.seekTo).toHaveBeenCalledExactlyOnceWith(590);
  });

  it('further taps add up as YouTube’s do: four taps, +30 s, one seek', async () => {
    const p = await film();
    for (let i = 0; i < 4; i += 1) {
      tap(p, RIGHT);
      p.clock.advance(150);
    }
    expect(seekWords(p)).toBe(playerEn['player.gesture.forward']('30'));
    expect(seekIcon(p)).toEqual({ name: 'back', ahead: true });
    p.clock.advance(500);
    expect(p.playback.seekTo).toHaveBeenCalledExactlyOnceWith(630);
  });

  it('a single tap on a side shows or hides the controls 300 ms later; in the middle, at once', async () => {
    const p = await film();
    tap(p, RIGHT);
    p.clock.advance(DOUBLE_TAP_MS - 1);
    expect(p.shown()).toBe(true);
    p.clock.advance(1);
    expect(p.shown()).toBe(false);
    tap(p, MIDDLE);
    expect(p.shown()).toBe(true);
    // The browser's click after each tap was not a second tap.
    p.clock.advance(1_000);
    expect(p.shown()).toBe(true);
    expect(seekWords(p)).toBeNull();
    // A click with no finger before it (a mouse) is a tap as before.
    p.act(() => p.picture().click());
    expect(p.shown()).toBe(false);
  });

  it('a tap changes nothing at the finger’s lift: the click after it shows the controls', async () => {
    // Chrome picks the click's target after the lift: controls shown at the lift would take the
    // click, and a tap meant to show them would press Pause (or Channel up on live).
    const p = await film();
    tap(p, MIDDLE);
    expect(p.shown()).toBe(false);
    const one = finger(p, MIDDLE);
    p.clock.advance(80);
    one.up();
    expect(p.shown()).toBe(false);
    click(p, 'touch');
    expect(p.shown()).toBe(true);
    expect(p.playback.togglePause).not.toHaveBeenCalled();
  });

  it('a side tap a middle one didn’t double: both inside the middle one’s click', async () => {
    const p = await film();
    tap(p, MIDDLE);
    expect(p.shown()).toBe(false);
    tap(p, RIGHT);
    p.clock.advance(100);
    const one = finger(p, MIDDLE);
    p.clock.advance(80);
    one.up();
    expect(p.shown()).toBe(false);
    // With no click after it, the side tap alone runs a moment later.
    p.clock.advance(400);
    expect(p.shown()).toBe(true);
    // A click that says it is the finger's is still that lift's, however late: the middle tap's
    // own, two taps in all.
    click(p, 'touch');
    expect(p.shown()).toBe(false);
    p.clock.advance(1_000);
    expect(p.shown()).toBe(false);
  });

  it('a mouse’s click right after a finger’s tap is a tap of its own', async () => {
    const p = await film();
    const one = finger(p, RIGHT);
    p.clock.advance(80);
    one.up();
    click(p, 'mouse');
    expect(p.shown()).toBe(false);
    click(p, 'touch');
    p.clock.advance(DOUBLE_TAP_MS);
    expect(p.shown()).toBe(true);
  });

  it('muted: a tap turns the sound on at once, no double-tap to wait for', async () => {
    const p = await film();
    p.act(() => p.playback.playing({ muted: true }));
    const one = finger(p, RIGHT);
    p.clock.advance(80);
    one.up();
    // Inside the click, a user activation too.
    expect(p.playback.unmute).not.toHaveBeenCalled();
    click(p);
    expect(p.playback.unmute).toHaveBeenCalledOnce();
  });

  it('slow, 380 ms apart (CHORE-PLAYER-12): the controls the first tap showed take no tap; the second seeks and hides them', async () => {
    const p = await film();
    tap(p, MIDDLE);
    expect(p.shown()).toBe(false);
    tap(p, LEFT);
    p.clock.advance(DOUBLE_TAP_MS);
    // The first tap ran single: the controls show, and leave the next tap to the picture.
    expect(p.shown()).toBe(true);
    expect(settling(p)).toBe(true);
    p.clock.advance(80);
    tap(p, LEFT);
    expect(seekWords(p)).toBe(playerEn['player.gesture.back']('10'));
    expect(seekSide(p)).toBe('left');
    expect(p.shown()).toBe(false);
    expect(settling(p)).toBe(false);
    p.clock.advance(500);
    expect(p.playback.seekTo).toHaveBeenCalledExactlyOnceWith(590);
    expect(p.playback.togglePause).not.toHaveBeenCalled();
  });

  it('slow: with no second tap the controls take taps again once its window has passed', async () => {
    const p = await film();
    tap(p, MIDDLE);
    tap(p, RIGHT);
    p.clock.advance(DOUBLE_TAP_MS);
    expect(p.shown()).toBe(true);
    // Until SEEK_RUN_MS after its lift, which came DOUBLE_TAP_MS ago.
    p.clock.advance(SEEK_RUN_MS - DOUBLE_TAP_MS - 1);
    expect(settling(p)).toBe(true);
    p.clock.advance(1);
    expect(settling(p)).toBe(false);
    expect(p.shown()).toBe(true);
    // A tap on Pause now is the button's.
    p.act(() => p.button(playerEn['player.pause']).click());
    expect(p.playback.togglePause).toHaveBeenCalledOnce();
    // TV and the desktop never wait for one.
    stopPlayers();
    const desk = await film('desktop');
    expect(settling(desk)).toBe(false);
  });

  it('held at the film’s end: "+5 s", what it added; a further tap adds nothing more', async () => {
    const p = await film();
    p.act(() => p.playback.position.set({ current: 5995, duration: 6000 }));
    tap(p, RIGHT);
    tap(p, RIGHT);
    expect(seekWords(p)).toBe(playerEn['player.gesture.forward']('5'));
    expect(seekIcon(p)).toEqual({ name: 'back', ahead: true });
    tap(p, RIGHT);
    expect(seekWords(p)).toBe(playerEn['player.gesture.forward']('5'));
    p.clock.advance(500);
    expect(p.playback.seekTo).toHaveBeenCalledExactlyOnceWith(6000);
  });

  it('held at its start: "−4 s" from 0:04; from 0:00 it says nothing', async () => {
    const p = await film();
    p.act(() => p.playback.position.set({ current: 4, duration: 6000 }));
    tap(p, LEFT);
    tap(p, LEFT);
    expect(seekWords(p)).toBe(playerEn['player.gesture.back']('4'));
    expect(seekIcon(p)).toEqual({ name: 'back', ahead: false });
    p.clock.advance(500);
    expect(p.playback.seekTo).toHaveBeenCalledExactlyOnceWith(0);
    p.clock.advance(SEEK_RUN_MS);
    expect(seekWords(p)).toBeNull();
    p.act(() => p.playback.position.set({ current: 0, duration: 6000 }));
    tap(p, LEFT);
    tap(p, LEFT);
    expect(seekWords(p)).toBeNull();
  });

  it('in French: "−20 s"', async () => {
    const p = await film('touch', 'fr-FR');
    tap(p, LEFT);
    tap(p, LEFT);
    tap(p, LEFT);
    expect(seekWords(p)).toBe(playerFr['player.gesture.back']('20'));
    expect(seekWords(p)).toBe('−20 s');
  });
});

describe('the volume (a vertical swipe on the right half, touch)', () => {
  it('up louder with the bar, the controls out of the way; the bar fades a second after the lift', async () => {
    const p = await film();
    p.video.volume = 0.5;
    swipe(p, RIGHT, 700, 0, -HEIGHT * 0.25);
    expect(p.video.volume).toBe(1);
    expect(volumeShown(p)).toBe(true);
    expect(p.shown()).toBe(false);
    swipe(p, RIGHT, 300, 0, HEIGHT * 0.2);
    expect(p.video.volume).toBeCloseTo(0.6);
    p.clock.advance(VOLUME_BAR_MS - 1);
    expect(volumeShown(p)).toBe(true);
    p.clock.advance(1);
    expect(volumeShown(p)).toBe(false);
    // Not a tap: nothing else changed.
    expect(p.playback.seekTo).not.toHaveBeenCalled();
    expect(p.playback.unmute).not.toHaveBeenCalled();
  });

  it('on the left half: nothing (brightness is not offered)', async () => {
    const p = await film();
    p.video.volume = 0.5;
    swipe(p, LEFT, 700, 0, -300);
    expect(p.video.volume).toBe(0.5);
    expect(volumeShown(p)).toBe(false);
  });

  it('a muted start: the sound comes on when the finger lifts, inside its gesture', async () => {
    const p = await film();
    p.act(() => p.playback.playing({ muted: true }));
    const one = finger(p, RIGHT, 700);
    one.move(0, -100);
    one.move(0, -200);
    expect(p.playback.unmute).not.toHaveBeenCalled();
    one.up(0, -200);
    expect(p.playback.unmute).toHaveBeenCalledOnce();
  });

  it('where the page can’t set it (iOS Safari: read-only), no bar and nothing set', async () => {
    const p = await startPlayer({ uiMode: 'touch' });
    let written = 0;
    Object.defineProperty(p.video, 'volume', {
      configurable: true,
      get: () => 1,
      set: () => {
        written += 1;
      },
    });
    await p.open(FILM);
    p.act(() => p.playback.playing());
    measure(p);
    const probes = written;
    swipe(p, RIGHT, 700, 0, 300);
    expect(written).toBe(probes);
    expect(volumeShown(p)).toBe(false);
  });

  it('the level comes back on the next player screen, for the session', async () => {
    const p = await film();
    p.video.volume = 0.5;
    swipe(p, RIGHT, 300, 0, HEIGHT * 0.1);
    expect(p.video.volume).toBeCloseTo(0.3);
    // The controls hid for the bar: one Back leaves.
    p.press('back');
    await settle();
    expect(p.text()).toContain(HOME_TITLE);
    p.video.volume = 1;
    await p.open(CHANNEL);
    expect(p.video.volume).toBeCloseTo(0.3);
  });
});

describe('zapping (a sideways swipe on live, touch)', () => {
  it('left: the next channel with the banner, tuned 400 ms later; right: the previous one', async () => {
    const p = await live();
    swipe(p, MIDDLE, 450, -150, 10);
    expect(p.banner()).toContain('Channel 15');
    expect(p.playback.tuned).toHaveLength(0);
    p.clock.advance(400);
    expect(p.playback.tuned.map((ctx) => ctx.item.title)).toEqual(['Channel 15']);
    p.act(() => p.playback.playing());
    swipe(p, MIDDLE, 450, 150, -10);
    expect(p.banner()).toContain('Channel 14');
    p.clock.advance(400);
    expect(p.playback.tuned.map((ctx) => ctx.item.title)).toEqual(['Channel 15', 'Channel 14']);
  });

  it('quick swipes: only the last one tunes', async () => {
    const p = await live();
    for (let i = 0; i < 3; i += 1) {
      swipe(p, MIDDLE, 450, -150, 0);
      p.clock.advance(100);
    }
    expect(p.banner()).toContain('Channel 11');
    p.clock.advance(400);
    expect(p.playback.tuned.map((ctx) => ctx.item.title)).toEqual(['Channel 11']);
  });

  it('a tap zaps nothing at the lift: the click after it shows the controls', async () => {
    const p = await live();
    const before = p.shown();
    const one = finger(p, 40, 880);
    p.clock.advance(80);
    one.up();
    expect(p.shown()).toBe(before);
    click(p);
    expect(p.shown()).toBe(!before);
    p.clock.advance(1_000);
    expect(p.playback.zap).not.toHaveBeenCalled();
  });

  it('a double-tap does not seek; each tap shows or hides the controls at once', async () => {
    const p = await live();
    const before = p.shown();
    tap(p, RIGHT);
    expect(p.shown()).toBe(!before);
    tap(p, RIGHT);
    expect(p.shown()).toBe(before);
    p.clock.advance(1_000);
    expect(p.playback.seekTo).not.toHaveBeenCalled();
    expect(seekWords(p)).toBeNull();
  });

  it('a swipe from the left edge is the system’s back gesture: no zap', async () => {
    const p = await live();
    swipe(p, 10, 450, 200, 0);
    p.clock.advance(1_000);
    expect(p.playback.zap).not.toHaveBeenCalled();
  });

  it('a failed channel zaps on too, its panel over the row (US-51c); no seek, no volume', async () => {
    const p = await live();
    const ctx = p.playback.last();
    p.act(() =>
      p.playback.state.set({
        s: 'failed',
        ctx,
        error: appError('STREAM_FAILED', 'play'),
        external: [],
      }),
    );
    p.video.volume = 0.5;
    swipe(p, RIGHT, 600, 0, -200);
    expect(p.video.volume).toBe(0.5);
    expect(volumeShown(p)).toBe(false);
    swipe(p, MIDDLE, 300, -150, 10);
    expect(p.banner()).toContain('Channel 15');
    p.clock.advance(400);
    expect(p.playback.tuned.map((tuned) => tuned.item.title)).toEqual(['Channel 15']);
  });
});

describe('a stopped channel (BUG-PLY-13)', () => {
  it('zaps on by the swipe from "Playback stopped", its panel over the row; no seek, no volume, a tap does nothing', async () => {
    const p = await live();
    p.act(() => void p.playback.stop('external'));
    p.video.volume = 0.5;
    swipe(p, RIGHT, 600, 0, -200);
    expect(p.video.volume).toBe(0.5);
    expect(volumeShown(p)).toBe(false);
    tap(p, MIDDLE);
    p.clock.advance(1_000);
    expect(p.playback.play).toHaveBeenCalledTimes(1);
    swipe(p, MIDDLE, 300, 150, 10);
    expect(p.banner()).toContain('Channel 13');
    p.clock.advance(400);
    expect(p.playback.tuned.map((tuned) => tuned.item.title)).toEqual(['Channel 13']);
  });
});

describe.each(['tv', 'desktop'] as const)('%s mode', (uiMode) => {
  it('ignores the touch gestures; a click still shows or hides the controls', async () => {
    const p = await film(uiMode);
    p.video.volume = 0.5;
    const before = p.shown();
    for (let i = 0; i < 2; i += 1) {
      const one = finger(p, RIGHT);
      one.up();
    }
    swipe(p, RIGHT, 700, 0, -300);
    p.clock.advance(1_000);
    expect(p.playback.seekTo).not.toHaveBeenCalled();
    expect(p.video.volume).toBe(0.5);
    expect(shownFeedback(p)).toHaveLength(0);
    expect(p.shown()).toBe(before);
    p.act(() => p.picture().click());
    expect(p.shown()).toBe(!before);
  });

  it('on live, a swipe does not zap', async () => {
    const p = await live(uiMode);
    swipe(p, MIDDLE, 450, -150, 0);
    p.clock.advance(1_000);
    expect(p.playback.zap).not.toHaveBeenCalled();
  });
});
