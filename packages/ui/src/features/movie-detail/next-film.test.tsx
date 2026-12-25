// From the grid to the player and back (US-70 AC2, AC4, AC10; 05 §4.11.8) in the real shell, focus
// engine, Movies grid, film page and player, over CORE-11b's LibraryService: Play takes the grid
// with it, in its order; Next film in the player, then Back: the page of the film on screen, in the
// first one's place, then the grid on its poster. Placeholders only.
import { itemKeyOf, type AccountId, type Progress } from '@salon/core/domain';
import { writable, type PlayContext } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDom, type Dom } from '../../virtual/test-support.tsx';
import { testLibrary } from '../browse/test-support.tsx';
import { movieEn } from './messages.en.ts';
import { createMovieDetailModel } from './movie-detail-model.ts';
import {
  ACCOUNT,
  cached,
  categories,
  detail,
  detailCatalogue,
  fakePages,
  films,
  OTHER,
  settle,
  startDetail,
  stopDetails,
  sync,
  type Detail,
} from './test-support.tsx';

let dom: Dom;
beforeEach(() => {
  dom = installDom();
});
afterEach(() => {
  stopDetails();
  dom.restore();
});

const SETTLE_MS = 400;
const FILMS = films(5);
const title = (index: number): string => FILMS[index]?.title ?? '';
const heading = (d: Detail): string => d.host.querySelector('h1')?.textContent ?? '';
const plays = (d: Detail): readonly PlayContext[] => d.playback.play.mock.calls.map(([ctx]) => ctx);
const lastPlay = (d: Detail): PlayContext | undefined => plays(d)[plays(d).length - 1];

/** Film `index` as the library knows it: left at `positionSec` of 1:40:00. */
const left = (index: number, positionSec: number): Progress => ({
  itemKey: itemKeyOf(ACCOUNT.libraryKey, 'movie', FILMS[index]?.id ?? ''),
  libraryKey: ACCOUNT.libraryKey,
  kind: 'movie',
  positionSec,
  durationSec: 6000,
  snapshot: { title: title(index) },
  watched: false,
  updatedAt: 1,
});

/** OK on what has the focus, pressed and released. */
async function ok(d: Detail): Promise<void> {
  d.press('ok');
  d.press('ok', 'up');
  await settle();
}

/** The page of the grid's film `index`, opened by OK on its poster. */
async function pageOf(index: number, progress: readonly Progress[] = []): Promise<Detail> {
  const catalogue = detailCatalogue();
  catalogue.categories.mockResolvedValue(cached(categories(2)));
  catalogue.items.mockResolvedValue(cached(FILMS));
  // The details carry the film too, for a page opened by its path.
  catalogue.movieDetail.mockImplementation((id) => {
    const summary = FILMS.find((film) => film.id === id);
    return Promise.resolve(cached(detail(id, summary === undefined ? {} : { summary })));
  });
  const d = await startDetail({
    uiMode: 'desktop',
    catalogue,
    library: testLibrary({ progress }).service,
  });
  d.press('right');
  for (let at = 0; at < index; at += 1) d.press('right');
  expect(d.index()).toBe(index);
  await ok(d);
  expect(heading(d)).toBe(title(index));
  return d;
}

/** Plays from the page's first button, then the stream's first frame. */
async function watch(d: Detail): Promise<void> {
  await ok(d);
  sync(() => d.playback.playing());
  await settle();
}

/** CH+ (or CH−) `times`, the 400 ms, then the film plays. */
async function step(d: Detail, action: 'channelUp' | 'channelDown', times = 1): Promise<void> {
  for (let n = 0; n < times; n += 1) d.press(action);
  sync(() => d.clock.advance(SETTLE_MS));
  await settle();
  sync(() => d.playback.playing());
  await settle();
}

/** Back until the player is gone: the controls first, when they show. */
async function leavePlayer(d: Detail): Promise<void> {
  d.press('back');
  d.press('back');
  await settle();
}

describe('Play takes the grid with it (AC2)', () => {
  it('its films in the grid’s order, and where this one is', async () => {
    const d = await pageOf(2);
    await watch(d);
    const handed = lastPlay(d)?.zapList;
    expect(handed?.listId).toBe('category:100');
    expect(handed?.index).toBe(2);
    expect(handed?.entries.map((entry) => entry.item.id)).toEqual(FILMS.map((film) => film.id));
  });

  it('a film opened by its path has none', async () => {
    const d = await pageOf(1);
    await d.open(`/movie/${FILMS[3]?.id ?? ''}`);
    expect(heading(d)).toBe(title(3));
    await watch(d);
    expect(lastPlay(d)?.zapList).toBeUndefined();
  });
});

describe('Back from another film (AC10)', () => {
  it('its page, in the first one’s place; Back again, the grid on its poster', async () => {
    const d = await pageOf(1, [left(3, 1200)]);
    await watch(d);
    await step(d, 'channelUp', 2);
    // It starts where it was left (AC4).
    expect(lastPlay(d)?.item.id).toBe(FILMS[3]?.id);
    expect(lastPlay(d)?.startAtSec).toBe(1200);
    await leavePlayer(d);
    expect(heading(d)).toBe(title(3));
    expect(d.writes[d.writes.length - 1]).toBe(`#/movie/${FILMS[3]?.id ?? ''}`);
    expect(d.text()).not.toContain(movieEn['movie.play']); // Resume from 20:00
    // The page keeps the grid: its Play goes on from there.
    await watch(d);
    expect(lastPlay(d)?.zapList?.index).toBe(3);
    await leavePlayer(d);
    expect(heading(d)).toBe(title(3));
    d.press('back');
    await settle();
    expect(d.focused()).toMatch(/^grid/);
    expect(d.index()).toBe(3);
  });

  it('another account’s film (US-69): its own category there, and its page names the account', async () => {
    const summaryOf = (id: string) => FILMS.find((film) => film.id === id);
    const mine = detailCatalogue();
    const theirs = detailCatalogue();
    theirs.categories.mockResolvedValue(cached(categories(2)));
    theirs.items.mockResolvedValue(cached(FILMS));
    theirs.movieDetail.mockImplementation((id) => {
      const summary = summaryOf(id);
      return Promise.resolve(cached(detail(id, summary === undefined ? {} : { summary })));
    });
    const accounts = fakePages([
      { ...ACCOUNT, nickname: 'Main', catalogue: mine },
      { ...OTHER, nickname: 'Backup', catalogue: theirs },
    ]);
    const d = await startDetail({ uiMode: 'desktop', catalogue: mine, accounts });
    mine.items.mockClear();
    const pathOf = (index: number): string => `#/movie/${FILMS[index]?.id ?? ''}?acc=${OTHER.id}`;
    await d.open(pathOf(1).slice(1));
    await watch(d);
    await step(d, 'channelUp');
    expect(lastPlay(d)).toMatchObject({
      accountId: OTHER.id,
      itemKey: itemKeyOf(OTHER.libraryKey, 'movie', FILMS[2]?.id ?? ''),
    });
    expect(mine.items).not.toHaveBeenCalled();
    await leavePlayer(d);
    expect(heading(d)).toBe(title(2));
    expect(d.writes[d.writes.length - 1]).toBe(pathOf(2));
  });

  it.each([
    ['the account in use', undefined, ACCOUNT.id, undefined],
    ['another account', OTHER.id, OTHER.id, OTHER.id],
    [
      'the account in use, a copy of it chosen in another one (CORE-20)',
      undefined,
      OTHER.id,
      OTHER.id,
    ],
    ['another account, one chosen in the one in use', OTHER.id, ACCOUNT.id, ACCOUNT.id],
  ])(
    'the page of a film of %s: its own, by its account',
    async (_name, acc, accountId: AccountId, named) => {
      const active = writable<typeof ACCOUNT | null>(acc === undefined ? ACCOUNT : OTHER);
      const [first, then] = FILMS;
      if (first === undefined || then === undefined) throw new Error('no film');
      const itemKey = itemKeyOf(ACCOUNT.libraryKey, 'movie', then.id);
      const d = await startDetail();
      const navigate = vi.fn(() => true);
      const model = createMovieDetailModel(
        { ...d.shell.context, navigation: { ...d.shell.context.navigation, navigate } },
        {
          session: { active },
          player: { play: () => true, lastFilm: () => ({ accountId, item: then, itemKey }) },
        },
        { item: null },
        { id: first.id, ...(acc === undefined ? {} : { acc }) },
      );
      model.restore?.(null);
      const path = `/movie/${then.id}${named === undefined ? '' : `?acc=${named}`}`;
      expect(navigate).toHaveBeenCalledExactlyOnceWith(path, { replace: true });
      model.dispose();
    },
  );

  it('back on the film it was opened on: that film’s page and poster, as before', async () => {
    const d = await pageOf(1);
    await watch(d);
    await step(d, 'channelUp');
    await step(d, 'channelDown');
    await leavePlayer(d);
    expect(heading(d)).toBe(title(1));
    d.press('back');
    await settle();
    expect(d.index()).toBe(1);
  });
});
