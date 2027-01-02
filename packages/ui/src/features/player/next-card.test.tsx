// The next episode's card (US-35; 05 §4.11.2) in the real shell and focus engine, with a stand-in
// controller and a manual Clock: it names the next episode in the last 15 s and counts down in text;
// it takes the focus only while the controls are hidden; Play now, Cancel, Back; the next one starts
// through the controller at zero only; the setting off; "Still watching?" after three episodes that
// started by themselves. The countdown's own rules are ./autoplay.test.ts's. Placeholders only.
import type { CatalogueService, LibraryService } from '@salon/core/app';
import type { Episode, ItemSummary } from '@salon/core/domain';
import { writable, type PlayContext } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { episodeItem } from '../series-detail/episodes.ts';
import { ANSWER_MS, COUNTDOWN_SEC } from './autoplay.ts';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import styles from './player.module.css';
import {
  contextOf,
  fakeFullscreen,
  HOME_TITLE,
  settle,
  startPlayer,
  stopPlayers,
  type Player,
  type PlayerOptions,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopPlayers();
  dom.restore();
});

const SERIES: ItemSummary = {
  kind: 'series',
  id: '700',
  name: 'Example Series',
  title: 'Example Series',
  categoryIds: ['300'],
};
const EPISODES = [1, 2, 3, 4, 5, 6].map((number): Episode => ({
  id: `71${String(number)}`,
  seriesId: '700',
  season: 1,
  number,
  container: 'mp4',
  title: `Part ${String(number)}`,
}));
const DURATION = 2700;

function contextFor(number: number): PlayContext {
  const episode = EPISODES[number - 1];
  if (episode === undefined) throw new Error(`no episode ${String(number)}`);
  return { ...contextOf(episodeItem(SERIES, episode)), seriesId: '700' };
}

const catalogue = {
  seriesDetail: () =>
    Promise.resolve({
      data: { id: '700', seasons: [{ number: 1 }], episodes: EPISODES, fetchedAt: 1 },
      fetchedAt: 1,
      stale: false,
      origin: 'cache',
    }),
  onRevalidated: () => () => undefined,
} as unknown as CatalogueService;

/** The controller plays the episode on screen, at `current`. */
function plays(p: Player, current = 600): void {
  p.act(() => {
    p.playback.position.set({ current, duration: DURATION });
    p.playback.playing();
  });
}

/** Its last 15 s. */
const nearEnd = (p: Player): void =>
  p.act(() => p.playback.position.set({ current: DURATION - 15, duration: DURATION }));

/** It played to its end. */
function ends(p: Player): void {
  p.act(() => p.playback.state.set({ s: 'releasing', reason: 'ended' }));
  p.act(() => p.playback.state.set({ s: 'idle' }));
}

/** Episode `number` playing, its controls hidden after 5 s. */
async function watching(number: number, options: PlayerOptions = {}): Promise<Player> {
  const library = { resumeAt: () => undefined } as unknown as LibraryService;
  const p = await startPlayer({ uiMode: 'tv', services: { catalogue, library }, ...options });
  await p.openContext(contextFor(number));
  plays(p);
  await settle();
  p.clock.advance(5_000);
  return p;
}

const card = (p: Player): string | null =>
  p.host.querySelector(`.${styles.card ?? 'none'}`)?.textContent ?? null;
const words = (seconds: number): string => playerEn['player.card.starts'](String(seconds));
const dialog = (): Element | null => document.querySelector('[role="dialog"]');

describe('the card near an episode’s end (AC1)', () => {
  it('names the next one, counts down in text, and plays it at zero, not before', async () => {
    const p = await watching(1);
    expect(card(p)).toBeNull();
    nearEnd(p);
    expect(card(p)).toContain(playerEn['player.next.title']('S1 E2', 'Part 2'));
    expect(card(p)).toContain(words(COUNTDOWN_SEC));
    expect(p.focused()).toBe('card-play');
    // Alone on the picture: the controls stay hidden.
    expect(p.shown()).toBe(false);
    p.clock.advance(9_000);
    expect(card(p)).toContain(words(1));
    expect(p.playback.play).toHaveBeenCalledOnce();
    p.clock.advance(1_000);
    await settle();
    expect(p.playback.play).toHaveBeenLastCalledWith(contextFor(2));
    expect(p.playback.stop).not.toHaveBeenCalled();
    expect(card(p)).toBeNull();
    expect(p.text()).toContain('Season 1, episode 2');
  });

  it('OK plays it now; Right then OK cancels, and the episode goes on to its end', async () => {
    const now = await watching(1);
    nearEnd(now);
    now.press('ok');
    await settle();
    expect(now.playback.play).toHaveBeenLastCalledWith(contextFor(2));
    stopPlayers();
    const p = await watching(1);
    nearEnd(p);
    p.press('right');
    expect(p.focused()).toBe('card-cancel');
    expect(p.shown()).toBe(false);
    p.press('ok');
    expect(card(p)).toBeNull();
    expect(p.focused()).toBe('picture');
    ends(p);
    p.clock.advance(60_000);
    // The end's panel, as with the setting off.
    expect(p.playback.play).toHaveBeenCalledOnce();
    expect(p.focused()).toBe('next');
  });

  it('Back cancels it first; the next Back leaves', async () => {
    const p = await watching(1);
    nearEnd(p);
    p.press('back');
    expect(card(p)).toBeNull();
    expect(p.focused()).toBe('picture');
    p.press('back');
    await settle();
    expect(p.text()).toContain(HOME_TITLE);
  });

  it('with the controls shown it leaves the focus where it is; Down reaches it, Up goes back', async () => {
    const p = await watching(1);
    p.press('ok');
    p.press('ok');
    expect(p.focused()).toBe('seek');
    nearEnd(p);
    expect(card(p)).toContain(words(COUNTDOWN_SEC));
    expect(p.focused()).toBe('seek');
    p.press('down');
    p.press('down');
    expect(p.focused()).toBe('card-play');
    p.press('up');
    expect(p.focused()).toBe('seek');
    // The controls hide after 5 s: the card takes the focus then.
    p.clock.advance(5_000);
    expect(p.shown()).toBe(false);
    expect(p.focused()).toBe('card-play');
  });

  it('Up from the card shows the controls and keeps the countdown', async () => {
    const p = await watching(1);
    nearEnd(p);
    p.clock.advance(2_000);
    p.press('up');
    expect(p.shown()).toBe(true);
    expect(p.focused()).toBe('seek');
    expect(card(p)).toContain(words(8));
  });

  it('once the episode ended with its length unknown: the card in place of the panel', async () => {
    const p = await watching(1);
    p.act(() => p.playback.position.set({ current: 640 }));
    ends(p);
    expect(card(p)).toContain(words(COUNTDOWN_SEC));
    expect(p.focused()).toBe('card-play');
    expect(p.text()).not.toContain(playerEn['player.ended.sentence']);
    p.press('right');
    p.press('ok');
    // Cancelled: the panel, its first action focused.
    expect(p.text()).toContain(playerEn['player.ended.sentence']);
    expect(p.focused()).toBe('next');
  });

  it('none after the last episode', async () => {
    const p = await watching(6);
    nearEnd(p);
    expect(card(p)).toBeNull();
    ends(p);
    expect(card(p)).toBeNull();
    expect(p.text()).toContain(playerEn['player.ended.episode']);
  });

  it('in French, on touch', async () => {
    const p = await watching(1, { uiMode: 'touch', locale: 'fr-FR' });
    nearEnd(p);
    expect(card(p)).toContain(playerFr['player.next.title']('S1 É2', 'Part 2'));
    expect(card(p)).toContain(playerFr['player.card.starts']('10'));
    p.act(() => p.button(playerFr['player.card.cancel']).click());
    expect(card(p)).toBeNull();
    stopPlayers();
    const now = await watching(1, { uiMode: 'touch', locale: 'fr-FR' });
    nearEnd(now);
    now.act(() => now.button(playerFr['player.card.now']).click());
    await settle();
    expect(now.playback.play).toHaveBeenLastCalledWith(contextFor(2));
  });
});

describe('Autoplay next episode off (AC2)', () => {
  it('no card, no countdown; turned on while it plays, the card comes', async () => {
    const autoplay = writable(false);
    const p = await watching(1, { autoplay });
    nearEnd(p);
    p.clock.advance(60_000);
    expect(card(p)).toBeNull();
    expect(p.playback.play).toHaveBeenCalledOnce();
    p.act(() => autoplay.set(true));
    expect(card(p)).toContain(words(COUNTDOWN_SEC));
  });
});

describe('"Still watching?" after three episodes that started by themselves (AC3)', () => {
  async function three(
    options: PlayerOptions = {},
    first: (p: Player) => void = () => undefined,
  ): Promise<Player> {
    const p = await watching(1, options);
    first(p);
    for (let number = 2; number <= 4; number++) {
      nearEnd(p);
      p.clock.advance(COUNTDOWN_SEC * 1_000);
      await settle();
      expect(p.playback.play).toHaveBeenLastCalledWith(contextFor(number));
      plays(p);
      await settle();
    }
    nearEnd(p);
    await settle();
    return p;
  }

  it('asks in the card’s place, Continue first; Continue plays on', async () => {
    const p = await three();
    expect(card(p)).toBeNull();
    expect(dialog()?.textContent).toContain(playerEn['player.still.title']);
    expect(dialog()?.textContent).toContain(playerEn['player.still.sentence']('60'));
    expect(document.activeElement?.textContent).toBe(playerEn['player.still.continue']);
    p.press('ok');
    await settle();
    expect(dialog()).toBeNull();
    expect(p.playback.play).toHaveBeenLastCalledWith(contextFor(5));
  });

  it('no answer in 60 s: the playback stops, its connection with it', async () => {
    const p = await three();
    p.clock.advance(ANSWER_MS);
    await settle();
    expect(dialog()).toBeNull();
    expect(p.playback.stop).toHaveBeenCalledExactlyOnceWith('idle-timeout');
    expect(p.playback.play).toHaveBeenLastCalledWith(contextFor(4));
    expect(p.text()).toContain(playerEn['player.stopped']);
  });

  it('Next episode while it waits: the question goes, and nothing stops that episode', async () => {
    const p = await three();
    expect(dialog()).not.toBeNull();
    p.act(() => p.button(playerEn['player.next']).click());
    await settle();
    expect(p.playback.play).toHaveBeenLastCalledWith(contextFor(5));
    expect(dialog()).toBeNull();
    plays(p);
    p.clock.advance(ANSWER_MS);
    await settle();
    expect(p.playback.stop).not.toHaveBeenCalled();
    expect(p.text()).toContain('Season 1, episode 5');
  });

  it('in full screen the question is inside the element shown', async () => {
    const screen = fakeFullscreen();
    try {
      const p = await three({ uiMode: 'touch' }, (player) => {
        player.act(() => player.button(playerEn['player.fullscreen']).click());
      });
      expect(dialog()?.textContent).toContain(playerEn['player.still.title']);
      // Still in full screen, four episodes later.
      expect(screen.element()).not.toBeNull();
      expect(screen.element()?.contains(dialog())).toBe(true);
      // Answered there: the next episode plays, still in full screen.
      p.press('ok');
      await settle();
      expect(p.playback.play).toHaveBeenLastCalledWith(contextFor(5));
      expect(screen.element()).toBe(document.documentElement);
    } finally {
      stopPlayers();
      screen.restore();
    }
  });

  it('Stop leaves the player; Back stays on the episode', async () => {
    const stopped = await three();
    stopped.press('right');
    stopped.press('ok');
    await settle();
    expect(stopped.text()).toContain(HOME_TITLE);
    stopPlayers();
    const p = await three();
    p.press('back');
    await settle();
    expect(dialog()).toBeNull();
    p.clock.advance(ANSWER_MS);
    expect(p.playback.stop).not.toHaveBeenCalled();
    expect(p.playback.play).toHaveBeenLastCalledWith(contextFor(4));
    expect(p.text()).toContain('Season 1, episode 4');
  });

  it('a key in between starts the count again', async () => {
    const p = await watching(1);
    for (let number = 2; number <= 5; number++) {
      nearEnd(p);
      p.clock.advance(COUNTDOWN_SEC * 1_000);
      await settle();
      plays(p);
      await settle();
      if (number === 3) p.press('up');
    }
    nearEnd(p);
    expect(dialog()).toBeNull();
    expect(card(p)).toContain(words(COUNTDOWN_SEC));
  });

  it('so does the Back that leaves the full screen of the Android app (AND-05a)', async () => {
    const buffered = { length: 0, start: () => 0, end: () => 0 };
    const slot = { element: null, under: { buffered, show: () => undefined } };
    const p = await watching(1, { uiMode: 'touch', slot });
    const layout = () =>
      p.host.querySelector<HTMLElement>('section[data-layout]')?.dataset['layout'];
    const small = layout();
    p.act(() => p.button(playerEn['player.fullscreen']).click());
    expect(layout()).not.toBe(small);
    /** The episode's end, the next one, and its controls gone again. */
    const goesOn = async (): Promise<void> => {
      nearEnd(p);
      p.clock.advance(COUNTDOWN_SEC * 1_000);
      await settle();
      plays(p);
      await settle();
      p.clock.advance(5_000);
    };
    await goesOn();
    await goesOn();
    expect(p.shown()).toBe(false);
    p.press('back');
    expect(layout()).toBe(small);
    await goesOn();
    await goesOn();
    nearEnd(p);
    expect(dialog()).toBeNull();
    expect(card(p)).toContain(words(COUNTDOWN_SEC));
  });
});
