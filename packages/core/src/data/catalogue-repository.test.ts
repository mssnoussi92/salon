// The CatalogueRepository (CORE-07b) over a source the test drives and the in-memory storage, which
// honours the Db port as the idb adapter does (memory-storage.test.ts). Placeholders only.
import { describe, expect, it } from 'vitest';
import {
  CONTENT_LANGUAGE_RULES,
  createCategoryTagger,
  fail,
  parseAccountId,
  TITLE_RULES,
  type AccountId,
  type CatalogueKind,
  type Category,
  type CategoryTagger,
  type ContentLanguageRules,
  type ItemSummary,
  type TagCategories,
} from '../domain/index.ts';
import { RULES_V1 } from '../domain/language/rules.test-support.ts';
import { MB, type Db } from '../ports/index.ts';
import type { Revalidated } from './api.ts';
import {
  CACHE_STORES,
  openCatalogueCache,
  type OversizeRecord,
  type PayloadRecord,
  type UsageRecord,
} from './catalogue-cache.ts';
import {
  CATALOGUE_TTL_MS,
  createCatalogueRepository,
  type CatalogueSource,
  type SessionCatalogue,
} from './catalogue-repository.ts';
import type { ListRefused } from './index-pages.ts';
import {
  ACCOUNT,
  category,
  FakeSource,
  failureOf,
  films,
  flush,
  item,
  NOW,
  OTHER_ACCOUNT,
  OTHER_SOURCE_KEY,
  RecordingLogger,
  testClock,
  type TestClock,
} from './catalogue.test-support.ts';
import { createMemoryStorage, type MemoryStorage } from './memory-storage.test-support.ts';
import { createTagRules, RETRY_MS, WAIT_MS } from './tag-rules.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** The TV profile's byte guard before OD-13, and after it (PLT-03b). */
const TV_LIMIT = 4 * MB;
const RAISED_LIMIT = 12 * MB;
const THIRD_ACCOUNT = parseAccountId('00000000000000000000000000000003') as AccountId;

/** `count` films whose name and title are `size` characters each. */
const bulky = (count: number, size: number): ItemSummary[] =>
  Array.from({ length: count }, (_, i) => item('movie', String(i), 'x'.repeat(size)));

interface Options {
  readonly storage?: MemoryStorage;
  readonly clock?: TestClock;
  readonly source?: CatalogueSource;
  readonly accountId?: AccountId;
  readonly budgetBytes?: number;
  readonly tagger?: CategoryTagger;
  /** The byte guard in force; default {@link TV_LIMIT}. `null`: none known. */
  readonly maxCategoryBytes?: number | null;
  readonly listRefused?: ListRefused;
  readonly sourceOnce?: FakeSource;
}

async function setup(o: Options = {}) {
  const storage = o.storage ?? createMemoryStorage();
  const clock = o.clock ?? testClock();
  const log = new RecordingLogger();
  const db = await openCatalogueCache({ storage, log });
  const fake = o.source instanceof FakeSource ? o.source : new FakeSource();
  const source = o.source ?? fake;
  const limit = o.maxCategoryBytes === undefined ? TV_LIMIT : o.maxCategoryBytes;
  const repo: SessionCatalogue = createCatalogueRepository({
    accountId: o.accountId ?? ACCOUNT,
    source,
    db,
    clock,
    log,
    tagRules: createTagRules({ tagger: o.tagger ?? createCategoryTagger(), clock, log }),
    ...(o.budgetBytes === undefined ? {} : { budgetBytes: o.budgetBytes }),
    ...(limit === null ? {} : { maxCategoryBytes: limit }),
    ...(o.listRefused === undefined ? {} : { listRefused: o.listRefused }),
    ...(o.sourceOnce === undefined ? {} : { sourceOnce: () => o.sourceOnce ?? fake }),
  });
  const events: Revalidated[] = [];
  repo.onRevalidated((event) => events.push(event));
  return { storage, clock, log, db, source: fake, repo, events };
}

const usageRows = (storage: MemoryStorage): UsageRecord[] =>
  storage.rows('salon-cache', CACHE_STORES.usage) as UsageRecord[];
const oversizeRows = (storage: MemoryStorage): OversizeRecord[] =>
  storage.rows('salon-cache', CACHE_STORES.oversize) as OversizeRecord[];
const ids = (storage: MemoryStorage, store: string): string[] =>
  (storage.rows('salon-cache', store) as { id: string }[]).map((row) => row.id);

describe('categories', () => {
  it('fetches on a miss, tags each category and stores the rules version, then serves the cache', async () => {
    const { storage, source, repo } = await setup();
    source.categories.set('movie', [
      category('movie', '1', 'FR | Example Action'),
      category('movie', '2', 'Example Kids', 1),
    ]);
    const first = await repo.categories('movie', { priority: 'user' });
    expect(first).toMatchObject({ fetchedAt: NOW, stale: false, origin: 'network' });
    expect(first.data.map((c) => c.langTags)).toEqual([['fr'], []]);
    expect(source.calls[0]?.opts?.priority).toBe('user');
    await flush();
    expect(storage.rows('salon-cache', CACHE_STORES.categories)).toEqual([
      {
        accountId: ACCOUNT,
        kind: 'movie',
        id: '',
        data: first.data,
        rulesVersion: CONTENT_LANGUAGE_RULES.dataVersion,
      },
    ]);
    const json = JSON.stringify(first.data);
    expect(usageRows(storage)).toEqual([
      {
        accountId: ACCOUNT,
        store: 'categories',
        kind: 'movie',
        id: '',
        sourceKey: source.sourceKey,
        fetchedAt: NOW,
        hash: expect.stringMatching(/^[0-9a-f]{16}$/) as unknown,
        bytes: json.length,
        lastUsedAt: NOW,
      },
    ]);
    const second = await repo.categories('movie');
    expect(second).toEqual({ data: first.data, fetchedAt: NOW, stale: false, origin: 'cache' });
    expect(source.count('listCategories')).toBe(1);
  });

  it('tags a list stored with other rules again, without the network, and stores the new version', async () => {
    const storage = createMemoryStorage();
    const first = await setup({ storage });
    first.source.categories.set('movie', [category('movie', '1', 'XY | Example')]);
    expect((await first.repo.categories('movie')).data[0]?.langTags).toEqual([]);
    await flush();
    const dataVersion = CONTENT_LANGUAGE_RULES.dataVersion + 1;
    const rules: ContentLanguageRules = {
      ...CONTENT_LANGUAGE_RULES,
      dataVersion,
      prefixes: { ...CONTENT_LANGUAGE_RULES.prefixes, en: ['XY'] },
    };
    const second = await setup({ storage, tagger: createCategoryTagger(rules) });
    const tagged = await second.repo.categories('movie');
    expect(tagged).toMatchObject({ origin: 'cache', stale: false, fetchedAt: NOW });
    expect(tagged.data[0]?.langTags).toEqual(['en']);
    expect(second.source.count('listCategories')).toBe(0);
    await flush();
    expect(storage.rows('salon-cache', CACHE_STORES.categories)).toMatchObject([
      { rulesVersion: dataVersion, data: tagged.data },
    ]);
    expect(usageRows(storage)[0]?.bytes).toBe(JSON.stringify(tagged.data).length);
    expect(second.events).toEqual([]);
    // The first repository's rules again: tagged back, still from the cache.
    expect((await first.repo.categories('movie')).data[0]?.langTags).toEqual([]);
  });

  it('does not let a re-tag undo a newer answer stored meanwhile', async () => {
    const storage = createMemoryStorage();
    const clock = testClock();
    const old = await setup({ storage, clock });
    old.source.categories.set('live', [category('live', '1', 'Example')]);
    await old.repo.categories('live');
    await flush();
    const dataVersion = CONTENT_LANGUAGE_RULES.dataVersion + 1;
    const rules: ContentLanguageRules = { ...CONTENT_LANGUAGE_RULES, dataVersion };
    const next = await setup({ storage, clock, tagger: createCategoryTagger(rules) });
    next.source.categories.set('live', [
      category('live', '1', 'Example'),
      category('live', '2', 'Example 2'),
    ]);
    // The forced refresh's write is queued first; the re-tag then finds another hash and stops.
    const refreshed = next.repo.categories('live', { forceRefresh: true });
    const read = await old.repo.categories('live');
    await refreshed;
    await flush();
    expect(read.data).toHaveLength(1);
    expect(storage.rows('salon-cache', CACHE_STORES.categories)).toMatchObject([
      { rulesVersion: dataVersion, data: [{ id: '1' }, { id: '2' }] },
    ]);
  });

  describe('the rules load with the first list that needs them (CORE-18c)', () => {
    const TODAY = CONTENT_LANGUAGE_RULES.dataVersion;

    /** Rules whose load the test answers: refused, given, or left without an answer. */
    function lateTagger(version = TODAY) {
      const rules = createCategoryTagger();
      const open = new Set<{ readonly give: () => void; readonly refuse: () => void }>();
      const settle = (how: 'give' | 'refuse'): void => {
        for (const load of [...open]) load[how]();
        open.clear();
      };
      const late = {
        version,
        loads: 0,
        give: () => {
          settle('give');
        },
        refuse: () => {
          settle('refuse');
        },
        load: () => {
          late.loads += 1;
          return new Promise<TagCategories>((resolve, reject) => {
            open.add({
              give: () => {
                resolve(rules.load());
              },
              refuse: () => {
                reject(new Error('http://secret.example/x'));
              },
            });
          });
        },
      };
      return late;
    }
    const tagsOf = ({ data }: { readonly data: readonly Category[] }) =>
      data.map(({ langTags }) => langTags.join(' '));
    const stored = (storage: MemoryStorage) =>
      storage.rows('salon-cache', CACHE_STORES.categories) as PayloadRecord<Category[]>[];

    it('once for every list, and not for a list whose tags are up to date', async () => {
      const storage = createMemoryStorage();
      const tagger = lateTagger();
      const first = await setup({ storage, tagger });
      expect(tagger.loads).toBe(0);
      first.source.categories.set('movie', [category('movie', '1', 'FR | Example')]);
      const reads = [first.repo.categories('movie'), first.repo.categories('series')];
      await flush();
      tagger.give();
      await Promise.all(reads);
      expect(tagger.loads).toBe(1);
      await flush();

      const next = lateTagger();
      const second = await setup({ storage, tagger: next });
      expect(tagsOf(await second.repo.categories('movie'))).toEqual(['fr']);
      expect(next.loads).toBe(0);
    });

    it('that never answer: a new list comes after three seconds, a second one at once', async () => {
      const { repo, source, clock } = await setup({ tagger: lateTagger() });
      source.categories.set('live', [category('live', '1', 'DE | Example')]);
      const read = repo.categories('live');
      let isHere = false;
      void read.then(() => {
        isHere = true;
      });
      await flush();
      clock.advance(WAIT_MS - 1);
      await flush();
      expect(isHere).toBe(false);
      clock.advance(1);
      expect(tagsOf(await read)).toEqual(['']);
      expect(await repo.categories('movie')).toMatchObject({ origin: 'network' });
    });

    it('that never answer: a stored list comes after three seconds, with the tags it has', async () => {
      const storage = createMemoryStorage();
      const first = await setup({ storage });
      first.source.categories.set('live', [category('live', '1', 'FR | Example')]);
      await first.repo.categories('live');
      await flush();
      const second = await setup({ storage, tagger: lateTagger(TODAY + 1) });
      const read = second.repo.categories('live');
      await flush();
      second.clock.advance(WAIT_MS);
      expect(await read).toMatchObject({ origin: 'cache', data: [{ langTags: ['fr'] }] });
      await flush();
      expect(stored(storage)).toMatchObject([{ rulesVersion: TODAY }]);
    });

    it('late for a fresh list of older rules: it comes as it was, then with the new tags', async () => {
      const storage = createMemoryStorage();
      const clock = testClock();
      const old: ContentLanguageRules = { ...RULES_V1, dataVersion: TODAY - 1 };
      const first = await setup({ storage, clock, tagger: createCategoryTagger(old) });
      const names = [category('live', '1', 'FR | Example'), category('live', '2', 'TR • Example')];
      first.source.categories.set('live', names);
      const { fetchedAt } = await first.repo.categories('live');
      await flush();

      const tagger = lateTagger();
      const { repo, source, events } = await setup({ storage, clock, tagger });
      const read = repo.categories('live');
      await flush();
      clock.advance(WAIT_MS);
      const before = await read;
      expect(before.origin).toBe('cache');
      expect(tagsOf(before)).toEqual(['fr', '']);
      await flush();
      expect(events).toEqual([]);

      tagger.give();
      await flush();
      expect(events).toEqual([{ ref: { store: 'categories', kind: 'live' }, changed: true }]);
      const after = await repo.categories('live');
      expect(tagsOf(after)).toEqual(['fr', 'other']);
      expect(after.fetchedAt).toBe(fetchedAt);
      await flush();
      expect(stored(storage)).toMatchObject([{ rulesVersion: TODAY }]);
      expect(source.count('listCategories')).toBe(0);
    });

    it('refused: a new list has no tags; they are asked for again, and the screens are told', async () => {
      const tagger = lateTagger();
      const { repo, source, storage, log, clock, events } = await setup({ tagger });
      source.categories.set('live', [category('live', '1', 'DE | Example')]);
      const read = repo.categories('live');
      await flush();
      tagger.refuse();
      const before = await read;
      expect(tagsOf(before)).toEqual(['']);
      await flush();
      expect(stored(storage)[0]).not.toHaveProperty('rulesVersion');
      expect(JSON.stringify(log.lines)).not.toContain('secret');
      expect(events).toEqual([]);

      clock.advance(RETRY_MS.first);
      tagger.give();
      await flush();
      expect(events).toEqual([{ ref: { store: 'categories', kind: 'live' }, changed: true }]);
      const after = await repo.categories('live');
      expect(tagsOf(after)).toEqual(['other']);
      // The provider's answer is the same one.
      expect(after.fetchedAt).toBe(before.fetchedAt);
      await flush();
      expect(source.count('listCategories')).toBe(1);
      expect(stored(storage)).toMatchObject([
        { rulesVersion: tagger.version, data: [{ langTags: ['other'] }] },
      ]);
    });

    it('late by more than the wait: the lists of both kinds are tagged, one says nothing', async () => {
      const tagger = lateTagger();
      const { repo, source, clock, events } = await setup({ tagger });
      source.categories.set('live', [category('live', '1', 'DE | Example')]);
      source.categories.set('movie', [category('movie', '1', 'Example')]);
      const reads = [repo.categories('live'), repo.categories('movie')];
      await flush();
      clock.advance(WAIT_MS);
      await Promise.all(reads);
      tagger.give();
      await flush();
      // "Example" is not sure with the rules too.
      expect(events).toEqual([{ ref: { store: 'categories', kind: 'live' }, changed: true }]);
    });

    it('here before the list is stored: its tags come all the same', async () => {
      const tagger = lateTagger();
      const storage = createMemoryStorage();
      const { repo, source, clock, events } = await setup({ tagger, storage });
      source.categories.set('live', [category('live', '1', 'DE | Example')]);
      const read = repo.categories('live');
      await flush();
      clock.advance(WAIT_MS);
      // Together: the rules are here while the list is on its way to the cache.
      tagger.give();
      expect(tagsOf(await read)).toEqual(['']);
      await flush();
      expect(events).toHaveLength(1);
      expect(tagsOf(await repo.categories('live'))).toEqual(['other']);
    });

    it('refused while a stored list is fetched again: what has the same name keeps its tags', async () => {
      const storage = createMemoryStorage();
      const first = await setup({ storage });
      const names = [category('live', '1', 'DE | Example'), category('live', '2', 'FR | Example')];
      first.source.categories.set('live', names);
      await first.repo.categories('live');
      await flush();

      const tagger = lateTagger();
      const { repo, source, events, clock } = await setup({ storage, tagger });
      source.categories.set('live', names);
      const refresh = async () => {
        const read = repo.categories('live', { forceRefresh: true });
        await flush();
        tagger.refuse();
        return read;
      };
      // The same names: the same list, so nobody is told of a change, and nothing is left to do.
      expect(tagsOf(await refresh())).toEqual(['other', 'fr']);
      await flush();
      expect(events).toEqual([]);
      expect(stored(storage)).toMatchObject([{ rulesVersion: TODAY }]);
      clock.advance(RETRY_MS.last);
      expect(tagger.loads).toBe(1);

      source.categories.set('live', [
        category('live', '9', 'DE | Example'),
        category('live', '2', 'TR | Example'),
      ]);
      expect(tagsOf(await refresh())).toEqual(['other', '']);
      await flush();
      expect(stored(storage)[0]).not.toHaveProperty('rulesVersion');
      clock.advance(RETRY_MS.first);
      tagger.give();
      await flush();
      expect(tagsOf(await repo.categories('live'))).toEqual(['other', 'other']);
      expect(stored(storage)).toMatchObject([{ rulesVersion: TODAY }]);
    });

    it('nothing is asked for, or said, once the session is closed or the cache cleared', async () => {
      for (const end of ['dispose', 'clear'] as const) {
        const tagger = lateTagger();
        const { repo, source, clock, events } = await setup({ tagger });
        source.categories.set('live', [category('live', '1', 'DE | Example')]);
        const read = repo.categories('live');
        await flush();
        tagger.refuse();
        await read;
        await flush();
        if (end === 'clear') await repo.clear('all');
        else repo.dispose();
        clock.advance(RETRY_MS.last);
        tagger.give();
        await flush();
        expect([tagger.loads, events]).toEqual([1, []]);
      }
    });
  });
});

describe('clean titles of what is stored (US-29b)', () => {
  /** A film or a series as `readItem` gives it. */
  const titled = (kind: CatalogueKind, name: string, title: string, year?: number) => ({
    ...item(kind, '1', name),
    title,
    ...(year === undefined ? {} : { year }),
  });

  /** A row as it was stored before clean titles: with no version. */
  function beforeRules(row: PayloadRecord<unknown>): PayloadRecord<unknown> {
    const { rulesVersion, ...rest } = row;
    expect(rulesVersion).toBe(TITLE_RULES.dataVersion);
    return rest;
  }

  /** Rewrites what is stored as another version of the app left it. */
  async function storeAs(
    storage: MemoryStorage,
    db: Db,
    store: 'items' | 'details',
    change: (row: PayloadRecord<unknown>) => PayloadRecord<unknown>,
  ): Promise<void> {
    for (const row of storage.rows('salon-cache', store) as PayloadRecord<unknown>[]) {
      await db.put(store, change(row));
    }
  }

  it('stores the lists of every kind and the details with the rules’ version', async () => {
    const { storage, repo } = await setup();
    await repo.items('movie', '1');
    await repo.items('series', '1');
    await repo.items('live', '1');
    await repo.movieDetail('1');
    await repo.seriesDetail('1');
    await flush();
    const versions = (store: string): unknown[] =>
      (storage.rows('salon-cache', store) as PayloadRecord<unknown>[]).map((row) => [
        row.kind,
        row.rulesVersion,
      ]);
    const { dataVersion } = TITLE_RULES;
    expect(new Map(versions('items') as [string, unknown][])).toEqual(
      new Map([
        ['live', dataVersion],
        ['movie', dataVersion],
        ['series', dataVersion],
      ]),
    );
    expect(versions('details')).toEqual([
      ['movie', dataVersion],
      ['series', dataVersion],
    ]);
  });

  it('cleans a list stored before clean titles once, with no request and no event', async () => {
    const { storage, db, source, repo, events } = await setup();
    const raws = [
      titled('movie', 'FR - Umbrella Court (2019) 4K', 'FR - Umbrella Court (2019) 4K'),
      titled('movie', 'Umbrella Court 2021', 'Umbrella Court 2021', 2021),
      // The provider's own title is the one it showed, and cleans.
      titled('movie', 'Umbrella Court', 'EN | Le Parapluie'),
      // Cleaned a second time, this one would lose its first year.
      titled('movie', 'Larkhollow (1931) (2014)', 'Larkhollow (1931) (2014)'),
    ];
    source.items.set('1', raws);
    await repo.items('movie', '1');
    await flush();
    await storeAs(storage, db, 'items', beforeRules);

    const read = await repo.items('movie', '1');
    expect(read).toMatchObject({ origin: 'cache', stale: false, fetchedAt: NOW });
    expect(read.data.map(({ name, title, year }) => [name, title, year])).toEqual([
      ['FR - Umbrella Court (2019) 4K', 'Umbrella Court', 2019],
      ['Umbrella Court 2021', 'Umbrella Court', 2021],
      ['Umbrella Court', 'Le Parapluie', undefined],
      ['Larkhollow (1931) (2014)', 'Larkhollow (1931)', 2014],
    ]);
    await flush();
    expect(storage.rows('salon-cache', CACHE_STORES.items)).toMatchObject([
      { rulesVersion: TITLE_RULES.dataVersion, data: read.data },
    ]);
    expect((await repo.items('movie', '1')).data).toEqual(read.data);
    expect(source.count('listItems')).toBe(1);
    expect(events).toEqual([]);
  });

  it('cleans a list stored by other rules from the raw names, never from the clean titles', async () => {
    const { storage, db, source, repo } = await setup();
    source.items.set('1', [
      titled('series', 'EN - IT - Season 2', 'IT - Season 2'),
      titled('series', 'Umbrella Court [WEB-DL] 4K', 'Umbrella Court [WEB-DL] 4K'),
    ]);
    await repo.items('series', '1');
    await flush();
    await storeAs(storage, db, 'items', (row) => ({ ...row, rulesVersion: 1 }));
    const read = await repo.items('series', '1');
    expect(read.data.map(({ title }) => title)).toEqual([
      'IT - Season 2',
      'Umbrella Court [WEB-DL]',
    ]);
    expect(source.count('listItems')).toBe(1);
  });

  it('cleans the channels stored before too, with no request and no event: marks and headings only', async () => {
    const { storage, db, source, repo, events } = await setup();
    const names = ['FR - Example News HD', '↺ Larkhollow News', '##### SPORT #####'];
    source.items.set(
      '1',
      names.map((name) => titled('live', name, name)),
    );
    await repo.items('live', '1');
    await flush();
    await storeAs(storage, db, 'items', beforeRules);

    const read = await repo.items('live', '1');
    expect(read).toMatchObject({ origin: 'cache', stale: false, fetchedAt: NOW });
    expect(read.data.map(({ name, title }) => [name, title])).toEqual([
      ['FR - Example News HD', 'FR - Example News HD'],
      ['↺ Larkhollow News', 'Larkhollow News'],
      ['##### SPORT #####', 'SPORT'],
    ]);
    await flush();
    expect(storage.rows('salon-cache', CACHE_STORES.items)).toMatchObject([
      { rulesVersion: TITLE_RULES.dataVersion, data: read.data },
    ]);
    expect(source.count('listItems')).toBe(1);
    expect(events).toEqual([]);
  });

  it('cleans stored details too: a film’s with its tags, and one with no item as it is', async () => {
    const { storage, db, source, repo } = await setup();
    const film = titled('movie', 'Umbrella Court [MULTI] 4K', 'Umbrella Court [MULTI] 4K');
    const series = titled('series', 'AR | Umbrella Court', 'AR | Umbrella Court');
    const noItem = { id: '2', tags: [] };
    source.movies.set('1', { id: '1', tags: [], summary: film });
    source.movies.set('2', noItem);
    source.series.set('1', { id: '1', seasons: [], episodes: [], fetchedAt: NOW, summary: series });
    source.series.set('2', { id: '2', seasons: [], episodes: [], fetchedAt: NOW });
    const readAll = async () => ({
      film: (await repo.movieDetail('1')).data,
      series: (await repo.seriesDetail('1')).data,
      filmWithout: (await repo.movieDetail('2')).data,
      seriesWithout: (await repo.seriesDetail('2')).data,
    });
    await readAll();
    await flush();
    await storeAs(storage, db, 'details', beforeRules);
    const read = await readAll();
    expect(read.film).toMatchObject({
      tags: ['MULTI', '4K'],
      summary: { name: film.name, title: 'Umbrella Court' },
    });
    expect(read.series.summary).toMatchObject({ name: series.name, title: 'Umbrella Court' });
    expect(read.filmWithout).toEqual(noItem);
    expect(read.seriesWithout).not.toHaveProperty('summary');
    expect(source.count('getMovieDetail') + source.count('getSeriesDetail')).toBe(4);
  });
});

describe('time to live and revalidation', () => {
  const cases = [
    ['categories', CATALOGUE_TTL_MS.categories, 'listCategories'],
    ['items', CATALOGUE_TTL_MS.items, 'listItems'],
    ['movieDetail', CATALOGUE_TTL_MS.details, 'getMovieDetail'],
    ['seriesDetail', CATALOGUE_TTL_MS.details, 'getSeriesDetail'],
  ] as const;

  it.each(cases)(
    '%s is fresh for its TTL, then served stale and refreshed behind in the background lane',
    async (method, ttl, call) => {
      const { clock, source, repo, events } = await setup();
      const load = (): Promise<{ stale: boolean; origin: string; fetchedAt: number }> => {
        if (method === 'categories') return repo.categories('series');
        if (method === 'items') return repo.items('series', '7');
        if (method === 'movieDetail') return repo.movieDetail('7');
        return repo.seriesDetail('7');
      };
      await load();
      await flush();
      clock.advance(ttl);
      expect(await load()).toMatchObject({ stale: false, origin: 'cache' });
      clock.advance(1);
      expect(await load()).toMatchObject({ stale: true, origin: 'cache', fetchedAt: NOW });
      await flush();
      expect(source.count(call)).toBe(2);
      expect(source.calls[1]?.opts?.priority).toBe('background');
      // Unchanged: nothing emitted, only fetchedAt moved.
      expect(events).toEqual([]);
      expect(await load()).toMatchObject({
        stale: false,
        origin: 'cache',
        fetchedAt: NOW + ttl + 1,
      });
      expect(source.count(call)).toBe(2);
    },
  );

  it('emits once when the refreshed answer differs, and serves it next', async () => {
    const { clock, source, repo, events } = await setup();
    source.items.set('7', films(3));
    await repo.items('movie', '7');
    clock.advance(CATALOGUE_TTL_MS.items + 1);
    source.items.set('7', films(4));
    expect((await repo.items('movie', '7')).data).toHaveLength(3);
    await flush();
    expect(events).toEqual([
      { ref: { store: 'items', kind: 'movie', categoryId: '7' }, changed: true },
    ]);
    expect(await repo.items('movie', '7')).toMatchObject({ stale: false, origin: 'cache' });
    expect((await repo.items('movie', '7')).data).toHaveLength(4);
  });

  it('keeps the stale entry when the refresh fails, logs it, and tries again on the next stale read', async () => {
    const { clock, source, repo, events, log } = await setup();
    await repo.categories('live');
    clock.advance(CATALOGUE_TTL_MS.categories + 1);
    source.failures.set(
      'listCategories',
      fail('PROVIDER_DOWN', 'load-categories', { httpStatus: 503 }),
    );
    expect(await repo.categories('live')).toMatchObject({ stale: true, origin: 'cache' });
    await flush();
    expect(log.find('revalidation failed')).toEqual([
      {
        level: 'info',
        message: 'catalogue revalidation failed',
        fields: {
          code: 'PROVIDER_DOWN',
          op: 'load-categories',
          store: 'categories',
          kind: 'live',
          id: '',
        },
      },
    ]);
    expect(events).toEqual([]);
    source.failures.clear();
    expect(await repo.categories('live')).toMatchObject({ stale: true });
    await flush();
    expect(source.count('listCategories')).toBe(3);
    expect(await repo.categories('live')).toMatchObject({ stale: false });
  });

  it('refreshes behind even when the screen that read the stale entry leaves', async () => {
    const { clock, source, repo } = await setup();
    await repo.items('live', '3');
    clock.advance(CATALOGUE_TTL_MS.items + 1);
    source.holding = true;
    const screen = new AbortController();
    await repo.items('live', '3', { signal: screen.signal });
    screen.abort();
    await flush();
    expect(source.calls[1]?.opts?.signal?.aborted).toBe(false);
    // A screen joining the refresh with its own signal and leaving doesn't cancel it either.
    const other = new AbortController();
    const joined = repo.items('live', '3', { forceRefresh: true, signal: other.signal });
    other.abort();
    await failureOf(joined);
    expect(source.calls[1]?.opts?.signal?.aborted).toBe(false);
    source.release();
    await flush();
    expect(await repo.items('live', '3')).toMatchObject({
      stale: false,
      fetchedAt: NOW + CATALOGUE_TTL_MS.items + 1,
    });
    expect(source.count('listItems')).toBe(2);
  });

  it('treats an entry from the future (the clock went back) as stale', async () => {
    const { clock, repo } = await setup();
    await repo.categories('movie');
    clock.setWall(NOW - MINUTE);
    expect(await repo.categories('movie')).toMatchObject({ stale: true, origin: 'cache' });
  });

  it('moves lastUsedAt on a read at most once a minute', async () => {
    const { clock, storage, repo } = await setup();
    await repo.categories('movie');
    await flush();
    clock.advance(30_000);
    await repo.categories('movie');
    await flush();
    expect(usageRows(storage)[0]?.lastUsedAt).toBe(NOW);
    clock.advance(30_000);
    await repo.categories('movie');
    await flush();
    expect(usageRows(storage)[0]?.lastUsedAt).toBe(NOW + MINUTE);
  });
});

describe('answerWithinMs (CORE-21b; its times are in worker/answer-within.test.ts)', () => {
  it('asks the source that never retries, and gives an old entry with nothing refreshed behind', async () => {
    const sourceOnce = new FakeSource();
    const { clock, source, repo } = await setup({ sourceOnce });
    const answerWithinMs = 6_000;
    await repo.categories('movie', { answerWithinMs, priority: 'visible' });
    await flush();
    clock.advance(CATALOGUE_TTL_MS.categories + 1);
    const old = await repo.categories('movie', { answerWithinMs });
    expect(old).toMatchObject({ stale: true, origin: 'cache', fetchedAt: NOW });
    await flush();
    expect(sourceOnce.calls.map((c) => [c.method, c.opts?.priority])).toEqual([
      ['listCategories', 'visible'],
    ]);
    const fresh = await repo.categories('movie', { answerWithinMs, forceRefresh: true });
    expect(fresh).toMatchObject({ stale: false, origin: 'network' });
    expect(sourceOnce.count('listCategories')).toBe(2);
    expect(source.calls).toEqual([]);
  });

  it('a page that joined its read asks again when it fails, but not past the byte guard', async () => {
    for (const [code, asked] of [
      ['PROVIDER_UNREACHABLE', 1],
      ['CATEGORY_TOO_LARGE', 0],
    ] as const) {
      const sourceOnce = new FakeSource();
      const { source, repo } = await setup({ sourceOnce });
      sourceOnce.holding = true;
      sourceOnce.failures.set('listItems', fail(code, 'load-category'));
      source.items.set('7', films(2));
      const look = failureOf(repo.items('movie', '7', { answerWithinMs: 6_000 }));
      await flush();
      const page = repo.items('movie', '7').then(
        ({ data }) => data.length,
        () => 'failed',
      );
      await flush();
      sourceOnce.release();
      expect(await look).toMatchObject({ code });
      expect([await page, source.count('listItems')]).toEqual([asked === 1 ? 2 : 'failed', asked]);
    }
  });
});

describe('forceRefresh', () => {
  it('asks the network for a fresh entry and emits only when the stored data differs', async () => {
    const { source, repo, events } = await setup();
    source.categories.set('movie', [category('movie', '1', 'Example')]);
    await repo.categories('movie');
    await flush();
    expect(await repo.categories('movie', { forceRefresh: true })).toMatchObject({
      origin: 'network',
    });
    await flush();
    expect(events).toEqual([]);
    source.categories.set('movie', [category('movie', '1', 'Example renamed')]);
    await repo.categories('movie', { forceRefresh: true });
    await flush();
    expect(events).toEqual([{ ref: { store: 'categories', kind: 'movie' }, changed: true }]);
    expect(source.count('listCategories')).toBe(3);
  });
});

describe('items: one category at a time', () => {
  it('reads one category as pages, joined in order, and never the whole catalogue', async () => {
    const { source, repo } = await setup();
    source.items.set('12', films(5));
    const result = await repo.items('movie', '12');
    expect(result.data.map((f) => f.id)).toEqual(['1', '2', '3', '4', '5']);
    expect(source.calls).toMatchObject([{ method: 'listItems', target: '12' }]);
    expect(source.listAllItemsCalls).toBe(0);
  });

  it('refuses an empty category ID or detail ID before anything else', async () => {
    const { source, repo } = await setup();
    expect(await failureOf(repo.items('movie', ''))).toEqual({
      code: 'UNKNOWN',
      op: 'load-category',
      details: 'invalid-id',
    });
    expect(await failureOf(repo.movieDetail(''))).toMatchObject({ op: 'load-detail' });
    expect(await failureOf(repo.seriesDetail(undefined as unknown as string))).toMatchObject({
      details: 'invalid-id',
    });
    expect(source.calls).toEqual([]);
  });
});

describe('in-flight deduplication and aborts', () => {
  it('shares one request between concurrent callers of the same category', async () => {
    const { source, repo } = await setup();
    source.items.set('5', films(2));
    source.holding = true;
    const a = repo.items('live', '5');
    const b = repo.items('live', '5', { priority: 'visible' });
    const c = repo.items('live', '6');
    await flush();
    expect(source.count('listItems', '5')).toBe(1);
    expect(source.count('listItems', '6')).toBe(1);
    source.release();
    const [ra, rb] = await Promise.all([a, b, c]);
    expect(rb).toEqual(ra);
    // A caller arriving before the write ends joins too.
    expect(await repo.items('live', '5')).toMatchObject({ fetchedAt: NOW });
    expect(source.count('listItems', '5')).toBe(1);
  });

  it('rejects an aborted caller at once and aborts the request only when every caller left', async () => {
    const { storage, source, repo } = await setup();
    source.holding = true;
    const one = new AbortController();
    const two = new AbortController();
    const a = repo.items('movie', '9', { signal: one.signal });
    const b = repo.items('movie', '9', { signal: two.signal });
    await flush();
    one.abort();
    expect(await failureOf(a)).toEqual({ code: 'UNKNOWN', op: 'load-category' });
    expect(source.calls[0]?.opts?.signal?.aborted).toBe(false);
    two.abort();
    expect(await failureOf(b)).toEqual({ code: 'UNKNOWN', op: 'load-category' });
    expect(source.calls[0]?.opts?.signal?.aborted).toBe(true);
    await flush();
    expect(storage.rows('salon-cache', CACHE_STORES.items)).toEqual([]);
    expect(storage.rows('salon-cache', CACHE_STORES.oversize)).toEqual([]);
  });

  it('rejects a caller that aborted before or during the cache read', async () => {
    const { source, repo } = await setup();
    const gone = new AbortController();
    gone.abort();
    expect(await failureOf(repo.categories('live', { signal: gone.signal }))).toEqual({
      code: 'UNKNOWN',
      op: 'load-categories',
    });
    const reading = new AbortController();
    const pending = repo.movieDetail('4', { signal: reading.signal });
    reading.abort();
    expect(await failureOf(pending)).toEqual({ code: 'UNKNOWN', op: 'load-detail' });
    expect(source.calls).toEqual([]);
  });

  it('passes the provider’s failure on, and turns a foreign error into UNKNOWN without its message', async () => {
    const { source, repo } = await setup();
    source.failures.set(
      'listCategories',
      fail('AUTH_REFUSED', 'load-categories', { httpStatus: 401 }),
    );
    expect(await failureOf(repo.categories('live'))).toEqual({
      code: 'AUTH_REFUSED',
      op: 'load-categories',
      httpStatus: 401,
    });
    source.failures.set(
      'listItems',
      new Error('http://provider.example:8080/?username=USER&password=PASS'),
    );
    expect(await failureOf(repo.items('live', '1'))).toEqual({
      code: 'UNKNOWN',
      op: 'load-category',
    });
  });
});

describe('oversize markers (ADR-0004 §7)', () => {
  const tooLarge = fail('CATEGORY_TOO_LARGE', 'load-category', { approxBytes: 5_000_000 });

  it('remembers a too-large category for 6 h with the limit that refused it, so the next visit downloads nothing', async () => {
    const { clock, storage, source, repo } = await setup();
    source.failures.set('listItems:20', tooLarge);
    expect(await failureOf(repo.items('movie', '20'))).toEqual(tooLarge.error);
    await flush();
    expect(oversizeRows(storage)).toEqual([
      {
        accountId: ACCOUNT,
        kind: 'movie',
        id: '20',
        seenAt: NOW,
        approxBytes: 5_000_000,
        limitBytes: TV_LIMIT,
      },
    ]);
    clock.advance(CATALOGUE_TTL_MS.oversize);
    expect(await failureOf(repo.items('movie', '20'))).toEqual({
      code: 'CATEGORY_TOO_LARGE',
      op: 'load-category',
      approxBytes: 5_000_000,
    });
    expect(source.count('listItems')).toBe(1);
    // Expired: asked again; a success removes the marker.
    clock.advance(1);
    source.failures.clear();
    source.items.set('20', films(1));
    expect(await repo.items('movie', '20')).toMatchObject({ origin: 'network' });
    await flush();
    expect(storage.rows('salon-cache', CACHE_STORES.oversize)).toEqual([]);
  });

  it('holds across sessions, and forceRefresh downloads again', async () => {
    const storage = createMemoryStorage();
    const first = await setup({ storage });
    first.source.failures.set('listItems', fail('CATEGORY_TOO_LARGE', 'load-category'));
    await failureOf(first.repo.items('series', '8'));
    await flush();
    const second = await setup({ storage });
    expect(await failureOf(second.repo.items('series', '8'))).toEqual({
      code: 'CATEGORY_TOO_LARGE',
      op: 'load-category',
    });
    expect(second.source.count('listItems')).toBe(0);
    second.source.items.set('8', films(1));
    expect(await second.repo.items('series', '8', { forceRefresh: true })).toMatchObject({
      origin: 'network',
    });
  });

  it('shows a stale list of a category that became too large, without asking again', async () => {
    const { clock, source, repo } = await setup();
    source.items.set('30', films(2));
    await repo.items('movie', '30');
    clock.advance(CATALOGUE_TTL_MS.items + 1);
    source.failures.set('listItems', tooLarge);
    await repo.items('movie', '30');
    await flush();
    expect(source.count('listItems')).toBe(2);
    expect(await repo.items('movie', '30')).toMatchObject({ stale: true, data: films(2) });
    await flush();
    expect(source.count('listItems')).toBe(2);
  });

  it('drops the session’s marker once the category downloads, so a later miss asks again', async () => {
    const storage = createMemoryStorage();
    const { source, repo } = await setup({ storage });
    source.failures.set('listItems:20', tooLarge);
    await failureOf(repo.items('movie', '20'));
    await flush();
    source.failures.clear();
    source.items.set('20', films(1));
    expect(await repo.items('movie', '20', { forceRefresh: true })).toMatchObject({
      origin: 'network',
    });
    await flush();
    expect(storage.rows('salon-cache', CACHE_STORES.oversize)).toEqual([]);
    // Another session clears the account: the entry leaves storage, and nothing marks it any more.
    const other = await setup({ storage });
    await other.repo.clear('account');
    expect(await repo.items('movie', '20')).toMatchObject({ origin: 'network', data: films(1) });
    expect(source.count('listItems')).toBe(3);
  });

  it('drops the stored marker too when storage refuses the downloaded category', async () => {
    const { clock, storage, source, repo, log } = await setup();
    source.failures.set('listItems:20', tooLarge);
    await failureOf(repo.items('movie', '20'));
    await flush();
    expect(storage.rows('salon-cache', CACHE_STORES.oversize)).toHaveLength(1);
    storage.quotaBytes = 0;
    source.failures.clear();
    source.items.set('20', films(1));
    expect(await repo.items('movie', '20', { forceRefresh: true })).toMatchObject({
      origin: 'network',
    });
    await flush();
    expect(log.find('catalogue cache write failed: kept in memory')).toHaveLength(1);
    expect(storage.rows('salon-cache', CACHE_STORES.oversize)).toEqual([]);
    // The copy in memory goes stale and is revalidated: no marker holds it back.
    clock.advance(CATALOGUE_TTL_MS.items + 1);
    expect(await repo.items('movie', '20')).toMatchObject({ origin: 'cache', stale: true });
    await flush();
    expect(source.count('listItems')).toBe(3);
  });

  it('keeps a marker in memory when storage refuses it', async () => {
    const { storage, source, repo, log } = await setup();
    storage.quotaBytes = 0;
    source.failures.set('listItems', tooLarge);
    await failureOf(repo.items('live', '40'));
    await flush();
    expect(log.find('oversize marker not stored')).toHaveLength(1);
    expect(await failureOf(repo.items('live', '40'))).toMatchObject({ code: 'CATEGORY_TOO_LARGE' });
    expect(source.count('listItems')).toBe(1);
  });

  describe('with an index of the account (CMP-05)', () => {
    /** An index that has `titles`, or nothing while they are undefined. */
    function indexed(titles?: ItemSummary[]) {
      const index = {
        titles,
        asked: 0,
        listRefused: (() => {
          index.asked += 1;
          return Promise.resolve(index.titles);
        }) as ListRefused,
      };
      return index;
    }

    it('gives the index’s list when the provider’s is refused, and keeps it as any list', async () => {
      const index = indexed(films(3));
      const { storage, source, repo } = await setup({ listRefused: index.listRefused });
      source.failures.set('listItems:20', tooLarge);
      expect(await repo.items('movie', '20')).toEqual({
        ...{ data: films(3), fetchedAt: NOW, stale: false, origin: 'network' },
      });
      await flush();
      expect(oversizeRows(storage)).toEqual([]);
      expect(await repo.items('movie', '20')).toMatchObject({ data: films(3), origin: 'cache' });
      expect([source.count('listItems'), index.asked]).toEqual([1, 1]);
    });

    it('never asks the index for a category that the provider gives, or that fails otherwise', async () => {
      const index = indexed(films(3));
      const { source, repo } = await setup({ listRefused: index.listRefused });
      source.items.set('20', films(1));
      source.failures.set('listItems:21', fail('PROVIDER_DOWN', 'load-category'));
      expect(await repo.items('movie', '20')).toMatchObject({ data: films(1) });
      expect(await failureOf(repo.items('movie', '21'))).toMatchObject({ code: 'PROVIDER_DOWN' });
      expect(index.asked).toBe(0);
    });

    it('opens a category refused before there was an index, without asking the provider', async () => {
      const index = indexed();
      const storage = createMemoryStorage();
      const { source, repo } = await setup({ storage, listRefused: index.listRefused });
      source.failures.set('listItems:20', tooLarge);
      expect(await failureOf(repo.items('movie', '20'))).toEqual(tooLarge.error);
      await flush();
      index.titles = films(3);
      // A later start of the app.
      const later = await setup({ storage, listRefused: index.listRefused });
      expect(await later.repo.items('movie', '20')).toMatchObject({ data: films(3) });
      expect(later.source.count('listItems')).toBe(0);
      await flush();
      expect(oversizeRows(storage)).toEqual([]);
    });

    it('while the index doesn’t have it: the same refusal, and the marker keeps its time', async () => {
      const index = indexed();
      const { clock, storage, source, repo } = await setup({ listRefused: index.listRefused });
      source.failures.set('listItems:20', tooLarge);
      await failureOf(repo.items('movie', '20'));
      await flush();
      clock.advance(CATALOGUE_TTL_MS.oversize);
      expect(await failureOf(repo.items('movie', '20'))).toEqual(tooLarge.error);
      await flush();
      expect(oversizeRows(storage)).toMatchObject([{ id: '20', seenAt: NOW }]);
      expect([source.count('listItems'), index.asked]).toEqual([1, 2]);
      // 6 h after the refusal, not after the last visit, the provider is asked again.
      clock.advance(1);
      await failureOf(repo.items('movie', '20'));
      expect(source.count('listItems')).toBe(2);
    });

    it('remembers the refusal of a caller that left while the index was read', async () => {
      let isAsked = false;
      const { storage, source, repo } = await setup({
        listRefused: (_kind, _id, { signal }) =>
          new Promise((resolve) => {
            isAsked = true;
            signal?.addEventListener('abort', () => resolve(undefined));
          }),
      });
      source.failures.set('listItems:20', tooLarge);
      const leaving = new AbortController();
      const left = failureOf(repo.items('movie', '20', { signal: leaving.signal }));
      await flush();
      expect(isAsked).toBe(true);
      leaving.abort();
      expect(await left).toMatchObject({ code: 'UNKNOWN' });
      await flush();
      expect(oversizeRows(storage)).toMatchObject([{ id: '20', seenAt: NOW }]);
    });

    it('refreshes a stale list behind: the provider first, then the index', async () => {
      const index = indexed(films(3));
      const { clock, source, repo, events } = await setup({ listRefused: index.listRefused });
      source.failures.set('listItems:20', tooLarge);
      await repo.items('movie', '20');
      clock.advance(CATALOGUE_TTL_MS.items + 1);
      index.titles = films(4);
      expect(await repo.items('movie', '20')).toMatchObject({ data: films(3), stale: true });
      await flush();
      expect(events).toHaveLength(1);
      expect(await repo.items('movie', '20')).toMatchObject({ data: films(4), stale: false });
      expect([source.count('listItems'), index.asked]).toEqual([2, 2]);
    });
  });

  describe('under the device’s current limit (OD-13 item 3, BUG-OVERSIZE-1)', () => {
    /** The transport's streamed count stops just past the limit (CORE-04d). */
    const streamAbort = (limit: number) =>
      fail('CATEGORY_TOO_LARGE', 'load-category', { approxBytes: limit + 65_536 });

    /** A session at `limit` that refused film category `id` with a streamed count. */
    async function refusedUnder(limit: number, id: string, o: Options = {}) {
      const session = await setup({ ...o, maxCategoryBytes: limit });
      session.source.failures.set(`listItems:${id}`, streamAbort(limit));
      expect(await failureOf(session.repo.items('movie', id))).toEqual(streamAbort(limit).error);
      await flush();
      return session;
    }

    it('lets a category refused under 4 MB download at once under 12 MB, and drops its marker', async () => {
      const storage = createMemoryStorage();
      const clock = testClock();
      await refusedUnder(TV_LIMIT, '20', { storage, clock });
      expect(oversizeRows(storage)).toMatchObject([{ id: '20', limitBytes: TV_LIMIT }]);
      clock.advance(HOUR);
      // The same limit in a later session: refused at once, as before.
      const same = await setup({ storage, clock });
      expect(await failureOf(same.repo.items('movie', '20'))).toEqual(streamAbort(TV_LIMIT).error);
      expect(same.source.count('listItems')).toBe(0);
      // A raised limit, well within the 6 h: asked again, and the category fits now.
      const raised = await setup({ storage, clock, maxCategoryBytes: RAISED_LIMIT });
      raised.source.items.set('20', films(3));
      expect(await raised.repo.items('movie', '20')).toMatchObject({
        origin: 'network',
        data: films(3),
      });
      await flush();
      expect(oversizeRows(storage)).toEqual([]);
      expect(await raised.repo.items('movie', '20')).toMatchObject({ origin: 'cache' });
      expect(raised.source.count('listItems')).toBe(1);
    });

    it('marks a category again under the new limit when it still does not fit, and that marker blocks', async () => {
      const storage = createMemoryStorage();
      const clock = testClock();
      await refusedUnder(TV_LIMIT, '20', { storage, clock });
      clock.advance(HOUR);
      const raised = await refusedUnder(RAISED_LIMIT, '20', { storage, clock });
      expect(oversizeRows(storage)).toEqual([
        {
          accountId: ACCOUNT,
          kind: 'movie',
          id: '20',
          seenAt: NOW + HOUR,
          approxBytes: RAISED_LIMIT + 65_536,
          limitBytes: RAISED_LIMIT,
        },
      ]);
      // Refused at once from now on, in this session and the next one at that limit.
      expect(await failureOf(raised.repo.items('movie', '20'))).toEqual(
        streamAbort(RAISED_LIMIT).error,
      );
      const next = await setup({ storage, clock, maxCategoryBytes: RAISED_LIMIT });
      expect(await failureOf(next.repo.items('movie', '20'))).toEqual(
        streamAbort(RAISED_LIMIT).error,
      );
      expect(raised.source.count('listItems')).toBe(1);
      expect(next.source.count('listItems')).toBe(0);
    });

    it('keeps blocking once the limit comes down below the one that refused the category', async () => {
      const storage = createMemoryStorage();
      const refusal = fail('CATEGORY_TOO_LARGE', 'load-category', { approxBytes: 40 * MB });
      const larger = await setup({ storage, maxCategoryBytes: 32 * MB });
      larger.source.failures.set('listItems:20', refusal);
      await failureOf(larger.repo.items('movie', '20'));
      await flush();
      const smaller = await setup({ storage, maxCategoryBytes: RAISED_LIMIT });
      expect(await failureOf(smaller.repo.items('movie', '20'))).toEqual(refusal.error);
      expect(smaller.source.count('listItems')).toBe(0);
    });

    it('does not let a marker written before (without its limit) block once the limit is known', async () => {
      const storage = createMemoryStorage();
      const clock = testClock();
      const { db } = await setup({ storage, clock });
      for (const id of ['20', '21']) {
        await db.put<OversizeRecord>(CACHE_STORES.oversize, {
          accountId: ACCOUNT,
          kind: 'movie',
          id,
          seenAt: NOW,
          approxBytes: TV_LIMIT + 65_536,
        });
      }
      clock.advance(HOUR);
      // A raised limit: asked again, and it fits.
      const raised = await setup({ storage, clock, maxCategoryBytes: RAISED_LIMIT });
      raised.source.items.set('20', films(2));
      expect(await raised.repo.items('movie', '20')).toMatchObject({ origin: 'network' });
      // The same limit: the marker can't tell, so the category is asked once more, and the guard
      // marks it again, with its limit.
      const same = await refusedUnder(TV_LIMIT, '21', { storage, clock });
      expect(same.source.count('listItems')).toBe(1);
      expect(oversizeRows(storage)).toEqual([
        {
          accountId: ACCOUNT,
          kind: 'movie',
          id: '21',
          seenAt: NOW + HOUR,
          approxBytes: TV_LIMIT + 65_536,
          limitBytes: TV_LIMIT,
        },
      ]);
    });

    it('blocks with every fresh marker, as before, when no limit is known', async () => {
      const storage = createMemoryStorage();
      const { db } = await setup({ storage });
      await db.put<OversizeRecord>(CACHE_STORES.oversize, {
        accountId: ACCOUNT,
        kind: 'movie',
        id: '20',
        seenAt: NOW,
      });
      const unknown = await setup({ storage, maxCategoryBytes: null });
      expect(await failureOf(unknown.repo.items('movie', '20'))).toEqual({
        code: 'CATEGORY_TOO_LARGE',
        op: 'load-category',
      });
      expect(unknown.source.count('listItems')).toBe(0);
      unknown.source.failures.set('listItems:21', streamAbort(TV_LIMIT));
      await failureOf(unknown.repo.items('movie', '21'));
      await flush();
      expect(oversizeRows(storage).find((r) => r.id === '21')).toEqual({
        accountId: ACCOUNT,
        kind: 'movie',
        id: '21',
        seenAt: NOW,
        approxBytes: TV_LIMIT + 65_536,
      });
    });

    it('refreshes a stale list behind once the marker that held it back no longer holds', async () => {
      const storage = createMemoryStorage();
      const clock = testClock();
      const tv = await setup({ storage, clock });
      tv.source.items.set('30', films(2));
      await tv.repo.items('movie', '30');
      clock.advance(CATALOGUE_TTL_MS.items + 1);
      tv.source.failures.set('listItems:30', streamAbort(TV_LIMIT));
      await tv.repo.items('movie', '30');
      await flush();
      expect(oversizeRows(storage)).toMatchObject([{ id: '30', limitBytes: TV_LIMIT }]);
      const raised = await setup({ storage, clock, maxCategoryBytes: RAISED_LIMIT });
      raised.source.items.set('30', films(4));
      expect(await raised.repo.items('movie', '30')).toMatchObject({
        origin: 'cache',
        stale: true,
        data: films(2),
      });
      await flush();
      expect(raised.source.count('listItems')).toBe(1);
      expect(raised.events).toEqual([
        { ref: { store: 'items', kind: 'movie', categoryId: '30' }, changed: true },
      ]);
      expect(oversizeRows(storage)).toEqual([]);
      expect(await raised.repo.items('movie', '30')).toMatchObject({
        origin: 'cache',
        stale: false,
        data: films(4),
      });
    });

    it('holds this session’s own marker by the same rule: by its limit, for 6 h', async () => {
      const { clock, storage, source, repo, log } = await setup({ maxCategoryBytes: RAISED_LIMIT });
      storage.quotaBytes = 0;
      // A refusal without a size: the marker holds by the limit it records.
      source.failures.set('listItems:40', fail('CATEGORY_TOO_LARGE', 'load-category'));
      await failureOf(repo.items('live', '40'));
      await flush();
      expect(log.find('oversize marker not stored')).toHaveLength(1);
      expect(oversizeRows(storage)).toEqual([]);
      clock.advance(CATALOGUE_TTL_MS.oversize);
      expect(await failureOf(repo.items('live', '40'))).toEqual({
        code: 'CATEGORY_TOO_LARGE',
        op: 'load-category',
      });
      expect(source.count('listItems')).toBe(1);
      // Expired: asked again.
      clock.advance(1);
      source.failures.clear();
      source.items.set('40', [item('live', '1', 'Example Channel')]);
      expect(await repo.items('live', '40')).toMatchObject({ origin: 'network' });
      expect(source.count('listItems')).toBe(2);
    });
  });
});

describe('details', () => {
  it('caches film and series details 24 h and names them in events', async () => {
    const { clock, source, repo, events } = await setup();
    source.movies.set('11', { id: '11', plot: 'Example plot', tags: [] });
    expect((await repo.movieDetail('11')).data.plot).toBe('Example plot');
    expect(await repo.movieDetail('11')).toMatchObject({ origin: 'cache' });
    await repo.seriesDetail('12');
    clock.advance(CATALOGUE_TTL_MS.details + 1);
    source.movies.set('11', { id: '11', plot: 'Example plot, longer', tags: [] });
    source.series.set('12', { id: '12', seasons: [{ number: 1 }], episodes: [], fetchedAt: 0 });
    await repo.movieDetail('11');
    await repo.seriesDetail('12');
    await flush();
    expect(events).toEqual([
      { ref: { store: 'movie-detail', id: '11' }, changed: true },
      { ref: { store: 'series-detail', id: '12' }, changed: true },
    ]);
  });

  it('rejects details a source does not offer (CORE-04b’s provider)', async () => {
    const source: CatalogueSource = new FakeSource();
    const bare: CatalogueSource = {
      sourceKey: source.sourceKey,
      listCategories: (kind, o) => source.listCategories(kind, o),
      listItems: (kind, id, o) => source.listItems(kind, id, o),
    };
    const { repo } = await setup({ source: bare });
    const unsupported = { code: 'UNKNOWN', op: 'load-detail', details: 'not-supported' };
    expect(await failureOf(repo.movieDetail('1'))).toEqual(unsupported);
    expect(await failureOf(repo.seriesDetail('1'))).toEqual(unsupported);
    expect((await repo.nowNext([item('live', '1')])).size).toBe(0);
  });

  it('refreshes series details first when they are older than maxAgeMs (US-36 AC2)', async () => {
    const { clock, source, repo, log } = await setup();
    const maxAgeMs = 6 * 3_600_000;
    await repo.seriesDetail('50');
    clock.advance(maxAgeMs);
    expect(await repo.seriesDetail('50', { maxAgeMs })).toMatchObject({ origin: 'cache' });
    clock.advance(1);
    expect(await repo.seriesDetail('50', { maxAgeMs })).toMatchObject({
      origin: 'network',
      stale: false,
    });
    expect(source.calls[1]?.opts?.priority).toBeUndefined();
    await flush();
    // When the refresh fails, the saved copy is used, marked stale.
    clock.advance(maxAgeMs + 1);
    source.failures.set('getSeriesDetail', fail('PROVIDER_UNREACHABLE', 'load-detail'));
    expect(await repo.seriesDetail('50', { maxAgeMs })).toMatchObject({
      origin: 'cache',
      stale: true,
      fetchedAt: NOW + maxAgeMs + 1,
    });
    expect(log.find('refresh failed')).toHaveLength(1);
    // A caller that leaves still gets its abort.
    source.holding = true;
    const screen = new AbortController();
    const leaving = repo.seriesDetail('50', { maxAgeMs, signal: screen.signal });
    await flush();
    screen.abort();
    expect(await failureOf(leaving)).toEqual({ code: 'UNKNOWN', op: 'load-detail' });
  });
});

describe('50 MB per source, least recently used first (US-55 AC5)', () => {
  const entryBytes = JSON.stringify(films(10)).length;

  it('evicts the source’s least recently used entries across its accounts, never another source’s', async () => {
    const storage = createMemoryStorage();
    const clock = testClock();
    const budgetBytes = entryBytes * 3;
    const a = await setup({ storage, clock, budgetBytes });
    const b = await setup({ storage, clock, budgetBytes, accountId: OTHER_ACCOUNT });
    const elsewhere = await setup({
      storage,
      clock,
      budgetBytes,
      accountId: THIRD_ACCOUNT,
      source: new FakeSource(OTHER_SOURCE_KEY),
    });
    for (const repo of [a, b, elsewhere])
      for (const id of ['1', '2', '3', '4']) repo.source.items.set(id, films(10));
    await elsewhere.repo.items('movie', '1');
    for (const id of ['1', '2', '3']) {
      clock.advance(MINUTE);
      await a.repo.items('movie', id);
      await flush();
    }
    // Reading 1 makes 2 the least recently used.
    clock.advance(MINUTE);
    await a.repo.items('movie', '1');
    await flush();
    clock.advance(MINUTE);
    await b.repo.items('movie', '4');
    await flush();
    const kept = usageRows(storage).map(
      (r) =>
        `${r.sourceKey === OTHER_SOURCE_KEY ? 'other' : r.accountId === ACCOUNT ? 'a' : 'b'}:${r.id}`,
    );
    expect(kept.sort()).toEqual(['a:1', 'a:3', 'b:4', 'other:1']);
    expect(ids(storage, CACHE_STORES.items).sort()).toEqual(['1', '1', '3', '4']);
    expect(b.log.find('over budget')).toMatchObject([
      { level: 'info', fields: { evicted: 1, totalBytes: entryBytes * 3, budgetBytes } },
    ]);
    // An evicted entry is a miss again.
    await a.repo.items('movie', '2');
    expect(a.source.count('listItems', '2')).toBe(2);
  });

  it('keeps the entry just written even when it alone is over the budget', async () => {
    const { storage, source, repo } = await setup({ budgetBytes: 10 });
    source.items.set('1', films(10));
    source.items.set('2', films(10));
    await repo.items('movie', '1');
    await flush();
    await repo.items('movie', '2');
    await flush();
    expect(ids(storage, CACHE_STORES.items)).toEqual(['2']);
  });
});

describe('quota (ADR-0007 §4, 03 §6.5)', () => {
  const used = (storage: MemoryStorage): number =>
    Object.values(CACHE_STORES).reduce(
      (sum, store) =>
        sum +
        storage
          .rows('salon-cache', store)
          .reduce<number>((n, row) => n + JSON.stringify(row).length, 0),
      0,
    );

  it('on STORAGE_FULL evicts 25 % of the cache, least recently used first, and retries once', async () => {
    const { clock, storage, source, repo, log } = await setup();
    for (const id of ['1', '2', '3', '4', '5']) source.items.set(id, films(10, Number(id) * 100));
    for (const id of ['1', '2', '3', '4']) {
      clock.advance(MINUTE);
      await repo.items('movie', id);
      await flush();
    }
    const entry = JSON.stringify(films(10, 100)).length;
    storage.quotaBytes = used(storage) + entry / 2;
    await repo.items('movie', '5');
    await flush();
    expect(log.find('storage full')).toMatchObject([
      { level: 'info', fields: { code: 'STORAGE_FULL', op: 'load-category', evicted: 1 } },
    ]);
    expect(ids(storage, CACHE_STORES.items)).toEqual(['2', '3', '4', '5']);
    expect(log.find('kept in memory')).toEqual([]);
  });

  it('keeps the data in memory for the session when storage stays full, and reports it', async () => {
    const { clock, storage, source, repo, log, events } = await setup();
    storage.quotaBytes = 0;
    source.categories.set('live', [category('live', '1', 'Example')]);
    expect(await repo.categories('live')).toMatchObject({ origin: 'network' });
    await flush();
    expect(log.find('kept in memory')).toEqual([
      {
        level: 'warn',
        message: 'catalogue cache write failed: kept in memory',
        fields: { code: 'STORAGE_FULL', op: 'load-categories', store: 'categories', kind: 'live' },
      },
    ]);
    expect(await repo.categories('live')).toMatchObject({ origin: 'cache', stale: false });
    expect(source.count('listCategories')).toBe(1);
    // Stale in memory, refreshed with other data: still emitted, still in memory.
    clock.advance(CATALOGUE_TTL_MS.categories + 1);
    source.categories.set('live', [category('live', '1', 'Example renamed')]);
    await repo.categories('live');
    await flush();
    expect(events).toEqual([{ ref: { store: 'categories', kind: 'live' }, changed: true }]);
    expect((await repo.categories('live')).data[0]?.name).toBe('Example renamed');
    // Room again: the next write lands in storage and leaves memory.
    storage.quotaBytes = undefined;
    await repo.categories('live', { forceRefresh: true });
    await flush();
    expect(storage.rows('salon-cache', CACHE_STORES.categories)).toHaveLength(1);
  });

  // Four bulky lists, about 18 MB in all: 1.7 to 3.1 s in ten full runs at a load average of 7 to
  // 10, near Vitest's 5 s default (CHORE-FLAKE-9). Same data, more time allowed.
  it('keeps at most 8 MB in memory, dropping the oldest entry', async () => {
    const { storage, source, repo } = await setup();
    storage.quotaBytes = 0;
    // About 3 MB each, and 9 MB.
    for (const id of ['1', '2', '3']) source.items.set(id, bulky(1_500, 1_000));
    source.items.set('huge', bulky(4_500, 1_000));
    for (const id of ['1', '2', '3', 'huge']) await repo.items('movie', id);
    await flush();
    await repo.items('movie', '2');
    await repo.items('movie', '3');
    await repo.items('movie', 'huge');
    expect(source.count('listItems', '2')).toBe(1);
    expect(source.count('listItems', '3')).toBe(1);
    // Over 8 MB on its own: never kept. And 1 was dropped to make room for 3.
    expect(source.count('listItems', 'huge')).toBe(2);
    await repo.items('movie', '1');
    expect(source.count('listItems', '1')).toBe(2);
  }, 30_000);

  it('treats a failed cache read as a miss and logs it', async () => {
    const { storage, source, repo, log } = await setup();
    await repo.categories('movie');
    await flush();
    storage.failReads = true;
    expect(await repo.categories('movie')).toMatchObject({ origin: 'network' });
    expect(source.count('listCategories')).toBe(2);
    expect(log.find('cache read failed')[0]?.fields).toEqual({
      code: 'UNKNOWN',
      op: 'load-categories',
      store: 'categories',
    });
  });
});

describe('clear', () => {
  it('“account” removes this account’s entries, markers and answers only', async () => {
    const storage = createMemoryStorage();
    const mine = await setup({ storage });
    const theirs = await setup({ storage, accountId: OTHER_ACCOUNT });
    await mine.repo.categories('movie');
    await mine.repo.items('movie', '1');
    mine.source.failures.set('listItems:2', fail('CATEGORY_TOO_LARGE', 'load-category'));
    await failureOf(mine.repo.items('movie', '2'));
    await mine.repo.nowNext([item('live', '5')]);
    await theirs.repo.items('movie', '1');
    await flush();
    await mine.repo.clear('account');
    expect(usageRows(storage).map((r) => r.accountId)).toEqual([OTHER_ACCOUNT]);
    expect(storage.rows('salon-cache', CACHE_STORES.oversize)).toEqual([]);
    expect(storage.rows('salon-cache', CACHE_STORES.categories)).toEqual([]);
    await failureOf(mine.repo.items('movie', '2'));
    await mine.repo.nowNext([item('live', '5')]);
    expect(mine.source.count('listItems', '2')).toBe(2);
    expect(mine.source.count('getNowNext')).toBe(2);
  });

  it('“all” removes every oversize marker, stored or only in this session (US-53 Clear catalogue cache)', async () => {
    const storage = createMemoryStorage();
    const mine = await setup({ storage });
    const theirs = await setup({ storage, accountId: OTHER_ACCOUNT });
    const tooLarge = fail('CATEGORY_TOO_LARGE', 'load-category');
    theirs.source.failures.set('listItems', tooLarge);
    await failureOf(theirs.repo.items('movie', '3'));
    mine.source.failures.set('listItems', tooLarge);
    await failureOf(mine.repo.items('movie', '2'));
    await flush();
    expect(oversizeRows(storage)).toHaveLength(2);
    // Storage refuses this one: the marker stays in this session only.
    storage.quotaBytes = 0;
    await failureOf(mine.repo.items('series', '4'));
    await flush();
    storage.quotaBytes = undefined;
    expect(oversizeRows(storage)).toHaveLength(2);
    await mine.repo.clear('all');
    expect(oversizeRows(storage)).toEqual([]);
    mine.source.failures.clear();
    expect(await mine.repo.items('movie', '2')).toMatchObject({ origin: 'network' });
    expect(await mine.repo.items('series', '4')).toMatchObject({ origin: 'network' });
    // The other account's marker went too: its next session asks again.
    const later = await setup({ storage, accountId: OTHER_ACCOUNT });
    expect(await later.repo.items('movie', '3')).toMatchObject({ origin: 'network' });
  });

  it('“all” empties every store', async () => {
    const storage = createMemoryStorage();
    const mine = await setup({ storage });
    const theirs = await setup({ storage, accountId: OTHER_ACCOUNT });
    await mine.repo.items('live', '1');
    await theirs.repo.movieDetail('2');
    await flush();
    await mine.repo.clear('all');
    for (const store of Object.values(CACHE_STORES))
      expect(storage.rows('salon-cache', store)).toEqual([]);
  });

  it('stores nothing from work started before it', async () => {
    const { storage, source, repo, events } = await setup();
    source.holding = true;
    const pending = repo.items('movie', '1');
    const tooLarge = repo.items('movie', '2');
    await flush();
    await repo.clear('account');
    source.failures.set('listItems:2', fail('CATEGORY_TOO_LARGE', 'load-category'));
    source.release();
    expect(await pending).toMatchObject({ origin: 'network' });
    await failureOf(tooLarge);
    await flush();
    expect(usageRows(storage)).toEqual([]);
    expect(storage.rows('salon-cache', CACHE_STORES.oversize)).toEqual([]);
    expect(events).toEqual([]);
  });

  it('rejects with op clear-cache when storage fails', async () => {
    const { db, repo } = await setup();
    db.close();
    expect(await failureOf(repo.clear('all'))).toEqual({
      code: 'UNKNOWN',
      op: 'clear-cache',
      details: 'IndexedDB connection closed',
    });
  });
});

describe('onRevalidated', () => {
  it('follows the store rules: unsubscribe at once and twice, a throwing listener logged', async () => {
    const { clock, source, repo, log } = await setup();
    const seen: string[] = [];
    let offB = (): void => undefined;
    const offA = repo.onRevalidated(() => {
      seen.push('a');
      offB();
    });
    offB = repo.onRevalidated(() => seen.push('b'));
    repo.onRevalidated(() => {
      throw new Error('listener bug');
    });
    const offD = repo.onRevalidated(() => seen.push('d'));
    await repo.categories('movie');
    clock.advance(CATALOGUE_TTL_MS.categories + 1);
    source.categories.set('movie', [category('movie', '1', 'Example')]);
    await repo.categories('movie');
    await flush();
    expect(seen).toEqual(['a', 'd']);
    expect(log.find('listener threw')).toEqual([
      { level: 'warn', message: 'a revalidation listener threw', fields: { store: 'categories' } },
    ]);
    offA();
    offA();
    offD();
  });
});

describe('dispose', () => {
  it('aborts every request, ends the listeners and refuses later calls', async () => {
    const { clock, source, repo, log, events } = await setup();
    await repo.items('movie', '1');
    clock.advance(CATALOGUE_TTL_MS.items + 1);
    source.holding = true;
    const pending = repo.items('movie', '2');
    await repo.items('movie', '1');
    await flush();
    repo.dispose();
    repo.dispose();
    expect(source.calls.slice(1).map((c) => c.opts?.signal?.aborted)).toEqual([true, true]);
    expect(await failureOf(pending)).toEqual({ code: 'UNKNOWN', op: 'load-category' });
    await flush();
    expect(log.find('revalidation failed')).toEqual([]);
    expect(events).toEqual([]);
    expect(await failureOf(repo.categories('live'))).toMatchObject({ op: 'load-categories' });
    expect(await failureOf(repo.nowNext([]))).toMatchObject({ op: 'load-epg' });
    expect(await failureOf(repo.clear('all'))).toMatchObject({ op: 'clear-cache' });
    expect(repo.onRevalidated(() => undefined)).toBeTypeOf('function');
  });
});
