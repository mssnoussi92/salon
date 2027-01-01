// The seasons and the episodes while one plays (US-34b; PRD US-34 AC4; 05 §4.11.1, §4.11.4, §5.9 path
// 6b): the key Episodes, its sheet, and another episode through the controller (the stand-in here: the
// real lease is core's). The real shell, focus engine and player, a manual Clock. Invented titles and
// accounts only.
import type { LibraryService } from '@salon/core/app';
import { itemKeyOf, type Episode, type ItemKey, type ItemSummary } from '@salon/core/domain';
import type { PlayContext, UiMode } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { ACCOUNT, cached, fakeCatalogue } from '../browse/test-support.tsx';
import { labelFor } from '../errors/test-support.ts';
import { fakePages, OTHER } from '../movie-detail/test-support.tsx';
import { episodeItem } from '../series-detail/episodes.ts';
import { playerEn } from './messages.en.ts';
import { playerFr } from './messages.fr.ts';
import { episodesPart, SHEETS_AFTER_MS } from './sheets.ts';
import {
  contextOf,
  FILM,
  ROUTE,
  settle,
  startPlayer,
  stopPlayers,
  type Player,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopPlayers();
  dom.restore();
  vi.restoreAllMocks();
});

const KEY = playerEn['player.table.episodes'];
const HERE = '70';
const THERE = '80';

const seriesOf = (id: string): ItemSummary => ({
  kind: 'series',
  id,
  name: 'Lanterns of Harrowmere',
  title: 'Lanterns of Harrowmere',
  categoryIds: ['300'],
});
const ep = (season: number, number: number, seriesId = HERE): Episode => ({
  id: `${seriesId}${String(season * 1000 + number)}`,
  seriesId,
  season,
  number,
  container: 'mkv',
  title: `Chapter ${String(season)}.${String(number)}`,
  durationSec: 2700,
});
/** Season 1 has `counts[0]` episodes, season 2 `counts[1]`, and so on. */
const detailOf = (id: string, counts: readonly number[]) => ({
  id,
  seasons: counts.map((_, index) => ({ number: index + 1 })),
  episodes: counts.flatMap((count, index) =>
    Array.from({ length: count }, (_, at) => ep(index + 1, at + 1, id)),
  ),
  fetchedAt: 1,
});
const catalogueWith = (id: string, counts: readonly number[] | null) =>
  Object.assign(fakeCatalogue(), {
    seriesDetail: () =>
      counts === null
        ? Promise.reject(new Error('refused'))
        : Promise.resolve(cached(detailOf(id, counts))),
  });

type Saved = typeof ACCOUNT | typeof OTHER;
/** What the series' page hands the player. */
function playOf(episode: Episode, account: Saved = ACCOUNT): PlayContext {
  const item = episodeItem(seriesOf(episode.seriesId), episode);
  return {
    ...contextOf(item),
    accountId: account.id,
    itemKey: itemKeyOf(account.libraryKey, 'episode', item.id),
    seriesId: episode.seriesId,
  };
}

/** `episode` plays; `there`: the seasons of the other account's copy of the series. */
async function watching(
  episode: Episode,
  options: {
    readonly uiMode?: UiMode;
    readonly locale?: 'fr-FR';
    readonly seasons?: readonly number[] | null;
    readonly there?: readonly number[] | null;
    readonly minutes?: ReadonlyMap<ItemKey, number>;
  } = {},
): Promise<Player> {
  const catalogue = catalogueWith(HERE, options.seasons === undefined ? [4, 3] : options.seasons);
  const library = {
    resumeAt: (key: ItemKey) => options.minutes?.get(key),
    progressOf: () => undefined,
  } as unknown as LibraryService; // only what the player reads
  const p = await startPlayer({
    uiMode: options.uiMode ?? 'tv',
    ...(options.locale === undefined ? {} : { locale: options.locale }),
    accounts: {
      pages: fakePages([
        { ...ACCOUNT, nickname: 'Parlour', catalogue },
        { ...OTHER, nickname: 'Attic', catalogue: catalogueWith(THERE, options.there ?? null) },
      ]),
      inUse: ACCOUNT,
    },
    services: { catalogue, library },
  });
  await p.openContext(playOf(episode));
  p.act(() => {
    p.playback.position.set({ current: 600, duration: 2700 });
    p.playback.playing();
  });
  await settle();
  return p;
}

const sheet = (): HTMLElement | null => document.querySelector('[role="dialog"]');
const rows = (): HTMLButtonElement[] => [
  ...(sheet()?.querySelectorAll<HTMLButtonElement>(
    '[data-focus-index] button, button[data-focus-index]',
  ) ?? []),
];
const row = (name: string): HTMLButtonElement => {
  const found = rows().find((each) => each.textContent?.includes(name));
  if (found === undefined)
    throw new Error(`no row "${name}": ${sheet()?.textContent ?? 'no sheet'}`);
  return found;
};
const tabs = (): string[] =>
  [...(sheet()?.querySelectorAll('[role="tab"]') ?? [])].map((each) => each.textContent ?? '');
const openTab = (): string | undefined =>
  sheet()?.querySelector('[role="tab"][aria-selected="true"]')?.textContent ?? undefined;
const has = (p: Player, name = KEY): boolean =>
  [...p.host.querySelectorAll('button')].some((button) => button.textContent === name);
/** The row with the focus, as its list and its place in it. */
const at = (p: Player): string => {
  const on = p.engine.focused.get();
  return `${on?.id.slice(on.id.indexOf('.') + 1) ?? ''}#${String(on?.index ?? '')}`;
};
const press = (p: Player, ...keys: readonly Parameters<Player['press']>[0][]): void => {
  for (const key of keys) {
    p.press(key);
    p.press(key, 'up');
  }
};

describe('the key', () => {
  it('stands right after Next episode, which keeps the first place (J7); on the last one it is the first', async () => {
    const p = await watching(ep(1, 2));
    press(p, 'down');
    expect(p.focused()).toBe('next-episode');
    press(p, 'right');
    expect(p.focused()).toBe('episodes');
    stopPlayers();
    const last = await watching(ep(2, 3));
    expect(has(last, playerEn['player.next'])).toBe(false);
    press(last, 'down');
    expect(last.focused()).toBe('episodes');
  });

  it('is there on the phone and on the laptop, by its word', async () => {
    for (const uiMode of ['touch', 'desktop'] as const) {
      expect(has(await watching(ep(1, 2), { uiMode }))).toBe(true);
      stopPlayers();
    }
    const fr = await watching(ep(1, 2), { uiMode: 'touch', locale: 'fr-FR' });
    expect(has(fr, playerFr['player.table.episodes'])).toBe(true);
  });

  it('isn’t there when nothing can be read, nor for a film', async () => {
    const p = await watching(ep(1, 2), { seasons: null });
    expect(has(p)).toBe(false);
    await p.open(FILM);
    p.act(() => p.playback.playing());
    await settle();
    expect(has(p)).toBe(false);
  });

  it('stays under an episode that failed, after Next episode: another one is two presses away', async () => {
    const p = await watching(ep(1, 2));
    p.act(() =>
      p.playback.state.set({
        s: 'failed',
        ctx: playOf(ep(1, 2)),
        error: { code: 'STREAM_FAILED', op: 'play' },
        external: [],
      }),
    );
    expect(p.button(labelFor('retry'))).toBeDefined();
    press(p, 'right');
    expect(p.focused()).toBe('next-episode');
    press(p, 'right', 'ok');
    expect(at(p)).toBe('list-1#1');
    // It is the one on screen, and it doesn't play.
    expect(row('Chapter 1.2').getAttribute('aria-current')).toBe('true');
    expect(row('Chapter 1.2').textContent).not.toContain(playerEn['player.sources.playing']);
    press(p, 'down', 'ok');
    await settle();
    expect(p.playback.last()).toMatchObject({ item: { id: ep(1, 3).id } });
  });
});

describe('the sheet', () => {
  it('opens on the episode that plays, in its season, and says so; the picture goes on', async () => {
    const p = await watching(ep(2, 2));
    press(p, 'down', 'right', 'ok');
    expect(tabs()).toEqual(['Season 1', 'Season 2']);
    expect(openTab()).toBe('Season 2');
    expect(at(p)).toBe('list-2#1');
    const on = row('Chapter 2.2');
    expect(on.getAttribute('aria-current')).toBe('true');
    expect(on.textContent).toContain(playerEn['player.sources.playing']);
    expect(on.textContent).toMatch(/45\smin/);
    expect(rows().filter((each) => each.hasAttribute('aria-current'))).toHaveLength(1);
    expect(p.playback.togglePause).not.toHaveBeenCalled();
    expect(p.playback.stop).not.toHaveBeenCalled();
    press(p, 'back');
    expect(sheet()).toBeNull();
    expect(p.focused()).toBe('episodes');
  });

  it('another episode: Down, Right, OK, Down, OK. It starts where it was left, the lease taken once', async () => {
    const minutes = new Map([[playOf(ep(1, 3)).itemKey, 480]]);
    const p = await watching(ep(1, 2), { minutes });
    press(p, 'down', 'right', 'ok', 'down', 'ok');
    await settle();
    expect(sheet()).toBeNull();
    expect(p.playback.last()).toEqual({ ...playOf(ep(1, 3)), startAtSec: 480 });
    // One play, by the controller, which lets the other go first: no stop of our own.
    expect(p.playback.play).toHaveBeenCalledTimes(2);
    expect(p.playback.stop).not.toHaveBeenCalled();
    expect(p.text()).toContain('Season 1, episode 3');
    // And the sheet opens on that one now.
    p.act(() => p.playback.playing());
    await settle();
    p.act(() => p.button(KEY).click());
    expect(at(p)).toBe('list-1#2');
    expect(row('Chapter 1.3').getAttribute('aria-current')).toBe('true');
  });

  it('another season: Right on a row, then OK on its first episode; Left comes back', async () => {
    const p = await watching(ep(1, 4));
    press(p, 'down', 'right', 'ok', 'right');
    expect(openTab()).toBe('Season 2');
    expect(at(p)).toBe('list-2#0');
    // No season after it: the focus stays.
    press(p, 'right');
    expect(at(p)).toBe('list-2#0');
    press(p, 'left');
    expect(openTab()).toBe('Season 1');
    expect(at(p)).toBe('list-1#3');
    press(p, 'right', 'ok');
    await settle();
    expect(p.playback.last()).toEqual(playOf(ep(2, 1)));
  });

  it('the seasons’ line: Up from the first row, along it the episodes follow, Down goes in', async () => {
    const p = await watching(ep(1, 1), { seasons: [2, 3, 4] });
    press(p, 'down', 'right', 'ok', 'up');
    expect(p.focused()).toBe('player-episodes.season-1');
    press(p, 'right', 'right');
    expect(p.focused()).toBe('player-episodes.season-3');
    expect(openTab()).toBe('Season 3');
    expect(rows()).toHaveLength(4);
    press(p, 'down', 'ok');
    await settle();
    expect(p.playback.last()).toEqual(playOf(ep(3, 1)));
  });

  it('OK on the one that plays closes it, and nothing starts again', async () => {
    const p = await watching(ep(1, 2));
    press(p, 'down', 'right', 'ok', 'ok');
    await settle();
    expect(sheet()).toBeNull();
    expect(p.playback.play).toHaveBeenCalledOnce();
    expect(p.playback.stop).not.toHaveBeenCalled();
  });

  it('closes by itself 10 s after the last press', async () => {
    const p = await watching(ep(1, 2));
    press(p, 'down', 'right', 'ok');
    p.act(() => p.clock.advance(9_000));
    press(p, 'down');
    p.act(() => p.clock.advance(9_000));
    expect(sheet()).not.toBeNull();
    p.act(() => p.clock.advance(1_000));
    expect(sheet()).toBeNull();
    expect(p.playback.play).toHaveBeenCalledOnce();
  });

  it('one season has no line of seasons, and Left and Right stay on the row', async () => {
    const p = await watching(ep(1, 2), { seasons: [3] });
    press(p, 'down', 'right', 'ok');
    expect(tabs()).toEqual([]);
    press(p, 'left', 'right');
    expect(at(p)).toBe('list-1#1');
  });

  it('a season of 400 episodes is a window of a few rows, on the one that plays', async () => {
    const p = await watching(ep(1, 300), { seasons: [400] });
    press(p, 'down', 'right', 'ok');
    dom.resize();
    await settle();
    expect(at(p)).toBe('list-1#299');
    expect(row('Chapter 1.300')).toBeDefined();
    expect(rows().length).toBeLessThan(40);
  });

  it('by touch: a tap on a season, then on its episode', async () => {
    const p = await watching(ep(1, 2), { uiMode: 'touch' });
    p.act(() => p.button(KEY).click());
    const tab = [...(sheet()?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])][1];
    p.act(() => tab?.click());
    expect(openTab()).toBe('Season 2');
    p.act(() => row('Chapter 2.3').click());
    await settle();
    expect(sheet()).toBeNull();
    expect(p.playback.last()).toEqual(playOf(ep(2, 3)));
  });
});

describe('another account’s copy plays for it (ADR-0020 §3.9)', () => {
  /** The copy of S01E02 from the other account took over. */
  async function copyPlays(there: readonly number[] | null): Promise<Player> {
    const p = await watching(ep(1, 2), { there });
    const origin = playOf(ep(1, 2));
    const ctx: PlayContext = { ...playOf(ep(1, 2, THERE), OTHER), origin };
    p.act(() =>
      p.playback.state.set({ s: 'playing', ctx, route: ROUTE, paused: false, muted: false }),
    );
    await settle();
    return p;
  }

  it('the list is that account’s, and its episode plays from there, as one chosen', async () => {
    const p = await copyPlays([4, 3, 2]);
    press(p, 'down', 'right', 'ok');
    expect(tabs()).toHaveLength(3);
    expect(at(p)).toBe('list-1#1');
    press(p, 'down', 'ok');
    await settle();
    expect(p.playback.last()).toEqual(playOf(ep(1, 3, THERE), OTHER));
    expect(p.playback.last().origin).toBeUndefined();
  });

  it('its details can’t be read: the list of the account chosen', async () => {
    const p = await copyPlays(null);
    press(p, 'down', 'right', 'ok');
    expect(tabs()).toHaveLength(2);
    press(p, 'down', 'ok');
    await settle();
    expect(p.playback.last()).toEqual(playOf(ep(1, 3)));
  });
});

describe('the sheet is a part of its own, which comes after the picture (CHORE-SIZE-18)', () => {
  type EpisodesPart = Awaited<ReturnType<typeof episodesPart.load>>;
  /** It isn't there, until the test gives it. */
  function away() {
    const real = episodesPart.now();
    if (real === undefined) throw new Error('warmed up by test-support');
    let give: (part: EpisodesPart) => void = () => undefined;
    vi.spyOn(episodesPart, 'now').mockReturnValue(undefined);
    const load = vi
      .spyOn(episodesPart, 'load')
      .mockImplementation(() => new Promise((resolve) => (give = resolve)));
    return {
      load,
      async comes() {
        give(real);
        await settle();
      },
    };
  }

  it('asked for once an episode has played for 2 s; a film never asks', async () => {
    const part = away();
    const p = await watching(ep(1, 2));
    expect(part.load).not.toHaveBeenCalled();
    p.act(() => p.clock.advance(SHEETS_AFTER_MS));
    expect(part.load).toHaveBeenCalledOnce();
    stopPlayers();
    part.load.mockClear();
    const film = await startPlayer({ uiMode: 'tv' });
    await film.open(FILM);
    film.act(() => film.playback.playing());
    film.act(() => film.clock.advance(SHEETS_AFTER_MS));
    expect(part.load).not.toHaveBeenCalled();
  });

  it('a press before it is there says "Loading…", then opens it; Back takes the press back', async () => {
    const part = away();
    const p = await watching(ep(1, 2));
    press(p, 'down', 'right', 'ok');
    expect(p.text()).toContain(playerEn['player.sheets.loading']);
    await part.comes();
    expect(at(p)).toBe('list-1#1');
    press(p, 'back');
    press(p, 'ok', 'back');
    expect(p.text()).not.toContain(playerEn['player.sheets.loading']);
    await part.comes();
    expect(sheet()).toBeNull();
    expect(p.focused()).toBe('episodes');
  });
});
