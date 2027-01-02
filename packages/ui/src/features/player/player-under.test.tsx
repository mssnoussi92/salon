// The player's screen in the Android app (AND-05a): it holds no `<video>`, tells the picture's place to the
// slot after each render, with whether there is a picture to see, and takes full screen on itself, for the
// browser's isn't there. What the page looks like meanwhile: player-under.browser.test.tsx. Placeholders only.
import { appError } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { phone } from '../../shell/test-support.tsx';
import type { PictureUnder } from '../../shell/types.ts';
import { playerEn } from './messages.en.ts';
import {
  CHANNEL,
  contextOf,
  FILM,
  HOME_TITLE,
  settle,
  startPlayer,
  stopPlayers,
  type Player,
} from './test-support.tsx';

/** What the screen said last: whether its picture is to be seen, null once it has gone. */
let plays: boolean | null = null;
const under: PictureUnder = {
  buffered: { length: 1, start: () => 590, end: () => 690 },
  show(screen, stage, now) {
    plays = screen === null || !screen.contains(stage) ? null : now;
  },
};

beforeEach(() => {
  plays = null;
});
afterEach(() => {
  stopPlayers();
  vi.unstubAllGlobals();
});

const start = (uiMode: 'touch' | 'tv' = 'touch'): Promise<Player> =>
  startPlayer({ uiMode, slot: { element: null, under } });
/** A tablet's window, or an upright phone's. */
const tablet = (): void => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('min-width: 600px'),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
};
const fullKey = (p: Player): HTMLButtonElement | undefined =>
  [...p.host.querySelectorAll('button')].find((button) =>
    [button.textContent, button.getAttribute('aria-label')].some(
      (name) =>
        name === playerEn['player.fullscreen'] || name === playerEn['player.fullscreen.exit'],
    ),
  );
const layout = (p: Player): string | undefined =>
  p.host.querySelector<HTMLElement>('section[data-layout]')?.dataset['layout'];

describe('the picture under the page', () => {
  it('is to be seen while the item plays, paused too, and in no other state', async () => {
    const p = await start('tv');
    await p.open(CHANNEL);
    const ctx = contextOf(CHANNEL);
    expect(p.host.querySelector('video')).toBeNull();
    expect(plays).toBe(false);
    p.act(() => p.playback.playing());
    expect(plays).toBe(true);
    p.act(() => p.playback.playing({ paused: true }));
    expect(plays).toBe(true);
    p.act(() => p.playback.state.set({ s: 'recovering', ctx, attempt: 2 }));
    expect(plays).toBe(false);
    p.act(() => p.playback.playing());
    const error = appError('STREAM_FAILED', 'play');
    p.act(() => p.playback.state.set({ s: 'failed', ctx, error, external: [] }));
    expect(plays).toBe(false);
  });

  it('is given up as the screen goes', async () => {
    const p = await start('tv');
    await p.open(FILM);
    p.act(() => p.playback.playing());
    expect(plays).toBe(true);
    p.act(() => p.shell.context.navigation.back());
    expect(plays).toBeNull();
    await settle();
    expect(p.text()).toContain(HOME_TITLE);
  });
});

describe('the seek bar over the app’s picture (AND-05b)', () => {
  it('has the part that the app holds', async () => {
    const p = await start('tv');
    await p.open(FILM);
    p.act(() => {
      p.playback.position.set({ current: 600, duration: 1380 });
      p.playback.playing();
    });
    const loaded = (): string | undefined =>
      p.slider()?.querySelector<HTMLElement>('[style*="scaleX(0.5)"]')?.style.transform;
    expect(loaded()).toBe('scaleX(0.5)');
    // Far from it after a seek: nothing is drawn of it.
    p.act(() => p.playback.position.set({ current: 60, duration: 1380 }));
    expect(loaded()).toBeUndefined();
  });
});

describe('full screen in the app', () => {
  it("is the page's own on a tablet; Back puts the controls away, leaves it, then leaves the film", async () => {
    tablet();
    const p = await start();
    await p.open(FILM);
    p.act(() => p.playback.playing());
    const small = layout(p);
    expect(small).not.toBe('side');

    p.act(() => fullKey(p)?.click());
    expect([layout(p), p.shown()]).toEqual(['side', true]);
    p.press('back');
    expect([layout(p), p.shown()]).toEqual(['side', false]);
    p.press('back');
    expect(layout(p)).toBe(small);
    expect(p.playback.stop).not.toHaveBeenCalled();
    p.press('back');
    await settle();
    expect(p.text()).toContain(HOME_TITLE);
  });

  it("leaves a channel's at the first Back", async () => {
    tablet();
    const p = await start();
    await p.open(CHANNEL);
    p.act(() => p.playback.playing());
    p.act(() => fullKey(p)?.click());
    expect(layout(p)).toBe('side');
    p.press('back');
    expect(layout(p)).not.toBe('side');
    expect(p.playback.stop).not.toHaveBeenCalled();
  });

  it('has no key on a phone, whose picture grows by turning it', async () => {
    phone();
    const p = await start();
    await p.open(FILM);
    p.act(() => p.playback.playing());
    expect(fullKey(p)).toBeUndefined();
  });
});
