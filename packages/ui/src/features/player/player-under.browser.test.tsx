// The page over the Android app's picture, in a real Chromium with the real stylesheets (AND-05a; ADR-0021
// §1, §4; 05 §3.7). Under the page lies a colour in place of the app, then another one: the pixels that
// change with it are those where the page is clear, were it as a tint. While something plays they are the
// rectangle the page told the app (`player.layout`, as the fake app heard it), whole, and no other; in every
// other state there is none. Placeholders only.
import { appError } from '@salon/core/domain';
import type { NativeRect, PlaybackState } from '@salon/core/ports';
import { createFakeSalonNative, type FakeSalonNative } from '@salon/test-fixtures/salon-native';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cdp, page as browser } from 'vitest/browser';
import { pictureOf, type Picture } from '../../components/picture.test-support.ts';
import { addGlobalStyles } from '../../components/press.test-support.ts';
import { atRest } from '../../shell/test-support.tsx';
import { pageOver, type PageOverApp } from '../../shell/underlay/test-support.ts';
import { fakeCatalogue } from '../live/test-support.tsx';
import { playerEn } from './messages.en.ts';
import {
  FILM,
  liveChannels,
  startPlayer,
  stopPlayers,
  zapContextOf,
  type Player,
} from './test-support.tsx';

const UNDER = ['rgb(255 0 255)', 'rgb(0 255 0)'] as const;

/**
 * What the owner has: the CHiQ's page, a phone, the Fold opened (UNVERIFIED: the phones' own numbers). A
 * device paints a box to its own whole pixels, as the page counts them; this emulated density to CSS ones.
 * So in these windows both are the same: every place falls on whole CSS pixels.
 */
const WINDOWS = {
  'the TV': { ui: 'tv', size: [960, 540], density: 2, whole: true },
  'a phone upright': { ui: 'touch', size: [416, 816], density: 2.625, whole: false },
  'a phone on its side': { ui: 'touch', size: [816, 416], density: 2.625, whole: true },
  'the Fold opened': { ui: 'touch', size: [880, 1104], density: 2, whole: false },
  'the Fold opened, turned': { ui: 'touch', size: [1104, 880], density: 2, whole: false },
} as const;
interface Shape {
  readonly ui: 'tv' | 'touch';
  readonly size: readonly [number, number];
  readonly density: number;
  /** The picture has the whole window. */
  readonly whole: boolean;
}

async function resize({ size, density }: Shape): Promise<void> {
  await browser.viewport(...size);
  // The browser sets the size in its own time and the density back with it, and takes the one it had for
  // no change.
  await vi.waitFor(async () => {
    await cdp().send('Emulation.clearDeviceMetricsOverride');
    await cdp().send('Emulation.setDeviceMetricsOverride', {
      ...{ width: 0, height: 0, mobile: false },
      deviceScaleFactor: density,
    });
    expect([innerWidth, innerHeight, devicePixelRatio]).toEqual([...size, density]);
  });
  // A device's window has another size with other pixels; this one has not, so the browser says nothing.
  window.dispatchEvent(new Event('resize'));
}

/** The test's own frame: its ground is what lies under the page. */
const under = (): HTMLElement => window.frameElement as HTMLElement;

let app: FakeSalonNative | null = null;
let page: PageOverApp | null = null;

beforeAll(() => {
  addGlobalStyles();
  // index.html's own. A frame whose scheme isn't its page's would get a ground of the browser's.
  for (const page of [document.documentElement, under()]) page.style.colorScheme = 'dark';
});
afterEach(async () => {
  stopPlayers();
  page?.dispose();
  app?.dispose();
  [app, page] = [null, null];
  document.documentElement.removeAttribute('data-ui');
  under().style.background = '';
  await cdp().send('Emulation.clearDeviceMetricsOverride');
});

interface Over {
  readonly p: Player;
  readonly app: FakeSalonNative;
  readonly page: PageOverApp;
}

async function start(at: Shape, insets = { top: 0, right: 0, bottom: 0, left: 0 }): Promise<Over> {
  await resize(at);
  const { ui } = at;
  document.documentElement.setAttribute('data-ui', ui);
  app = createFakeSalonNative({ ui, insets });
  page = pageOver(app);
  const p = await startPlayer({
    uiMode: ui,
    slot: page.video,
    services: { catalogue: fakeCatalogue() },
  });
  return { p, app, page };
}

const CHANNELS = liveChannels(6);

async function playsFilm({ p }: Over): Promise<void> {
  await p.open(FILM);
  p.act(() => {
    p.playback.position.set({ current: 600, duration: 6000 });
    p.playback.playing();
  });
  await atRest();
}

/** The controls away, as they go by themselves; on the upright Fold they lie under the picture and stay. */
async function away({ p }: Over): Promise<void> {
  p.act(() => p.picture().click());
  await atRest();
}

/**
 * Where the page is clear, in the window's own pixels: how many there are, and the box around them. Looks at
 * every `step`th pixel each way.
 */
async function clear(step = 1): Promise<{ readonly count: number; readonly rect: NativeRect }> {
  await atRest();
  // What never ends (a spinner) is the same in both pictures.
  // eslint-disable-next-line compat/compat -- the tests' own Chromium has it (84), not the floor's
  const moving = document.getAnimations();
  for (const each of moving) each.pause();
  const over: Picture[] = [];
  for (const colour of UNDER) {
    under().style.background = colour;
    over.push(await pictureOf());
  }
  for (const each of moving) each.play();
  const [one, other] = over;
  if (one === undefined || other === undefined) throw new Error('no picture');
  let [count, left, top, right, bottom] = [0, one.width, one.height, 0, 0];
  for (let y = 0; y < one.height; y += step) {
    for (let x = 0; x < one.width; x += step) {
      const [a, b] = [one.at(x, y), other.at(x, y)];
      if (a.every((part, i) => part === b[i])) continue;
      count += 1;
      [left, right] = [Math.min(left, x), Math.max(right, x + 1)];
      [top, bottom] = [Math.min(top, y), Math.max(bottom, y + 1)];
    }
  }
  return { count, rect: { x: left, y: top, w: right - left, h: bottom - top } };
}

/** The page is clear in the picture's place, all of it, and nowhere else. */
async function expectPicture(at: Shape, { page: { layout } }: Over): Promise<void> {
  const [w, h] = at.size.map((css) => css * at.density) as [number, number];
  const place = layout().rect ?? { x: 0, y: 0, w, h };
  expect(await clear()).toEqual({ count: place.w * place.h, rect: place });
}

describe('the picture shows where the page said it is, to the pixel', () => {
  for (const [name, at] of Object.entries(WINDOWS)) {
    it(`on ${name}`, async () => {
      const over = await start(at);
      await playsFilm(over);
      const { lift } = over.page.layout().subtitles;
      await away(over);
      const { rect, subtitles } = over.page.layout();
      expect(rect === null).toBe(at.whole);
      await expectPicture(at, over);
      // Over the table while it covers the picture's foot; a table beside the picture covers nothing.
      expect(lift > subtitles.lift).toBe(at.whole);
      expect(over.p.host.querySelector('video')).toBeNull();
      expect(over.app.refused).toEqual([]);
    });
  }

  it('turned, then in full screen, then back: it is said again each time, and only then', async () => {
    const over = await start(WINDOWS['the Fold opened, turned']);
    await playsFilm(over);
    const wide = over.page.layout();
    expect(wide.rect).toMatchObject({ x: 0, y: 0 });

    over.p.act(() => over.p.button(playerEn['player.fullscreen']).click());
    await away(over);
    expect(over.page.layout().rect).toBeNull();
    await expectPicture(WINDOWS['the Fold opened, turned'], over);

    // Back leaves full screen first, the film after that.
    over.p.press('back');
    expect(over.p.playback.stop).not.toHaveBeenCalled();
    await atRest();
    expect(over.page.layout()).toEqual(wide);

    await resize(WINDOWS['the Fold opened']);
    await atRest();
    expect(over.page.layout().rect).toMatchObject({ x: 0, y: 128, w: 1760 });

    // Nothing moves: nothing is said, however long it plays.
    const said = over.page.layouts().length;
    for (let sec = 601; sec < 631; sec += 1) {
      over.p.act(() => over.p.playback.position.set({ current: sec, duration: 6000 }));
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    expect(over.page.layouts()).toHaveLength(said);
  });
});

describe('the page is whole while nothing plays', () => {
  /** Each look is two pictures of the whole window: in two tests, so that a busy machine has the time. */
  const open = async (name: 'the TV' | 'a phone upright' | 'the Fold opened') => {
    const over = await start({ ...WINDOWS[name], density: 1 });
    const { p } = over;
    const seen = async (): Promise<boolean> => (await clear(4)).count > 0;
    const plays = async (paused = false): Promise<boolean> => {
      p.act(() => p.playback.playing({ paused }));
      return seen();
    };
    return { p, seen, plays };
  };

  for (const name of ['the TV', 'a phone upright', 'the Fold opened'] as const) {
    it(`on ${name}, state by state`, async () => {
      const { p, seen, plays } = await open(name);
      const to = async (state: PlaybackState): Promise<boolean> => {
        p.act(() => p.playback.state.set(state));
        return seen();
      };
      expect(await seen()).toBe(false);

      const ctx = await p.openContext(zapContextOf(CHANNELS, 2));
      expect(p.playback.state.get().s).toBe('starting');
      expect(await seen()).toBe(false);

      expect(await plays()).toBe(true);
      expect(await plays(true)).toBe(true);
      expect(await to({ s: 'recovering', ctx, attempt: 1 })).toBe(false);
      expect(await plays()).toBe(true);
      const error = appError('STREAM_FAILED', 'play');
      expect(await to({ s: 'failed', ctx, error, external: [] })).toBe(false);
    });

    it(`on ${name}, from one channel to the next, then away while it plays`, async () => {
      const { p, seen, plays } = await open(name);
      await p.openContext(zapContextOf(CHANNELS, 2));
      expect(await plays()).toBe(true);
      p.act(() => p.playback.zap(1));
      p.clock.advance(400);
      expect(p.playback.state.get().s).toBe('starting');
      expect(await seen()).toBe(false);
      expect(await plays()).toBe(true);
      p.act(() => p.shell.context.navigation.back());
      expect(document.documentElement.hasAttribute('data-underlay')).toBe(false);
      expect(await seen()).toBe(false);
    });
  }
});

describe('what the system covers', () => {
  const INSETS = { top: 84, right: 0, bottom: 63, left: 126 };

  it("keeps the phone's keys clear of it, on its side; the picture runs under it", async () => {
    const at = WINDOWS['a phone on its side'];
    const over = await start(at, INSETS);
    await playsFilm(over);
    expect(over.page.layout().rect).toBeNull();
    for (const button of over.p.host.querySelectorAll('button')) {
      if (button === over.p.picture() || getComputedStyle(button).visibility === 'hidden') continue;
      const { left, top, bottom } = button.getBoundingClientRect();
      expect(left).toBeGreaterThanOrEqual(INSETS.left / at.density);
      expect(top).toBeGreaterThanOrEqual(INSETS.top / at.density);
      expect(bottom).toBeLessThanOrEqual(window.innerHeight - INSETS.bottom / at.density);
    }
  });

  it('moves the upright picture down with it, and follows a change', async () => {
    const over = await start(WINDOWS['the Fold opened'], INSETS);
    await playsFilm(over);
    // 64 px and the bar: 128 + 84.
    expect(over.page.layout().rect).toMatchObject({ x: 0, y: 212 });
    over.app.say({ type: 'insets', top: 0, right: 0, bottom: 0, left: 0 });
    await atRest();
    expect(over.page.layout().rect).toMatchObject({ x: 0, y: 128 });
  });

  it('changes nothing on the TV, whose safe area is its own', async () => {
    const over = await start(WINDOWS['the TV'], INSETS);
    await playsFilm(over);
    const probe = getComputedStyle(document.documentElement);
    expect(probe.getPropertyValue('--safe-area-top').trim()).toBe('0px');
    expect(over.page.layout().rect).toBeNull();
  });
});
