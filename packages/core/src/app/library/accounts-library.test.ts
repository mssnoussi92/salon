// The library across the accounts (CORE-11c; ADR-0020 §10): Home's rows from every taking-part
// library, their limits, each library under its own choices, the account a card plays from, the
// badges, the writes, and one account exactly as before. Over a real salon-library, AccountsView,
// every library's choices and GroupedLive, as the app has them (grouped-live.test-support.ts):
// account 1 is in use. No panel is ever asked here. Placeholders only (AGENTS.md rule 2).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { failureOf, flush, NOW } from '../../data/catalogue.test-support.ts';
import {
  fail,
  itemKeyOf,
  splitItemKey,
  type AccountStatus,
  type Favourite,
  type ItemKey,
  type ItemKind,
  type ItemSnapshot,
  type LastChannel,
  type LibrarySnapshot,
  type Progress,
  type ProgressInput,
} from '../../domain/index.ts';
import { writable, type WritableStore } from '../../ports/index.ts';
import { EXPIRED } from '../sources/finder.test-support.ts';
import {
  channel,
  setupGrouped,
  type GroupedSetup,
  type TestGrouped,
} from '../sources/grouped-live.test-support.ts';
import { deferred } from '../sources/sources.test-support.ts';
import { createAccountsLibrary, type AccountsLibrary, type OnAccount } from './accounts-library.ts';
import { CONTINUE_WATCHING_LIMIT } from './library-service.ts';

/** One record written before the app starts: minutes of 100 watched, or a favourite. */
type Seeded =
  | readonly ['film', string, number, Partial<ItemSnapshot>?]
  /** Series, season 1's episode number, minutes. */
  | readonly ['episode', string, number, number]
  | readonly ['star', ItemKind, string, Partial<ItemSnapshot>?];

interface Test extends TestGrouped {
  readonly all: AccountsLibrary;
  /** The channel watched last on the device. */
  readonly watched: WritableStore<LastChannel | null>;
  /** How often each account's library was read since the start, the app's own reads included. */
  readonly reads: () => Readonly<Record<string, number>>;
  /** Gives account `n` a status. */
  mark(n: number, status: AccountStatus): void;
  keyOf(n: number, kind: ItemKind, id: string): ItemKey;
}

const ACTIVE: AccountStatus = { state: 'active', checkedAt: NOW };
let current: Test | undefined;

afterEach(() => {
  const requests = current?.transport.requests.length ?? 0;
  const holds = current?.holds.length ?? 0;
  current?.all.dispose();
  current?.close();
  current = undefined;
  // US-16 AC4: library reads only, whatever the test did.
  if (requests + holds > 0) throw new Error('a catalogue was asked');
});

const film = (
  libraryKey: ProgressInput['libraryKey'],
  id: string,
  minutes: number,
  snapshot: Partial<ItemSnapshot> = {},
): ProgressInput => ({
  itemKey: itemKeyOf(libraryKey, 'movie', id),
  libraryKey,
  kind: 'movie',
  positionSec: minutes * 60,
  durationSec: 6000,
  snapshot: { title: `Example ${id}`, ...snapshot },
});

const star = (
  libraryKey: LibrarySnapshot['libraryKey'],
  kind: ItemKind,
  id: string,
  snapshot: Partial<ItemSnapshot> = {},
): LibrarySnapshot => ({
  itemKey: itemKeyOf(libraryKey, kind, id),
  libraryKey,
  kind,
  snapshot: { title: `Example ${id}`, ...snapshot },
});

/** `[account, record]` in the order they were made, a second apart. */
const seeded =
  (records: readonly (readonly [number, Seeded])[]): NonNullable<GroupedSetup['seed']> =>
  async ({ library: { repo, clock }, key }) => {
    for (const [n, record] of records) {
      const libraryKey = key(n);
      if (record[0] === 'film') {
        await repo.saveProgress(film(libraryKey, record[1], record[2], record[3]));
      } else if (record[0] === 'episode') {
        const [, seriesId, episode, minutes] = record;
        await repo.saveProgress({
          ...film(libraryKey, `${seriesId}0${String(episode)}`, minutes),
          itemKey: itemKeyOf(libraryKey, 'episode', `${seriesId}0${String(episode)}`),
          kind: 'episode',
          seriesId,
          season: 1,
          episode,
        });
      } else {
        await repo.setFavourite(star(libraryKey, record[1], record[2], record[3]), true);
      }
      clock.advance(1000);
    }
  };

async function setup(o: Partial<GroupedSetup> = {}): Promise<Test> {
  const counts: Record<string, number> = {};
  const { seed, ...more } = o;
  const watched = writable<LastChannel | null>(null);
  const t = await setupGrouped({
    lastChannel: watched,
    // Account 1's session opens before the test starts; after that nobody asks (afterEach).
    answer: () => [],
    ...more,
    seed: async (s) => {
      await seed?.(s);
      const { repo } = s.library;
      const favourites = repo.favourites.bind(repo);
      const progress = repo.progress.bind(repo);
      const count = (key: string): void => {
        counts[key] = (counts[key] ?? 0) + 1;
      };
      // Not spies: a test may spy on them.
      const counted: Pick<typeof repo, 'favourites' | 'progress'> = {
        favourites(key, kind) {
          count(key);
          return favourites(key, kind);
        },
        progress(key, only) {
          count(key);
          return progress(key, only);
        },
      };
      Object.assign(repo, counted);
    },
  });
  const all = createAccountsLibrary({
    library: t.app,
    records: t.library.repo,
    lastChannel: watched,
    languages: t.choices,
    view: t.view,
    accounts: t.views,
    account: (id) => ({ ...t.record(t.number(id)), libraryKey: t.key(t.number(id)) }),
    clock: t.clock,
    log: t.library.log,
  });
  current = {
    ...t,
    all,
    watched,
    reads: () =>
      Object.fromEntries(
        t.views.get().map(({ id }) => {
          const n = t.number(id);
          return [n, counts[t.key(n)] ?? 0];
        }),
      ),
    mark(n, status) {
      t.views.update((views) =>
        views.map((one) => (one.id === t.id(n) ? { ...one, status } : one)),
      );
    },
    keyOf: (n, kind, id) => itemKeyOf(t.key(n), kind, id),
  };
  return current;
}

/** Cards as `<account it plays from>:<item ID>`. */
const cards = (t: Test, list: readonly OnAccount<LibrarySnapshot>[]): string[] =>
  list.map(
    ({ accountId, itemKey }) =>
      `${String(t.number(accountId))}:${splitItemKey(itemKey)?.providerId ?? ''}`,
  );

/** Every row once it is read. */
async function rows(t: Test): Promise<Record<'going' | 'episodes' | 'films' | 'series', string[]>> {
  await t.all.ready();
  return {
    going: cards(t, t.all.continueWatching.get()),
    episodes: cards(t, t.all.lastEpisodes.get()),
    films: cards(t, t.all.favourites.movie.get()),
    series: cards(t, t.all.favourites.series.get()),
  };
}

const NOTHING = { going: [], episodes: [], films: [], series: [] };

/** One film in progress on each of the three servers, then a favourite on each. */
const EACH = seeded([
  [1, ['film', '11', 10]],
  [2, ['film', '21', 10]],
  [3, ['film', '31', 10]],
  [3, ['star', 'movie', '39']],
  [1, ['star', 'movie', '19']],
  [2, ['star', 'movie', '29']],
]);

/** Account 1's part of {@link EACH}, for setups with fewer accounts. */
const EACH_ON_ONE = seeded([
  [1, ['film', '11', 10]],
  [1, ['star', 'movie', '19']],
]);
const EACH_OF_TWO = seeded([
  [1, ['film', '11', 10]],
  [2, ['film', '21', 10]],
  [2, ['star', 'movie', '29']],
]);

describe('together: every taking-part library (ADR-0020 §10.1, §10.2)', () => {
  it('Continue watching: newest first across the libraries, one read of each, no request', async () => {
    const t = await setup({
      seed: seeded([
        [2, ['film', '21', 10]],
        [1, ['film', '11', 20]],
        [3, ['episode', '7', 2, 30]],
        [2, ['film', '22', 40]],
        // Not in progress: a minute at most, and watched to the end.
        [1, ['film', '12', 1]],
        [2, ['film', '23', 98]],
      ]),
    });
    expect((await rows(t)).going).toEqual(['2:22', '3:702', '1:11', '2:21']);
    // Favourites and positions: two stores, once each.
    expect(t.reads()).toEqual({ 1: 2, 2: 2, 3: 2 });
    const [first] = t.all.continueWatching.get();
    expect(first).toMatchObject({
      accountId: t.id(2),
      libraryKey: t.key(2),
      positionSec: 2400,
      snapshot: { title: 'Example 22' },
    });
  });

  it('Continue watching holds 20 in all, the newest of every library', async () => {
    const t = await setup({
      seed: seeded(
        Array.from({ length: 45 }, (_, i) => [(i % 3) + 1, ['film', String(100 + i), 10]]),
      ),
    });
    const { going } = await rows(t);
    expect(going).toHaveLength(CONTINUE_WATCHING_LIMIT);
    expect(going[0]).toBe('3:144');
    expect(going[CONTINUE_WATCHING_LIMIT - 1]).toBe('2:125');
  });

  it('Up next: each library’s series, its last episode watched or not, newest first', async () => {
    const t = await setup({
      seed: seeded([
        [1, ['episode', '7', 1, 99]],
        // The same series ID on another server is another series.
        [2, ['episode', '7', 1, 99]],
        [2, ['episode', '7', 2, 10]],
        [1, ['episode', '8', 3, 99]],
      ]),
    });
    expect((await rows(t)).episodes).toEqual(['1:803', '2:702', '1:701']);
    // What the next episode is worked out from (US-34), each from its own library.
    expect(t.all.progressOf(t.keyOf(2, 'episode', '701'))).toMatchObject({ watched: true });
    expect(t.all.progressOf(t.keyOf(1, 'episode', '702'))).toBeUndefined();
  });

  it('favourite films and series: in the order added, not merged across the libraries', async () => {
    const t = await setup({
      seed: seeded([
        [2, ['star', 'movie', '5']],
        [1, ['star', 'movie', '5']],
        [3, ['star', 'series', '9']],
        [2, ['star', 'movie', '6']],
        [1, ['star', 'series', '8']],
        [1, ['star', 'live', '4']],
      ]),
    });
    expect(await rows(t)).toEqual({
      ...NOTHING,
      films: ['2:5', '1:5', '2:6'],
      series: ['3:9', '1:8'],
    });
  });

  it('nothing is read until a row, the badges, the state or `ready` is asked for', async () => {
    const t = await setup({ seed: EACH });
    await flush();
    expect(t.reads()).toEqual({ 1: 2, 2: 0, 3: 0 });
    const drawn = vi.fn();
    t.all.continueWatching.subscribe(drawn);
    await flush();
    expect(t.reads()).toEqual({ 1: 2, 2: 2, 3: 2 });
    expect(cards(t, t.all.continueWatching.get())).toEqual(['3:31', '2:21', '1:11']);
    expect(drawn).toHaveBeenLastCalledWith(t.all.continueWatching.get());
  });

  it('a library that can’t be read gives nothing; the others show, and its code is logged', async () => {
    const t = await setup({ seed: EACH });
    const read = t.library.repo.progress.bind(t.library.repo);
    vi.spyOn(t.library.repo, 'progress').mockImplementation((key, o) =>
      key === t.key(2) ? Promise.reject(fail('STORAGE_LOST', 'load-library')) : read(key, o),
    );
    expect((await rows(t)).going).toEqual(['3:31', '1:11']);
    expect(t.library.log.lines.map(({ fields }) => fields)).toEqual([{ code: 'STORAGE_LOST' }]);
  });
});

describe('the account a card plays from, and who takes part (ADR-0020 §10.4)', () => {
  it('one library shared by two accounts: read once, one card each, from the one in use on it, else the first', async () => {
    const t = await setup({ sharing: { 3: 2 }, seed: EACH });
    expect(await rows(t)).toEqual({
      ...NOTHING,
      // Account 3's records are account 2's: one server.
      going: ['2:31', '2:21', '1:11'],
      films: ['2:39', '1:19', '2:29'],
    });
    expect(t.reads()).toEqual({ 1: 2, 2: 2, 3: 2 });
    t.use(3);
    expect((await rows(t)).going).toEqual(['3:31', '3:21', '1:11']);
    // Account 2 is out: its server's cards play from the other one.
    t.use(1);
    t.mark(2, EXPIRED);
    expect((await rows(t)).going).toEqual(['3:31', '3:21', '1:11']);
  });

  it('two accounts on one server: the library of the account in use alone, read by the app once', async () => {
    const t = await setup({ accounts: [1, 2], sharing: { 2: 1 }, seed: EACH_ON_ONE });
    expect((await rows(t)).going).toEqual(['1:11']);
    expect(t.reads()).toEqual({ 1: 2, 2: 2 });
  });

  it('an account that goes out takes its cards; back, they return with nothing read again', async () => {
    const t = await setup({ seed: EACH });
    await rows(t);
    const drawn: string[][] = [];
    t.all.favourites.movie.subscribe((list) => drawn.push(cards(t, list)));
    t.mark(2, EXPIRED);
    expect((await rows(t)).going).toEqual(['3:31', '1:11']);
    // Changed while it was out, by the app or the player.
    await t.app.setFavourite(star(t.key(2), 'movie', '28'), true);
    t.mark(2, ACTIVE);
    await flush();
    expect(drawn).toEqual([
      ['3:39', '1:19'],
      ['3:39', '1:19', '2:29', '2:28'],
    ]);
    expect(t.reads()).toEqual({ 1: 2, 2: 2, 3: 2 });
  });

  it('the account in use is out: its library gives no card, unless another account there takes part', async () => {
    const t = await setup({ accounts: [1, 2, 3, 4], sharing: { 4: 1 }, seed: EACH });
    t.mark(1, EXPIRED);
    expect((await rows(t)).going).toEqual(['3:31', '2:21', '4:11']);
    t.mark(4, EXPIRED);
    expect((await rows(t)).going).toEqual(['3:31', '2:21']);
  });

  it('an account that joins, or is replaced onto another server, is read at once and shows', async () => {
    const t = await setup({ accounts: [1, 2, 3], seed: EACH });
    t.mark(3, EXPIRED);
    await rows(t);
    expect(t.reads()).toMatchObject({ 3: 0 });
    const third = t.key(3);
    t.mark(3, ACTIVE);
    expect(t.all.state.get()).toEqual({ loaded: false });
    await flush();
    expect(t.all.state.get()).toEqual({ loaded: true });
    expect(cards(t, t.all.continueWatching.get())).toEqual(['3:31', '2:21', '1:11']);
    // Account 2 moves to account 3's server: its own server's cards go with it.
    t.change(2, { libraryKey: third });
    await flush();
    expect(cards(t, t.all.continueWatching.get())).toEqual(['2:31', '1:11']);
  });

  it('a switch under All accounts: the same cards, the library left is read, once', async () => {
    const t = await setup({ seed: EACH });
    const before = await rows(t);
    t.use(2);
    // By itself: a screen that listens asks for nothing.
    await flush();
    expect(cards(t, t.all.continueWatching.get())).toEqual(before.going);
    expect(await rows(t)).toEqual(before);
    t.use(1);
    expect(await rows(t)).toEqual(before);
    // The app's service reads the library it moves to; the ones kept here are never read again.
    expect(t.reads()).toEqual({ 1: 6, 2: 4, 3: 2 });
  });
});

describe('each library under its own choices (ADR-0020 §10.3)', () => {
  const NIGHT = { adult: true } as const;

  it('its adult switch, a category it hides and its languages; a change shows at once', async () => {
    const t = await setup({
      seed: async (s) => {
        await seeded([
          [1, ['film', '11', 10, NIGHT]],
          [2, ['film', '21', 10, NIGHT]],
          [1, ['star', 'movie', '12', { categoryIds: ['7'] }]],
          [2, ['star', 'movie', '22', { categoryIds: ['7'] }]],
          [2, ['star', 'movie', '23', { categoryIds: ['8'], langTags: ['en'] }]],
          [3, ['star', 'movie', '33', { categoryIds: ['8'], langTags: ['en'] }]],
        ])(s);
        const { repo } = s.library;
        await repo.setSourcePrefs({
          libraryKey: s.key(2),
          contentLanguages: { fr: true, ar: true, en: false, sub: false },
          sort: {},
          showAdult: true,
          updatedAt: NOW,
        });
        await repo.setCategoryPref({
          libraryKey: s.key(2),
          kind: 'movie',
          categoryId: '7',
          visibility: 'hide',
          nameSnapshot: 'example category',
          reason: 'user',
          updatedAt: NOW,
        });
      },
    });
    expect(await rows(t)).toMatchObject({ going: ['2:21'], films: ['1:12', '3:33'] });
    await t.choices.of(t.key(2)).setShowAdult(false);
    await t.languages.setShowAdult(true);
    expect(cards(t, t.all.continueWatching.get())).toEqual(['1:11']);
  });

  it('nothing of a library shows before its choices are read', async () => {
    const t = await setup({ seed: EACH });
    const choices = deferred<void>();
    const read = t.library.repo.sourcePrefs.bind(t.library.repo);
    vi.spyOn(t.library.repo, 'sourcePrefs').mockImplementation(async (key) => {
      if (key === t.key(2)) await choices.promise;
      return read(key);
    });
    const drawn: string[][] = [];
    t.all.continueWatching.subscribe((list) => drawn.push(cards(t, list)));
    await flush();
    expect(t.all.state.get()).toEqual({ loaded: false });
    expect(drawn).toEqual([['3:31', '1:11']]);
    choices.resolve();
    await t.all.ready();
    expect(drawn.slice(1)).toEqual([['3:31', '2:21', '1:11']]);
  });
});

describe('the channel watched last (CORE-11e; 05 §4.5)', () => {
  const watchedOn = (t: Test, n: number, snapshot: Partial<ItemSnapshot> = {}): void => {
    const record = star(t.key(n), 'live', '5', snapshot);
    t.watched.set({ ...record, kind: 'live', watchedAt: NOW });
  };
  /** Its card, as a row's. */
  const last = (t: Test): string[] => {
    const record = t.all.lastChannel.get();
    return record === null ? [] : cards(t, [record]);
  };

  it('has the account it plays from, whichever library it is of', async () => {
    const t = await setup({ sharing: { 3: 2 }, seed: EACH });
    await t.all.ready();
    expect(last(t)).toEqual([]);
    const drawn = vi.fn();
    t.all.lastChannel.subscribe(drawn);
    watchedOn(t, 2);
    expect(last(t)).toEqual(['2:5']);
    expect(t.all.lastChannel.get()).toMatchObject({
      watchedAt: NOW,
      snapshot: { title: 'Example 5' },
    });
    expect(drawn).toHaveBeenCalledTimes(1);
    // Account 3 is on the same server: the one in use there plays it, or the one that still can.
    t.use(3);
    await t.all.ready();
    expect(last(t)).toEqual(['3:5']);
    t.use(1);
    t.mark(2, EXPIRED);
    await t.all.ready();
    expect(last(t)).toEqual(['3:5']);
    t.mark(3, EXPIRED);
    expect(last(t)).toEqual([]);
    // Another one replaces it, and none (Clear watch progress).
    watchedOn(t, 1);
    expect(last(t)).toEqual(['1:5']);
    t.watched.set(null);
    expect(last(t)).toEqual([]);
  });

  it('follows its own server’s choices, not those of the account in use', async () => {
    const t = await setup({ seed: EACH });
    await t.all.ready();
    watchedOn(t, 2, { adult: true });
    expect(last(t)).toEqual([]);
    await t.languages.setShowAdult(true);
    expect(last(t)).toEqual([]);
    await t.choices.of(t.key(2)).setShowAdult(true);
    expect(last(t)).toEqual(['2:5']);
  });

  it('not before its server’s choices are read: one in a category it hides never shows for a moment', async () => {
    const t = await setup({
      seed: async (s) => {
        await EACH(s);
        await s.library.repo.setCategoryPref({
          libraryKey: s.key(2),
          kind: 'live',
          categoryId: '7',
          visibility: 'hide',
          nameSnapshot: 'example category',
          reason: 'user',
          updatedAt: NOW,
        });
      },
    });
    const choices = deferred<void>();
    const read = t.library.repo.sourcePrefs.bind(t.library.repo);
    vi.spyOn(t.library.repo, 'sourcePrefs').mockImplementation(async (key) => {
      if (key === t.key(2)) await choices.promise;
      return read(key);
    });
    watchedOn(t, 2, { categoryIds: ['7'] });
    const drawn = [last(t)];
    t.all.lastChannel.subscribe(() => drawn.push(last(t)));
    await flush();
    // Its records are read, its choices not yet.
    expect(t.all.of(t.key(2)).state.get()).toMatchObject({ loaded: true });
    expect(t.all.state.get()).toEqual({ loaded: false });
    expect(last(t)).toEqual([]);
    choices.resolve();
    await t.all.ready();
    expect(drawn.flat()).toEqual([]);
    // Read, and the category is what hides it.
    watchedOn(t, 2, { categoryIds: ['8'] });
    expect(last(t)).toEqual(['2:5']);
  });

  it('one account alone: a channel of another server isn’t shown, and is back with it', async () => {
    const t = await setup({ seed: EACH });
    await t.view.setView('one');
    await t.all.ready();
    watchedOn(t, 2);
    expect(last(t)).toEqual([]);
    expect(t.reads()).toMatchObject({ 2: 0 });
    await t.view.setView('all');
    await t.all.ready();
    expect(last(t)).toEqual(['2:5']);
  });
});

describe('badges and writes stay per library (ADR-0020 §10.5)', () => {
  it('each item’s badge from its own library; a new index only when a badge changed', async () => {
    const t = await setup({ seed: EACH });
    await t.all.ready();
    const index = t.all.badges.get();
    expect(index.size).toBe(6);
    expect(index.get(t.keyOf(2, 'movie', '21'))).toEqual({
      fav: false,
      progress: 'inProgress',
      pct: 0.1,
    });
    expect(index.get(t.keyOf(3, 'movie', '39'))).toEqual({ fav: true, progress: 'none' });
    // The same film ID on another server has none, nor has a server nobody shows.
    expect(index.get(t.keyOf(1, 'movie', '21'))).toEqual({ fav: false, progress: 'none' });
    expect(index.get('elsewhere' as ItemKey)).toEqual({ fav: false, progress: 'none' });
    const redrawn = vi.fn();
    t.all.badges.subscribe(redrawn);
    // A second further: the row's record changes, the bar doesn't.
    t.app.recordProgress({ ...film(t.key(2), '21', 10), positionSec: 601 });
    await t.app.flush();
    await flush();
    expect(t.all.continueWatching.get()[0]).toMatchObject({ positionSec: 601 });
    expect(redrawn).not.toHaveBeenCalled();
    await t.app.setFavourite(star(t.key(2), 'movie', '21'), true);
    await flush();
    expect(redrawn).toHaveBeenCalledTimes(1);
    expect(t.all.badges.get().get(t.keyOf(2, 'movie', '21')).fav).toBe(true);
  });

  it('one library alone, for a grid or a page of its account: only that one is read', async () => {
    const t = await setup({ seed: EACH });
    await t.view.setView('one');
    const second = t.all.of(t.key(2));
    await second.ready();
    expect(t.reads()).toEqual({ 1: 2, 2: 2, 3: 0 });
    expect(second.badges.get().size).toBe(2);
    expect(second.resumeAt(t.keyOf(2, 'movie', '21'))).toBe(600);
    expect(t.all.of(t.key(2))).toBe(second);
    // The app's own for the account in use's.
    expect(t.all.of(t.key(1))).toBe(t.app);
  });

  it('the position the player saves for another account’s film shows, and moves its card first', async () => {
    const t = await setup({ seed: EACH });
    await rows(t);
    t.library.clock.advance(1000);
    t.app.recordProgress(film(t.key(2), '29', 50));
    await t.app.flush();
    expect((await rows(t)).going).toEqual(['2:29', '3:31', '2:21', '1:11']);
    expect(t.all.of(t.key(2)).resumeAt(t.keyOf(2, 'movie', '29'))).toBe(3000);
  });

  it('a removal and a star are written in the record’s own library, and show at once', async () => {
    const t = await setup({ seed: EACH });
    await rows(t);
    const stored = deferred<void>();
    const remove = t.library.repo.removeProgress.bind(t.library.repo);
    vi.spyOn(t.library.repo, 'removeProgress').mockImplementation(async (key) => {
      await stored.promise;
      return remove(key);
    });
    const second = t.all.of(t.key(2));
    const removing = second.removeProgress(t.keyOf(2, 'movie', '21'));
    await flush();
    expect(cards(t, t.all.continueWatching.get())).toEqual(['3:31', '1:11']);
    stored.resolve();
    await removing;
    expect(await second.toggleFavourite(star(t.key(2), 'movie', '29'))).toBe(false);
    expect(await second.toggleFavourite(star(t.key(2), 'series', '9'))).toBe(true);
    const { repo } = t.library;
    expect(await repo.progress(t.key(2))).toEqual([]);
    expect((await repo.favourites(t.key(2))).map(({ itemKey }) => itemKey)).toEqual([
      t.keyOf(2, 'series', '9'),
    ]);
    expect(await repo.progress(t.key(1))).toHaveLength(1);
    expect(await rows(t)).toMatchObject({ films: ['3:39', '1:19'], series: ['2:9'] });
  });

  it('a star pressed twice stays as pressed last while the first is stored', async () => {
    const t = await setup({ seed: EACH });
    await rows(t);
    const second = t.all.of(t.key(2));
    const seen: boolean[] = [];
    second.badges.subscribe((index) => seen.push(index.get(t.keyOf(2, 'movie', '21')).fav));
    const item = star(t.key(2), 'movie', '21');
    await Promise.all([second.setFavourite(item, true), second.setFavourite(item, false)]);
    await flush();
    expect(seen).toEqual([true, false]);
    expect(second.isFavourite(item.itemKey)).toBe(false);
  });

  it('a position stored while a star of the same film is being written shows', async () => {
    const t = await setup({ seed: EACH });
    await rows(t);
    const second = t.all.of(t.key(2));
    const itemKey = t.keyOf(2, 'movie', '21');
    // Back from the player, then the star on the film's page: both wait in the app's queue.
    t.app.recordProgress(film(t.key(2), '21', 50));
    const flushed = t.app.flush();
    const starred = second.toggleFavourite(star(t.key(2), 'movie', '21'));
    await Promise.all([flushed, starred]);
    await flush();
    expect(await t.library.repo.progress(t.key(2))).toMatchObject([{ itemKey, positionSec: 3000 }]);
    expect(second.resumeAt(itemKey)).toBe(3000);
    expect(second.isFavourite(itemKey)).toBe(true);
  });

  it('a star stored while a removal of the same film is being written shows', async () => {
    const t = await setup({ seed: EACH });
    await rows(t);
    const second = t.all.of(t.key(2));
    const itemKey = t.keyOf(2, 'movie', '21');
    const starred = t.app.setFavourite(star(t.key(2), 'movie', '21'), true);
    const removed = second.removeProgress(itemKey);
    await Promise.all([starred, removed]);
    await flush();
    expect((await t.library.repo.favourites(t.key(2))).map((one) => one.itemKey)).toContain(
      itemKey,
    );
    expect(second.isFavourite(itemKey)).toBe(true);
    expect(second.progressOf(itemKey)).toBeUndefined();
  });

  /** Holds the repository's `saveProgress` back, as a slow device would, until `stored()`. */
  function slowSave(t: Test): { readonly stored: () => void } {
    const answered = deferred<void>();
    const save = t.library.repo.saveProgress.bind(t.library.repo);
    vi.spyOn(t.library.repo, 'saveProgress').mockImplementation(async (input) => {
      await answered.promise;
      return save(input);
    });
    return { stored: () => answered.resolve() };
  }

  it.each([
    { of: 'a star of another film', ids: ['50'] },
    { of: 'a star of the same film', ids: ['21'] },
    { of: 'two stars', ids: ['50', '51'] },
  ])(
    'a film removed while its last position waits to be stored, $of between them: it never comes back',
    async ({ ids }) => {
      const t = await setup({ seed: EACH });
      await rows(t);
      const second = t.all.of(t.key(2));
      const itemKey = t.keyOf(2, 'movie', '21');
      const { stored } = slowSave(t);
      // Back from the player, a star or two, then "Remove from Continue watching".
      t.app.recordProgress(film(t.key(2), '21', 50));
      const flushed = t.app.flush();
      const stars = ids.map((id) => second.setFavourite(star(t.key(2), 'movie', id), true));
      const removed = second.removeProgress(itemKey);
      await flush();
      const drawn: string[][] = [];
      t.all.continueWatching.subscribe((list) => drawn.push(cards(t, list)));
      expect(cards(t, t.all.continueWatching.get())).toEqual(['3:31', '1:11']);
      stored();
      await Promise.all([flushed, ...stars, removed]);
      await flush();
      expect(await t.library.repo.progress(t.key(2))).toEqual([]);
      expect(second.progressOf(itemKey)).toBeUndefined();
      // Not even between the position's write and the removal's.
      expect(drawn).toEqual([]);
      for (const id of ids) expect(second.isFavourite(t.keyOf(2, 'movie', id))).toBe(true);
    },
  );

  it('a removal that fails puts back the position stored meanwhile, not the one it removed', async () => {
    const t = await setup({ seed: EACH });
    await rows(t);
    const second = t.all.of(t.key(2));
    const itemKey = t.keyOf(2, 'movie', '21');
    vi.spyOn(t.library.repo, 'removeProgress').mockRejectedValue(
      fail('STORAGE_FULL', 'clear-progress'),
    );
    const { stored } = slowSave(t);
    t.app.recordProgress(film(t.key(2), '21', 50));
    const flushed = t.app.flush();
    const removed = failureOf(second.removeProgress(itemKey));
    await flush();
    const drawn: (number | undefined)[] = [];
    second.continueWatching.subscribe(([first]) => drawn.push(first?.positionSec));
    stored();
    await flushed;
    expect(await removed).toMatchObject({ code: 'STORAGE_FULL', op: 'clear-progress' });
    await flush();
    expect(await t.library.repo.progress(t.key(2))).toMatchObject([{ positionSec: 3000 }]);
    expect(second.resumeAt(itemKey)).toBe(3000);
    expect(drawn).toEqual([3000]);
  });

  it('a position stored after a removal shows: the film is being watched again', async () => {
    const t = await setup({ seed: EACH });
    await rows(t);
    const second = t.all.of(t.key(2));
    const removed = second.removeProgress(t.keyOf(2, 'movie', '21'));
    await flush();
    t.app.recordProgress(film(t.key(2), '21', 50));
    await Promise.all([removed, t.app.flush()]);
    await flush();
    expect(second.resumeAt(t.keyOf(2, 'movie', '21'))).toBe(3000);
  });

  it('a star taken off here and put on elsewhere at once: what is stored last shows', async () => {
    const t = await setup({ seed: EACH });
    await rows(t);
    const second = t.all.of(t.key(2));
    const item = star(t.key(2), 'movie', '29');
    // Its write waits here behind another star's, so the app's is stored first.
    await Promise.all([
      second.setFavourite(star(t.key(2), 'movie', '50'), true),
      second.setFavourite(item, false),
      t.app.setFavourite(item, true),
    ]);
    await flush();
    expect((await t.library.repo.favourites(t.key(2))).map(({ itemKey }) => itemKey)).toEqual([
      t.keyOf(2, 'movie', '50'),
    ]);
    expect(second.isFavourite(item.itemKey)).toBe(false);
    expect((await rows(t)).films).toEqual(['3:39', '1:19', '2:50']);
  });

  it('a write that fails puts the card back and rejects with the app’s failure', async () => {
    const t = await setup({ seed: EACH });
    await rows(t);
    vi.spyOn(t.library.repo, 'setFavourite').mockRejectedValue(
      fail('STORAGE_FULL', 'save-library'),
    );
    const second = t.all.of(t.key(2));
    expect(
      await failureOf(second.setFavourite(star(t.key(2), 'movie', '29'), false)),
    ).toMatchObject({ code: 'STORAGE_FULL', op: 'save-library' });
    expect((await rows(t)).films).toEqual(['3:39', '1:19', '2:29']);
  });

  it('“Clear watch progress” of another account’s library: that one’s records, and no star', async () => {
    const t = await setup({
      seed: seeded([
        [1, ['film', '11', 10]],
        [2, ['film', '21', 20]],
        [2, ['film', '22', 30]],
        [2, ['star', 'movie', '21']],
      ]),
    });
    await t.all.ready();
    await t.all.of(t.key(2)).clearProgress();
    await flush();
    expect(t.all.continueWatching.get().map(({ itemKey }) => itemKey)).toEqual([
      t.keyOf(1, 'movie', '11'),
    ]);
    expect(await t.library.repo.progress(t.key(2))).toEqual([]);
    expect(t.all.favourites.movie.get()).toHaveLength(1);
    // Refused by the storage: they are still there, and the caller is told.
    t.app.recordProgress(film(t.key(2), '23', 40));
    await t.app.flush();
    await flush();
    vi.spyOn(t.library.repo, 'clearProgress').mockRejectedValue(
      fail('STORAGE_FULL', 'clear-progress'),
    );
    expect((await failureOf(t.all.of(t.key(2)).clearProgress())).code).toBe('STORAGE_FULL');
    expect(t.all.continueWatching.get()).toHaveLength(2);
  });

  it('a channel starred in grouped Live TV has its star here', async () => {
    const t = await setup({ seed: EACH });
    const second = t.all.of(t.key(2));
    await second.ready();
    const item = channel('4', 'Example 4');
    const itemKey = t.keyOf(2, 'live', '4');
    await t.grouped.setFavourite(
      {
        key: '4',
        sources: [{ accountId: t.id(2), libraryKey: t.key(2), item, itemKey, langHint: [] }],
      },
      true,
    );
    expect(second.isFavourite(itemKey)).toBe(true);
  });

  it('what is stored while a library is being read is not lost', async () => {
    const t = await setup({ seed: EACH });
    const answered = deferred<void>();
    const read = t.library.repo.progress.bind(t.library.repo);
    vi.spyOn(t.library.repo, 'progress').mockImplementation(async (key, o) => {
      const found = await read(key, o);
      if (key === t.key(2)) await answered.promise;
      return found;
    });
    t.all.continueWatching.subscribe(() => undefined);
    await flush();
    t.library.clock.advance(1000);
    await t.app.removeProgress(t.keyOf(2, 'movie', '21'));
    t.app.recordProgress(film(t.key(2), '22', 30));
    await t.app.flush();
    answered.resolve();
    expect((await rows(t)).going).toEqual(['2:22', '3:31', '1:11']);
  });
});

it('`ready` ends whatever a library’s read does', async () => {
  const t = await setup({ seed: EACH });
  vi.spyOn(t.library.repo, 'progress').mockImplementation(() => {
    throw new Error('at once');
  });
  await t.all.ready();
  expect(cards(t, t.all.continueWatching.get())).toEqual(['1:11']);
});

describe('every record, and every saved account (CORE-20; sources/cards/DESIGN.md §8)', () => {
  const RECORDS = seeded([
    [2, ['film', '21', 98]],
    [1, ['film', '11', 10]],
    [3, ['film', '31', 40]],
    [3, ['star', 'movie', '39']],
    [1, ['star', 'movie', '19']],
  ]);

  it('`progress` has the watched ones too, of the libraries shown, newest first', async () => {
    const t = await setup({ statuses: { 3: EXPIRED }, seed: RECORDS });
    await rows(t);
    expect(cards(t, t.all.progress.get())).toEqual(['1:11', '2:21']);
    expect(t.reads()).toMatchObject({ 3: 0 });
  });

  it('`saved` has an ended account’s too, read when it is asked for; no row shows them', async () => {
    const t = await setup({ statuses: { 3: EXPIRED }, seed: RECORDS });
    const before = await rows(t);
    await t.all.saved.ready();
    expect(cards(t, t.all.saved.progress.get())).toEqual(['3:31', '1:11', '2:21']);
    expect(cards(t, t.all.saved.favourites.movie.get())).toEqual(['3:39', '1:19']);
    expect(t.all.saved.favourites.series.get()).toEqual([]);
    expect(await rows(t)).toEqual(before);
    expect(t.reads()).toEqual({ 1: 2, 2: 2, 3: 2 });
    // Changed there, by the app's own service.
    await t.app.setFavourite(star(t.key(3), 'movie', '39'), false);
    await flush();
    expect(cards(t, t.all.saved.favourites.movie.get())).toEqual(['1:19']);
  });

  it('with one left, or one chosen, `saved` still has the others’; a removed account’s is gone', async () => {
    const t = await setup({ statuses: { 2: EXPIRED, 3: EXPIRED }, seed: RECORDS });
    await t.all.saved.ready();
    expect(t.view.together.get()).toBe(false);
    expect(cards(t, t.all.saved.progress.get())).toEqual(['3:31', '1:11', '2:21']);
    expect(cards(t, t.all.progress.get())).toEqual(['1:11']);
    t.views.update((views) => views.filter(({ id }) => id !== t.id(3)));
    expect(cards(t, t.all.saved.progress.get())).toEqual(['1:11', '2:21']);
  });

  /** Each library as `<n>:`, with an `a` where adult ones show, and its records; `…` until it is read. */
  const wholes = (t: Test): string[] =>
    t.all.whole
      .get()
      .map(({ accountId, loaded, showAdult, records }) =>
        [
          `${String(t.number(accountId))}${showAdult ? 'a' : ''}:`,
          ...(loaded ? records.map(({ itemKey }) => splitItemKey(itemKey)?.providerId) : ['…']),
        ].join(' '),
      );
  const HIDDEN = seeded([
    [1, ['film', '11', 10]],
    [3, ['film', '31', 40, { adult: true }]],
    [3, ['star', 'movie', '39', { categoryIds: ['7'], langTags: ['other'] }]],
    [2, ['star', 'series', '29', { adult: true }]],
  ]);

  it('`whole` has every saved account’s library, with what its choices hide', async () => {
    const t = await setup({ statuses: { 3: EXPIRED }, seed: HIDDEN });
    expect(wholes(t)).toEqual(['1: 11', '2: …', '3: …']);
    await t.all.saved.ready();
    expect(wholes(t)).toEqual(['1: 11', '2: 29', '3: 31 39']);
    expect(cards(t, t.all.saved.favourites.movie.get())).toEqual([]);
    // What changes there without a row changing is told too.
    const seen = vi.fn();
    const stop = t.all.whole.subscribe(seen);
    await t.app.setFavourite(star(t.key(3), 'movie', '39'), false);
    await flush();
    expect(wholes(t)[2]).toBe('3: 31');
    expect(seen).toHaveBeenCalled();
    seen.mockClear();
    await t.choices.of(t.key(2)).setShowAdult(true);
    expect(wholes(t)).toEqual(['1: 11', '2a: 29', '3: 31']);
    expect(seen).toHaveBeenCalled();
    stop();
  });

  it('with one account chosen `whole` is its library, and nothing more is read', async () => {
    const t = await setup({ seed: HIDDEN });
    await t.view.setView('one');
    expect(wholes(t)).toEqual(['1: 11']);
    await flush();
    expect(t.reads()).toEqual({ 1: 2, 2: 0, 3: 0 });
    // All accounts again: the others are read by themselves.
    await t.view.setView('all');
    await vi.waitFor(() => expect(wholes(t)).toEqual(['1: 11', '2: 29', '3: 31 39']));
  });
});

describe('one account: exactly as before (ADR-0020 §9.7, §10.7; US-69 AC8)', () => {
  it.each<{
    readonly of: string;
    readonly saved: Partial<GroupedSetup>;
    readonly view: 'all' | 'one';
    readonly reads: Readonly<Record<string, number>>;
  }>([
    {
      of: 'one chosen account, with others saved',
      saved: { seed: EACH },
      view: 'one',
      reads: { 1: 2, 2: 0, 3: 0 },
    },
    {
      of: 'one saved account',
      saved: { accounts: [1], seed: EACH_ON_ONE },
      view: 'all',
      reads: { 1: 2 },
    },
    {
      of: 'two saved accounts of which one takes part',
      saved: { accounts: [1, 2], statuses: { 2: EXPIRED }, seed: EACH_OF_TWO },
      view: 'all',
      reads: { 1: 2, 2: 0 },
    },
  ])('$of: the app’s own rows and badges, nothing else read', async ({ saved, view, reads }) => {
    const t = await setup(saved);
    await t.view.setView(view);
    await t.all.ready();
    const own = (list: readonly (Favourite | Progress)[]) =>
      list.map((record) => ({ ...record, accountId: t.id(1) }));
    expect(t.all.continueWatching.get()).toEqual(own(t.app.continueWatching.get()));
    expect(t.all.lastEpisodes.get()).toEqual(own(t.app.lastEpisodes.get()));
    expect(t.all.favourites.movie.get()).toEqual(own(t.app.favourites.movie.get()));
    expect(t.all.favourites.series.get()).toEqual(own(t.app.favourites.series.get()));
    expect(t.all.badges.get()).toBe(t.app.badges.get());
    expect(t.all.continueWatching.get()).toHaveLength(1);
    expect(t.reads()).toEqual(reads);
  });

  it('loaded when the app’s library is, and it follows a switch', async () => {
    const t = await setup({ seed: EACH });
    await t.view.setView('one');
    await t.all.ready();
    const loaded: boolean[] = [];
    t.all.state.subscribe((state) => loaded.push(state.loaded));
    t.use(2);
    expect(t.all.continueWatching.get()).toEqual([]);
    await flush();
    expect(loaded).toEqual([false, true]);
    expect(await rows(t)).toMatchObject({ going: ['2:21'], films: ['2:29'] });
    expect(t.reads()).toEqual({ 1: 2, 2: 2, 3: 0 });
  });

  it('choosing one account, then All accounts again, reads nothing twice', async () => {
    const t = await setup({ seed: EACH });
    const together = await rows(t);
    await t.view.setView('one');
    expect((await rows(t)).going).toEqual(['1:11']);
    await t.view.setView('all');
    expect(await rows(t)).toEqual(together);
    expect(t.reads()).toEqual({ 1: 2, 2: 2, 3: 2 });
  });
});

it('a row keeps its array while nothing of it changes, whatever changes elsewhere', async () => {
  const t = await setup({ seed: EACH });
  await rows(t);
  const films = t.all.favourites.movie.get();
  const drawn = vi.fn();
  t.all.favourites.movie.subscribe(drawn);
  t.library.clock.advance(1000);
  t.app.recordProgress(film(t.key(2), '21', 60));
  await t.app.flush();
  await t.app.removeProgress(t.keyOf(1, 'movie', '11'));
  await flush();
  expect(cards(t, t.all.continueWatching.get())).toEqual(['2:21', '3:31']);
  expect(drawn).not.toHaveBeenCalled();
  expect(t.all.favourites.movie.get()).toBe(films);
});

it('dispose: it follows nothing any more, and the app’s own service goes on', async () => {
  const t = await setup({ seed: EACH });
  await rows(t);
  const drawn = vi.fn();
  t.all.of(t.key(2)).badges.subscribe(drawn);
  t.all.dispose();
  await t.app.setFavourite(star(t.key(2), 'movie', '21'), true);
  await t.app.setFavourite(star(t.key(1), 'movie', '11'), true);
  await flush();
  expect(drawn).not.toHaveBeenCalled();
  expect(t.app.isFavourite(t.keyOf(1, 'movie', '11'))).toBe(true);
});

it('no log line holds an account, a host or a title', async () => {
  const t = await setup({ seed: EACH });
  vi.spyOn(t.library.repo, 'favourites').mockRejectedValue(fail('STORAGE_LOST', 'load-library'));
  vi.spyOn(t.library.repo, 'removeProgress').mockRejectedValue(
    fail('STORAGE_FULL', 'save-library'),
  );
  await rows(t);
  await failureOf(t.all.of(t.key(3)).removeProgress(t.keyOf(3, 'movie', '31')));
  expect(t.library.log.lines.length).toBeGreaterThan(0);
  const lines = JSON.stringify(t.library.log.lines);
  for (const secret of [t.id(1), t.id(2), t.id(3), 'provider.example', 'USER', 'PASS', 'Example']) {
    expect(lines).not.toContain(secret);
  }
});
