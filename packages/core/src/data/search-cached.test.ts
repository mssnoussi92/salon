// The search among the categories cached on the device (CORE-16, core/app/search/DESIGN.md §9), over
// the real repository and matcher, a source the test drives and the in-memory storage. F12, through
// the RPC, is in worker/worker.test.ts. Each turn of the search waits for a timer of 0 ms, so here
// it takes one when the test moves the clock. Every title is invented.
import * as v from 'valibot';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createCategoryTagger,
  fail,
  itemTitleOf,
  type AccountId,
  type CatalogueKind,
  type ItemSummary,
} from '../domain/index.ts';
import { MB, type Clock, type SearchRequest, type SearchResults } from '../ports/index.ts';
import { SEARCH_LIMITS, SearchRequestSchema } from '../schemas/index.ts';
import * as matcher from '../search/index.ts';
import { SEARCH_CASES } from '../search/search.names.ts';
import { CACHE_STORES, openCatalogueCache, type PayloadRecord } from './catalogue-cache.ts';
import { createCatalogueRepository } from './catalogue-repository.ts';
import {
  ACCOUNT,
  category,
  failureOf,
  FakeSource,
  flush,
  item,
  OTHER_ACCOUNT,
  OTHER_SOURCE_KEY,
  RecordingLogger,
  testClock,
} from './catalogue.test-support.ts';
import { createMemoryStorage } from './memory-storage.test-support.ts';
import { CACHED_SEARCH, createCachedSearch } from './search-cached.ts';
import { createTagRules } from './tag-rules.ts';

vi.mock('../search/index.ts', { spy: true });
const { createSearchEngine, searchRowOf } = matcher;
beforeEach(() => void vi.mocked(createSearchEngine).mockClear());

const FILMS: SearchRequest = {
  q: '',
  kinds: ['movie'],
  excludeCategoryIds: {},
  includeAdultItems: true,
  limitPerKind: 50,
};

/** A film as the provider gives it: its raw name and its clean title. */
function film(id: string, name: string, more: Partial<ItemSummary> = {}): ItemSummary {
  return { kind: 'movie', id, name, ...itemTitleOf(name), categoryIds: ['1'], ...more };
}

/** `count` films without a word in common with the others of a test. */
const many = (count: number, prefix = 'f'): ItemSummary[] =>
  Array.from({ length: count }, (_, i) => film(`${prefix}${String(i)}`, 'Filler'));

const moviesOf = ({ groups }: SearchResults) => groups.movie ?? [];
const idsOf = (results: SearchResults): string[] => moviesOf(results).map(({ id }) => id);

/** How many items each part made since the test began has, in order. */
const parts = (): number[] => vi.mocked(createSearchEngine).mock.calls.map(([rows]) => rows.length);
const made = (): number => parts().reduce((sum, count) => sum + count, 0);

/** `searchClock`: what the search is given in place of the test's clock. */
async function setup(searchClock: (clock: Clock) => Clock = (clock) => clock) {
  const storage = createMemoryStorage();
  const clock = testClock();
  const log = new RecordingLogger();
  const db = await openCatalogueCache({ storage, log });
  const search = createCachedSearch({ clock: searchClock(clock), log });

  /** One turn of the search, at most. */
  async function step(): Promise<void> {
    await flush();
    clock.advance(0);
    await flush();
  }

  /** Takes the search's turns until `promise` settles. */
  async function settled<T>(promise: Promise<T>): Promise<T> {
    let over = false;
    const settle = (): void => {
      over = true;
    };
    promise.then(settle, settle);
    for (let turns = 0; turns < 1_000 && !over; turns += 1) await step();
    if (!over) throw new Error('the search never ended');
    return promise;
  }

  function open(accountId: AccountId, source = new FakeSource()) {
    const repo = createCatalogueRepository({
      tagRules: createTagRules({ tagger: createCategoryTagger(), clock, log }),
      accountId,
      source,
      db,
      clock,
      log,
      search,
      maxCategoryBytes: 4 * MB,
    });
    const ask = (request: Partial<SearchRequest>, signal?: AbortSignal) =>
      search.search({ accountId, cache: repo.cached }, { ...FILMS, ...request }, signal);
    return {
      source,
      repo,
      ask,
      find: (q: string, request: Partial<SearchRequest> = {}) => settled(ask({ ...request, q })),
      /** Someone opens a category, a second after the one before. */
      load: async (
        id: string,
        items: readonly ItemSummary[],
        kind: CatalogueKind = 'movie',
      ): Promise<void> => {
        clock.advance(1_000);
        source.items.set(id, [...items]);
        await repo.items(kind, id, { forceRefresh: true });
        await flush();
      },
    };
  }

  const device = open(ACCOUNT);
  const other = open(OTHER_ACCOUNT, new FakeSource(OTHER_SOURCE_KEY));
  return { storage, clock, log, db, search, step, settled, ...device, other };
}

describe('what it finds', () => {
  it('F1 finds what the companion finds, for the categories that are cached (US-38 AC9)', async () => {
    const { load, find } = await setup();
    const items = SEARCH_CASES.map(({ raw }, at) =>
      film(`n${String(at)}`, raw, { categoryIds: [String(at % 3)], addedAt: (at * 7) % 101 }),
    );
    for (const id of ['0', '1', '2']) {
      await load(
        id,
        items.filter(({ categoryIds }) => categoryIds.includes(id)),
      );
    }
    // The companion's: one index of all of them.
    const index = createSearchEngine(items.map((one) => searchRowOf('movie', one)));
    for (const q of SEARCH_CASES.flatMap(({ found }) => found)) {
      for (const limitPerKind of [50, 2]) {
        const expected = index({ ...FILMS, q, limitPerKind }).movie ?? [];
        expect(expected.length, q).toBeGreaterThan(0);
        const hits = moviesOf(await find(q, { limitPerKind }));
        expect(
          hits.map(({ id, rank }) => [id, rank]),
          q,
        ).toEqual(expected.map(({ at, rank }) => [items[at]?.id, rank]));
      }
    }
  });

  it('F2 says `cached-only`, the tags of the categories, and each hit’s rank', async () => {
    const { source, repo, load, find } = await setup();
    source.categories.set('movie', [category('movie', '1', 'FR | Films')]);
    await repo.categories('movie');
    const films = [
      film('10', 'AR - Paper Bridge', { image: 'http://provider.example/1.jpg' }),
      film('11', 'Bridge', { categoryIds: ['1', '9'] }),
    ];
    await load('1', films);
    await load('9', [item('live', '10', 'Bridge TV')], 'live');
    expect(await find('bridge', { kinds: ['movie', 'series', 'live'] })).toEqual({
      scope: 'cached-only',
      groups: {
        movie: [
          { ...films[1], langTags: ['fr'], rank: 0 },
          { ...films[0], langTags: ['fr', 'ar'], rank: 2 },
        ],
        series: [],
        live: [{ ...item('live', '10', 'Bridge TV'), langTags: [], rank: 1 }],
      },
    });
  });

  it('a channel whose title lost its marks says no language of its own (CHORE-NAMES-20)', async () => {
    const { load, find } = await setup();
    const channel = { ...item('live', '10', '🔴 FR - Bridge TV'), title: 'FR - Bridge TV' };
    await load('9', [channel], 'live');
    expect((await find('bridge', { kinds: ['live'] })).groups.live).toMatchObject([
      { name: '🔴 FR - Bridge TV', title: 'FR - Bridge TV', langTags: [] },
    ]);
  });

  it('F3 downloads nothing, whatever is cached or not (US-37 AC8)', async () => {
    const { storage, clock, source, load, repo, find, other } = await setup();
    source.categories.set('movie', [category('movie', '1', 'Films')]);
    await repo.categories('movie');
    await load('1', [film('10', 'Bridge')]);
    source.failures.set('listItems:2', fail('CATEGORY_TOO_LARGE', 'load-category'));
    source.items.set('2', [film('20', 'Bridge of Paper')]);
    expect(await failureOf(repo.items('movie', '2'))).toMatchObject({ code: 'CATEGORY_TOO_LARGE' });
    await flush();
    const asked = source.calls.length;
    const usage = storage.rows('salon-cache', CACHE_STORES.usage);

    // Months later: out of date, and searched as it is. The one too big for the device is not.
    clock.advance(90 * 24 * 3_600_000);
    expect(idsOf(await find('bridge'))).toEqual(['10']);
    // An account that has opened nothing.
    expect(await other.find('bridge')).toEqual({ scope: 'cached-only', groups: { movie: [] } });
    expect(source.calls).toHaveLength(asked);
    expect(other.source.calls).toEqual([]);
    // To search a category isn't to open it: what the budget drops first stays the same.
    expect(storage.rows('salon-cache', CACHE_STORES.usage)).toEqual(usage);
  });

  it('F4 leaves out the categories and the adult items the request says', async () => {
    const { load, find } = await setup();
    await load('1', [film('10', 'Bridge'), film('11', 'Bridge', { adult: true })]);
    await load('2', [film('20', 'Bridge', { categoryIds: ['2'] })]);
    expect(idsOf(await find('bridge')).sort()).toEqual(['10', '11', '20']);
    expect(idsOf(await find('bridge', { includeAdultItems: false })).sort()).toEqual(['10', '20']);
    expect(idsOf(await find('bridge', { excludeCategoryIds: { movie: ['1'] } }))).toEqual(['20']);
    // The IDs of another kind's categories are other categories.
    const excludeCategoryIds = { live: ['1'], series: ['2'] };
    expect(idsOf(await find('bridge', { excludeCategoryIds }))).toHaveLength(3);
  });

  it('F5 gives an item of two cached categories once, with its best rank', async () => {
    const { load, find } = await setup();
    const both = { categoryIds: ['1', '2'], addedAt: 5 };
    await load('1', [film('10', 'Bridge', both), film('11', 'The Bridge')]);
    await load('2', [film('10', 'The Paper Bridge', both), film('21', 'Bridge End')]);
    const hits = moviesOf(await find('bridge'));
    expect(hits.map(({ id, name, rank }) => [id, name, rank])).toEqual([
      ['10', 'Bridge', 0],
      ['21', 'Bridge End', 1],
      ['11', 'The Bridge', 2],
    ]);
    // It counts once too.
    expect(idsOf(await find('bridge', { limitPerKind: 2 }))).toEqual(['10', '21']);
  });

  it('puts the category opened last first, between hits of one rank and one date', async () => {
    const { load, find } = await setup();
    await load('1', [film('10', 'Bridge')]);
    expect(idsOf(await find('bridge'))).toEqual(['10']);
    // Prepared after the other one, and opened after it.
    await load('2', [film('20', 'Bridge', { categoryIds: ['2'] })]);
    expect(idsOf(await find('bridge'))).toEqual(['20', '10']);
  });

  it('F13 leaves out the words after the 16th, as the companion does: the ranks compare', async () => {
    const { load, find } = await setup();
    expect(CACHED_SEARCH.maxWords).toBe(SEARCH_LIMITS.words);
    const words = Array.from({ length: SEARCH_LIMITS.words }, (_, i) => `w${String(i)}`);
    const title = words.join(' ');
    await load('1', [film('10', title), film('11', `${title} more`), film('12', `De ${title}`)]);
    const sixteen = moviesOf(await find(title));
    expect(sixteen.map(({ id }) => id)).toEqual(['10', '11', '12']);
    expect(sixteen[0]?.rank).toBe(0);
    for (const rest of ['more', 'nothing like it', '4K FR']) {
      const q = `${title} ${rest}`;
      expect(moviesOf(await find(q)), rest).toEqual(sixteen);
      // The words the companion's route searches.
      const { q: searched } = v.parse(SearchRequestSchema, { ...FILMS, q });
      expect(moviesOf(await find(searched)), rest).toEqual(sixteen);
    }
  });

  it('gives items stored by older title rules the titles of today', async () => {
    const { db, load, find } = await setup();
    await load('1', [film('10', 'FR - Le Pont (2019)')]);
    const key = [ACCOUNT, 'movie', '1'];
    const stored = await db.get<PayloadRecord<ItemSummary[]>>(CACHE_STORES.items, key);
    await db.put(CACHE_STORES.items, {
      ...stored,
      rulesVersion: 0,
      data: [
        { kind: 'movie', id: '10', name: 'FR - Le Pont (2019)', title: 'FR - Le Pont (2019)' },
      ].map((one) => ({ ...one, categoryIds: ['1'] })),
    });
    expect(moviesOf(await find('le pont'))).toEqual([
      expect.objectContaining({ title: 'Le Pont', year: 2019, langTags: ['fr'], rank: 0 }),
    ]);
  });

  it('searches also what the storage refused and the session keeps in memory', async () => {
    const { storage, load, find } = await setup();
    await load('0', [film('1', 'Moth')]);
    await load('1', [film('10', 'Bridge')]);
    storage.quotaBytes = 1;
    // Loaded again, and refused: the newer list is the one in memory. To make room the storage let
    // go of the category opened longest ago, so the older list is still there.
    await load('1', [film('11', 'Bridge')]);
    expect(storage.rows('salon-cache', CACHE_STORES.items)).toMatchObject([
      { id: '1', data: [{ id: '10' }] },
    ]);
    // It isn't searched, nor are the newer one's rows made again because of it.
    for (let i = 0; i < 2; i += 1) expect(idsOf(await find('bridge'))).toEqual(['11']);
    expect(parts()).toEqual([1]);
    await load('2', [film('20', 'Bridge End', { categoryIds: ['2'] })]);
    expect(idsOf(await find('bridge'))).toEqual(['11', '20']);
    expect(parts()).toEqual([1, 1]);
  });
});

describe('how it prepares them', () => {
  it('F6 prepares 500 items at a time, and answers other calls between two parts', async () => {
    const { repo, search, load, ask, step, settled } = await setup();
    await load('1', many(100, 'a'));
    await load('2', many(150, 'b'));
    await load('3', many(300, 'c'));
    await load('4', many(1_200, 'd'));
    const results = ask({ q: 'filler' });
    const turns: number[] = [];
    let before = 0;
    while (before < 1_750) {
      await step();
      turns.push(made() - before);
      before = made();
      // Between two turns: a list from the cache is there at once, and nothing is made for it.
      let isListed = false;
      void repo.items('movie', '1').then(() => (isListed = true));
      await flush();
      expect(isListed).toBe(true);
      expect(made()).toBe(before);
    }
    // To read the large one takes a turn; small ones share theirs.
    expect(turns).toEqual([0, 500, 500, 500, 250]);
    expect(idsOf(await settled(results))).toHaveLength(50);

    // A read that began before a turn is over before it.
    let answer = (): void => undefined;
    search.after(new Promise<void>((resolve) => (answer = resolve)));
    const next = ask({ q: 'filler' });
    let isOver = false;
    void next.then(() => (isOver = true));
    for (let i = 0; i < 5; i += 1) await step();
    expect(isOver).toBe(false);
    answer();
    await settled(next);
  });

  it('F7 an empty text prepares the rows and finds nothing', async () => {
    const { load, find, log } = await setup();
    await load('1', [film('10', 'Bridge'), film('11', 'Moth')]);
    for (const q of ['', '  ', '|']) expect(idsOf(await find(q))).toEqual([]);
    expect(parts()).toEqual([2]);
    expect(idsOf(await find('moth'))).toEqual(['11']);
    expect(parts()).toEqual([2]);
    expect(log.find('search: cached categories prepared').map(({ fields }) => fields)).toEqual([
      { ms: 0, items: 2, left: 0 },
    ]);
  });

  it('F8 the last opened categories first, 20,000 items at most for all the accounts', async () => {
    const { storage, load, find, log, other } = await setup();
    await load('1', [film('10', 'Bridge'), ...many(7_999)]);
    await other.load('1', [film('20', 'Bridge'), ...many(7_999)]);
    await load('3', [film('30', 'Bridge'), ...many(7_999)]);
    await load('4', [film('40', 'Bridge')]);
    expect(idsOf(await find('bridge'))).toEqual(['40', '30', '10']);
    // The one opened last came first.
    expect(parts().slice(0, 2)).toEqual([1, 500]);

    // The other account's was opened after this one's first, which goes.
    expect(idsOf(await other.find('bridge'))).toEqual(['20']);
    expect(made()).toBe(24_001);
    const { transactions } = storage.calls;
    expect(idsOf(await find('bridge'))).toEqual(['40', '30']);
    expect(made()).toBe(24_001);
    // Not even read again: the categories' last use, and the hits' tags.
    expect(storage.calls.transactions - transactions).toBe(2);
    expect(log.find('search: cached').map(({ fields }) => fields?.['left'])).toEqual([0, 0]);

    // A list longer than the limit has its first items searched, alone.
    await load('5', [...many(CACHED_SEARCH.maxItems), film('50', 'Bridge')]);
    expect(idsOf(await find('bridge'))).toEqual([]);
    expect(idsOf(await find('filler', { limitPerKind: 1 }))).toEqual(['f0']);
    expect(idsOf(await other.find('bridge'))).toEqual([]);
  }, 60_000);

  it('F9 a category loaded again is prepared again; an account that is removed is let go', async () => {
    const { repo, search, load, find } = await setup();
    await load('1', [film('10', 'Bridge')]);
    await load('2', [film('20', 'Moth', { categoryIds: ['2'] })]);
    expect(idsOf(await find('bridge'))).toEqual(['10']);
    expect(parts()).toEqual([1, 1]);
    // The same list again: its rows are still good.
    await load('1', [film('10', 'Bridge')]);
    await find('bridge');
    expect(parts()).toEqual([1, 1]);
    await load('1', [film('11', 'Bridge End'), film('12', 'Moth')]);
    expect(idsOf(await find('bridge'))).toEqual(['11']);
    expect(parts()).toEqual([1, 1, 2]);

    search.forget(OTHER_ACCOUNT);
    await find('bridge');
    expect(parts()).toHaveLength(3);
    search.forget(ACCOUNT);
    await find('bridge');
    expect(parts()).toHaveLength(5);

    // No longer cached.
    await repo.clear('account');
    expect(idsOf(await find('bridge'))).toEqual([]);
    repo.dispose();
    expect(await failureOf(find('bridge'))).toEqual({ code: 'UNKNOWN', op: 'search' });
  });

  it('F10 its signal ends a search between two parts; the next one goes on from there', async () => {
    const { load, ask, find, step } = await setup();
    await load('1', [film('10', 'Bridge'), ...many(1_199)]);
    const aborted = new AbortController();
    const first = failureOf(ask({ q: 'bridge' }, aborted.signal));
    while (made() === 0) await step();
    aborted.abort();
    for (let i = 0; i < 5; i += 1) await step();
    expect(await first).toEqual({ code: 'UNKNOWN', op: 'search' });
    expect(parts()).toEqual([500]);
    expect(idsOf(await find('bridge'))).toEqual(['10']);
    expect(parts()).toEqual([500, 500, 200]);

    // Aborted before it begins.
    expect(await failureOf(ask({ q: 'bridge' }, aborted.signal))).toEqual({
      code: 'UNKNOWN',
      op: 'search',
    });
  });

  it('F11 lets go of everything 60 s after the last call', async () => {
    const { clock, load, ask, find, settled } = await setup();
    await load('1', [film('10', 'Bridge')]);
    await find('bridge');
    clock.advance(CACHED_SEARCH.keepMs - 1);
    await find('moth');
    clock.advance(CACHED_SEARCH.keepMs - 1);
    await find('bridge');
    expect(parts()).toEqual([1]);
    clock.advance(CACHED_SEARCH.keepMs);
    expect(idsOf(await find('bridge'))).toEqual(['10']);
    expect(parts()).toEqual([1, 1]);
    // Not during a call, however long it takes.
    const long = ask({ q: 'bridge' });
    clock.advance(2 * CACHED_SEARCH.keepMs);
    expect(idsOf(await settled(long))).toEqual(['10']);
    expect(parts()).toEqual([1, 1]);
    // Nor when another call ended before it.
    const aborted = new AbortController();
    aborted.abort();
    const ended = failureOf(ask({ q: 'moth' }, aborted.signal));
    const longer = ask({ q: 'bridge' });
    expect(await ended).toMatchObject({ op: 'search' });
    clock.advance(2 * CACHED_SEARCH.keepMs);
    expect(idsOf(await settled(longer))).toEqual(['10']);
    expect(parts()).toEqual([1, 1]);
  });

  it('two searches at once make each part once', async () => {
    const { load, ask, settled } = await setup();
    await load('1', [film('10', 'Bridge'), ...many(1_199)]);
    const both = Promise.all([ask({ q: '' }), ask({ q: 'bridge' })]);
    expect((await settled(both)).map(idsOf)).toEqual([[], ['10']]);
    expect(parts()).toEqual([500, 500, 200]);
  });

  it('lets the worker do something else in the middle of a long search', async () => {
    let ms = 0;
    // Each look at the clock is 60 ms after the one before.
    const { load, ask, find, step } = await setup((clock) => ({
      ...clock,
      monotonic: () => (ms += 60),
    }));
    await load('1', many(3_000));
    await find('');
    expect(parts()).toHaveLength(6);
    let isOver = false;
    void ask({ q: 'filler' }).then(() => (isOver = true));
    let turns = 0;
    for (; !isOver; turns += 1) await step();
    // One to look for what is new, then two parts in each.
    expect(turns).toBe(4);
  });

  it('leaves out a category that can’t be read, and fails when none can', async () => {
    const { storage, db, load, find, log } = await setup();
    await load('1', [film('10', 'Bridge')]);
    await load('2', [film('20', 'Bridge End', { categoryIds: ['2'] })]);
    // The one opened last is read first.
    vi.spyOn(db, 'get').mockRejectedValueOnce(fail('UNKNOWN', 'load-library'));
    expect(idsOf(await find('bridge'))).toEqual(['10']);
    expect(log.find('catalogue cache read failed').map(({ fields }) => fields)).toEqual([
      { code: 'UNKNOWN', op: 'load-category', store: 'items' },
    ]);
    // The next search tries again.
    expect(idsOf(await find('bridge'))).toEqual(['10', '20']);

    storage.failReads = true;
    expect(await failureOf(find('bridge'))).toMatchObject({ code: 'UNKNOWN', op: 'search' });
    // Nothing in the log says what was searched, or found.
    expect(JSON.stringify(log.lines)).not.toMatch(/bridge/i);
  });
});
