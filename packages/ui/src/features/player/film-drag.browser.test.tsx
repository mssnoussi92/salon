// A finger that moves a film's time, and one that changes the film (US-42 AC3, US-70 AC3; 05 §4.11.1, §5.8), in
// a real Chromium with the real stylesheets and real touches, on the phone and the Fold, each way up, in the
// browser and as the Android app has the page (the picture under it, the bars' room around it). The owner's
// finding of 2027-01-02: a drag on the seek bar changed the film, for the bar let every finger through to the
// picture. So: on the bar the time goes where the finger is; beside it, over the table's words and hours, it
// goes with the finger from where it is; with the keys up no swipe changes the film, and once they are gone
// only a long, flat one on the picture does. Placeholders only.
import { createFakeSalonNative, type FakeSalonNative } from '@salon/test-fixtures/salon-native';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page as browser } from 'vitest/browser';
import {
  addGlobalStyles,
  dragTo,
  fingers,
  letGo,
  mouse,
  placeOn,
  pressDown,
  swipe,
  takeFinger,
  type At,
} from '../../components/press.test-support.ts';
import { atRest } from '../../shell/test-support.tsx';
import { pageOver, type PageOverApp } from '../../shell/underlay/test-support.ts';
import { fakeCatalogue } from '../live/test-support.tsx';
import { EDGE_PX } from './edge.ts';
import styles from './player.module.css';
import { CONTROLS_HIDE_MS } from './seek.ts';
import { DIM_AFTER_MS } from './table-layout.ts';
import {
  FILM,
  filmContextOf,
  filmList,
  liveChannels,
  startPlayer,
  stopPlayers,
  zapContextOf,
  type Player,
} from './test-support.tsx';

let app: FakeSalonNative | null = null;
let page: PageOverApp | null = null;

beforeAll(() => addGlobalStyles());
afterEach(async () => {
  // A case that failed in the middle of a drag leaves no finger down for the next one.
  await takeFinger().catch(() => undefined);
  stopPlayers();
  page?.dispose();
  app?.dispose();
  [app, page] = [null, null];
  document.documentElement.removeAttribute('data-ui');
});

const SIZES = {
  'the Fold closed': [344, 882],
  'a phone': [412, 915],
  'a phone on its side': [915, 412],
  'the Fold closed, on its side': [882, 344],
  'the Fold opened': [884, 1104],
  'the Fold opened, turned': [1104, 884],
} as const;
type Name = keyof typeof SIZES;
const NAMES = Object.keys(SIZES) as Name[];
const SCREENS = (['the browser', 'the app'] as const).flatMap((where) =>
  NAMES.map((name) => ({ where, name })),
);
type Where = (typeof SCREENS)[number]['where'];

/** A film of 8,000 s, 2,000 s in. */
const LENGTH = 8_000;
const REACHED = 2_000;

function plays(p: Player): void {
  p.act(() => {
    p.playback.position.set({ current: REACHED, duration: LENGTH });
    p.playback.playing();
  });
}

async function screen(where: Where, name: Name): Promise<Player> {
  stopPlayers();
  const [width, height] = SIZES[name];
  await browser.viewport(width, height);
  document.documentElement.setAttribute('data-ui', 'touch');
  if (where === 'the browser') return startPlayer({ uiMode: 'touch' });
  page?.dispose();
  app?.dispose();
  app = createFakeSalonNative({ ui: 'touch', insets: { top: 40, right: 0, bottom: 24, left: 0 } });
  page = pageOver(app);
  return startPlayer({
    uiMode: 'touch',
    slot: page.video,
    services: { catalogue: fakeCatalogue() },
  });
}

/** The keys a tap shows and hides; on the upright Fold those on the picture, for its table stays. */
const keysUp = (p: Player): boolean => p.host.querySelector('[data-controls]') !== null;

/** The second film of four plays, its keys on the screen, or gone. */
async function film(where: Where, name: Name, keys: boolean): Promise<Player> {
  const p = await screen(where, name);
  await p.openContext(filmContextOf(filmList(4), 1));
  plays(p);
  await atRest();
  if (keysUp(p) !== keys) p.act(() => p.picture().click());
  await atRest();
  expect(keysUp(p)).toBe(keys);
  return p;
}

const bar = (p: Player): HTMLElement => {
  const found = p.slider();
  if (found === null) throw new Error('no seek bar');
  return found;
};
const table = (p: Player): HTMLElement => {
  const found = bar(p).closest<HTMLElement>(`.${styles.slot ?? 'none'}`);
  if (found === null) throw new Error('no table');
  return found;
};
const title = (p: Player): string => p.host.querySelector('h1')?.textContent ?? '';
/** The last time the player was sent to; null when it never was. */
const sent = (p: Player): number | null => p.playback.seekTo.mock.lastCall?.[0] ?? null;
const by = (at: At, dx: number, dy = 0): At => ({ x: at.x + dx, y: at.y + dy });
/** A place on the picture: shares of its width, and of the height over the table. */
const onPicture = (p: Player, across: number, down = 0.5): At => {
  const at = placeOn(p.picture(), 0);
  const { width } = p.picture().getBoundingClientRect();
  const over = table(p).getBoundingClientRect().top;
  return { x: at.x + (across - 0.5) * width, y: at.y + over * down };
};

/** What a finger that lands on `at` touches. */
const under = (at: At): Element | null => {
  const frame = window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0 };
  return document.elementFromPoint(at.x - frame.left, at.y - frame.top);
};

const length = (p: Player): number => bar(p).getBoundingClientRect().width;

/**
 * The time moved with the finger from `start`, `dx` to the right, and no more than the track's own sides add;
 * the slop before a drag is known stays out.
 */
function expectMoved(p: Player, dx: number, start = REACHED): void {
  const all = (dx / length(p)) * LENGTH;
  const [least, most] = [start + all * 0.7, start + all * 1.1].sort((a, b) => a - b);
  expect(sent(p)).toBeGreaterThanOrEqual(least ?? 0);
  expect(sent(p)).toBeLessThanOrEqual(most ?? 0);
}

describe('a film, its keys on the screen', () => {
  it.each(SCREENS)('$where, $name: a drag on the bar moves the time', async ({ where, name }) => {
    const p = await film(where, name, true);
    for (const off of [-20, 0, 20]) {
      const from = by(placeOn(bar(p)), -60, off);
      // A key may stand over the foot of the bar's box, on a phone held sideways.
      if (under(from)?.closest('button:not([tabindex="-1"])')) continue;
      const to = by(from, 120);
      await pressDown('finger', from);
      await dragTo(from, to);
      await atRest();
      // The time under the finger, over the fingertip, whole in the window.
      const time = bar(p).querySelector<HTMLElement>('span > span > span[aria-hidden]');
      const at = time?.getBoundingClientRect() ?? new DOMRect();
      expect(time?.textContent).toMatch(/^\d+:\d\d(:\d\d)?$/);
      expect(Number(getComputedStyle(time as HTMLElement).opacity)).toBe(1);
      expect(at.bottom).toBeLessThan(placeOn(bar(p)).y - placeOn(p.picture(), 0).y - 20);
      expect(at.left).toBeGreaterThanOrEqual(0);
      expect(at.right).toBeLessThanOrEqual(window.innerWidth);
      // And at both ends of the bar, where half of it would leave the window.
      for (const end of off === 0 ? [-0.5, 0.5] : []) {
        const there = by(placeOn(bar(p)), end * length(p));
        await dragTo(to, there);
        await atRest();
        const box = time?.getBoundingClientRect() ?? new DOMRect();
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(window.innerWidth);
        await dragTo(there, to);
      }
      await letGo('finger', to);
      await atRest();
      expect(title(p)).toContain('Film 2');
      // Where the finger is: half the bar and 60 px.
      const width = bar(p).getBoundingClientRect().width;
      expect(Math.abs((sent(p) ?? 0) - LENGTH * (0.5 + 60 / width))).toBeLessThan(LENGTH * 0.02);
      expect(p.playback.play).toHaveBeenCalledOnce();
    }
  });

  it.each(SCREENS)(
    '$where, $name: beside the bar too, wherever no key is',
    async ({ where, name }) => {
      const p = await film(where, name, true);
      const { height } = table(p).getBoundingClientRect();
      const middle = placeOn(bar(p));
      const top = placeOn(table(p), 0).y;
      /** Every 24 px down the table, where a finger meets no key and not the bar. */
      const spots: number[] = [];
      for (let y = top + 6; y < top + height - 4; y += 24) {
        if (under({ x: middle.x - 50, y }) === p.picture()) spots.push(y);
      }
      expect(spots.length).toBeGreaterThan(0);
      // The highest, the middle and the lowest of them.
      const tried = new Set([0, spots.length >> 1, spots.length - 1].map((at) => spots[at] ?? 0));
      for (const y of tried) {
        // The stand-in player stays where it was: each drag starts from the same time.
        p.playback.seekTo.mockClear();
        const from = { x: middle.x - 50, y };
        await swipe(from, by(from, 110));
        expect(title(p)).toContain('Film 2');
        expectMoved(p, 110);
      }
    },
  );

  it.each(SCREENS)(
    '$where, $name: a swipe on the picture changes nothing',
    async ({ where, name }) => {
      const p = await film(where, name, true);
      for (const [from, to] of [
        [0.85, 0.15],
        [0.15, 0.85],
      ] as const) {
        await swipe(onPicture(p, from, 0.7), onPicture(p, to, 0.7));
        expect(title(p)).toContain('Film 2');
      }
      expect(sent(p)).toBeNull();
    },
  );
});

describe('a film, its keys gone', () => {
  it.each(SCREENS)(
    '$where, $name: a drag where the bar stands brings them back and moves the time',
    async ({ where, name }) => {
      const p = await film(where, name, false);
      const from = by(placeOn(bar(p)), -50);
      await swipe(from, by(from, 110));
      expect(keysUp(p)).toBe(true);
      expect(title(p)).toContain('Film 2');
      // On the upright Fold the bar is always there, and the finger on it: the time goes where it is.
      const start = name === 'the Fold opened' ? LENGTH / 2 - (50 / length(p)) * LENGTH : REACHED;
      expectMoved(p, 110, start);
    },
  );

  it.each(SCREENS)(
    '$where, $name: a long, flat swipe on the picture changes the film, no other',
    async ({ where, name }) => {
      const p = await film(where, name, false);
      const quarter = window.innerWidth / 4;
      const from = onPicture(p, 0.8);
      await swipe(from, by(from, -(quarter - 6)));
      await swipe(from, by(from, -(quarter + 30), quarter * 0.7));
      expect(title(p)).toContain('Film 2');
      expect(keysUp(p)).toBe(false);
      await swipe(from, by(from, -(quarter + 6)));
      expect(title(p)).toContain('Film 3');
      expect(sent(p)).toBeNull();
    },
  );
});

/** `px` from the window's left side, or from its right one when negative, at the height of `y`. */
function fromSide(px: number, y: number): At {
  const left = window.frameElement?.getBoundingClientRect().left ?? 0;
  return { x: left + (px < 0 ? window.innerWidth : 0) + px, y };
}

describe('a finger from the side, as in Android’s Back', () => {
  const FOLDED = SCREENS.filter(({ name }) => name === 'the Fold closed' || name === 'a phone');
  /** The height of the bar, and one over it, among the table's words. */
  const heights = (p: Player) => [placeOn(bar(p)).y, placeOn(table(p), 0).y + 6];
  const shown = (p: Player) => bar(p).getAttribute('aria-valuenow');
  /** The stand-in goes where it is sent, as a player does; where it was when the film was left. */
  function keepsPlace(p: Player): () => number | null {
    let place: number | null = null;
    const { position, seekTo, stop } = p.playback;
    seekTo.mockImplementation((current) => position.set({ current, duration: LENGTH }));
    const leave = stop.getMockImplementation();
    stop.mockImplementation((reason) => {
      place = position.get().current;
      return leave?.(reason) ?? Promise.resolve();
    });
    return () => place;
  }

  it.each(FOLDED)(
    '$where, $name: one the system takes moves no time, and Back keeps the film’s own place',
    async ({ where, name }) => {
      const p = await film(where, name, true);
      const place = keepsPlace(p);
      for (const y of heights(p)) {
        for (const px of [EDGE_PX + 4, -EDGE_PX - 4]) {
          const from = fromSide(px, y);
          await pressDown('finger', from);
          await dragTo(from, by(from, px < 0 ? -40 : 40));
          await atRest();
          expect(shown(p)).not.toBe(String(REACHED));
          await takeFinger();
          await atRest();
          expect(shown(p)).toBe(String(REACHED));
        }
      }
      expect(title(p)).toContain('Film 2');
      // The first Back hides the controls.
      p.press('back');
      p.press('back');
      await atRest();
      expect(place()).toBe(REACHED);
      expect(sent(p)).toBeNull();
    },
  );

  it.each(FOLDED)(
    '$where, $name: with the keys gone they go again, so that one Back leaves the film',
    async ({ where, name }) => {
      const p = await film(where, name, false);
      const place = keepsPlace(p);
      const from = fromSide(EDGE_PX + 4, placeOn(bar(p)).y);
      await pressDown('finger', from);
      await dragTo(from, by(from, 40));
      await atRest();
      expect(keysUp(p)).toBe(true);
      await takeFinger();
      await atRest();
      expect(keysUp(p)).toBe(false);
      p.press('back');
      await atRest();
      expect(place()).toBe(REACHED);
    },
  );

  it.each(FOLDED)(
    '$where, $name: a drag that starts under 24 px from a side does nothing, on the bar or beside it',
    async ({ where, name }) => {
      const p = await film(where, name, true);
      for (const y of heights(p)) {
        for (const px of [EDGE_PX - 2, 2 - EDGE_PX]) {
          const from = fromSide(px, y);
          const to = by(from, px < 0 ? -120 : 120);
          await pressDown('finger', from);
          await dragTo(from, to);
          await atRest();
          expect(shown(p)).toBe(String(REACHED));
          await letGo('finger', to);
          await atRest();
          expect(sent(p)).toBeNull();
          expect(title(p)).toContain('Film 2');
        }
      }
    },
  );
});

describe('the line breaks while a finger holds the time', () => {
  const PLACES = (['the Fold closed', 'the Fold opened, turned'] as const).flatMap((name) =>
    (['on the bar', 'beside it'] as const).map((place) => ({ name, place })),
  );
  const shown = (p: Player) => bar(p).getAttribute('aria-valuenow');
  /** A finger that moved the time 60 px on and still holds it, as the line breaks. */
  async function held(name: Name, place: string): Promise<{ p: Player; at: At }> {
    const p = await film('the app', name, true);
    const middle = placeOn(bar(p));
    const from = place === 'on the bar' ? middle : { x: middle.x, y: placeOn(table(p), 0).y + 6 };
    const at = by(from, 60);
    await pressDown('finger', from);
    await dragTo(from, at);
    const ctx = p.playback.play.mock.lastCall?.[0];
    if (ctx === undefined) throw new Error('nothing plays');
    p.act(() => p.playback.state.set({ s: 'recovering', ctx, attempt: 1 }));
    await atRest();
    expect(p.slider()).toBeNull();
    return { p, at };
  }
  /** The film plays again, a little further on. */
  async function back(p: Player): Promise<void> {
    p.act(() => {
      p.playback.position.set({ current: REACHED + 100, duration: LENGTH });
      p.playback.playing();
    });
    await atRest();
  }

  it.each(PLACES)('$name: a finger $place that lifts meanwhile', async ({ name, place }) => {
    const { p, at } = await held(name, place);
    await letGo('finger', at);
    await back(p);
    expect(shown(p)).toBe(String(REACHED + 100));
    expect(sent(p)).toBeNull();
    p.act(() => p.clock.advance(CONTROLS_HIDE_MS));
    expect(keysUp(p)).toBe(false);
  });

  it.each(PLACES)('$name: a finger $place that lifts after it', async ({ name, place }) => {
    const { p, at } = await held(name, place);
    await back(p);
    const there = by(at, 20);
    await dragTo(at, there);
    await atRest();
    const before = shown(p);
    await letGo('finger', there);
    await atRest();
    // The bar that was held is gone with its finger. Beside it the finger still holds the time on the screen.
    const asked = sent(p) === null ? null : String(Math.round(sent(p) ?? 0));
    const own = String(REACHED + 100);
    expect([before, asked]).toEqual(place === 'on the bar' ? [own, null] : [before, before]);
    expect(before === own).toBe(place === 'on the bar');
    p.act(() => p.clock.advance(CONTROLS_HIDE_MS));
    expect(keysUp(p)).toBe(false);
  });
});

describe('two fingers', () => {
  it.each(['the Fold closed', 'the Fold opened, turned'] as const)(
    '%s: the first one that holds the time keeps it, and it is asked for once',
    async (name) => {
      for (const first of ['on the bar', 'beside it']) {
        const p = await film('the app', name, true);
        const onBar = placeOn(bar(p));
        const beside = { x: onBar.x, y: placeOn(table(p), 0).y + 6 };
        const [one, two] = first === 'on the bar' ? [onBar, beside] : [beside, onBar];
        await pressDown('finger', one);
        await dragTo(one, by(one, 40));
        await atRest();
        const before = bar(p).getAttribute('aria-valuenow');
        expect(before).not.toBe(String(REACHED));
        await fingers('touchStart', by(one, 40), by(two, -60));
        for (const dx of [-70, -80, -90, -100])
          await fingers('touchMove', by(one, 40), by(two, dx));
        await atRest();
        expect(bar(p).getAttribute('aria-valuenow')).toBe(before);
        await letGo('finger', one);
        await atRest();
        expect(p.playback.seekTo).toHaveBeenCalledOnce();
        expect(String(Math.round(sent(p) ?? 0))).toBe(before);
        expect(title(p)).toContain('Film 2');
      }
    },
  );
});

describe('the rest', () => {
  it('the films beside it, on the opened Fold: a drag among them is theirs', async () => {
    for (const keys of [true, false]) {
      const p = await film('the browser', 'the Fold opened', keys);
      const heading = p.host.querySelector('h2');
      if (heading === null) throw new Error('no second page');
      await swipe(by(placeOn(heading), 100), by(placeOn(heading), -150));
      expect(title(p)).toContain('Film 2');
      expect(sent(p)).toBeNull();
    }
  });

  it('an episode: the bar and the low part move its time, and no swipe changes it', async () => {
    const p = await screen('the browser', 'a phone');
    await p.open({ ...FILM, kind: 'episode' });
    plays(p);
    await atRest();
    if (keysUp(p)) p.act(() => p.picture().click());
    await atRest();
    await swipe(onPicture(p, 0.85), onPicture(p, 0.15));
    expect(sent(p)).toBeNull();
    const from = by(placeOn(bar(p)), -50);
    await swipe(from, by(from, 110));
    expectMoved(p, 110);
    expect(p.playback.play).toHaveBeenCalledOnce();
  });

  it('a tap on the bar of a dimmed Fold lights it and moves nothing; a drag moves the time', async () => {
    const p = await film('the browser', 'the Fold opened', false);
    const dim = async (): Promise<void> => {
      p.clock.advance(DIM_AFTER_MS);
      await atRest();
      expect(p.host.querySelector('[data-dim]')).not.toBeNull();
    };
    await dim();
    const at = by(placeOn(bar(p)), 100);
    await pressDown('finger', at);
    await letGo('finger', at);
    await atRest();
    expect(p.host.querySelector('[data-dim]')).toBeNull();
    expect(sent(p)).toBeNull();
    await dim();
    await swipe(at, by(at, 110));
    expectMoved(p, 110);
  });

  it.each(NAMES)(
    'a channel on %s: 48 px change it, over its table as over the picture',
    async (name) => {
      const start = async (): Promise<Player> => {
        const p = await screen('the browser', name);
        await p.openContext(zapContextOf(liveChannels(6), 3));
        p.act(() => p.playback.playing());
        await atRest();
        if (!keysUp(p)) p.act(() => p.picture().click());
        await atRest();
        return p;
      };
      const first = await start();
      const thread = first.host.querySelector(`.${styles.slot ?? 'none'} h1`);
      if (thread === null) throw new Error('no words');
      for (const from of [placeOn(first.picture(), 0.3), placeOn(thread)]) {
        const p = await start();
        if (under(from) !== p.picture()) continue;
        await swipe(from, by(from, -60));
        expect(p.playback.zap.mock.calls.length).toBe(1);
      }
    },
  );

  it('the mouse moves the time on the laptop', async () => {
    await browser.viewport(1366, 768);
    document.documentElement.setAttribute('data-ui', 'desktop');
    const p = await startPlayer({ uiMode: 'desktop' });
    await p.open(FILM);
    plays(p);
    await atRest();
    const at = by(placeOn(bar(p)), 200);
    await mouse('mouseMoved', at);
    await mouse('mousePressed', at);
    await mouse('mouseReleased', at);
    await atRest();
    const width = bar(p).getBoundingClientRect().width;
    expect(Math.abs((sent(p) ?? 0) - LENGTH * (0.5 + 200 / width))).toBeLessThan(LENGTH * 0.02);
  });
});
