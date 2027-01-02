// The household's libraries by title (CORE-20; DESIGN.md §8, §11; PRD US-71 AC7 to AC9), by the names
// cards.spec.test.ts gave them: over a real salon-library, the app's LibraryService, AccountsLibrary
// and AccountsView, with three accounts on three servers, account 1 in use. No panel is ever asked: a
// series' lists, where an episode is looked for (E1 to E8), are the test's own. Every title is invented
// (AGENTS.md rule 2).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { failureOf, flush } from '../../../data/catalogue.test-support.ts';
import {
  cardMatchOf,
  fail,
  itemKeyOf,
  splitItemKey,
  type AccountStatus,
  type Category,
  type LibraryKey,
  type LibrarySnapshot,
  type ProgressInput,
} from '../../../domain/index.ts';
import { writable, type PlaybackState } from '../../../ports/index.ts';
import type * as Domain from '../../../domain/index.ts';
import { createAccountsLibrary, type OnAccount } from '../../library/accounts-library.ts';
import { CONTINUE_WATCHING_LIMIT } from '../../library/library-service.ts';
import type { RecordOptions } from '../../library/service-types.ts';
import { librarySnapshotOf } from '../../library/snapshot.ts';
import { episodeCopy } from '../episode-item.ts';
import { EXPIRED } from '../finder.test-support.ts';
import { setupGrouped, storedBy, type GroupedSetup } from '../grouped-live.test-support.ts';
import { createTurns } from '../turns.ts';
import type { AccountItem } from '../types.ts';
import { storeAdultMarks } from './adult-marks.ts';
import { goesByTitle } from './by-title.ts';
import { createCardLibrary } from './card-library.ts';
import { createCardMemory, followLeft } from './card-memory.ts';
import { cardOf, copy, episodeOf, fakeSeriesLists } from './cards.test-support.ts';
import { createCardEpisodes } from './episodes.ts';
import type { TitleRecords } from './types.ts';

// L19: how often a name is read. Everything else is the real thing.
vi.mock('../../../domain/index.ts', async (original) => {
  const domain = await original<typeof Domain>();
  return { ...domain, cardMatchOf: vi.fn(domain.cardMatchOf) };
});

const MINUTE = 60;
/** Every film and episode here is this long. */
const LENGTH = 100 * MINUTE;

type Test = Awaited<ReturnType<typeof setup>>;
let close: () => void = () => undefined;
afterEach(() => {
  close();
  close = () => undefined;
});

async function setup(o: Partial<GroupedSetup> = {}) {
  const t = await setupGrouped({ answer: () => [], ...o });
  const all = createAccountsLibrary({
    library: t.app,
    records: t.library.repo,
    lastChannel: writable(null),
    languages: t.choices,
    view: t.view,
    accounts: t.views,
    account: (id) => ({ ...t.record(t.number(id)), libraryKey: t.key(t.number(id)) }),
    clock: t.clock,
    log: t.library.log,
  });
  /** Time passes, for the app and for its storage. */
  const pass = (ms = 1000): void => {
    t.clock.advance(ms);
    t.library.clock.advance(ms);
  };
  const byTitle = goesByTitle(t.view, t.views);
  const memory = createCardMemory({ byTitle: () => byTitle.get() });
  const during = { wait: (): Promise<void> => Promise.resolve() };
  const lists = fakeSeriesLists();
  const playback = writable<PlaybackState>({ s: 'idle' });
  const episodes = createCardEpisodes({
    catalogues: lists.catalogues,
    turns: createTurns(3, () => false),
    playback,
    memory,
    clock: t.clock,
    log: t.library.log,
  });
  const cards = createCardLibrary({
    library: all,
    positions: t.app,
    records: t.library.repo,
    memory,
    episodes,
    view: t.view,
    byTitle,
    clock: {
      after(ms, fn) {
        void during.wait().then(() => {
          pass(ms);
          fn();
        });
        return () => undefined;
      },
    },
    log: t.library.log,
  });
  close = () => {
    const asked = t.transport.requests.length + t.holds.length;
    all.dispose();
    t.close();
    // US-16 AC4: library reads only, whatever the test did.
    if (asked > 0) throw new Error('a catalogue was asked');
  };
  const savedViews = t.views.get();
  /** The library that can't be written now. */
  let full: LibraryKey | null = null;
  const { repo } = t.library;
  const real = { ...repo };
  const unlessFull = (key: string | undefined, write: () => Promise<void>): Promise<void> =>
    key === full ? Promise.reject(fail('STORAGE_FULL', 'save-library')) : write();
  const guarded: Pick<
    typeof repo,
    'saveProgress' | 'setFavourite' | 'removeProgress' | 'clearProgress'
  > = {
    saveProgress: (input) => unlessFull(input.libraryKey, () => real.saveProgress(input)),
    setFavourite: (item, on) => unlessFull(item.libraryKey, () => real.setFavourite(item, on)),
    removeProgress: (itemKey) =>
      unlessFull(splitItemKey(itemKey)?.libraryKey, () => real.removeProgress(itemKey)),
    clearProgress: (key) => unlessFull(key, () => real.clearProgress(key)),
  };
  Object.assign(repo, guarded);
  return {
    ...t,
    all,
    cards,
    memory,
    lists,
    playback,
    pass,
    /** Runs while the others' minutes are written and the film's own isn't again yet. */
    during,
    /** Account `n`'s copy of a film or a series, on its server. */
    copy(n: number, name: string, options: Parameters<typeof copy>[2] = {}): AccountItem {
      const libraryKey = t.key(n);
      const one = copy(n, name, options);
      return { ...one, libraryKey, itemKey: itemKeyOf(libraryKey, one.item.kind, one.item.id) };
    },
    /** The player saves `copy` at `minutes`, as its resume saver does; then a second passes. */
    async at(one: AccountItem, minutes: number, ended?: RecordOptions): Promise<void> {
      t.app.recordProgress(filmAt(one, minutes), ended);
      await t.app.flush();
      pass();
      await flush();
    },
    /** The same for an episode of `series`: its place and its series' year in the record. */
    async episodeAt(series: AccountItem, number: number, minutes: number): Promise<void> {
      t.app.recordProgress(episodeAt(series, number, minutes));
      await t.app.flush();
      pass();
      await flush();
    },
    /** `copy` was starred on its page, before or without the cards. */
    async starred(one: AccountItem): Promise<void> {
      await t.app.setFavourite(snapshotOf(one), true);
      pass();
      await flush();
    },
    /** Account `n`'s library as stored: each film or episode and its minute. */
    async minutes(n: number): Promise<Record<string, number>> {
      const records = await t.library.repo.progress(t.key(n));
      return Object.fromEntries(
        records.map(({ itemKey, positionSec }) => [idOf(itemKey), positionSec / MINUTE]),
      );
    },
    stars: (n: number) => storedBy(t, n),
    /** Account `n`'s library can't be written from now on; every one can, with null. */
    refuses(n: number | null): void {
      full = n === null ? null : t.key(n);
    },
    /** "Show adult categories" on or off, on the servers of these accounts. */
    async adult(on: boolean, ...accounts: readonly number[]): Promise<void> {
      for (const n of accounts) await t.choices.of(t.key(n)).setShowAdult(on);
      await flush();
    },
    /** What account `n`'s library says is adult, as stored: each film's or episode's, each star's. */
    async marked(n: number): Promise<string[]> {
      const kept = [
        ...(await repo.progress(t.key(n))),
        ...(await repo.favourites(t.key(n))).map((star) => ({ ...star, positionSec: null })),
      ];
      return kept
        .filter(({ snapshot }) => snapshot.adult === true)
        .map(({ itemKey, positionSec }) => `${idOf(itemKey)}${positionSec === null ? '*' : ''}`);
    },
    /** From now on no record gets the mark of its title: the rows alone hide it. */
    noMarks: () => vi.spyOn(repo, 'runImport').mockRejectedValue(fail('STORAGE_FULL', 'import')),
    /** The writes from now on. */
    writes() {
      return {
        minute: vi.spyOn(repo, 'saveProgress'),
        star: vi.spyOn(repo, 'setFavourite'),
      };
    },
    mark: (n: number, status: AccountStatus) =>
      t.views.update((views) => views.map((v) => (v.id === t.id(n) ? { ...v, status } : v))),
    remove: (n: number) => t.views.update((views) => views.filter(({ id }) => id !== t.id(n))),
    add: (n: number) =>
      t.views.update((views) => [...views, ...savedViews.filter(({ id }) => id === t.id(n))]),
    /** A row as its titles: `<account>:<item ID>@<minute>` for each record. */
    row: (titles: readonly TitleRecords<OnAccount<LibrarySnapshot>>[]): string[] =>
      titles.map((records) =>
        records
          .map((one) => {
            const at = 'positionSec' in one ? `@${String(Number(one.positionSec) / MINUTE)}` : '';
            return `${String(t.number(one.accountId))}:${idOf(one.itemKey)}${at}`;
          })
          .join(' '),
      ),
  };
}

const idOf = (itemKey: LibrarySnapshot['itemKey']): string =>
  splitItemKey(itemKey)?.providerId ?? '';

const snapshotOf = ({ libraryKey, item, langHint }: AccountItem): LibrarySnapshot =>
  librarySnapshotOf(libraryKey, item, { langTags: langHint });

const filmAt = (one: AccountItem, minutes: number): ProgressInput => ({
  ...snapshotOf(one),
  kind: 'movie',
  positionSec: minutes * MINUTE,
  durationSec: LENGTH,
});

/** Season 2's episode `number`, as the resume saver writes it since PR 0. */
function episodeAt(series: AccountItem, number: number, minutes: number): ProgressInput {
  const { libraryKey, item } = series;
  return {
    itemKey: itemKeyOf(libraryKey, 'episode', `${item.id}0${String(number)}`),
    libraryKey,
    kind: 'episode',
    positionSec: minutes * MINUTE,
    durationSec: LENGTH,
    seriesId: item.id,
    season: 2,
    episode: number,
    snapshot: {
      title: `${item.title} · S02E0${String(number)}`,
      ...(item.year === undefined ? {} : { year: item.year }),
      ...(item.adult === true ? { adult: true } : {}),
      seriesId: item.id,
    },
  };
}

/** The same as it was written before PR 0: no place, and no year of its series. */
function olderEpisodeAt(series: AccountItem, number: number, minutes: number): ProgressInput {
  const { season, episode, snapshot, ...rest } = episodeAt(series, number, minutes);
  const { year, ...older } = snapshot;
  if ([season, episode, year].includes(undefined)) throw new Error('nothing to leave out');
  return { ...rest, snapshot: older };
}

/** One film in the three accounts, the first one twice. */
function larkhollow(t: Test) {
  const hd = t.copy(1, 'Larkhollow (2021)', { id: '11' });
  const uhd = t.copy(1, 'Larkhollow 4K (2021)', { id: '12' });
  const second = t.copy(2, 'Larkhollow (2021)', { id: '21' });
  const third = t.copy(3, 'Larkhollow 2021', { id: '31' });
  return { hd, uhd, second, third, card: cardOf(hd, uhd, second, third) };
}

describe('the rows, each title once', () => {
  it('L1 Continue watching shows a film once, at the newest minute, 20 titles at most', async () => {
    const t = await setup();
    const { hd, second, third } = larkhollow(t);
    await t.at(second, 50);
    await t.at(third, 30);
    await t.at(hd, 20);
    await t.at(t.copy(3, 'Harrowmere (2019)', { id: '32' }), 5);
    await t.all.ready();
    expect(t.row(t.cards.continueWatching.get())).toEqual(['3:32@5', '1:11@20 3:31@30 2:21@50']);
    for (let i = 0; i < 25; i += 1) {
      for (const n of [1, 2]) await t.at(t.copy(n, `Example ${String(i)} (2020)`), 10);
    }
    const row = t.cards.continueWatching.get();
    expect(row).toHaveLength(CONTINUE_WATCHING_LIMIT);
    // 20 titles, not the 20 newest records.
    expect(row.every((records) => records.length === 2)).toBe(true);
  });

  it('L2 a favourite shows once, where its first star was added', async () => {
    const t = await setup();
    const { hd, second } = larkhollow(t);
    await t.starred(second);
    await t.starred(t.copy(3, 'Harrowmere (2019)', { id: '32' }));
    await t.starred(hd);
    await t.starred(t.copy(1, 'Larkhollow (2021)', { id: '7', kind: 'series' }));
    await t.all.ready();
    expect(t.row(t.cards.favourites.movie.get())).toEqual(['2:21 1:11', '3:32']);
    expect(t.row(t.cards.favourites.series.get())).toEqual(['1:7']);
  });

  it('L14 Up next shows a series once, from its newest episode, in that episode’s account', async () => {
    const t = await setup();
    const first = t.copy(1, 'Larkhollow (2021)', { id: '7', kind: 'series' });
    const second = t.copy(2, 'Larkhollow 2021', { id: '8', kind: 'series' });
    const other = t.copy(2, 'Larkhollow (1984)', { id: '9', kind: 'series' });
    await t.episodeAt(other, 1, 99);
    await t.episodeAt(first, 5, 99);
    await t.episodeAt(second, 4, 99);
    await t.all.ready();
    expect(t.row(t.cards.lastEpisodes.get())).toEqual(['2:804@99 1:705@99', '2:901@99']);
  });

  it('L15 not a series whose newest episode Continue watching shows, from any account', async () => {
    const t = await setup();
    const first = t.copy(1, 'Larkhollow (2021)', { id: '7', kind: 'series' });
    const second = t.copy(2, 'Larkhollow (2021)', { id: '8', kind: 'series' });
    await t.episodeAt(first, 3, 99);
    await t.episodeAt(second, 4, 40);
    await t.all.ready();
    expect(t.row(t.cards.continueWatching.get())).toEqual(['2:804@40']);
    expect(t.cards.lastEpisodes.get()).toEqual([]);
    await t.episodeAt(second, 4, 99);
    expect(t.cards.continueWatching.get()).toEqual([]);
    expect(t.row(t.cards.lastEpisodes.get())).toEqual(['2:804@99 1:703@99']);
  });

  it('L17 an episode written to the other library is one entry with its own, in both rows', async () => {
    const t = await setup();
    const first = t.copy(1, 'Larkhollow (2021)', { id: '7', kind: 'series' });
    const second = t.copy(2, 'Larkhollow (2021)', { id: '8', kind: 'series' });
    await t.episodeAt(second, 4, 40);
    await t.episodeAt(first, 4, 40);
    await t.all.ready();
    expect(t.row(t.cards.continueWatching.get())).toEqual(['1:704@40 2:804@40']);
    expect(t.cards.lastEpisodes.get()).toEqual([]);
    await t.episodeAt(second, 4, 99);
    await t.episodeAt(first, 4, 99);
    expect(t.row(t.cards.lastEpisodes.get())).toEqual(['1:704@99 2:804@99']);
  });

  it('L18 a film ended since on another account isn’t in Continue watching: the newest decides', async () => {
    const t = await setup();
    const { hd, second } = larkhollow(t);
    await t.at(hd, 40);
    await t.all.ready();
    expect(t.cards.continueWatching.get()).toHaveLength(1);
    await t.at(second, 99);
    expect(t.all.continueWatching.get()).toHaveLength(1);
    expect(t.cards.continueWatching.get()).toEqual([]);
    // And begun again since, it is back.
    await t.at(second, 10);
    expect(t.row(t.cards.continueWatching.get())).toEqual(['2:21@10 1:11@40']);
  });

  it('L19 a record’s names are read once, not at each change of the library', async () => {
    const t = await setup();
    const { hd, second } = larkhollow(t);
    await t.at(hd, 10);
    await t.at(second, 20);
    await t.episodeAt(t.copy(3, 'Harrowmere (2019)', { id: '7', kind: 'series' }), 1, 30);
    await t.all.ready();
    const read = (): void => {
      t.cards.continueWatching.get();
      t.cards.lastEpisodes.get();
    };
    read();
    const before = vi.mocked(cardMatchOf).mock.calls.length;
    expect(before).toBeGreaterThan(0);
    read();
    // A film plays: its own record is a new one at each position, and nobody else's is.
    for (const minutes of [11, 12, 13]) {
      await t.at(hd, minutes);
      read();
    }
    expect(vi.mocked(cardMatchOf).mock.calls.length - before).toBe(3);
  });

  it('an older episode is of the series that a favourite of its account says, in both rows', async () => {
    const t = await setup();
    const first = t.copy(1, 'Larkhollow (2021)', { id: '7', kind: 'series' });
    const second = t.copy(2, 'Larkhollow (2021)', { id: '8', kind: 'series' });
    // Two series of that title are known, so the title alone doesn't tell which one it is.
    const other = t.copy(3, 'Larkhollow (1984)', { id: '9', kind: 'series' });
    for (const minutes of [40, 99]) {
      await t.episodeAt(other, 1, 99);
      await t.episodeAt(second, 4, minutes);
      t.app.recordProgress(olderEpisodeAt(first, 4, minutes));
      await t.app.flush();
      t.pass();
      await t.all.ready();
      const row = t.cards[minutes === 40 ? 'continueWatching' : 'lastEpisodes'];
      const at = String(minutes);
      expect(t.row(row.get()).slice(0, 2)).toEqual([`1:704@${at}`, `2:804@${at}`]);
      await t.starred(first);
      expect(t.row(row.get())[0]).toBe(`1:704@${at} 2:804@${at}`);
      await t.app.setFavourite(snapshotOf(first), false);
    }
  });

  it('L25 a title that only an ended account has is in no row, as today', async () => {
    const t = await setup({ statuses: { 3: EXPIRED } });
    const film = t.copy(3, 'Larkhollow (2021)');
    await t.at(film, 40);
    await t.starred(film);
    await t.episodeAt(t.copy(3, 'Harrowmere (2019)', { kind: 'series' }), 1, 99);
    await t.all.ready();
    await t.all.saved.ready();
    expect(t.all.saved.progress.get()).toHaveLength(2);
    expect(t.cards.continueWatching.get()).toEqual([]);
    expect(t.cards.lastEpisodes.get()).toEqual([]);
    expect(t.cards.favourites.movie.get()).toEqual([]);
  });

  it('a row that didn’t change is the same array', async () => {
    const t = await setup();
    const { hd, second } = larkhollow(t);
    await t.at(hd, 10);
    await t.at(second, 20);
    await t.all.ready();
    const row = t.cards.continueWatching.get();
    await t.starred(hd);
    expect(t.cards.continueWatching.get()).toBe(row);
  });
});

describe('the star', () => {
  it('L3 a star goes on the copy shown and on one copy of each other library', async () => {
    const t = await setup();
    const { uhd, card } = larkhollow(t);
    const twice = cardOf(...card.sources, t.copy(2, 'Larkhollow FHD (2021)', { id: '22' }));
    await t.cards.star(twice, uhd, true);
    expect([await t.stars(1), await t.stars(2), await t.stars(3)]).toEqual([
      ['12'],
      ['21'],
      ['31'],
    ]);
    expect(t.row(t.cards.favourites.movie.get())).toHaveLength(1);
  });

  it('what the page knows more is kept with its own copy, an adult mark with every one', async () => {
    const t = await setup();
    const { hd, card } = larkhollow(t);
    const backdrop = 'http://provider.example:8080/images/back.jpg';
    await t.cards.star(card, hd, true, { backdrop, durationSec: 6000, adult: true });
    const stars = t.all.whole.get().flatMap(({ records }) => records);
    expect(stars.map(({ snapshot }) => snapshot.adult)).toEqual([true, true, true]);
    expect(stars.map(({ snapshot }) => snapshot.backdrop)).toEqual([
      backdrop,
      undefined,
      undefined,
    ]);
  });

  it('a library that has the star on another copy of the title gets no second one', async () => {
    const t = await setup();
    const { hd, card } = larkhollow(t);
    // Starred in its own category, so on no copy of this card.
    await t.starred(t.copy(2, 'Larkhollow FHD (2021)', { id: '22' }));
    await t.cards.star(card, hd, true);
    expect([await t.stars(2), await t.stars(3)]).toEqual([['22'], ['31']]);
  });

  it('`starred` finds the star on a copy that isn’t on the card, and not another film’s', async () => {
    const t = await setup();
    const { hd, card } = larkhollow(t);
    await t.starred(t.copy(1, 'Larkhollow (1984)', { id: '19' }));
    await t.all.ready();
    expect(t.cards.starred(card)).toBe(false);
    await t.starred(t.copy(1, 'Larkhollow FHD (2021)', { id: '18' }));
    expect(t.cards.starred(card)).toBe(true);
    await t.cards.star(card, hd, false);
    expect(t.cards.starred(card)).toBe(false);
  });

  it('L4 a star taken off goes from every copy that has it', async () => {
    const t = await setup();
    const { hd, uhd, second, card } = larkhollow(t);
    for (const one of [hd, uhd, second]) await t.starred(one);
    await t.starred(t.copy(3, 'Larkhollow FHD (2021)', { id: '39' }));
    const other = t.copy(2, 'Larkhollow (1984)', { id: '29' });
    await t.starred(other);
    await t.cards.star(card, hd, false);
    expect([await t.stars(1), await t.stars(2), await t.stars(3)]).toEqual([[], ['29'], []]);
    // It stays off: no library brings it back.
    await t.cards.opened(card);
    expect([await t.stars(1), await t.stars(3)]).toEqual([[], []]);
  });

  it('L4 so does that of a title without a year, which no other library is asked for', async () => {
    const t = await setup();
    const first = t.copy(1, 'Nimbrel', { id: '15' });
    const second = t.copy(2, 'Nimbrel', { id: '25' });
    const card = cardOf(first, second);
    await t.starred(first);
    await t.starred(second);
    await t.starred(t.copy(3, 'Nimbrel', { id: '35' }));
    await t.cards.star(card, first, false);
    // The third one may be of another film: it is on no copy of this card.
    expect([await t.stars(1), await t.stars(2), await t.stars(3)]).toEqual([[], [], ['35']]);
  });

  it('a star, and a minute, have the tags of their copy’s category', async () => {
    const t = await setup();
    const played = t.copy(1, 'Larkhollow (2021)', { id: '11' });
    const other = t.copy(2, 'Larkhollow (2021)', { id: '21', tags: ['fr'] });
    const card = cardOf(played, other);
    t.memory.note(card);
    await t.cards.star(card, played, true);
    await t.at(played, 40);
    await t.cards.left(played.itemKey);
    const kept = [
      ...(await t.library.repo.favourites(t.key(2))),
      ...(await t.library.repo.progress(t.key(2))),
    ];
    expect(kept.map(({ snapshot }) => snapshot.langTags)).toEqual([['fr'], ['fr']]);
    // That library's switches don't take them off (US-16 AC5).
    await t.all.ready();
    await t.choices.of(t.key(2)).setSelection({ fr: false, ar: true, en: true, sub: true });
    expect(t.row(t.cards.favourites.movie.get())).toEqual(['1:11 2:21']);
  });

  it('taken off reaches an account that takes part and didn’t answer: no copy on the card', async () => {
    const t = await setup();
    const { hd, second, third } = larkhollow(t);
    await t.cards.star(cardOf(hd, second, third), hd, true);
    await t.cards.star(cardOf(hd, second), hd, false);
    expect(await t.stars(3)).toEqual([]);
    await t.cards.opened(cardOf(hd, second, third));
    expect([await t.stars(1), await t.stars(2), await t.stars(3)]).toEqual([[], [], []]);
  });

  it('taken off while the page is still writing it, it stays off', async () => {
    const t = await setup();
    const { hd, second, card } = larkhollow(t);
    await t.starred(second);
    const opening = t.cards.opened(card);
    await t.cards.star(card, hd, false);
    await opening;
    expect([await t.stars(1), await t.stars(2), await t.stars(3)]).toEqual([[], [], []]);
  });

  it('a library that refuses it: the star is as it was everywhere, and the page is told', async () => {
    const t = await setup();
    const { hd, second, third, card } = larkhollow(t);
    t.refuses(3);
    expect((await failureOf(t.cards.star(card, hd, true))).code).toBe('STORAGE_FULL');
    expect([await t.stars(1), await t.stars(2), await t.stars(3)]).toEqual([[], [], []]);
    t.refuses(null);
    for (const one of [hd, second, third]) await t.starred(one);
    t.refuses(3);
    expect((await failureOf(t.cards.star(card, hd, false))).code).toBe('STORAGE_FULL');
    expect([await t.stars(1), await t.stars(2), await t.stars(3)]).toEqual([
      ['11'],
      ['21'],
      ['31'],
    ]);
  });
});

describe('the minute, when the film is left', () => {
  it('L5 a film left at a minute has that minute in each other library, its own the newest', async () => {
    const t = await setup();
    const { second, card } = larkhollow(t);
    t.memory.note(card);
    await t.at(second, 40);
    await t.cards.left(second.itemKey);
    expect([await t.minutes(1), await t.minutes(2), await t.minutes(3)]).toEqual([
      { 11: 40 },
      { 21: 40 },
      { 31: 40 },
    ]);
    expect(t.cards.begun(card)).toMatchObject({ copy: { itemKey: second.itemKey } });
    expect(t.row(t.cards.continueWatching.get())[0]).toMatch(/^2:21@40 /);
    // Each record is its own copy's, of the length that was played.
    expect(t.all.progressOf(card.sources[0].itemKey)).toMatchObject({
      durationSec: LENGTH,
      snapshot: { title: 'Larkhollow', year: 2021 },
    });
  });

  it('L5 left while a position still waits to be saved: that one is passed on', async () => {
    const t = await setup();
    const { second, card } = larkhollow(t);
    t.memory.note(card);
    await t.at(second, 40);
    // Under the 5 s of the pace, and in another library than the one of the account in use.
    t.app.recordProgress(filmAt(second, 41));
    await t.cards.left(second.itemKey);
    expect([await t.minutes(1), await t.minutes(2), await t.minutes(3)]).toEqual([
      { 11: 41 },
      { 21: 41 },
      { 31: 41 },
    ]);
  });

  it('L6 a film ended is seen in each of them', async () => {
    const t = await setup();
    const { hd, card } = larkhollow(t);
    t.memory.note(card);
    await t.at(hd, 97, { ended: true });
    await t.cards.left(hd.itemKey);
    for (const n of [1, 2, 3]) {
      expect(await t.library.repo.progress(t.key(n))).toMatchObject([{ watched: true }]);
    }
    expect(t.cards.continueWatching.get()).toEqual([]);
    expect(t.cards.begun(card)).toMatchObject({ record: { watched: true } });
  });

  it('L7 a film without a year is written where it was played, nowhere else', async () => {
    const t = await setup();
    const first = t.copy(1, 'Nimbrel', { id: '15' });
    const second = t.copy(2, 'Nimbrel', { id: '25' });
    const card = cardOf(first, second);
    t.memory.note(card);
    await t.at(first, 40);
    await t.cards.left(first.itemKey);
    await t.cards.star(card, first, true);
    await t.cards.opened(card);
    await t.cards.opened(cardOf(second));
    expect([await t.minutes(1), await t.minutes(2)]).toEqual([{ 15: 40 }, {}]);
    expect([await t.stars(1), await t.stars(2)]).toEqual([['15'], []]);
  });

  it('one that says no year, on a card with others that do, is not written either', async () => {
    const t = await setup();
    const { hd, second } = larkhollow(t);
    const card = cardOf(hd, second, t.copy(3, 'Larkhollow', { id: '35' }));
    t.memory.note(card);
    await t.at(hd, 40);
    await t.cards.left(hd.itemKey);
    await t.cards.star(card, hd, true);
    expect([await t.minutes(2), await t.minutes(3)]).toEqual([{ 21: 40 }, {}]);
    expect([await t.stars(2), await t.stars(3)]).toEqual([['21'], []]);
  });

  it('L9 nothing is written while a film plays but its own record', async () => {
    const t = await setup();
    const { hd, card } = larkhollow(t);
    const playback = writable<PlaybackState>({ s: 'idle' });
    const { minute } = t.writes();
    const stop = followLeft({ playback, memory: t.memory, library: t.cards });
    t.memory.note(card);
    const plays = playingOf(hd);
    playback.set(plays);
    for (const minutes of [10, 20, 30]) await t.at(hd, minutes);
    playback.set({ ...plays, paused: true });
    await t.at(hd, 31);
    expect(new Set(minute.mock.calls.map(([{ itemKey }]) => idOf(itemKey)))).toEqual(
      new Set(['11']),
    );
    playback.set({ s: 'idle' });
    await flush();
    expect([await t.minutes(2), await t.minutes(3)]).toEqual([{ 21: 31 }, { 31: 31 }]);
    stop();
  });

  it('L29 a film left after a change of copy: the record of the one that played last is newest', async () => {
    const t = await setup();
    const { hd, second, card } = larkhollow(t);
    const playback = writable<PlaybackState>({ s: 'idle' });
    const stop = followLeft({ playback, memory: t.memory, library: t.cards });
    t.memory.note(card);
    playback.set(playingOf(hd));
    await t.at(hd, 30);
    playback.set(playingOf(second));
    await flush();
    expect(await t.minutes(3)).toEqual({});
    await t.at(second, 45);
    playback.set({ s: 'idle' });
    await flush();
    expect([await t.minutes(1), await t.minutes(3)]).toEqual([{ 11: 45 }, { 31: 45 }]);
    expect(t.cards.begun(card)?.copy).toBe(second);
    stop();
  });

  it('left before anything was saved: another copy’s newer minute stays', async () => {
    const t = await setup();
    const { hd, second, card } = larkhollow(t);
    t.memory.note(card);
    await t.at(hd, 10);
    await t.at(second, 50);
    await t.cards.left(hd.itemKey);
    expect([await t.minutes(1), await t.minutes(2), await t.minutes(3)]).toEqual([
      { 11: 10 },
      { 21: 50 },
      {},
    ]);
  });

  it('a film hardly begun is passed on to nobody; nor is one that no card was noted for', async () => {
    const t = await setup();
    const { hd, second, card } = larkhollow(t);
    await t.at(second, 40);
    await t.cards.left(second.itemKey);
    expect(await t.minutes(1)).toEqual({});
    t.memory.note(card);
    await t.at(hd, 0.1);
    await t.cards.left(hd.itemKey);
    expect([await t.minutes(2), await t.minutes(3)]).toEqual([{ 21: 40 }, {}]);
  });

  it('removed meanwhile, its own record isn’t written back', async () => {
    const t = await setup();
    const { hd, card } = larkhollow(t);
    t.memory.note(card);
    await t.at(hd, 40);
    t.during.wait = () => t.app.removeProgress(hd.itemKey);
    await t.cards.left(hd.itemKey);
    await flush();
    expect(await t.minutes(1)).toEqual({});
  });

  it('L10 a library that can’t be written is logged by its code, and Back never waits', async () => {
    const t = await setup();
    const { hd, second, card } = larkhollow(t);
    t.memory.note(card);
    await t.at(hd, 40);
    await t.starred(hd);
    t.refuses(2);
    await expect(t.cards.left(hd.itemKey)).resolves.toBeUndefined();
    await expect(t.cards.opened(card)).resolves.toBeUndefined();
    // The third account's library is written all the same.
    expect([await t.minutes(2), await t.minutes(3)]).toEqual([{}, { 31: 40 }]);
    expect([await t.stars(2), await t.stars(3)]).toEqual([[], ['31']]);
    const lines = t.library.log.find('was not written');
    expect(lines).toEqual([
      {
        level: 'warn',
        message: 'cards: a library was not written',
        fields: { code: 'STORAGE_FULL' },
      },
    ]);
    const logged = JSON.stringify([...t.library.log.lines, ...t.log.lines]);
    for (const secret of [
      'Larkhollow',
      'larkhollow',
      'provider.example',
      hd.itemKey,
      second.accountId,
    ]) {
      expect(logged).not.toContain(secret);
    }
  });
});

describe('what a card was begun by', () => {
  it('L16 `begun` is a series’ copy whose episode was played last, a film’s played last', async () => {
    const t = await setup();
    const { hd, uhd, second, card } = larkhollow(t);
    expect(t.cards.begun(card)).toBeNull();
    await t.at(second, 20);
    await t.at(uhd, 10);
    await t.all.saved.ready();
    expect(t.cards.begun(card)).toMatchObject({ copy: uhd, record: { positionSec: 10 * MINUTE } });
    await t.at(hd, 99);
    expect(t.cards.begun(card)).toMatchObject({ copy: hd, record: { watched: true } });
    const first = t.copy(1, 'Larkhollow (2021)', { id: '7', kind: 'series' });
    const other = t.copy(3, 'Larkhollow (2021)', { id: '8', kind: 'series' });
    await t.episodeAt(first, 5, 99);
    await t.episodeAt(other, 4, 40);
    expect(t.cards.begun(cardOf(first, other))).toMatchObject({
      copy: other,
      record: { season: 2, episode: 4 },
    });
  });

  it('L22 the ended account’s newest minute is offered, and no copy counts as begun', async () => {
    const t = await setup();
    const { hd, second, third } = larkhollow(t);
    await t.at(second, 20);
    await t.at(third, 40);
    t.mark(3, EXPIRED);
    const card = cardOf(hd, second);
    await t.cards.opened(card);
    expect([await t.minutes(1), await t.minutes(2)]).toEqual([{ 11: 40 }, { 21: 40 }]);
    expect(t.cards.begun(card)).toMatchObject({ copy: null, record: { positionSec: 2400 } });
    // So too while the page still shows the copy of the account that ended since.
    expect(t.cards.begun(cardOf(hd, second, third))).toMatchObject({ copy: null });
    await t.at(hd, 41);
    expect(t.cards.begun(card)).toMatchObject({ copy: hd });
  });
});

describe('Remove from Continue watching', () => {
  it('L8 Remove from Continue watching removes every record of the title', async () => {
    const t = await setup();
    const { hd, uhd, second, card } = larkhollow(t);
    for (const one of [hd, uhd, second]) await t.at(one, 40);
    // In another category than the card's, so it is on none of its copies.
    await t.at(t.copy(3, 'Larkhollow FHD (2021)', { id: '39' }), 30);
    const series = t.copy(1, 'Larkhollow (2021)', { id: '7', kind: 'series' });
    const same = t.copy(2, 'Larkhollow (2021)', { id: '8', kind: 'series' });
    await t.episodeAt(same, 4, 30);
    await t.episodeAt(series, 4, 40);
    await t.episodeAt(same, 3, 50);
    await t.all.ready();
    const [, episode, film] = t.cards.continueWatching.get();
    if (film === undefined || episode === undefined) throw new Error('two titles');
    await t.cards.remove(film);
    expect([await t.minutes(1), await t.minutes(2), await t.minutes(3)]).toEqual([
      { 704: 40 },
      { 803: 50, 804: 30 },
      {},
    ]);
    expect(t.cards.begun(card)).toBeNull();
    await t.cards.remove(episode);
    expect([await t.minutes(1), await t.minutes(2)]).toEqual([{}, { 803: 50 }]);
    expect(t.row(t.cards.continueWatching.get())).toEqual(['2:803@50']);
  });

  it('one that fails is still in the row, and says so', async () => {
    const t = await setup();
    const { hd, second } = larkhollow(t);
    await t.at(second, 30);
    await t.at(hd, 40);
    await t.all.ready();
    t.refuses(2);
    const [film] = t.cards.continueWatching.get();
    if (film === undefined) throw new Error('one title');
    expect((await failureOf(t.cards.remove(film))).code).toBe('STORAGE_FULL');
    expect(t.row(t.cards.continueWatching.get())).toEqual(['1:11@40 2:21@30']);
  });

  it('two films without a year: the one in the row alone, and those shown with it', async () => {
    const t = await setup({ statuses: { 3: EXPIRED } });
    await t.at(t.copy(3, 'Nimbrel', { id: '35' }), 20);
    await t.at(t.copy(1, 'Nimbrel', { id: '15' }), 40);
    await t.all.saved.ready();
    const [film] = t.cards.continueWatching.get();
    if (film === undefined) throw new Error('one title');
    await t.cards.remove(film);
    expect([await t.minutes(1), await t.minutes(3)]).toEqual([{}, { 35: 20 }]);
  });
});

describe('Clear watch progress (US-53)', () => {
  /** A film in three accounts, the third one ended; another film in each; a star that stays. */
  async function watched() {
    const t = await setup({ statuses: { 3: EXPIRED } });
    const { hd, second, third, card } = larkhollow(t);
    await t.starred(hd);
    for (const one of [third, second, hd]) await t.at(one, 40);
    for (const n of [1, 2, 3]) await t.at(t.copy(n, `Example ${String(n)} (2020)`), 10);
    return { t, hd, second, card };
  }
  const minutesOf = async (t: Test) => [await t.minutes(1), await t.minutes(2), await t.minutes(3)];

  it('L36 under All accounts, every saved account’s: an ended one gives nothing back', async () => {
    const { t, card } = await watched();
    await t.cards.clearProgress();
    expect(await minutesOf(t)).toEqual([{}, {}, {}]);
    expect(t.cards.continueWatching.get()).toEqual([]);
    expect(t.cards.begun(card)).toBeNull();
    await t.cards.opened(card);
    expect(await minutesOf(t)).toEqual([{}, {}, {}]);
    // The favourites are kept.
    expect(await t.stars(1)).toEqual(['11']);
  });

  it('L36 so with one account left, and the others ended', async () => {
    const { t } = await watched();
    t.mark(2, EXPIRED);
    await t.cards.clearProgress();
    expect(await minutesOf(t)).toEqual([{}, {}, {}]);
  });

  it('L36 with one account chosen, its own alone, and no other library is read', async () => {
    const { t, card } = await watched();
    await t.view.setView('one');
    const read = vi.spyOn(t.library.repo, 'progress');
    await t.cards.clearProgress();
    expect(read).not.toHaveBeenCalled();
    const [own, ...others] = await minutesOf(t);
    expect(own).toEqual({});
    expect(others.map((kept) => Object.values(kept).sort())).toEqual([
      [10, 40],
      [10, 40],
    ]);
    // What is said in DESIGN.md §8: under All accounts, the title brings its minute back.
    await t.view.setView('all');
    await t.cards.opened(card);
    expect(await t.minutes(1)).toEqual({ 11: 40 });
  });

  it('a minute that still waits to be saved in another library doesn’t come back', async () => {
    const { t, second } = await watched();
    await t.at(second, 50);
    // Under the 5 s of the pace: the app's service holds it.
    t.app.recordProgress(filmAt(second, 51));
    await t.cards.clearProgress();
    await t.app.flush();
    expect(await minutesOf(t)).toEqual([{}, {}, {}]);
  });

  it('nor one that is being passed on: it is one thing at a time', async () => {
    const { t, second, card } = await watched();
    t.memory.note(card);
    // Two stars to write first, then the minutes.
    const opened = t.cards.opened(card);
    const cleared = t.cards.clearProgress();
    await Promise.all([opened, cleared]);
    expect(await minutesOf(t)).toEqual([{}, {}, {}]);
    await t.at(second, 50);
    const left = t.cards.left(second.itemKey);
    await t.cards.clearProgress();
    await left;
    expect(await minutesOf(t)).toEqual([{}, {}, {}]);
  });

  it('a library that can’t be cleared: said, and the others are cleared', async () => {
    const { t } = await watched();
    t.refuses(2);
    expect((await failureOf(t.cards.clearProgress())).code).toBe('STORAGE_FULL');
    const [first, second, third] = await minutesOf(t);
    expect([first, third]).toEqual([{}, {}]);
    expect(Object.values(second ?? {}).sort()).toEqual([10, 40]);
    expect(t.cards.continueWatching.get()).toHaveLength(2);
    t.refuses(null);
    await t.cards.clearProgress();
    expect(await minutesOf(t)).toEqual([{}, {}, {}]);
  });
});

describe('the minute, when an episode is left (DESIGN.md §9)', () => {
  /** One series in accounts 1 and 2, episodes 1 to 5 of its season 2 in both. */
  async function twoAccounts() {
    const t = await setup();
    const [here, there] = [1, 2].map((n) =>
      t.copy(n, 'Larkhollow (2021)', { id: `${String(n)}0`, kind: 'series' }),
    ) as [AccountItem, AccountItem];
    const card = cardOf(here, there);
    t.memory.note(card);
    for (const series of [here, there]) t.lists.has(series, 1, 2, 3, 4, 5);
    /** The person leaves the episode, as `followLeft` tells it. */
    const leave = (series: AccountItem, number: number): Promise<void> =>
      t.cards.left(episodeKey(series, number), series.itemKey);
    return { t, here, there, card, leave };
  }
  const episodeKey = (series: AccountItem, number: number) =>
    itemKeyOf(series.libraryKey, 'episode', episodeOf(series, number).id);

  it('E1 an episode left has its minute in the other library, at the same season and number', async () => {
    const { t, here, card, leave } = await twoAccounts();
    await t.episodeAt(here, 4, 12);
    await leave(here, 4);
    expect([await t.minutes(1), await t.minutes(2)]).toEqual([{ 1004: 12 }, { 2004: 12 }]);
    // Its own stays the newest: the card opens the account that it was watched in.
    expect(t.cards.begun(card)).toMatchObject({ copy: { itemKey: here.itemKey } });
    // That account ends: the other one goes on from there.
    t.mark(1, EXPIRED);
    expect(t.cards.begun(card)?.record).toMatchObject({ season: 2, episode: 4, positionSec: 720 });
  });

  it('E1 from the account that isn’t in use too, and one that has ended gets nothing', async () => {
    const { t, there, leave } = await twoAccounts();
    await t.episodeAt(there, 3, 9);
    await leave(there, 3);
    expect(await t.minutes(1)).toEqual({ 1003: 9 });
    t.mark(1, EXPIRED);
    await t.episodeAt(there, 4, 9);
    await leave(there, 4);
    expect(await t.minutes(1)).toEqual({ 1003: 9 });
  });

  it('E1 played and left in the player: its state says which episode, and of which series', async () => {
    const { t, here, there } = await twoAccounts();
    const { playback } = t;
    const stop = followLeft({ playback, memory: t.memory, library: t.cards });
    const plays = (series: AccountItem, number: number) =>
      playback.set(playingOf(episodeCopy(series, episodeOf(series, number))));
    plays(here, 4);
    await t.episodeAt(here, 4, 12);
    expect(await t.minutes(2)).toEqual({});
    // Back.
    playback.set({ s: 'releasing', reason: 'back' });
    playback.set({ s: 'idle' });
    await flush();
    expect([await t.minutes(1), await t.minutes(2)]).toEqual([{ 1004: 12 }, { 2004: 12 }]);
    // The next one starts by itself: the one before it is left, and has ended.
    plays(here, 4);
    await t.episodeAt(here, 4, 99);
    plays(here, 5);
    await flush();
    expect(await t.minutes(2)).toEqual({ 2004: 99 });
    // The other account's copy of the same episode, chosen while it plays: the minute reached here
    // waits for that account's stream, and is older by then than the one reached there.
    await t.episodeAt(here, 5, 20);
    plays(there, 5);
    await t.episodeAt(there, 5, 45);
    playback.set({ s: 'idle' });
    await flush();
    expect(await t.minutes(1)).toEqual({ 1004: 99, 1005: 45 });
    expect(await t.minutes(2)).toEqual({ 2004: 99, 2005: 45 });
    stop();
  });

  it('E1 so does one at the very minute that the other library has of another episode', async () => {
    const { t, here, there, leave } = await twoAccounts();
    await t.episodeAt(there, 3, 12);
    await t.episodeAt(here, 4, 12);
    await leave(here, 4);
    expect(await t.minutes(2)).toEqual({ 2003: 12, 2004: 12 });
    // Nor is the same number of another season the same episode.
    const { id } = episodeOf(there, 5, 1);
    const itemKey = itemKeyOf(there.libraryKey, 'episode', id);
    t.app.recordProgress({ ...episodeAt(there, 5, 30), itemKey, season: 1 });
    t.pass();
    await t.episodeAt(here, 5, 30);
    await leave(here, 5);
    expect(await t.minutes(2)).toEqual({ 2003: 12, 2004: 12, [id]: 30, 2005: 30 });
  });

  it('E3 lists that count differently write nothing', async () => {
    const { t, here, there, leave } = await twoAccounts();
    t.lists.has(there, 1, 3, 4, 5);
    await t.episodeAt(here, 4, 12);
    await leave(here, 4);
    expect(await t.minutes(2)).toEqual({});
    // Nor does a list that can't be read, and nobody is told.
    t.lists.fails(here, 'PROVIDER_DOWN');
    await expect(leave(here, 4)).resolves.toBeUndefined();
    expect(await t.minutes(2)).toEqual({});
  });

  it('E6 the record written says its season, its number and its series’ year: no second entry', async () => {
    const { t, here, leave } = await twoAccounts();
    await t.episodeAt(here, 4, 12);
    await leave(here, 4);
    const [record] = await t.library.repo.progress(t.key(2));
    expect(record).toMatchObject({
      kind: 'episode',
      seriesId: '20',
      season: 2,
      episode: 4,
      durationSec: LENGTH,
      snapshot: { title: 'Larkhollow · S02E04', year: 2021, seriesId: '20', container: 'mkv' },
    });
    await t.all.ready();
    expect(t.row(t.cards.continueWatching.get())).toEqual(['1:1004@12 2:2004@12']);
    expect(t.row(t.cards.lastEpisodes.get())).toEqual([]);
  });

  it('the next one began meanwhile: it stays the title’s newest', async () => {
    const { t, here, there, card, leave } = await twoAccounts();
    const answer = t.lists.hold(there);
    await t.episodeAt(here, 4, 99);
    const left = leave(here, 4);
    await flush();
    await t.episodeAt(here, 5, 3);
    answer();
    await left;
    expect(await t.minutes(2)).toEqual({ 2004: 99 });
    expect(t.cards.begun(card)?.record).toMatchObject({ episode: 5, libraryKey: here.libraryKey });
  });

  it('removed, or played on in the other account, while its list was read: nothing over it', async () => {
    const { t, here, there, card, leave } = await twoAccounts();
    let answer = t.lists.hold(there);
    await t.episodeAt(here, 4, 12);
    let left = leave(here, 4);
    await flush();
    await t.episodeAt(there, 4, 30);
    answer();
    await left;
    expect(await t.minutes(2)).toEqual({ 2004: 30 });
    expect(t.cards.begun(card)).toMatchObject({ copy: { itemKey: there.itemKey } });
    answer = t.lists.hold(there);
    await t.episodeAt(here, 5, 12);
    left = leave(here, 5);
    await flush();
    const [entry] = t.cards.continueWatching.get();
    if (entry === undefined) throw new Error('no entry');
    await t.cards.remove(entry);
    answer();
    await left;
    expect([await t.minutes(1), await t.minutes(2)]).toEqual([{ 1004: 12 }, { 2004: 30 }]);
  });

  it('a star doesn’t wait for the lists', async () => {
    const { t, here, there, card, leave } = await twoAccounts();
    const answer = t.lists.hold(there);
    await t.episodeAt(here, 4, 12);
    const left = leave(here, 4);
    await flush();
    await t.cards.star(card, here, true);
    expect([await t.stars(1), await t.stars(2)]).toEqual([['10'], ['20']]);
    answer();
    await left;
    expect(await t.minutes(2)).toEqual({ 2004: 12 });
  });

  it('one hardly begun, one without a year and one that no card was noted for go nowhere', async () => {
    const { t, here, leave } = await twoAccounts();
    await t.episodeAt(here, 2, 0.5);
    await leave(here, 2);
    const undated = [1, 2].map((n) =>
      t.copy(n, 'Nimbrel', { id: `${String(n)}5`, kind: 'series' }),
    ) as [AccountItem, AccountItem];
    t.memory.note(cardOf(...undated));
    const other = t.copy(1, 'Harrowmere (2019)', { id: '17', kind: 'series' });
    for (const series of [...undated, other]) t.lists.has(series, 1, 2);
    t.lists.asked.length = 0;
    for (const series of [undated[0], other]) {
      await t.episodeAt(series, 2, 12);
      await leave(series, 2);
    }
    expect(await t.minutes(2)).toEqual({});
    expect(t.lists.asked).toEqual([]);
  });

  it('its adult mark goes with it, whichever account says it', async () => {
    const { t, here, there, leave } = await twoAccounts();
    t.memory.note(cardOf(here, { ...there, item: { ...there.item, adult: true } }));
    await t.episodeAt(here, 4, 12);
    await leave(here, 4);
    expect([await t.marked(1), await t.marked(2)]).toEqual([['1004'], ['2004']]);
  });

  describe('E8 a series’ page opened after its account ended', () => {
    /** Account 1 has ended at episode 4, never passed on; the page shows account 2's series. */
    async function ended() {
      const all = await twoAccounts();
      await all.t.episodeAt(all.here, 4, 12);
      all.t.mark(1, EXPIRED);
      const card = cardOf(all.there);
      const page = (...numbers: readonly number[]) => ({
        copy: all.there,
        list: { episodes: numbers.map((number) => episodeOf(all.there, number)) },
      });
      return { ...all, card, page };
    }

    it('E8 finds its last episode and its minute', async () => {
      const { t, card, page } = await ended();
      // Before the page has read its episodes, nothing can be said of them.
      await t.cards.opened(card);
      expect(await t.minutes(2)).toEqual({});
      await t.cards.opened(card, page(1, 2, 3, 4, 5));
      expect(await t.minutes(2)).toEqual({ 2004: 12 });
      // The ended account's stays the newest until an episode is played.
      expect(t.cards.begun(card)).toMatchObject({ copy: null, record: { episode: 4 } });
      // At each opening, and only what is missing.
      const { minute } = t.writes();
      await t.cards.opened(card, page(1, 2, 3, 4, 5));
      expect(minute).not.toHaveBeenCalled();
    });

    it('its list still says how it counts: another way of counting, and nothing is written', async () => {
      const { t, card, page } = await ended();
      await t.cards.opened(card, page(1, 3, 4, 5));
      expect(await t.minutes(2)).toEqual({});
    });

    it('its list is gone, or empty by now: by the season and the number alone', async () => {
      for (const gone of ['empty', 'refused'] as const) {
        const { t, here, card, page } = await ended();
        if (gone === 'empty') t.lists.has(here);
        else t.lists.fails(here, 'ACCOUNT_EXPIRED');
        await t.cards.opened(card, page(1, 3, 4, 5));
        expect(await t.minutes(2)).toEqual({ 2004: 12 });
        close();
        close = () => undefined;
      }
    });

    it('another one played while its list was read: that one’s minute isn’t written on it', async () => {
      const { t, here, there, page } = await ended();
      t.mark(1, { state: 'active', checkedAt: 1 });
      const answer = t.lists.hold(here);
      const opened = t.cards.opened(cardOf(here, there), page(1, 2, 3, 4, 5));
      await flush();
      await t.episodeAt(here, 5, 30);
      answer();
      await opened;
      expect(await t.minutes(2)).toEqual({});
    });

    it('not the last episode, nor an account that is still there: its list has to say it', async () => {
      const { t, here, there, card, page } = await ended();
      await t.cards.opened(card, page(1, 2, 3));
      expect(await t.minutes(2)).toEqual({});
      t.mark(1, { state: 'active', checkedAt: 1 });
      t.lists.fails(here, 'PROVIDER_DOWN');
      await t.cards.opened(cardOf(here, there), page(1, 2, 3, 4, 5));
      expect(await t.minutes(2)).toEqual({});
      t.lists.has(here, 1, 2, 3, 4);
      await t.cards.opened(cardOf(here, there), page(1, 2, 3, 4, 5));
      expect(await t.minutes(2)).toEqual({ 2004: 12 });
    });
  });
});

describe('an account goes away, another comes', () => {
  it('L11 the account goes away: the star and the minute are in the other one’s library', async () => {
    const t = await setup();
    const { hd, card } = larkhollow(t);
    t.memory.note(card);
    await t.at(hd, 40);
    await t.cards.left(hd.itemKey);
    await t.cards.star(card, hd, true);
    t.use(2);
    t.remove(1);
    await t.all.ready();
    expect(t.row(t.cards.continueWatching.get())).toEqual([
      expect.stringMatching(/^(2:21@40 3:31@40|3:31@40 2:21@40)$/),
    ]);
    expect(t.row(t.cards.favourites.movie.get())).toEqual(['2:21 3:31']);
  });

  it('L20 an account added after another ended has its star and its minute, once opened', async () => {
    const t = await setup({ statuses: { 1: EXPIRED } });
    t.remove(3);
    t.use(2);
    const { hd, third } = larkhollow(t);
    await t.at(hd, 40);
    await t.starred(hd);
    t.add(3);
    const card = cardOf(third);
    await t.cards.opened(card);
    expect([await t.minutes(3), await t.stars(3)]).toEqual([{ 31: 40 }, ['31']]);
    expect([await t.minutes(1), await t.stars(1)]).toEqual([{ 11: 40 }, ['11']]);
    await t.all.ready();
    expect(t.row(t.cards.continueWatching.get())).toEqual(['3:31@40']);
  });

  it('L21 so has one added while the first still plays: at each opening, only what is missing', async () => {
    const t = await setup();
    t.remove(3);
    const { hd, uhd, second, card } = larkhollow(t);
    const before = cardOf(hd, uhd, second);
    t.memory.note(before);
    await t.at(hd, 40);
    await t.cards.left(hd.itemKey);
    await t.cards.star(before, hd, true);
    const { minute, star } = t.writes();
    await t.cards.opened(before);
    expect([minute.mock.calls.length, star.mock.calls.length]).toEqual([0, 0]);
    t.add(3);
    await t.cards.opened(card);
    expect(star.mock.calls.map(([{ itemKey }]) => idOf(itemKey))).toEqual(['31']);
    // The new library's, then the film's own again: it stays the copy begun last.
    expect(minute.mock.calls.map(([{ itemKey }]) => idOf(itemKey))).toEqual(['31', '11']);
    expect(t.cards.begun(card)?.copy).toBe(hd);
    await t.cards.opened(card);
    expect([minute.mock.calls.length, star.mock.calls.length]).toEqual([2, 1]);
  });

  it('the page closed before the minute was passed on: the next opening does it', async () => {
    const t = await setup();
    const { hd, card } = larkhollow(t);
    t.memory.note(card);
    await t.at(hd, 20);
    await t.cards.left(hd.itemKey);
    await t.at(hd, 60);
    await t.cards.opened(card);
    expect([await t.minutes(2), await t.minutes(3)]).toEqual([{ 21: 60 }, { 31: 60 }]);
    expect(t.cards.begun(card)?.copy).toBe(hd);
  });

  it('L23 a star taken off, a title removed: an ended account doesn’t bring them back', async () => {
    const t = await setup();
    const { hd, second, third, card } = larkhollow(t);
    t.memory.note(card);
    await t.at(third, 40);
    await t.cards.left(third.itemKey);
    await t.cards.star(card, third, true);
    t.mark(3, EXPIRED);
    const now = cardOf(hd, second);
    await t.all.ready();
    const [film] = t.cards.continueWatching.get();
    if (film === undefined) throw new Error('one title');
    await t.cards.star(now, hd, false);
    await t.cards.remove(film);
    await t.cards.opened(now);
    for (const n of [1, 2, 3]) expect([await t.stars(n), await t.minutes(n)]).toEqual([[], {}]);
  });

  it('L24 what is lost: the ended account was removed before the title was opened again', async () => {
    const t = await setup({ statuses: { 1: EXPIRED } });
    const { hd, second, third } = larkhollow(t);
    t.use(2);
    await t.at(hd, 40);
    await t.starred(hd);
    t.remove(1);
    await t.cards.opened(cardOf(second, third));
    for (const n of [2, 3]) expect([await t.stars(n), await t.minutes(n)]).toEqual([[], {}]);
    // Its library stays on the device (US-06 AC3), and no saved account leads to it.
    expect(await t.minutes(1)).toEqual({ 11: 40 });
  });

  it('a removed or an ended account’s library gets nothing, its copy still on the card', async () => {
    const t = await setup();
    const { hd, card } = larkhollow(t);
    t.memory.note(card);
    t.remove(2);
    t.mark(3, EXPIRED);
    await t.at(hd, 40);
    await t.cards.left(hd.itemKey);
    await t.cards.star(card, hd, true);
    await t.cards.opened(card);
    for (const n of [2, 3]) expect([await t.stars(n), await t.minutes(n)]).toEqual([[], {}]);
    expect([await t.stars(1), await t.minutes(1)]).toEqual([['11'], { 11: 40 }]);
  });
});

describe('an adult title stays hidden wherever its record goes (ADR-0020 §10.3)', () => {
  const ALL = [1, 2, 3] as const;

  /** One film and one series that account 1 marks adult and the others don't, adult ones shown. */
  async function mixed(o: Partial<GroupedSetup> = {}) {
    const t = await setup(o);
    await t.adult(true, ...ALL);
    const film = ALL.map((n) =>
      t.copy(n, 'Larkhollow (2021)', { id: `${String(n)}1`, ...(n === 1 ? { adult: true } : {}) }),
    ) as [AccountItem, AccountItem, AccountItem];
    const series = ALL.map((n) =>
      t.copy(n, 'Harrowmere (2019)', {
        id: `${String(n)}7`,
        kind: 'series',
        ...(n === 1 ? { adult: true } : {}),
      }),
    ) as [AccountItem, AccountItem, AccountItem];
    return { t, film, series };
  }

  const rowsOf = (t: Test) => ({
    going: t.row(t.cards.continueWatching.get()),
    next: t.row(t.cards.lastEpisodes.get()),
    films: t.row(t.cards.favourites.movie.get()),
    series: t.row(t.cards.favourites.series.get()),
  });
  const NOTHING = { going: [], next: [], films: [], series: [] };

  it('L30 a star says it in every library, a film’s and a series’, whichever copy was shown', async () => {
    const { t, film, series } = await mixed();
    await t.cards.star(cardOf(...film), film[1], true);
    await t.cards.star(cardOf(...series), series[2], true);
    for (const n of ALL) expect(await t.marked(n)).toEqual([`${String(n)}1*`, `${String(n)}7*`]);
    await t.all.ready();
    expect(rowsOf(t)).toMatchObject({ films: ['1:11 2:21 3:31'], series: ['1:17 2:27 3:37'] });
    await t.adult(false, ...ALL);
    expect(rowsOf(t)).toEqual(NOTHING);
    // Each record by itself too, on a screen of its own account.
    for (const n of ALL) expect(t.all.of(t.key(n)).favourites.movie.get()).toEqual([]);
  });

  it('L31 so does a minute, in the library of the copy that played too', async () => {
    const { t, film } = await mixed();
    t.memory.note(cardOf(...film));
    await t.at(film[1], 40);
    expect(await t.marked(2)).toEqual([]);
    await t.cards.left(film[1].itemKey);
    for (const n of ALL) expect(await t.marked(n)).toEqual([`${String(n)}1`]);
    expect(rowsOf(t).going).toEqual([expect.stringMatching(/^2:21@40 /)]);
    await t.adult(false, ...ALL);
    expect(rowsOf(t)).toEqual(NOTHING);
    for (const n of ALL) expect(t.all.of(t.key(n)).continueWatching.get()).toEqual([]);
  });

  it('its own record gets the mark when no other library has anything to get', async () => {
    const { t, film } = await mixed();
    t.memory.note(cardOf(...film));
    await t.at(film[1], 40);
    t.use(2);
    t.mark(1, EXPIRED);
    t.mark(3, EXPIRED);
    await t.cards.left(film[1].itemKey);
    expect([await t.minutes(1), await t.marked(2), await t.minutes(3)]).toEqual([{}, ['21'], {}]);
    const { minute } = t.writes();
    await t.cards.left(film[1].itemKey);
    await t.cards.opened(cardOf(...film));
    expect(minute).not.toHaveBeenCalled();
  });

  it('L32 what an ended account knew is passed on with its mark', async () => {
    const { t, film } = await mixed();
    await t.at(film[0], 40);
    await t.starred(film[0]);
    t.use(2);
    t.mark(1, EXPIRED);
    await t.cards.opened(cardOf(film[1], film[2]));
    expect([await t.marked(2), await t.marked(3)]).toEqual([
      ['21', '21*'],
      ['31', '31*'],
    ]);
  });

  it('L33 an older record without the mark: judged by the others of its title, in every row', async () => {
    const { t, film, series } = await mixed();
    t.noMarks();
    // Each saved from its own account's page: account 1's alone has the mark.
    await t.at(film[0], 97);
    await t.starred(film[1]);
    await t.at(film[1], 40);
    await t.starred(series[0]);
    await t.starred(series[2]);
    await t.episodeAt(series[1], 4, 30);
    await t.episodeAt(series[2], 5, 99);
    const other = t.copy(2, 'Larkhollow (1984)', { id: '29' });
    await t.at(other, 5);
    await t.starred(other);
    await t.all.ready();
    expect(rowsOf(t)).toEqual({
      going: ['2:29@5', '2:2704@30', '2:21@40 1:11@97'],
      next: ['3:3705@99 2:2704@30'],
      films: ['2:21', '2:29'],
      series: ['1:17 3:37'],
    });
    expect([await t.marked(2), await t.marked(3)]).toEqual([[], []]);
    await t.adult(false, ...ALL);
    expect(rowsOf(t)).toEqual({ going: ['2:29@5'], next: [], films: ['2:29'], series: [] });
    await t.adult(true, ...ALL);
    expect(rowsOf(t).films).toEqual(['2:21', '2:29']);
    // A mark that can't be stored is logged by its code; it is tried again at the next start.
    expect(t.library.log.find('was not written')[0]?.fields).toEqual({ code: 'STORAGE_FULL' });
  });

  it('L37 a record judged so gets the mark, with no new date, so its account may go', async () => {
    const { t, film, series } = await mixed();
    await t.starred(film[0]);
    await t.starred(film[1]);
    await t.at(film[0], 97);
    await t.at(film[2], 97);
    await t.at(film[1], 40);
    await t.starred(series[0]);
    await t.episodeAt(series[1], 4, 30);
    await t.at(t.copy(2, 'Larkhollow (1984)', { id: '29' }), 5);
    const stored = async (n: number) => [
      ...(await t.library.repo.progress(t.key(n))),
      ...(await t.library.repo.favourites(t.key(n))),
    ];
    const before = await stored(2);
    t.use(2);
    await t.app.ready();
    await t.all.ready();
    const rows = rowsOf(t);
    expect(rows.going).toEqual(['2:29@5', '2:2704@30', '2:21@40 3:31@97 1:11@97']);
    // While adult ones are shown too: nobody has to hide them first.
    await vi.waitFor(async () => expect(await t.marked(2)).toEqual(['2704', '21', '21*']));
    expect(await t.marked(3)).toEqual(['31']);
    expect((await stored(2)).map(({ updatedAt }) => updatedAt)).toEqual(
      before.map(({ updatedAt }) => updatedAt),
    );
    expect(rowsOf(t)).toEqual(rows);
    // The app's own library knows it at once, as the others do.
    await t.adult(false, 2);
    expect(t.app.continueWatching.get().map(({ itemKey }) => idOf(itemKey))).toEqual(['29']);
    // Their account removed, then another one, until one is left.
    await t.adult(false, ...ALL);
    for (const gone of [1, 3]) {
      t.remove(gone);
      await t.all.ready();
      expect(rowsOf(t)).toEqual({ ...NOTHING, going: ['2:29@5'] });
    }
    // Played again from an account that doesn't say it: the record keeps the mark.
    await t.at(film[1], 50);
    expect([await t.minutes(2), rowsOf(t).going]).toEqual([
      { 29: 5, 2704: 30, 21: 50 },
      ['2:29@5'],
    ]);
  });

  it('L37 one saved after the rows were read gets it too, and one removed meanwhile stays so', async () => {
    const { t, film } = await mixed();
    await t.starred(film[0]);
    await t.starred(film[2]);
    await t.all.ready();
    expect(rowsOf(t).films).toEqual(['1:11 3:31']);
    await t.starred(film[1]);
    // The rows aren't on screen any more.
    await vi.waitFor(async () => expect(await t.marked(2)).toEqual(['21*']));
    await vi.waitFor(async () => expect(await t.marked(3)).toEqual(['31*']));
    const other = t.copy(3, 'Larkhollow (1984)', { id: '39' });
    await t.starred(other);
    const star = (await t.library.repo.favourites(t.key(3))).filter(
      ({ itemKey }) => itemKey === other.itemKey,
    );
    expect(star).toHaveLength(1);
    await t.app.setFavourite(snapshotOf(other), false);
    await storeAdultMarks(t.library.repo, star);
    expect(await t.stars(3)).toEqual(['31']);
  });

  it('L37 a position that still waits to be saved isn’t taken back by the mark', async () => {
    const { t, film } = await mixed();
    await t.starred(film[0]);
    t.use(2);
    await t.app.ready();
    await t.at(film[1], 40);
    t.app.recordProgress(filmAt(film[1], 45));
    expect(await t.minutes(2)).toEqual({ 21: 40 });
    await t.all.ready();
    expect(rowsOf(t).going).toEqual(['2:21@45']);
    await vi.waitFor(async () => expect(await t.marked(2)).toEqual(['21']));
    expect([rowsOf(t).going, await t.minutes(2)]).toEqual([['2:21@45'], { 21: 45 }]);
  });

  it('each record under its own library’s switch, as if it had the mark', async () => {
    const { t, film } = await mixed();
    for (const one of film) await t.starred(one);
    await t.all.ready();
    await t.adult(false, 1, 3);
    expect(rowsOf(t).films).toEqual(['2:21']);
    await t.adult(false, 2);
    await t.adult(true, 3);
    expect(rowsOf(t).films).toEqual(['3:31']);
  });

  it('L34 the account that says it has ended: still hidden, and nothing shows before it is read', async () => {
    const { t, film } = await mixed();
    await t.starred(film[0]);
    await t.starred(film[1]);
    const other = t.copy(2, 'Harrowmere (2019)', { id: '22' });
    await t.starred(other);
    await t.adult(false, ...ALL);
    t.use(2);
    t.mark(1, EXPIRED);
    await t.all.ready();
    const seen: string[][] = [];
    const see = (): unknown => seen.push(t.row(t.cards.favourites.movie.get()));
    see();
    expect(t.cards.state.get()).toEqual({ loaded: false });
    const stop = t.cards.favourites.movie.subscribe(see);
    await vi.waitFor(() => expect(t.cards.state.get()).toEqual({ loaded: true }));
    stop();
    expect(seen).toEqual([[], ['2:22']]);
    // One account alone is left: its own rows, judged all the same.
    t.mark(3, EXPIRED);
    expect(t.view.together.get()).toBe(false);
    expect(t.row(t.cards.favourites.movie.get())).toEqual(['2:22']);
  });

  it('with one account chosen, its own records alone count, and no other library is read', async () => {
    const { t, film } = await mixed();
    await t.starred(film[0]);
    await t.starred(film[1]);
    await t.at(film[1], 40);
    // Marked in that account too, on another copy: today each record goes by its own mark.
    await t.starred(t.copy(2, 'Larkhollow 4K (2021)', { id: '22', adult: true }));
    await t.adult(false, ...ALL);
    await t.view.setView('one');
    t.use(2);
    await t.app.ready();
    const read = vi.spyOn(t.library.repo, 'favourites');
    expect(rowsOf(t)).toEqual({ ...NOTHING, going: ['2:21@40'], films: ['2:21'] });
    await flush();
    expect(t.cards.state.get()).toEqual({ loaded: true });
    expect(read).not.toHaveBeenCalled();
    expect(await t.marked(2)).toEqual(['22*']);
  });
});

describe('what its library’s choices hide is taken off with the others', () => {
  const UNTICKED: Category = {
    kind: 'movie',
    id: '8',
    name: 'Example',
    order: 8,
    adult: false,
    langTags: [],
  };

  /** A film in three accounts; the third’s is in a category that its library hides, by hand. */
  async function hidden() {
    const t = await setup();
    const film = [
      t.copy(1, 'Larkhollow (2021)', { id: '11' }),
      t.copy(2, 'Larkhollow (2021)', { id: '21' }),
      t.copy(3, 'Larkhollow (2021)', { id: '31', categoryIds: ['8'] }),
    ] as const;
    for (const one of film) {
      await t.starred(one);
      await t.at(one, 40);
    }
    await t.choices.of(t.key(3)).setOverride('movie', UNTICKED, 'hide');
    await t.all.ready();
    expect(t.row(t.cards.favourites.movie.get())).toEqual(['1:11 2:21']);
    expect(t.row(t.cards.continueWatching.get())).toEqual(['2:21@40 1:11@40']);
    // Its category isn't read, so its copy is on no card.
    return { t, film, card: cardOf(film[0], film[1]) };
  }

  it('L35 a star: shown again, that library doesn’t bring it back', async () => {
    const { t, film, card } = await hidden();
    await t.cards.star(card, film[0], false);
    for (const n of [1, 2, 3]) expect(await t.stars(n)).toEqual([]);
    await t.choices.of(t.key(3)).setOverride('movie', UNTICKED, null);
    await t.cards.opened(cardOf(...film));
    for (const n of [1, 2, 3]) expect(await t.stars(n)).toEqual([]);
  });

  it('L35 a place in Continue watching too, and no other title’s', async () => {
    const { t, film, card } = await hidden();
    const other = t.copy(3, 'Larkhollow (1984)', { id: '39', categoryIds: ['8'] });
    await t.at(other, 10);
    const [row] = t.cards.continueWatching.get();
    if (row === undefined) throw new Error('one title');
    await t.cards.remove(row);
    expect([await t.minutes(1), await t.minutes(2), await t.minutes(3)]).toEqual([
      {},
      {},
      { 39: 10 },
    ]);
    // The stars stay.
    expect(await t.stars(3)).toEqual(['31']);
    await t.choices.of(t.key(3)).setOverride('movie', UNTICKED, null);
    expect(t.cards.begun(card)).toBeNull();
    await t.cards.opened(cardOf(...film));
    expect(await t.minutes(1)).toEqual({});
  });

  it('a star put on, or a title opened, doesn’t count what is hidden', async () => {
    const { t, film } = await hidden();
    const shown = t.copy(3, 'Larkhollow FHD (2021)', { id: '32' });
    await t.cards.star(cardOf(film[0], film[1], shown), film[0], true);
    // The one that shows there, so that the library has it if the others go.
    expect(await t.stars(3)).toEqual(['31', '32']);
    await t.cards.star(cardOf(film[0], film[1], shown), film[0], false);
    expect(await t.stars(3)).toEqual([]);
  });
});

describe('one account on screen (DESIGN.md §11)', () => {
  it('L12 with one saved account, or one chosen, all is AccountsLibrary’s own, as today', async () => {
    const t = await setup();
    const { hd, uhd, second, card } = larkhollow(t);
    await t.at(second, 50);
    await t.starred(second);
    await t.at(uhd, 20);
    await t.at(hd, 40);
    await t.starred(hd);
    await t.view.setView('one');
    for (const accounts of ['one chosen', 'one saved']) {
      if (accounts === 'one saved') {
        await t.view.setView('all');
        t.remove(2);
        t.remove(3);
      }
      await t.all.ready();
      expect(t.row(t.cards.continueWatching.get())).toEqual(['1:11@40', '1:12@20']);
      expect(t.row(t.cards.favourites.movie.get())).toEqual(['1:11']);
      t.memory.note(card);
      expect(t.memory.of(hd.itemKey)).toBeUndefined();
      const { minute, star } = t.writes();
      await t.cards.opened(card);
      await t.cards.left(hd.itemKey);
      expect([minute.mock.calls.length, star.mock.calls.length]).toEqual([0, 0]);
      await t.cards.star(card, hd, false);
      expect([await t.stars(1), await t.stars(2)]).toEqual([[], ['21']]);
      await t.cards.star(card, hd, true);
      expect([await t.stars(1), await t.stars(3)]).toEqual([['11'], []]);
      expect(t.cards.begun(cardOf(uhd))).toMatchObject({ copy: uhd });
      vi.restoreAllMocks();
    }
    const [film] = t.cards.continueWatching.get();
    if (film === undefined) throw new Error('one title');
    await t.cards.remove(film);
    expect([await t.minutes(1), await t.minutes(2)]).toEqual([{ 12: 20 }, { 21: 50 }]);
  });

  it('with one chosen, a series is begun by its own account’s episode', async () => {
    const t = await setup();
    const first = t.copy(1, 'Larkhollow (2021)', { id: '7', kind: 'series' });
    const second = t.copy(2, 'Larkhollow (2021)', { id: '8', kind: 'series' });
    await t.episodeAt(first, 5, 99);
    await t.episodeAt(second, 4, 40);
    await t.view.setView('one');
    await t.all.ready();
    expect(t.row(t.cards.lastEpisodes.get())).toEqual(['1:705@99']);
    expect(t.cards.begun(cardOf(first))).toMatchObject({ copy: first, record: { episode: 5 } });
  });

  /** All accounts, account 1 takes part alone, account 2 has ended with its star and its minute. */
  async function oneLeft() {
    const t = await setup({ accounts: [1, 2], statuses: { 2: EXPIRED } });
    const film = {
      hd: t.copy(1, 'Larkhollow (2021)', { id: '11' }),
      uhd: t.copy(1, 'Larkhollow 4K (2021)', { id: '12' }),
      ended: t.copy(2, 'Larkhollow (2021)', { id: '21' }),
    };
    await t.at(film.ended, 40);
    await t.starred(film.ended);
    expect(t.view.together.get()).toBe(false);
    return { t, ...film };
  }

  it('L26 All accounts, one takes part and another ended: its own rows, but a title opened there has the ended one’s star and minute', async () => {
    const { t, hd, uhd } = await oneLeft();
    await t.at(uhd, 10);
    await t.all.saved.ready();
    expect(t.row(t.cards.continueWatching.get())).toEqual(['1:12@10']);
    expect(t.cards.favourites.movie.get()).toEqual([]);
    const other = t.copy(1, 'Harrowmere (2019)', { id: '13' });
    await t.at(other, 5);
    await t.cards.opened(cardOf(other));
    expect(await t.stars(1)).toEqual([]);
    await t.library.repo.removeProgress(uhd.itemKey);
    await t.app.removeProgress(uhd.itemKey);
    await t.cards.opened(cardOf(hd));
    expect([await t.minutes(1), await t.stars(1)]).toEqual([{ 11: 40, 13: 5 }, ['11']]);
    expect(t.cards.begun(cardOf(hd))).toMatchObject({ copy: null, record: { positionSec: 2400 } });
    expect(t.row(t.cards.continueWatching.get())).toEqual(['1:11@40', '1:13@5']);
  });

  it('L27 there too, a star taken off and Remove reach the ended account’s library', async () => {
    const { t, hd } = await oneLeft();
    await t.cards.opened(cardOf(hd));
    await t.cards.star(cardOf(hd), hd, false);
    const [film] = t.cards.continueWatching.get();
    if (film === undefined) throw new Error('one title');
    await t.cards.remove(film);
    for (const n of [1, 2]) expect([await t.stars(n), await t.minutes(n)]).toEqual([[], {}]);
    await t.cards.opened(cardOf(hd));
    expect([await t.stars(1), await t.minutes(1)]).toEqual([[], {}]);
  });

  it('L27b the one that has ended is the account in use: the rows are the other’s all the same, and the ended one’s come back with it', async () => {
    const t = await setup({ accounts: [1, 2], statuses: { 2: EXPIRED } });
    const hd = t.copy(1, 'Larkhollow (2021)', { id: '11' });
    const uhd = t.copy(1, 'Larkhollow 4K (2021)', { id: '12' });
    const ended = t.copy(2, 'Harrowmere (2019)', { id: '21' });
    for (const one of [hd, uhd, ended]) {
      await t.at(one, 40);
      await t.starred(one);
    }
    t.use(2);
    await t.all.ready();
    const rows = () => [
      t.row(t.cards.continueWatching.get()),
      t.row(t.cards.favourites.movie.get()),
    ];
    // Two posters, as when it is in use (US-71 AC12).
    expect(rows()).toEqual([
      ['1:12@40', '1:11@40'],
      ['1:11', '1:12'],
    ]);
    // Nothing was taken from the ended one's library.
    expect([await t.minutes(2), await t.stars(2)]).toEqual([{ 21: 40 }, ['21']]);
    t.mark(2, t.views.get()[0]?.status ?? EXPIRED);
    await t.all.ready();
    expect(rows()).toEqual([
      ['2:21@40', '1:12@40 1:11@40'],
      ['1:11 1:12', '2:21'],
    ]);
  });

  it('L28 there, a film that is two posters has the ended one’s star on one, not on both', async () => {
    const { t, hd, uhd } = await oneLeft();
    await t.cards.opened(cardOf(uhd));
    await t.cards.opened(cardOf(hd));
    expect([await t.stars(1), await t.minutes(1)]).toEqual([['12'], { 12: 40 }]);
  });
});

it('two accounts of one server have one library: nothing is written twice', async () => {
  const t = await setup({ accounts: [1, 2], sharing: { 2: 1 } });
  const hd = t.copy(1, 'Larkhollow (2021)', { id: '11' });
  const card = cardOf(hd, t.copy(2, 'Larkhollow (2021)', { id: '12' }));
  t.memory.note(card);
  await t.at(hd, 40);
  await t.cards.left(hd.itemKey);
  await t.cards.star(card, hd, true);
  expect([await t.minutes(1), await t.stars(1)]).toEqual([{ 11: 40 }, ['11']]);
});

function playingOf({
  accountId,
  item,
  itemKey,
  seriesId,
}: AccountItem & { readonly seriesId?: string }): Extract<PlaybackState, { s: 'playing' }> {
  const route = { via: 'direct', engine: 'html5', confidence: 'verified' } as const;
  const ctx = { accountId, item, itemKey, ...(seriesId === undefined ? {} : { seriesId }) };
  return { s: 'playing', ctx, route, paused: false, muted: false };
}
