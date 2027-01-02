// The next episode in the player (US-36, SER-10; 05 §4.11.1, §4.11.4): the episode after the one
// on screen worked out from the series details already loaded, with no stream asked for (AC1);
// Next episode in the controls (TV and desktop at the end of the button row, the phone's seek row,
// a failed episode's row under its panel: US-51c) and on the panel once an episode ended; the
// details read again first, no older than 6 h (AC2),
// then the next episode played through the controller (the stand-in here: the real lease is
// core's next-episode.test.ts). The real shell and focus engine, a manual Clock, a catalogue and a
// library the tests answer. Placeholders only.
import type { CatalogueService, LibraryService, Revalidated } from '@salon/core/app';
import type { Episode, ItemKey, ItemSummary, SeriesDetail } from '@salon/core/domain';
import {
  writable,
  type ExternalKind,
  type PlaybackTracks,
  type PlayContext,
} from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { labelFor } from '../errors/test-support.ts';
import { episodeItem } from '../series-detail/episodes.ts';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import { sameView, viewOf, type PlayerView } from './player-model.ts';
import styles from './player.module.css';
import {
  contextOf,
  FILM,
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

const SERIES_ID = '700';
const SERIES: ItemSummary = {
  kind: 'series',
  id: SERIES_ID,
  name: 'Example Series',
  title: 'Example Series',
  categoryIds: ['300'],
  image: 'http://provider.example:8080/covers/700.jpg',
};
const TITLES: Readonly<Record<string, string>> = {
  '711': 'First',
  '712': 'Second',
  '713': 'Third',
};

/** Episode `number` of season `season`, ID `7<season><number>`; S02E01 has no title. */
function ep(season: number, number: number): Episode {
  const id = `7${String(season)}${String(number)}`;
  const title = TITLES[id];
  const base = { id, seriesId: SERIES_ID, season, number, container: 'mkv' };
  return title === undefined ? base : { ...base, title };
}

const detailOf = (episodes: readonly Episode[]): SeriesDetail => ({
  id: SERIES_ID,
  seasons: [{ number: 1 }, { number: 2 }],
  episodes,
  fetchedAt: 1,
});
const ALL = detailOf([ep(1, 1), ep(1, 2), ep(1, 3), ep(2, 1)]);

/** What the series page hands the player for an episode (US-33): the series, its hint. */
function episodeContext(episode: Episode): PlayContext {
  const item = episodeItem(SERIES, episode);
  return { ...contextOf(item), seriesId: SERIES_ID, langHint: ['fr'] };
}

interface Read {
  readonly id: string;
  readonly priority: string | undefined;
  readonly maxAgeMs: number | undefined;
}

/** A catalogue whose series details the test sets, holds and revalidates. */
function fakeCatalogue(initial: SeriesDetail) {
  let held: (() => void)[] | null = null;
  const listeners = new Set<(event: Revalidated) => void>();
  const refuse = () => Promise.reject(new Error('not in these tests'));
  const state = {
    detail: initial,
    reads: [] as Read[],
    /** Reads wait from now until `answer()`. */
    hold() {
      held = [];
    },
    answer() {
      const waiting = held ?? [];
      held = null;
      for (const go of waiting) go();
    },
    /** A revalidation changed the series' details. */
    revalidate() {
      for (const listener of listeners) {
        listener({ ref: { store: 'series-detail', id: SERIES_ID }, changed: true });
      }
    },
  };
  const service: CatalogueService = {
    seriesDetail(id, o) {
      state.reads.push({ id, priority: o?.priority, maxAgeMs: o?.maxAgeMs });
      const answer = () => ({
        data: state.detail,
        fetchedAt: 1,
        stale: false,
        origin: 'cache' as const,
      });
      if (held === null) return Promise.resolve(answer());
      const waiting = held;
      return new Promise((resolve) => waiting.push(() => resolve(answer())));
    },
    onRevalidated(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    categories: refuse,
    items: refuse,
    movieDetail: refuse,
    nowNext: refuse,
  };
  return { service, state };
}

type FakeCatalogue = ReturnType<typeof fakeCatalogue>;

/**
 * Episode `episode` playing, its controls shown; the catalogue and a library with `resume`; the
 * device offers `external` besides playing here (⋯ More, US-45d), nothing by default.
 */
async function watching(
  episode: Episode,
  options: PlayerOptions & {
    readonly detail?: SeriesDetail;
    resume?: Map<ItemKey, number>;
    readonly external?: readonly ExternalKind[];
  } = {},
): Promise<{ p: Player; catalogue: FakeCatalogue['state'] }> {
  const fake = fakeCatalogue(options.detail ?? ALL);
  const resume = options.resume ?? new Map<ItemKey, number>();
  const library = { resumeAt: (key: ItemKey) => resume.get(key) } as unknown as LibraryService;
  const p = await startPlayer({
    uiMode: options.uiMode ?? 'desktop',
    ...(options.locale === undefined ? {} : { locale: options.locale }),
    ...(options.autoplay === undefined ? {} : { autoplay: options.autoplay }),
    services: { catalogue: fake.service, library },
  });
  if (options.external !== undefined) p.playback.externalOptions.mockReturnValue(options.external);
  await p.openContext(episodeContext(episode));
  p.act(() => {
    p.playback.position.set({ current: 600, duration: 2700 });
    p.playback.playing();
  });
  await settle();
  return { p, catalogue: fake.state };
}

const NEXT = playerEn['player.next'];

/** Two sounds and one subtitle track: the Audio and Subtitles menus (US-44 AC1, AC2). */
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
const has = (p: Player, name: string): boolean =>
  [...p.host.querySelectorAll('button')].some(
    (button) => button.textContent === name || button.getAttribute('aria-label') === name,
  );
/** The title, then an episode's line under it (UI-18). */
const heading = (p: Player): string => {
  const title = p.host.querySelector('h1');
  const line = title?.nextElementSibling?.firstElementChild;
  return [title?.textContent, line?.textContent].filter(Boolean).join(', ');
};

/** The episode ends: the controller releases it with `ended`, then is idle. */
function ends(p: Player): void {
  p.act(() => p.playback.state.set({ s: 'releasing', reason: 'ended' }));
  p.act(() => p.playback.state.set({ s: 'idle' }));
}

describe('the view once an item ended', () => {
  const mine = contextOf(FILM).itemKey;
  const PLAYING: PlayerView = { s: 'playing', muted: false, paused: false };

  it('says it ended when this item played to its end, and keeps it once idle', () => {
    const ended = viewOf({ s: 'releasing', reason: 'ended' }, mine, true, PLAYING);
    expect(ended).toEqual({ s: 'stopped', ended: true });
    expect(viewOf({ s: 'idle' }, mine, true, ended)).toBe(ended);
    // Not yet settled, or not after this item played: as before.
    expect(viewOf({ s: 'releasing', reason: 'ended' }, mine, false, PLAYING)).toEqual({
      s: 'starting',
    });
    expect(viewOf({ s: 'releasing', reason: 'hidden' }, mine, true, PLAYING)).toEqual({
      s: 'stopped',
    });
    expect(viewOf({ s: 'idle' }, mine, true, PLAYING)).toEqual({ s: 'stopped' });
    expect(viewOf({ s: 'idle' }, mine, false, ended)).toEqual({ s: 'starting' });
  });

  it('tells an ended stop from another', () => {
    expect(sameView({ s: 'stopped', ended: true }, { s: 'stopped', ended: true })).toBe(true);
    expect(sameView({ s: 'stopped', ended: true }, { s: 'stopped' })).toBe(false);
    expect(sameView({ s: 'stopped' }, { s: 'stopped' })).toBe(true);
  });
});

describe('while an episode plays: the next one from the details already loaded (AC1)', () => {
  it('shows Next episode at the end of the button row, with no stream asked for', async () => {
    const { p, catalogue } = await watching(ep(1, 2));
    expect(has(p, NEXT)).toBe(true);
    // Its word, among the keys of the table (UI-18).
    expect(p.button(NEXT).textContent).toBe(NEXT);
    // Read from the saved details in the background lane; only the episode on screen was played.
    // Once for the next one, once for the season's list.
    const read = { id: SERIES_ID, priority: 'background', maxAgeMs: undefined };
    expect(catalogue.reads).toEqual([read, read]);
    expect(p.playback.play).toHaveBeenCalledExactlyOnceWith(episodeContext(ep(1, 2)));
  });

  it('R1 it has the series’ year: that of the episode on screen, else the details’ (CORE-20)', async () => {
    const yearOf = async (shown: number | undefined, details: number | undefined) => {
      const detail = {
        ...ALL,
        summary: details === undefined ? SERIES : { ...SERIES, year: details },
      };
      const { service } = fakeCatalogue(detail);
      const p = await startPlayer({ uiMode: 'desktop', services: { catalogue: service } });
      const on = episodeContext(ep(1, 2));
      const ctx = shown === undefined ? on : { ...on, item: { ...on.item, year: shown } };
      await p.openContext(ctx);
      p.act(() => p.playback.playing());
      await settle();
      p.act(() => p.button(NEXT).click());
      await settle();
      const item = p.playback.play.mock.calls[1]?.[0].item;
      stopPlayers();
      expect(item).toMatchObject({ id: ep(1, 3).id, title: 'Example Series · S01E03' });
      return item;
    };
    expect((await yearOf(2021, 2020))?.year).toBe(2021);
    expect((await yearOf(undefined, 2020))?.year).toBe(2020);
    expect(await yearOf(undefined, undefined)).not.toHaveProperty('year');
  });

  it('none for the last episode, a film, or an episode the details don’t list', async () => {
    const last = await watching(ep(2, 1));
    expect(has(last.p, NEXT)).toBe(false);
    stopPlayers();
    const film = await startPlayer({
      uiMode: 'desktop',
      services: { catalogue: fakeCatalogue(ALL).service },
    });
    await film.open(FILM);
    film.act(() => film.playback.playing());
    await settle();
    expect(has(film, NEXT)).toBe(false);
    stopPlayers();
    const gone = await watching(ep(1, 2), { detail: detailOf([ep(1, 1), ep(1, 3)]) });
    expect(has(gone.p, NEXT)).toBe(false);
  });

  it('appears when a revalidation added an episode after the last one', async () => {
    const { p, catalogue } = await watching(ep(2, 1));
    expect(has(p, NEXT)).toBe(false);
    catalogue.detail = detailOf([...ALL.episodes, ep(2, 2)]);
    p.act(() => catalogue.revalidate());
    await settle();
    expect(has(p, NEXT)).toBe(true);
  });

  it('on the phone, a key with its word on the table’s last line (UI-18)', async () => {
    const { p } = await watching(ep(1, 2), { uiMode: 'touch' });
    expect(p.button(NEXT).textContent).toBe(NEXT);
  });
});

describe('Next episode: just in time, then through the controller (AC2)', () => {
  it('a click: the details no older than 6 h, then the next episode plays', async () => {
    const resume = new Map<ItemKey, number>([[episodeContext(ep(1, 3)).itemKey, 95]]);
    const { p, catalogue } = await watching(ep(1, 2), { resume });
    p.act(() => p.button(NEXT).click());
    await settle();
    expect(catalogue.reads.find(({ priority }) => priority === 'user')).toEqual({
      id: SERIES_ID,
      priority: 'user',
      maxAgeMs: 6 * 3_600_000,
    });
    // The same account, series and hint; where the household left it (US-40).
    expect(p.playback.play).toHaveBeenLastCalledWith({
      ...episodeContext(ep(1, 3)),
      startAtSec: 95,
    });
    expect(p.playback.play).toHaveBeenCalledTimes(2);
    // Released by the controller's lease, not by a stop: nothing else was asked of it.
    expect(p.playback.stop).not.toHaveBeenCalled();
    expect(heading(p)).toBe('Example Series, Season 1, episode 3');
    // The one after it, once it plays: S02E01, across the season.
    p.act(() => p.playback.playing());
    await settle();
    expect(has(p, NEXT)).toBe(true);
    p.act(() => p.button(NEXT).click());
    await settle();
    expect(p.playback.play).toHaveBeenLastCalledWith(episodeContext(ep(2, 1)));
  });

  it('the TV, by keys: Down lands on Next episode, OK plays it: two presses (05 §5.9)', async () => {
    const { p } = await watching(ep(1, 2), { uiMode: 'tv' });
    p.press('down');
    expect(p.focused()).toBe('next-episode');
    p.press('ok');
    await settle();
    expect(p.playback.play).toHaveBeenLastCalledWith(episodeContext(ep(1, 3)));
  });

  it('the laptop, by keys: Down goes to Next episode, then Episodes, Audio, Subtitles and ⋯; the transport before it (J7)', async () => {
    const { p } = await watching(ep(1, 2), { external: ['copy-link'] });
    p.act(() => p.playback.tracks.set(TRACKS));
    p.press('down');
    expect(p.focused()).toBe('next-episode');
    for (const id of ['episodes', 'audio', 'subtitles', 'more', 'more']) {
      p.press('right');
      expect(p.focused()).toBe(id);
    }
    for (const id of [
      'subtitles',
      'audio',
      'episodes',
      'next-episode',
      'forward10',
      'toggle',
      'back10',
    ]) {
      p.press('left');
      expect(p.focused()).toBe(id);
    }
  });

  it('the TV, by keys: Next episode, Episodes, Audio, Subtitles, ⋯, though the menus came last (CHORE-PLAYER-12); no transport', async () => {
    const { p } = await watching(ep(1, 2), { uiMode: 'tv', external: ['copy-link'] });
    // The engine reports two sounds and a subtitle track after Next episode and ⋯ showed.
    p.act(() => p.playback.tracks.set(TRACKS));
    p.press('down');
    expect(p.focused()).toBe('next-episode');
    for (const id of ['episodes', 'audio', 'subtitles', 'more', 'more']) {
      p.press('right');
      expect(p.focused()).toBe(id);
    }
    for (const id of ['subtitles', 'audio', 'episodes', 'next-episode', 'next-episode']) {
      p.press('left');
      expect(p.focused()).toBe(id);
    }
    expect(p.host.querySelector('[data-focus-id$="/toggle"]')).toBeNull();
  });

  it('by keys, Next episode found after the menus showed: first still, as drawn', async () => {
    const fake = fakeCatalogue(ALL);
    fake.state.hold();
    const library = { resumeAt: () => undefined } as unknown as LibraryService;
    const p = await startPlayer({ uiMode: 'tv', services: { catalogue: fake.service, library } });
    p.playback.externalOptions.mockReturnValue(['copy-link']);
    await p.openContext(episodeContext(ep(1, 2)));
    p.act(() => {
      p.playback.position.set({ current: 600, duration: 2700 });
      p.playback.playing();
      p.playback.tracks.set(TRACKS);
    });
    await settle();
    expect(has(p, NEXT)).toBe(false);
    fake.state.answer();
    await settle();
    expect(has(p, NEXT)).toBe(true);
    p.press('down');
    expect(p.focused()).toBe('next-episode');
    const walked: (string | undefined)[] = [];
    for (let i = 0; i < 5; i++) {
      p.press('right');
      walked.push(p.focused());
    }
    expect(walked).toEqual(['episodes', 'audio', 'subtitles', 'more', 'more']);
  });

  it('moves to the next episode at once while the details refresh', async () => {
    const { p, catalogue } = await watching(ep(1, 2));
    catalogue.hold();
    p.act(() => p.button(NEXT).click());
    await settle();
    expect(heading(p)).toBe('Example Series, Season 1, episode 3');
    expect(p.text()).toContain(playerEn['player.starting']);
    expect(p.playback.play).toHaveBeenCalledOnce();
    catalogue.answer();
    await settle();
    expect(p.playback.play).toHaveBeenCalledTimes(2);
    // Try again starts the episode now on screen.
    p.act(() =>
      p.playback.state.set({
        s: 'failed',
        ctx: episodeContext(ep(1, 3)),
        error: { code: 'STREAM_FAILED', op: 'play' },
        external: [],
      }),
    );
    p.act(() => p.button(labelFor('retry')).click());
    expect(p.playback.play).toHaveBeenLastCalledWith(episodeContext(ep(1, 3)));
  });

  it('goes back when the fresh details end with the episode on screen', async () => {
    const { p, catalogue } = await watching(ep(1, 2));
    catalogue.detail = detailOf([ep(1, 1), ep(1, 2)]);
    p.act(() => p.button(NEXT).click());
    await settle();
    expect(p.playback.play).toHaveBeenCalledOnce();
    expect(heading(p)).toBe('Example Series, Season 1, episode 2');
    expect(p.slider()).not.toBeNull();
    expect(has(p, NEXT)).toBe(false);
  });

  it('an episode chosen in the sheet meanwhile: that one plays, and the next one never does', async () => {
    const { p, catalogue } = await watching(ep(1, 1));
    catalogue.hold();
    p.act(() => p.button(NEXT).click());
    await settle();
    p.act(() => p.button(playerEn['player.table.episodes']).click());
    const rows = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')];
    p.act(() => rows.find((row) => row.textContent?.includes('Third'))?.click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await settle();
    expect(heading(p)).toBe('Example Series, Season 1, episode 3');
    expect(p.playback.play).toHaveBeenCalledTimes(2);
    expect(p.playback.play).toHaveBeenLastCalledWith(episodeContext(ep(1, 3)));
    catalogue.answer();
    await settle();
    expect(p.playback.play).toHaveBeenCalledTimes(2);
    expect(heading(p)).toBe('Example Series, Season 1, episode 3');
  });

  it('nothing plays once the viewer left while the details loaded', async () => {
    const { p, catalogue } = await watching(ep(1, 2));
    catalogue.hold();
    p.act(() => p.button(NEXT).click());
    p.press('back');
    await settle();
    expect(p.text()).toContain(HOME_TITLE);
    expect(p.playback.stop).toHaveBeenCalledWith('back');
    catalogue.answer();
    await settle();
    expect(p.playback.play).toHaveBeenCalledOnce();
  });
});

describe('a failed episode keeps Next episode, in a row under its panel (US-51c)', () => {
  /** The episode on screen fails after its first frame. */
  function fails(p: Player): void {
    p.act(() =>
      p.playback.state.set({
        s: 'failed',
        ctx: episodeContext(ep(1, 2)),
        error: { code: 'STREAM_FAILED', op: 'play' },
        external: [],
      }),
    );
  }

  it('by keys: Try again focused, Right to Next episode, OK plays the next one', async () => {
    const { p } = await watching(ep(1, 2), { uiMode: 'tv' });
    fails(p);
    expect(p.focused()).toBe('retry');
    // Its own place on the line, after what the failure offers.
    p.press('right');
    expect(p.focused()).toBe('next-episode');
    p.press('ok');
    await settle();
    expect(p.playback.play).toHaveBeenLastCalledWith(episodeContext(ep(1, 3)));
    expect(heading(p)).toBe('Example Series, Season 1, episode 3');
    expect(p.text()).not.toContain(labelFor('retry'));
  });

  it('touch: a tap on Next episode in the row plays the next one; none for the last episode', async () => {
    const { p } = await watching(ep(1, 2), { uiMode: 'touch' });
    fails(p);
    p.act(() => p.button(NEXT).click());
    await settle();
    expect(p.playback.play).toHaveBeenLastCalledWith(episodeContext(ep(1, 3)));
    stopPlayers();
    const last = await watching(ep(2, 1), { uiMode: 'tv' });
    last.p.act(() =>
      last.p.playback.state.set({
        s: 'failed',
        ctx: episodeContext(ep(2, 1)),
        error: { code: 'STREAM_FAILED', op: 'play' },
        external: [],
      }),
    );
    expect(has(last.p, NEXT)).toBe(false);
    expect(last.p.host.querySelector(`.${styles.liveRow ?? 'none'}`)).toBeNull();
  });
});

describe('the panel once an episode ended, with autoplay off (US-35 AC2)', () => {
  /** Settings → Autoplay next episode: off. On, the next episode's card comes (next-card.test.tsx). */
  const autoplay = writable(false);

  it('names the next one and offers it first; OK plays it', async () => {
    const { p } = await watching(ep(1, 2), { uiMode: 'tv', autoplay });
    ends(p);
    expect(p.text()).toContain(playerEn['player.next.title']('S1 E3', 'Third'));
    expect(p.text()).toContain(playerEn['player.ended.sentence']);
    expect(p.focused()).toBe('next');
    expect(has(p, playerEn['player.again'])).toBe(true);
    // Once: the player's own key gives way to it.
    const keys = [...p.host.querySelectorAll('button')].map((key) => key.textContent);
    expect(keys.filter((words) => words === playerEn['player.next'])).toHaveLength(1);
    p.press('ok');
    await settle();
    expect(p.playback.play).toHaveBeenLastCalledWith(episodeContext(ep(1, 3)));
    expect(p.text()).not.toContain(playerEn['player.ended.sentence']);
  });

  it('an episode without a title is named by its code', async () => {
    const { p } = await watching(ep(1, 3), { autoplay });
    ends(p);
    expect(p.text()).toContain(playerEn['player.next.title']('S2 E1', ''));
  });

  it('stopped from elsewhere: Play again first, then Next episode', async () => {
    const { p } = await watching(ep(1, 2), { uiMode: 'tv' });
    p.act(() => p.playback.state.set({ s: 'releasing', reason: 'hidden' }));
    p.act(() => p.playback.state.set({ s: 'idle' }));
    expect(p.text()).toContain(playerEn['player.stopped']);
    expect(p.focused()).toBe('again');
    p.press('right');
    expect(p.focused()).toBe('next');
  });

  it('the last episode says it ended, Back first; never "Playback stopped" (CHORE-UI-9)', async () => {
    const { p } = await watching(ep(2, 1), { uiMode: 'tv' });
    ends(p);
    expect(p.text()).toContain(playerEn['player.ended.episode']);
    expect(p.text()).toContain(playerEn['player.ended.released']);
    expect(p.text()).not.toContain(playerEn['player.stopped']);
    expect(has(p, NEXT)).toBe(false);
    expect(p.focused()).toBe('back');
    p.press('right');
    expect(p.focused()).toBe('again');
    p.press('ok');
    // From its start, whatever place it was opened at.
    expect(p.playback.play).toHaveBeenLastCalledWith({
      ...episodeContext(ep(2, 1)),
      startAtSec: 0,
    });
  });

  it('in French', async () => {
    const { p } = await watching(ep(1, 2), { uiMode: 'tv', locale: 'fr-FR', autoplay });
    expect(has(p, playerFr['player.next'])).toBe(true);
    ends(p);
    expect(p.text()).toContain(playerFr['player.next.title']('S1 É3', 'Third'));
    expect(p.text()).toContain(playerFr['player.ended.sentence']);
    stopPlayers();
    const last = await watching(ep(2, 1), { uiMode: 'tv', locale: 'fr-FR' });
    ends(last.p);
    expect(last.p.text()).toContain(playerFr['player.ended.episode']);
  });
});

describe('the panel once a film ended (CHORE-UI-9)', () => {
  /** A film opened at a place (US-40's Resume), played to its end. */
  async function ended(options: PlayerOptions = {}): Promise<Player> {
    const p = await startPlayer({ uiMode: 'tv', ...options });
    await p.openContext({ ...contextOf(FILM), startAtSec: 1_200 });
    p.act(() => {
      p.playback.position.set({ current: 5_999, duration: 6_000 });
      p.playback.playing();
    });
    await settle();
    ends(p);
    return p;
  }

  it('says the film ended, not "Playback stopped"; Back is focused and goes back', async () => {
    const p = await ended();
    expect(p.text()).toContain(playerEn['player.ended.film']);
    expect(p.text()).toContain(playerEn['player.ended.released']);
    expect(p.text()).not.toContain(playerEn['player.stopped']);
    expect(p.text()).not.toContain(playerEn['player.ended.sentence']);
    expect(p.focused()).toBe('back');
    p.press('ok');
    await settle();
    expect(p.text()).toContain(HOME_TITLE);
  });

  it('Play again plays it from its start, not the place it was opened at', async () => {
    const p = await ended();
    p.act(() => p.button(playerEn['player.again']).click());
    expect(p.playback.play).toHaveBeenLastCalledWith({ ...contextOf(FILM), startAtSec: 0 });
    expect(p.text()).not.toContain(playerEn['player.ended.film']);
  });

  it('stopped from elsewhere it still says "Playback stopped", Play again first', async () => {
    const p = await startPlayer({ uiMode: 'tv' });
    await p.open(FILM);
    p.act(() => p.playback.playing());
    await settle();
    p.act(() => p.playback.state.set({ s: 'releasing', reason: 'hidden' }));
    p.act(() => p.playback.state.set({ s: 'idle' }));
    expect(p.text()).toContain(playerEn['player.stopped']);
    expect(p.focused()).toBe('again');
  });

  it('in French', async () => {
    const p = await ended({ locale: 'fr-FR' });
    expect(p.text()).toContain(playerFr['player.ended.film']);
    expect(p.text()).toContain(playerFr['player.ended.released']);
    expect(has(p, playerFr['player.back'])).toBe(true);
    expect(has(p, playerFr['player.again'])).toBe(true);
  });
});
