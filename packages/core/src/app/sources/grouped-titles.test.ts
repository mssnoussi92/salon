// The grouped film and series rails (CORE-19f; ADR-0020 §11.1 to §11.3; OD-15 item 1; PRD US-69
// AC3, AC7, AC8). Over the real data runtime, the pool, AccountsView, a real salon-library and
// QA-02b's catalogues, as grouped-live.test.ts: account 1 has catalogue a and is in use, 2 has b, 3
// has c. What the rail shares with grouped Live TV's (turns, partial answers, replaces, more
// accounts than the pool keeps sessions) is tested there: it is the same code
// (./grouped-lists.ts). Placeholders only (AGENTS.md rule 2).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { failureOf, flush, NOW } from '../../data/catalogue.test-support.ts';
import { fail, type ItemSummary, type SourcePrefs } from '../../domain/index.ts';
import { HOUR } from '../accounts/accounts.test-support.ts';
import { librarySnapshotOf } from '../library/snapshot.ts';
import { EXPIRED } from './finder.test-support.ts';
import {
  notesIn,
  railOf,
  setupGrouped,
  type GroupedSetup,
  type TestGrouped,
} from './grouped-live.test-support.ts';
import { entryHolding } from './grouping.ts';
import { deferred } from './sources.test-support.ts';
import type { CategoryGroup, CategoryGroupMember, GroupedTitles, TitleKind } from './types.ts';

interface FixtureCategory {
  readonly id: number;
  readonly name: string;
  readonly items: readonly { readonly id: number; readonly name: string }[];
}
interface FixtureCatalogue {
  readonly vod: readonly FixtureCategory[];
  readonly series: readonly FixtureCategory[];
}
interface Fixtures {
  readonly MOCK_ACCOUNT_CATALOGUES: Readonly<Record<'a' | 'b' | 'c', FixtureCatalogue>>;
  readonly accountAnswer: (
    catalogue: FixtureCatalogue,
    action: string,
    params: Readonly<Record<string, string | undefined>>,
    now: number,
  ) => unknown;
}

let fixtures: Fixtures;
let current: TestGrouped | undefined;
let catalogues: Map<number, FixtureCatalogue>;

beforeAll(async () => {
  fixtures = await vi.importActual<Fixtures>('../../../../test-fixtures/accounts/index.ts');
});

afterEach(() => {
  // Non-negotiable 5: no request of any spec listed a whole catalogue.
  const whole = current?.transport.requests.some((request) => request.whole) ?? false;
  current?.close();
  current = undefined;
  if (whole) throw new Error('a whole catalogue was listed');
});

interface Setup extends Omit<GroupedSetup, 'answer'> {
  /** More film categories after account `n`'s own. */
  readonly films?: Readonly<Record<number, readonly FixtureCategory[]>>;
  /** The films every panel flags adult, by ID. */
  readonly flagged?: readonly string[];
}

/** Accounts on one server have its catalogue. */
async function setup({ films, flagged = [], ...o }: Setup = {}): Promise<TestGrouped> {
  const { a, b, c } = fixtures.MOCK_ACCOUNT_CATALOGUES;
  catalogues = new Map(
    [a, b, c].map((catalogue, i) => [
      i + 1,
      { ...catalogue, vod: [...catalogue.vod, ...(films?.[i + 1] ?? [])] },
    ]),
  );
  current = await setupGrouped({
    answer: (n, action, params, now) => {
      const catalogue = catalogues.get(o.sharing?.[n] ?? n);
      if (catalogue === undefined) return undefined;
      const answer = fixtures.accountAnswer(catalogue, action, params, now);
      if (action !== 'get_vod_streams' || !Array.isArray(answer)) return answer;
      return answer.map((one: Readonly<Record<string, unknown>>) =>
        flagged.includes(String(one['stream_id'])) ? { ...one, is_adult: '1' } : one,
      );
    },
    ...o,
  });
  return current;
}

/** The entry that holds account `n`'s category, read from the rail now. */
async function entry(
  t: TestGrouped,
  titles: GroupedTitles,
  n: number,
  categoryId: string,
): Promise<CategoryGroup> {
  const found = entryHolding((await titles.rail()).groups, t.id(n), categoryId);
  if (found === undefined) throw new Error(`no entry holds ${String(n)}:${categoryId}`);
  return found;
}

/** A member as `<n>:<categoryId>`. */
const memberIn = (t: TestGrouped, { accountId, category }: CategoryGroupMember): string =>
  `${String(t.number(accountId))}:${category.id}`;

/** The source switch's rows as a screen writes them, the one shown marked. */
const switchOf = (titles: GroupedTitles, group: CategoryGroup): string[] =>
  titles.sources(group).map(({ nickname, category, shown }) => {
    const row = category === undefined ? nickname : `${nickname} · ${category}`;
    return shown ? `✓ ${row}` : row;
  });

const idsOf = (items: readonly ItemSummary[]): string[] => items.map(({ id }) => id);

const prefsOf = (t: Parameters<NonNullable<GroupedSetup['seed']>>[0], n: number): SourcePrefs => ({
  libraryKey: t.key(n),
  sort: {},
  showAdult: false,
  updatedAt: NOW,
});

const FILMS = 'FR | Example Films: 1:6140 2:6240 3:6340';
const RAILS: Readonly<Record<TitleKind, readonly string[]>> = {
  movie: [
    FILMS,
    'Example Films [مترجم]: 1:6141 3:6342',
    'EN | Example Movies: 1:6142 2:6242',
    'أفلام مثال عربية: 1:6143 3:6343',
    // Only account 3 has it.
    'France Example Films: 3:6341',
  ],
  series: ['FR | Example Séries: 1:6170 2:6270 3:6370', 'EN | Example Series: 1:6171 2:6271'],
};
/** b writes its films twice: two names that fold the same. */
const TWICE: FixtureCategory = {
  id: 6245,
  name: 'FR: EXAMPLE FILMS',
  items: [{ id: 624501, name: 'Example Autre Film' }],
};
const ADULT: FixtureCategory = {
  id: 6149,
  name: 'Example 18+',
  items: [{ id: 614901, name: 'Example Night' }],
};

describe('the rail (ADR-0020 §11.1, by §4.2 to §4.4)', () => {
  it.each(['movie', 'series'] as const)(
    '%s, three accounts: one entry per category key, the account in use first, one list each',
    async (kind) => {
      const t = await setup();
      const rail = await t.titles[kind].rail();
      expect(railOf(t, rail)).toEqual(RAILS[kind]);
      expect(rail.notes).toEqual([]);
      const list = kind === 'movie' ? 'get_vod_categories' : 'get_series_categories';
      // No film list, no series list, and nothing for the other sections.
      expect(t.transport.requests.map(({ n, call }) => [n, call])).toEqual([
        [2, list],
        [3, list],
      ]);
    },
  );

  it('an account’s own categories, as the rail read them, the hidden ones too: no read of their own', async () => {
    const t = await setup();
    const { movie } = t.titles;
    const own = (n: number): string[] => movie.categories(t.id(n)).map(({ id }) => id);
    expect(own(2)).toEqual([]);
    await movie.hide(await entry(t, movie, 2, '6242'));
    const asked = t.transport.requests.length;
    expect((await movie.rail()).groups.flatMap(({ members }) => members)).not.toHaveLength(0);
    expect(own(2)).toEqual(['6240', '6242']);
    expect(own(3)).toEqual(expect.arrayContaining(['6340', '6341', '6342', '6343']));
    expect(t.transport.requests).toHaveLength(asked);
  });

  it('two accounts; with the other one in use its order and its names lead', async () => {
    const t = await setup({ accounts: [1, 3] });
    expect(railOf(t, await t.titles.movie.rail())).toEqual([
      'FR | Example Films: 1:6140 3:6340',
      'Example Films [مترجم]: 1:6141 3:6342',
      'EN | Example Movies: 1:6142',
      'أفلام مثال عربية: 1:6143 3:6343',
      'France Example Films: 3:6341',
    ]);
    t.use(3);
    expect(railOf(t, await t.titles.movie.rail())).toEqual([
      'FR | EXAMPLE FILMS: 3:6340 1:6140',
      'France Example Films: 3:6341',
      'Example Films [مترجم]: 3:6342 1:6141',
      'افلام مثال عربيه: 3:6343 1:6143',
      'EN | Example Movies: 1:6142',
    ]);
  });

  it('two categories of one account with one key are two members; one with no key stands alone', async () => {
    const t = await setup({ films: { 1: [{ id: 6148, name: '|||', items: [] }], 2: [TWICE] } });
    const names = railOf(t, await t.titles.movie.rail());
    expect(names[0]).toBe('FR | Example Films: 1:6140 2:6240 2:6245 3:6340');
    expect(names[4]).toBe('|||: 1:6148');
  });

  it("each member under its own library's choices of that kind; an entry shows when one does", async () => {
    const t = await setup({
      seed: async (s) => {
        // On c's server: Arabic off. On a's: its French films hidden by hand.
        await s.library.repo.setSourcePrefs({
          ...prefsOf(s, 3),
          contentLanguages: { fr: true, ar: false, en: true, sub: true },
        });
        await s.library.repo.setCategoryPref({
          kind: 'movie',
          reason: 'user',
          updatedAt: NOW,
          libraryKey: s.key(1),
          categoryId: '6140',
          visibility: 'hide',
          nameSnapshot: 'fr example films',
        });
      },
    });
    expect(railOf(t, await t.titles.movie.rail())).toEqual([
      // The entry keeps the place of the account in use's, but not its name.
      'French Example Films: (1:6140) 2:6240 3:6340',
      ...RAILS.movie.slice(1, 3),
      'أفلام مثال عربية: 1:6143 (3:6343)',
      'France Example Films: 3:6341',
    ]);
    expect(railOf(t, await t.titles.series.rail())).toEqual(RAILS.series);
  });

  it('an account that is out has no category in it; one that is down is a note, the others show', async () => {
    const t = await setup({ statuses: { 3: EXPIRED } });
    t.transport.failing.add('2:get_vod_categories');
    const rail = await t.titles.movie.rail();
    expect(railOf(t, rail)).toEqual([
      'FR | Example Films: 1:6140',
      'Example Films [مترجم]: 1:6141',
      'EN | Example Movies: 1:6142',
      'أفلام مثال عربية: 1:6143',
    ]);
    expect(notesIn(t, rail)).toEqual(['2:PROVIDER_DOWN']);
    expect(t.sent(3)).toEqual([]);
  });

  it.each<[string, Setup]>([
    ['one saved account', { accounts: [1] }],
    ['two saved accounts of which one takes part', { accounts: [1, 2], statuses: { 2: EXPIRED } }],
  ])('%s: not grouped, and the lists are that account’s as they were', async (_, o) => {
    const t = await setup(o);
    // What the screens read: they keep CatalogueService, and nothing here asks for anything.
    expect(t.view.together.get()).toBe(false);
    expect(t.holds).toEqual([]);
    expect(t.transport.requests).toEqual([]);
    for (const kind of ['movie', 'series'] as const) {
      const { data } = await t.client.catalogue(t.id(1)).categories(kind);
      const { groups } = await t.titles[kind].rail();
      expect(groups.map((group) => t.titles[kind].shown(group).category)).toEqual(
        t.languages.visibleCategories(kind, data),
      );
      expect(groups.map((group) => t.titles[kind].sources(group).length)).toEqual(
        groups.map(() => 1),
      );
    }
  });
});

describe('one account’s category at a time (ADR-0020 §11.2; non-negotiable 5)', () => {
  it("shows the account in use's member, else the first; reads that one list and no other", async () => {
    const t = await setup();
    const { movie } = t.titles;
    const films = await entry(t, movie, 2, '6240');
    expect(memberIn(t, movie.shown(films))).toBe('1:6140');
    const only = await entry(t, movie, 3, '6341');
    expect(memberIn(t, movie.shown(only))).toBe('3:6341');
    t.clear();
    expect(idsOf(await movie.items(movie.shown(films)))).toEqual([
      '614001',
      '614002',
      '614003',
      '614004',
      '614005',
    ]);
    expect(t.transport.requests.map(({ n, call, priority }) => [n, call, priority])).toEqual([
      [1, 'get_vod_streams:6140', 'visible'],
    ]);
    expect(t.holds).toEqual(['hold:lookup:1', 'release:1']);
    t.clear();
    await movie.items(movie.shown(only), { priority: 'user' });
    expect(t.transport.requests.map(({ n, call, priority }) => [n, call, priority])).toEqual([
      [3, 'get_vod_streams:6341', 'user'],
    ]);
  });

  it('a chosen member is read alone, and remembered for its entry when the rail is read again', async () => {
    const t = await setup();
    const { movie, series } = t.titles;
    const films = await entry(t, movie, 1, '6140');
    t.clear();
    expect(memberIn(t, movie.choose(films, t.id(3), '6340'))).toBe('3:6340');
    // Choosing asks for nothing by itself.
    expect(t.holds).toEqual([]);
    expect(idsOf(await movie.items(movie.shown(films)))).toEqual(['634001', '634002']);
    expect(t.transport.requests.map(({ n, call }) => [n, call])).toEqual([
      [3, 'get_vod_streams:6340'],
    ]);

    // Another entry, another section, and another account in use: each keeps its own.
    expect(memberIn(t, movie.shown(await entry(t, movie, 1, '6142')))).toBe('1:6142');
    expect(memberIn(t, series.shown(await entry(t, series, 1, '6170')))).toBe('1:6170');
    t.use(2);
    expect(memberIn(t, movie.shown(await entry(t, movie, 1, '6140')))).toBe('3:6340');
    expect(memberIn(t, movie.shown(await entry(t, movie, 1, '6142')))).toBe('2:6242');
  });

  it('what isn’t a visible member is never chosen; one that leaves gives way to the first', async () => {
    const t = await setup();
    const { movie } = t.titles;
    const films = await entry(t, movie, 1, '6140');
    movie.choose(films, t.id(2), '6240');
    // The same ID in another account, and a category of another entry.
    expect(memberIn(t, movie.choose(films, t.id(3), '6240'))).toBe('2:6240');
    expect(memberIn(t, movie.choose(films, t.id(3), '6341'))).toBe('2:6240');

    await t.choices.of(t.key(2)).setOverride('movie', movie.shown(films).category, 'hide');
    const now = await entry(t, movie, 1, '6140');
    expect(memberIn(t, movie.shown(now))).toBe('1:6140');
    expect(memberIn(t, movie.choose(now, t.id(2), '6240'))).toBe('1:6140');
    expect(switchOf(movie, now)).toEqual(['✓ Example 1', 'Example 3']);
  });

  it('a choice is forgotten when the view leaves "All accounts" (§9.8)', async () => {
    const t = await setup();
    const { movie } = t.titles;
    const films = await entry(t, movie, 1, '6140');
    movie.choose(films, t.id(2), '6240');
    await t.view.setView('one');
    await t.view.setView('all');
    expect(memberIn(t, movie.shown(films))).toBe('1:6140');
  });

  it('the source switch: each account that has the category, by its nickname; its category’s name when it has two', async () => {
    const t = await setup({ films: { 2: [TWICE] } });
    const { movie } = t.titles;
    const films = await entry(t, movie, 1, '6140');
    expect(switchOf(movie, films)).toEqual([
      '✓ Example 1',
      'Example 2 · French Example Films',
      'Example 2 · FR: EXAMPLE FILMS',
      'Example 3',
    ]);
    movie.choose(films, t.id(2), '6245');
    expect(switchOf(movie, films)[2]).toBe('✓ Example 2 · FR: EXAMPLE FILMS');
    expect(idsOf(await movie.items(movie.shown(films)))).toEqual(['624501']);
    // Only account 3 has it: named, with nothing to choose.
    expect(switchOf(movie, await entry(t, movie, 3, '6341'))).toEqual(['✓ Example 3']);
  });

  it('a category too big for this device rejects, as the plain grid; another account’s still opens', async () => {
    const t = await setup();
    const { movie } = t.titles;
    const films = await entry(t, movie, 1, '6140');
    t.transport.tooLarge.add('1:6140');
    expect(await failureOf(movie.items(movie.shown(films)))).toMatchObject({
      code: 'CATEGORY_TOO_LARGE',
      op: 'load-category',
    });
    expect(await movie.items(movie.choose(films, t.id(2), '6240'))).toHaveLength(5);
  });

  it('an abort: the list is dropped and its hold let go', async () => {
    const t = await setup();
    const { movie } = t.titles;
    const films = await entry(t, movie, 1, '6140');
    t.clear();
    t.transport.holding = true;
    const away = new AbortController();
    const left = failureOf(
      movie.items(movie.choose(films, t.id(2), '6240'), { signal: away.signal }),
    );
    await flush();
    away.abort();
    expect(await left).toMatchObject({ code: 'UNKNOWN', op: 'load-category' });
    await flush();
    expect(t.transport.requests.map(({ n, aborted }) => [n, aborted])).toEqual([[2, true]]);
    expect(t.holds).toEqual(['hold:lookup:2', 'release:2']);
  });

  it('adult: a category shows with its own server’s switch and marks its films; a flagged film hides without it', async () => {
    const t = await setup({
      accounts: [1, 2],
      seed: (s) => s.library.repo.setSourcePrefs({ ...prefsOf(s, 2), showAdult: true }),
      films: { 1: [ADULT], 2: [{ ...ADULT, id: 6249, items: [{ id: 624901, name: 'Night' }] }] },
      flagged: ['614001', '624001'],
    });
    const { movie } = t.titles;
    const adult = await entry(t, movie, 2, '6249');
    expect(railOf(t, { groups: [adult], notes: [] })).toEqual(['Example 18+: (1:6149) 2:6249']);
    expect(memberIn(t, movie.shown(adult))).toBe('2:6249');
    expect(await movie.items(movie.shown(adult))).toMatchObject([{ id: '624901', adult: true }]);

    const films = await entry(t, movie, 1, '6140');
    expect(idsOf(await movie.items(movie.shown(films)))).not.toContain('614001');
    const others = await movie.items(movie.choose(films, t.id(2), '6240'));
    expect(others[0]).toMatchObject({ id: '624001', adult: true });
  });
});

describe('Favourites (ADR-0020 §11.1, §10.2, §10.4)', () => {
  const title = (kind: TitleKind, id: string, more: Partial<ItemSummary> = {}): ItemSummary => ({
    kind,
    id,
    name: `Example ${id}`,
    title: `Example ${id}`,
    categoryIds: [],
    ...more,
  });
  /** What accounts starred before the app starts, in the order they were added. */
  const starred =
    (...items: readonly (readonly [number, ItemSummary])[]): NonNullable<GroupedSetup['seed']> =>
    async ({ library, key }) => {
      for (const [n, item] of items) {
        await library.repo.setFavourite(
          librarySnapshotOf(key(n), item, { langTags: ['fr'] }),
          true,
        );
        library.clock.advance(1);
      }
    };
  const favouritesIn = async (t: TestGrouped, kind: TitleKind): Promise<string[]> =>
    (await t.titles[kind].favourites()).map(
      ({ accountId, item }) => `${String(t.number(accountId))}:${item.id}`,
    );

  it('every library’s by the date they were added, not merged, each with the account its card opens; no request', async () => {
    const t = await setup({
      seed: starred(
        [2, title('movie', '624001')],
        [1, title('movie', '614001')],
        [3, title('series', '637001')],
        [2, title('movie', '624002')],
        [3, title('movie', '634001')],
        [1, title('series', '617001')],
      ),
    });
    expect(await favouritesIn(t, 'movie')).toEqual([
      '2:624001',
      '1:614001',
      '2:624002',
      '3:634001',
    ]);
    expect(await favouritesIn(t, 'series')).toEqual(['3:637001', '1:617001']);
    expect((await t.titles.movie.favourites())[0]).toEqual({
      accountId: t.id(2),
      libraryKey: t.key(2),
      item: title('movie', '624001'),
      itemKey: `${t.key(2)}|movie|624001`,
      langHint: ['fr'],
    });
    expect(t.transport.requests).toEqual([]);
    expect(t.holds).toEqual([]);
  });

  it('a server two accounts share is read once and opens from the one in use on it, else the first; an account out gives none', async () => {
    const t = await setup({
      sharing: { 3: 2 },
      seed: starred([2, title('movie', '624001')], [1, title('movie', '614001')]),
    });
    const read = vi.spyOn(t.library.repo, 'favourites');
    expect(await favouritesIn(t, 'movie')).toEqual(['2:624001', '1:614001']);
    expect(read.mock.calls).toEqual([[t.key(2), 'movie']]);
    t.use(3);
    expect(await favouritesIn(t, 'movie')).toEqual(['3:624001', '1:614001']);
    t.views.update((views) =>
      views.map((view) => (view.id === t.id(1) ? { ...view, status: EXPIRED } : view)),
    );
    expect(await favouritesIn(t, 'movie')).toEqual(['3:624001']);
  });

  it('each under its own library’s choices; a library that can’t be read gives none', async () => {
    const t = await setup({
      seed: async (s) => {
        await starred(
          [1, title('movie', '614901', { adult: true })],
          [2, title('movie', '624901', { adult: true })],
          [3, title('movie', '634001')],
        )(s);
        await s.library.repo.setSourcePrefs({ ...prefsOf(s, 2), showAdult: true });
        const stored = s.library.repo.favourites.bind(s.library.repo);
        vi.spyOn(s.library.repo, 'favourites').mockImplementation((key, kind) =>
          key === s.key(3)
            ? Promise.reject(fail('STORAGE_LOST', 'load-library'))
            : stored(key, kind),
        );
      },
    });
    expect(await favouritesIn(t, 'movie')).toEqual(['2:624901']);
    expect(t.log.lines.map(({ fields }) => fields)).toEqual([{ code: 'STORAGE_LOST' }]);
  });

  it.each(['movie', 'series'] as const)(
    'a %s of another server starred, then cleared, by another service: said and shown, nothing read again',
    async (kind) => {
      const t = await setup({
        seed: starred([2, title('movie', '624002')], [2, title('series', '627002')]),
      });
      const before = await favouritesIn(t, kind);
      await t.titles.series.favourites();
      await t.titles.movie.favourites();
      const read = vi.spyOn(t.library.repo, 'favourites');
      const seen: string[] = [];
      t.titles.movie.onChanged(({ what }) => seen.push(`movie ${what}`));
      t.titles.series.onChanged(({ what }) => seen.push(`series ${what}`));
      t.grouped.onChanged(({ what }) => seen.push(`live ${what}`));
      // Its page stars it through the app's LibraryService (CORE-11c).
      const item = librarySnapshotOf(t.key(2), title(kind, '629001'), {});
      await t.app.setFavourite(item, true);
      await flush();
      expect(seen).toEqual([`${kind} favourites`]);
      expect(await favouritesIn(t, kind)).toEqual([...before, '2:629001']);
      await t.app.setFavourite(item, false);
      await flush();
      expect(seen).toEqual([`${kind} favourites`, `${kind} favourites`]);
      expect(await favouritesIn(t, kind)).toEqual(before);
      expect(read).not.toHaveBeenCalled();
    },
  );

  it('a star stored while the library is being read is in the first answer', async () => {
    const t = await setup({ accounts: [1, 2] });
    const answered = deferred<void>();
    const read = t.library.repo.favourites.bind(t.library.repo);
    vi.spyOn(t.library.repo, 'favourites').mockImplementation(async (key, kind) => {
      const found = await read(key, kind);
      await answered.promise;
      return found;
    });
    const asked = favouritesIn(t, 'movie');
    await flush();
    await t.app.setFavourite(librarySnapshotOf(t.key(2), title('movie', '629001'), {}), true);
    answered.resolve();
    expect(await asked).toEqual(['2:629001']);
  });

  it('a star on another screen: said for its own kind', async () => {
    const t = await setup();
    const seen: string[] = [];
    t.titles.movie.onChanged(({ what }) => seen.push(`movie ${what}`));
    t.titles.series.onChanged(({ what }) => seen.push(`series ${what}`));
    const film = librarySnapshotOf(t.key(1), title('movie', '614001'), {});
    await t.app.setFavourite(film, true);
    expect(seen).toEqual(['movie favourites']);
    expect(await favouritesIn(t, 'movie')).toEqual(['1:614001']);
  });
});

describe('hide, and what changes behind the screen', () => {
  it('a category its panel renumbered: hide moves the choice made under its old ID', async () => {
    const t = await setup({
      accounts: [1, 2],
      seed: (s) =>
        s.library.repo.setCategoryPref({
          kind: 'movie',
          reason: 'user',
          updatedAt: NOW,
          libraryKey: s.key(1),
          categoryId: '6140',
          visibility: 'show',
          nameSnapshot: 'fr example films',
        }),
    });
    const { movie } = t.titles;
    // The plain Movies, one account chosen, showed the list as it was.
    const { data } = await t.client.catalogue(t.id(1)).categories('movie');
    t.languages.visibleCategories('movie', data);
    const a = catalogues.get(1) as FixtureCatalogue;
    const [first, ...rest] = a.vod as readonly [FixtureCategory, ...FixtureCategory[]];
    catalogues.set(1, { ...a, vod: [{ ...first, id: 6190 }, ...rest] });
    t.clock.advance(13 * HOUR);
    await movie.rail();
    await flush();
    const films = await entry(t, movie, 1, '6190');
    await movie.hide(films);
    const stored = await t.library.repo.categoryPrefs(t.key(1), 'movie');
    // One choice, on the new ID: the old one is gone, not left for another category of that name.
    expect(stored.map(({ categoryId, visibility }) => `${categoryId} ${visibility}`)).toEqual([
      '6190 hide',
    ]);
    expect(railOf(t, await movie.rail())).toEqual([
      'Example Films [مترجم]: 1:6141',
      ...['EN | Example Movies: 1:6142 2:6242', 'أفلام مثال عربية: 1:6143'],
    ]);
  });

  it('hides every visible member, each in its own library, for its kind only; one change', async () => {
    const t = await setup({ films: { 2: [TWICE] } });
    const { movie } = t.titles;
    const films = await entry(t, movie, 1, '6140');
    const seen: string[] = [];
    movie.onChanged(({ what }) => seen.push(what));
    await movie.hide(films);
    expect(seen).toEqual(['rail']);
    expect(railOf(t, await movie.rail())).toEqual(RAILS.movie.slice(1));
    const written = await Promise.all(
      [1, 2, 3].map(async (n) => {
        const prefs = await t.library.repo.categoryPrefs(t.key(n), 'movie');
        return prefs.map(({ categoryId, visibility }) => `${categoryId} ${visibility}`).sort();
      }),
    );
    expect(written).toEqual([['6140 hide'], ['6240 hide', '6245 hide'], ['6340 hide']]);
    expect(railOf(t, await t.titles.series.rail())).toEqual(RAILS.series);
  });

  it('a list that changed: that account’s category, or the rail; the other sections hear nothing', async () => {
    const t = await setup();
    const { movie, series } = t.titles;
    const films = await entry(t, movie, 1, '6140');
    const shown = movie.choose(films, t.id(2), '6240');
    await movie.items(shown);
    const seen: string[] = [];
    movie.onChanged((change) =>
      seen.push(
        change.what === 'items'
          ? `${String(t.number(change.accountId))}:${change.categoryId}`
          : change.what,
      ),
    );
    const others = vi.fn();
    series.onChanged(others);
    t.grouped.onChanged(others);
    // 13 h later both lists are stale: shown at once, read again behind.
    t.clock.advance(13 * HOUR);
    const b = catalogues.get(2) as FixtureCatalogue;
    const [first, ...rest] = b.vod as readonly [FixtureCategory, ...FixtureCategory[]];
    const extra = { id: 624009, name: 'Example Extra' };
    catalogues.set(2, {
      ...b,
      vod: [{ ...first, items: [extra, ...first.items] }, ...rest, TWICE],
    });
    await movie.items(shown);
    await movie.rail();
    await flush();
    expect(seen.sort()).toEqual(['2:6240', 'rail']);
    expect(others).not.toHaveBeenCalled();
    expect(idsOf(await movie.items(shown))[0]).toBe('624009');
  });

  it('an account that expires changes the rail; disposed, it says nothing more', async () => {
    const t = await setup();
    const { movie } = t.titles;
    const changes = vi.fn();
    movie.onChanged(changes);
    const out = (n: number): void =>
      t.views.update((views) =>
        views.map((view) => (view.id === t.id(n) ? { ...view, status: EXPIRED } : view)),
      );
    out(3);
    expect(changes.mock.calls).toEqual([[{ what: 'rail' }]]);
    expect(railOf(t, await movie.rail())[0]).toBe('FR | Example Films: 1:6140 2:6240');
    movie.dispose();
    out(2);
    expect(changes).toHaveBeenCalledTimes(1);
  });

  it('no log line holds an account, a host, a user or a name', async () => {
    const t = await setup();
    const { movie } = t.titles;
    t.transport.tooLarge.add('1:6140');
    t.secrets.delete(t.id(3));
    const films = await entry(t, movie, 1, '6140');
    await failureOf(movie.items(movie.shown(films)));
    await movie.hide(films);
    expect(t.log.lines.map(({ fields }) => fields)).toEqual([
      { code: 'STORAGE_LOST', op: 'load-categories' },
      { code: 'CATEGORY_TOO_LARGE', op: 'load-category' },
    ]);
    const lines = JSON.stringify([...t.log.lines, ...t.library.log.lines]);
    for (const secret of [t.id(1), t.id(3), 'provider.example', 'USER', 'PASS', 'Example']) {
      expect(lines).not.toContain(secret);
    }
  });
});
