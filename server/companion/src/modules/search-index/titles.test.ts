// A smart category's titles in one index (US-64 PR 2, P1 to P5 and P7; core/app/smart/DESIGN.md §5) and
// those of Salon's own categories (US-72 PR 5, C1 to C7; ADR-0024 §6), over HTTP, from index files put
// in the folder: no build runs. The pass over the numbers has its own tests in smart-titles.test.ts.
// P6, the account's host, is in module.test.ts, on an index that a build made. P8 is the benchmark's
// (bench/, `pnpm companion:memory`). Invented names only.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Category, IndexId, ItemSummary } from '@salon/core/domain';
import type {
  CategoryItemsPage,
  SearchResults,
  TitlesPage,
  TitlesRequest,
} from '@salon/core/ports';
import { parseWith, TitlesPageSchema } from '@salon/core/schemas';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../../config.ts';
import {
  ask,
  limitOf,
  STAGING_ENV,
  TAILNET_CLIENT,
  testApp,
  type TestApp,
} from '../../test-support.ts';
import { foundIn } from './build.test-support.ts';
import {
  asFormat1,
  category,
  item,
  putIndex,
  searchFor,
  withoutThemes,
} from './index.test-support.ts';
import { indexFileOf } from './index-file.ts';
import { createIndexFiles } from './index-files.ts';
import { SEARCH_BODY_LIMIT, TITLES_PER_MINUTE } from './module.ts';
import { ANSWER_BYTES } from './search.ts';

const A = 'a'.repeat(32) as IndexId;
const BUILT_AT = 1_798_000_000_000;

let folder: string;
let test: TestApp;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'salon-titles-'));
});
afterEach(async () => {
  await test.app.close();
  rmSync(folder, { recursive: true, force: true });
});

/** The index of an account, as its last build left it. */
async function put(
  items: readonly ItemSummary[],
  categories: readonly Category[] = [],
  indexId = A,
) {
  const files = createIndexFiles({ dir: folder, budgetBytes: 1024 ** 2, now: () => 0 });
  await putIndex(files, indexId, items, { categories, builtAt: BUILT_AT });
}
async function start(): Promise<void> {
  test = await testApp({ config: loadConfig({ ...STAGING_ENV, SALON_INDEX_DIR: folder }) });
  await test.app.ready();
}

const post = (path: string, payload: object, from?: string) =>
  ask(test.app, {
    method: 'POST',
    url: `/api/v1/index/${path}`,
    headers: { 'content-type': 'application/json' },
    payload,
    ...(from === undefined ? {} : { from }),
  });
/** Every film, but for what a test asks. */
const filmsWhere = (
  where: TitlesRequest['where'] = {},
  more: Partial<TitlesRequest> = {},
): TitlesRequest => ({
  ...{ kind: 'movie', where, excludeCategoryIds: [], includeAdultItems: false },
  ...{ offset: 0, limit: 100, ...more },
});
const ask100 = (request: object, indexId: string = A) => post(`${indexId}/titles`, request);
async function pageOf(request: TitlesRequest, indexId?: string): Promise<TitlesPage> {
  const answer = await ask100(request, indexId);
  if (answer.statusCode !== 200) throw new Error(`${answer.statusCode} ${answer.body}`);
  return answer.json<TitlesPage>();
}
const idsOf = (items: readonly { readonly id: string }[] = []) => items.map(({ id }) => id);

describe('P1 a page', () => {
  it('is what the contract says: whole titles, the newest first, the total and the date', async () => {
    const newer = item('movie', '7', 'AR - Le Phare Gris (2025)', {
      ...{ rating: 8.2, addedAt: 9_000, container: 'mkv', categoryIds: ['2', '1'] },
      image: 'http://images.example/7.png',
    });
    const older = item('movie', '8', 'Paper Bridge (2024)', { rating: 7, addedAt: 5_000 });
    await put(
      [
        older,
        item('movie', '9', 'Harbour Lanterns (2024)', { rating: 6.9, addedAt: 7_000 }),
        newer,
        item('series', '7', 'Le Phare Bleu', { rating: 9, addedAt: 9_500 }),
      ],
      [category('movie', '1', ['en']), category('movie', '2', ['sub', 'fr'])],
    );
    await start();
    const answer = await ask100(filmsWhere({ ratingMin: 7, yearFrom: 2024 }));
    expect(answer.statusCode).toBe(200);
    expect(answer.headers['cache-control']).toBe('no-store');
    const page: TitlesPage = {
      items: [
        { ...newer, langTags: ['fr', 'ar', 'en', 'sub'] },
        { ...older, langTags: ['en'] },
      ],
      total: 2,
      builtAt: BUILT_AT,
    };
    expect(answer.json()).toStrictEqual(page);
    // Nothing is dropped on the way: the answer is the contract and no more.
    expect(parseWith(TitlesPageSchema, answer.json())).toStrictEqual({ ok: true, value: page });

    // The chips of a hit of the search, title by title; and a filter finds what the chip is on.
    const { groups } = (await post(`${A}/search`, searchFor('phare'))).json<SearchResults>();
    expect(groups.movie?.[0]?.langTags).toEqual(page.items[0]?.langTags);
    expect(idsOf((await pageOf(filmsWhere({ languages: ['ar'] }))).items)).toEqual(['7']);
    const series = await pageOf(filmsWhere({ ratingMin: 7 }, { kind: 'series' }));
    expect(series.items.map(({ title }) => title)).toEqual(['Le Phare Bleu']);
    // Years the wrong way round, which no filter of a device has, are a condition that nothing meets.
    expect((await pageOf(filmsWhere({ yearFrom: 2025, yearTo: 2024 }))).total).toBe(0);
  });

  it('can be one title, or none past the last, with the same total', async () => {
    await put(['1', '2', '3'].map((id) => item('movie', id, `Phare ${id}`, { addedAt: +id })));
    await start();
    const pagesAt = async (offset: number, limit: number) => {
      const { items, total } = await pageOf(filmsWhere({}, { offset, limit }));
      return [idsOf(items), total];
    };
    expect(await pagesAt(0, 1)).toEqual([['3'], 3]);
    expect(await pagesAt(1, 100)).toEqual([['2', '1'], 3]);
    expect(await pagesAt(3, 100)).toEqual([[], 3]);
    expect((await pageOf(filmsWhere({ genres: ['war'] }))).total).toBe(0);
  });
});

describe('P2 the size of an answer', () => {
  /** Each page from the number of titles that came before it, as a device asks for them. */
  async function walked(request: TitlesRequest) {
    const pages: { readonly ids: string[]; readonly bytes: number }[] = [];
    let offset = 0;
    for (;;) {
      const answer = await ask100({ ...request, offset });
      const { items, total } = answer.json<TitlesPage>();
      pages.push({ ids: idsOf(items), bytes: Buffer.byteLength(answer.body) });
      offset += items.length;
      if (items.length === 0 || offset >= total) return pages;
    }
  }

  it('is under 50 KB: the last titles go, and the next page starts with them', async () => {
    const image = `http://images.example/${'é'.repeat(300)}.png`;
    const films = Array.from({ length: 230 }, (_, at) =>
      item('movie', `${at}`, `Phare ${at}`, { image, addedAt: 1_000 - at }),
    );
    await put(films);
    await start();
    const pages = await walked(filmsWhere());
    expect(pages.flatMap(({ ids }) => ids)).toEqual(idsOf(films));
    expect(pages.length).toBeGreaterThan(3);
    for (const { ids, bytes } of pages) {
      expect(ids.length).toBeLessThan(100);
      expect(bytes).toBeLessThanOrEqual(ANSWER_BYTES);
    }
    // Full: no title was left for the next one while there was room.
    for (const { bytes } of pages.slice(0, -1)) expect(bytes).toBeGreaterThan(ANSWER_BYTES - 1_000);
  });

  it('is one title that has no room alone, rather than an empty page', async () => {
    const huge = { image: 'x'.repeat(ANSWER_BYTES) };
    await put([
      item('movie', '1', 'Phare Un', { addedAt: 5 }),
      item('movie', '2', 'Phare Deux', { addedAt: 4, ...huge }),
      item('movie', '3', 'Phare Trois', { addedAt: 3 }),
      item('movie', '4', 'Phare Quatre', { addedAt: 2 }),
    ]);
    await start();
    expect((await walked(filmsWhere())).map(({ ids }) => ids)).toEqual([['1'], ['2'], ['3', '4']]);
  });
});

/** The films that a search of a word they all have finds, with the same choices of the household. */
async function searchedWith(hidden: readonly string[], includeAdultItems: boolean) {
  const request = searchFor('phare', {
    ...{ kinds: ['movie'], includeAdultItems },
    excludeCategoryIds: { movie: hidden },
  });
  const { groups } = (await post(`${A}/search`, request)).json<SearchResults>();
  return idsOf(groups.movie).sort();
}

it.each<[string[], string[]]>([
  [[], ['1', '2', '3', '4']],
  [['2'], ['1', '3', '4']],
  [
    ['1', '3'],
    ['2', '3', '4'],
  ],
  [['1', '2', '3'], ['4']],
])(
  'P3 with the categories %j hidden, the same films as a search and as the lists (US-63)',
  async (hidden, shown) => {
    await put(
      [
        item('movie', '1', 'Phare Un', { categoryIds: ['1'] }),
        item('movie', '2', 'Phare Deux', { categoryIds: ['2'] }),
        item('movie', '3', 'Phare Trois', { categoryIds: ['1', '2'] }),
        item('movie', '4', 'Phare Quatre', { categoryIds: [] }),
        // The same category IDs in another kind are other categories.
        item('series', '5', 'Phare Cinq', { categoryIds: ['1'] }),
      ],
      ['1', '2', '3'].map((id) => category('movie', id)),
    );
    await start();
    const page = await pageOf(filmsWhere({}, { excludeCategoryIds: hidden }));
    expect(idsOf(page.items).sort()).toEqual(shown);
    expect(page.total).toBe(shown.length);
    expect(await searchedWith(hidden, false)).toEqual(shown);
    // The choices of a request are its own kind's: the one series is in the category 1.
    const series = await pageOf(filmsWhere({}, { kind: 'series', excludeCategoryIds: hidden }));
    expect(idsOf(series.items)).toEqual(hidden.includes('1') ? [] : ['5']);

    const listed = new Set<string>();
    for (const id of ['1', '2', '3'].filter((one) => !hidden.includes(one))) {
      const url = `/api/v1/index/${A}/categories/movie/${id}/items?offset=0&limit=500`;
      const { items } = (await ask(test.app, { url })).json<CategoryItemsPage>();
      for (const one of items) listed.add(one.id);
    }
    // The film without a category is in no list, and no choice hides it.
    expect([...listed, '4'].sort()).toEqual(shown);
  },
);

it('P4 adult titles only when asked for, as in a search', async () => {
  await put([
    item('movie', '1', 'Phare Un', { adult: true }),
    item('movie', '2', 'Phare Deux'),
    item('movie', '3', 'Phare Trois', { adult: false }),
  ]);
  await start();
  for (const [includeAdultItems, shown] of [
    [false, ['2', '3']],
    [true, ['1', '2', '3']],
  ] as const) {
    const { items, total } = await pageOf(filmsWhere({}, { includeAdultItems }));
    expect([idsOf(items).sort(), total]).toEqual([shown, shown.length]);
    expect(await searchedWith([], includeAdultItems)).toEqual(shown);
  }
});

describe('P5 what it refuses', () => {
  it('404 for an index nobody built, and for what is no index ID', async () => {
    await start();
    for (const id of [A, 'A'.repeat(32), 'builds', '..%2f..%2fpasswd']) {
      const answer = await ask100(filmsWhere(), id);
      expect([answer.statusCode, answer.json()], id).toEqual([404, { error: 'not-found' }]);
    }
  });

  it('404 for one of format 1, which stays and goes on answering the search', async () => {
    await put([item('movie', '1', 'Phare Un')]);
    const path = indexFileOf(folder, A);
    asFormat1(path);
    const old = readFileSync(path);
    await start();
    for (let times = 0; times < 2; times += 1) {
      const answer = await ask100(filmsWhere());
      expect([answer.statusCode, answer.json()]).toEqual([404, { error: 'not-found' }]);
      expect(await searchedWith([], false)).toEqual(['1']);
    }
    expect(readFileSync(path).equals(old)).toBe(true);
    expect(test.lines.join('\n')).not.toContain('index file lost');
  });

  it.each<[string, object, string]>([
    ['a kind without smart categories', { kind: 'live' }, 'kind'],
    ['a rating that is no filter’s', { where: { ratingMin: 7.5 } }, 'where.ratingMin'],
    ['a condition of a newer Salon', { where: { resolution: '4K' } }, 'where.resolution'],
    ['years that move', { where: { years: { last: 3 } } }, 'where.years'],
    ['a genre that nobody knows', { where: { genres: ['drama', 'cooking'] } }, 'where.genres'],
    ['a language without a chip', { where: { languages: ['other'] } }, 'where.languages'],
    ['names of categories', { leaveOut: ['FR | Concerts'] }, 'leaveOut'],
    ['categories by kind, as a search has', { excludeCategoryIds: {} }, 'excludeCategoryIds'],
    ['a part of a newer Salon', { alsoNamed: ['Comedy'] }, 'alsoNamed'],
    ['an offset that is none', { offset: -1 }, 'offset'],
    ['more than a page', { limit: 101 }, 'limit'],
  ])('400 for %s, naming the field and not what it holds', async (_what, wrong, field) => {
    await put([item('movie', '1', 'Phare Un')]);
    await start();
    const answer = await ask100({ ...filmsWhere(), ...wrong });
    expect([answer.statusCode, answer.json()]).toEqual([
      400,
      { error: 'invalid-body', fields: [field] },
    ]);
  });

  it('the largest request of 22 accounts at once is answered, each from its own index', async () => {
    const idOf = (n: number) => String(n).padStart(32, 'a') as IndexId;
    const idsFrom = (first: number) => Array.from({ length: 1_000 }, (_, at) => String(first + at));
    for (let n = 0; n < 22; n += 1) {
      const films = Array.from({ length: n + 1 }, (_, at) =>
        item('movie', String(at), `Phare ${at}`, { categoryIds: ['1000999'] }),
      );
      await put(films, [], idOf(n));
    }
    await start();
    const largest = filmsWhere(null, {
      alsoIn: idsFrom(1_000_000),
      excludeCategoryIds: idsFrom(2_000_000),
      countGenres: true,
    });
    const answers = await Promise.all(
      Array.from({ length: 22 }, (_, n) => ask100(largest, idOf(n))),
    );
    // Not 413, and not 429.
    expect(answers.map(({ statusCode }) => statusCode)).toEqual(answers.map(() => 200));
    expect(answers.map((answer) => answer.json<TitlesPage>().total)).toEqual(
      answers.map((_, n) => n + 1),
    );
  }, 20_000);

  it('413 above 64 KB, and 6,000 hidden categories fit', async () => {
    await put([item('movie', '1', 'Phare Un')]);
    await start();
    const excludeCategoryIds = Array.from({ length: 6_000 }, (_, at) => `${1_000_000 + at}`);
    const hiding = filmsWhere({}, { excludeCategoryIds });
    expect(JSON.stringify(hiding).length).toBeGreaterThan(59_000);
    expect((await ask100(hiding)).statusCode).toBe(200);
    const answer = await ask100({ ...hiding, more: 'x'.repeat(SEARCH_BODY_LIMIT) });
    expect([answer.statusCode, answer.json()]).toEqual([413, { error: 'body-too-large' }]);
  });

  it('600 pages a minute for one device, and its searches are counted apart', async () => {
    expect(TITLES_PER_MINUTE).toBe(600);
    await put([item('movie', '1', 'Phare Un')]);
    await start();
    expect(limitOf(await ask100(filmsWhere()))).toEqual([TITLES_PER_MINUTE, 599]);
    expect(await searchedWith([], false)).toEqual(['1']);
    expect(limitOf(await ask100(filmsWhere()))).toEqual([TITLES_PER_MINUTE, 598]);
    const other = await post(`${A}/titles`, filmsWhere(), TAILNET_CLIENT);
    expect(limitOf(other)).toEqual([TITLES_PER_MINUTE, 599]);
  });
});

describe('what Salon’s own categories ask (US-72)', () => {
  /** The films of two lists called "action", French and not said, and of others. */
  const FILMS = [
    item('movie', '1', 'Phare Un', { addedAt: 9, categoryIds: ['10'] }),
    item('movie', '2', 'FR - Phare Deux', { addedAt: 8, categoryIds: ['11'] }),
    item('movie', '3', 'Phare Trois', { addedAt: 7, categoryIds: ['12'], genre: 'Action, War' }),
    item('movie', '4', 'Phare Quatre', { addedAt: 6, categoryIds: ['13'], genre: 'Action' }),
    item('movie', '5', 'Phare Cinq (2026)', { addedAt: 5, categoryIds: ['13'], genre: 'Drama' }),
    item('series', '6', 'Phare Six', { addedAt: 4, categoryIds: ['10'], genre: 'Action' }),
  ];
  const named = (id: string, name: string, langTags: Category['langTags'] = []): Category => ({
    ...category('movie', id, langTags),
    name,
  });
  const LISTS = [
    named('10', 'FR | ACTION', ['fr']),
    named('11', 'ACTION'),
    named('12', 'FR | FILMS 2026', ['fr']),
    named('13', 'EXAMPLE+'),
  ];

  it.each<[string, Partial<TitlesRequest>, string[]]>([
    ['C1 its lists alone', { where: null, alsoIn: ['11', '10'] }, ['1', '2']],
    [
      'C1 French, action: by its list, by its genre in a French list, and marked',
      { where: { languages: ['fr'], genres: ['action'] }, alsoIn: ['10'] },
      ['1', '2', '3'],
    ],
    [
      'C1 action, language not said: a marked title stays with its list',
      { where: { genres: ['action'] }, unsaid: true, alsoIn: ['11'] },
      ['2', '4'],
    ],
    [
      'C1 films of 2026: by the title, and by the list of one that says none',
      { where: { yearFrom: 2026, yearTo: 2026 } },
      ['3', '5'],
    ],
    ['C1 nothing at all', { where: null }, []],
  ])('%s', async (_what, asked, found) => {
    await put(FILMS, LISTS);
    await start();
    const page = await pageOf(filmsWhere({}, asked));
    expect([idsOf(page.items), page.total]).toEqual([found, found.length]);
    // What the contract has, and nothing that wasn't asked for.
    expect(parseWith(TitlesPageSchema, page)).toStrictEqual({ ok: true, value: page });
    expect(Object.keys(page).sort()).toEqual(['builtAt', 'items', 'total']);
    // The year of a list is there to find a title by: it isn't the title's.
    expect(page.items.find(({ id }) => id === '3')?.year).toBeUndefined();
  });

  it('C2 the genres are those of all its titles, on each page the same', async () => {
    await put(FILMS, LISTS);
    await start();
    const year = filmsWhere({ yearFrom: 2026, yearTo: 2026 }, { countGenres: true });
    const genres = { action: 1, war: 1, drama: 1 };
    const page = await pageOf(year);
    expect(page.genres).toEqual(genres);
    expect(parseWith(TitlesPageSchema, page)).toStrictEqual({ ok: true, value: page });
    expect(await pageOf({ ...year, offset: 1, limit: 1 })).toMatchObject({
      ...{ items: [{ id: '5' }], total: 2, genres },
    });
    expect((await pageOf({ ...year, where: null })).genres).toEqual({});
  });

  it('C3 the genres take their room of the 50 KB', async () => {
    const image = `http://images.example/${'x'.repeat(450)}.png`;
    await put(
      Array.from({ length: 150 }, (_, at) =>
        item('movie', `${at}`, `Phare ${at}`, { image, genre: 'Action, Drama, War, Comedy' }),
      ),
    );
    await start();
    const answer = await ask100(filmsWhere({}, { countGenres: true }));
    const { items, total } = answer.json<TitlesPage>();
    expect(items.length).toBeLessThan(100);
    expect(total).toBe(150);
    expect(Buffer.byteLength(answer.body)).toBeLessThanOrEqual(ANSWER_BYTES);
  });

  it('C4 a title marked adult in an ordinary list comes in no answer that doesn’t ask for it', async () => {
    const B = 'b'.repeat(32) as IndexId;
    const film = item('movie', '1', 'Phare Un (2026)', { categoryIds: ['10'], genre: 'Action' });
    const other = item('movie', '2', 'Phare Deux (2026)', { categoryIds: ['10'], genre: 'Action' });
    // One account's provider marks it, the other's doesn't.
    await put([{ ...film, adult: true }, other], LISTS);
    await put([film, other], LISTS, B);
    await start();
    const entries: readonly Partial<TitlesRequest>[] = [
      { where: null, alsoIn: ['10'] },
      { where: { languages: ['fr'], genres: ['action'] }, alsoIn: ['10'] },
      { where: { yearFrom: 2026, yearTo: 2026 }, countGenres: true },
      { where: {} },
    ];
    for (const entry of entries) {
      const asked = filmsWhere({}, entry);
      const page = await pageOf(asked);
      expect([idsOf(page.items), page.total]).toEqual([['2'], 1]);
      // Nor does a count tell of it.
      expect(page.genres).toEqual(entry.countGenres === true ? { action: 1 } : undefined);
      // Each index answers by its own provider's marks: it knows of no other account.
      expect((await pageOf(asked, B)).total).toBe(2);
      expect((await pageOf({ ...asked, includeAdultItems: true })).total).toBe(2);
    }
    // The adult entry has it, under the household's switch, from the account that marks it.
    const adultEntry = filmsWhere(null, { alsoMarkedAdult: true, includeAdultItems: true });
    expect(idsOf((await pageOf(adultEntry)).items)).toEqual(['1']);
    expect((await pageOf(adultEntry, B)).total).toBe(0);
    expect((await pageOf({ ...adultEntry, includeAdultItems: false })).total).toBe(0);
  });

  it('C5 an index of before answers all of it, by what the titles say themselves', async () => {
    await put(FILMS, [named('10', 'Phares 10'), named('11', 'Phares 11'), named('13', 'EXAMPLE+')]);
    withoutThemes(indexFileOf(folder, A));
    await start();
    const { items } = await pageOf(filmsWhere(null, { alsoIn: ['10', '11'] }));
    expect(idsOf(items)).toEqual(['1', '2']);
    const action = filmsWhere({ genres: ['action'] }, { unsaid: true, countGenres: true });
    expect(await pageOf(action)).toMatchObject({ total: 2, genres: { action: 2, war: 1 } });
    expect((await pageOf(filmsWhere({ yearFrom: 2026 }))).total).toBe(1);
    // It is ready, and a device that asks for a build gets one (rules.test.ts, N9).
    const status = await ask(test.app, { url: `/api/v1/index/${A}` });
    expect(status.json()).toMatchObject({ state: 'ready', builtAt: BUILT_AT });
  });

  it('C6 a device of before gets the answer that it got: nothing in it is of the new parts', async () => {
    await put(FILMS, LISTS);
    await start();
    const unsaidFilm = item('movie', '3', 'Phare Trois', { addedAt: 7, categoryIds: ['12'] });
    const asked = { kind: 'movie', where: { languages: ['fr'] }, excludeCategoryIds: [] };
    const answer = await ask100({ ...asked, includeAdultItems: false, offset: 0, limit: 100 });
    expect(answer.json()).toStrictEqual({
      items: [
        { ...FILMS[0], langTags: ['fr'] },
        { ...FILMS[1], langTags: ['fr'] },
        // A genre's words stay on the server, and so does the year of its list.
        { ...unsaidFilm, langTags: ['fr'] },
      ],
      total: 3,
      builtAt: BUILT_AT,
    });
  });
});

it('C7 `features.salonTitles` is true: each part that the contract has for it is answered', async () => {
  // A part added to the contract doesn't compile here until it is in this list: answer it first.
  const parts: Required<
    Omit<
      TitlesRequest,
      | ('kind' | 'where' | 'excludeCategoryIds' | 'includeAdultItems' | 'offset' | 'limit')
      // `features.titleOrigins`: below.
      | 'order'
    >
  > = { alsoIn: ['1'], alsoMarkedAdult: true, unsaid: true, countGenres: true };
  await put([item('movie', '1', 'Phare Un', { categoryIds: ['1'], genre: 'Action' })]);
  await start();
  const { features } = (await ask(test.app, { url: '/api/v1/capabilities' })).json<{
    features: unknown;
  }>();
  expect(features).toMatchObject({ titles: true, salonTitles: true });
  for (const [part, value] of Object.entries(parts)) {
    for (const where of [null, { genres: ['action'] }] as const) {
      const answer = await ask100({ ...filmsWhere(where), [part]: value });
      expect(answer.statusCode, part).toBe(200);
    }
  }
  expect(await pageOf(filmsWhere(null, parts))).toMatchObject({ total: 1, genres: { action: 1 } });
});

it.each<[string, Partial<TitlesRequest>, string[]]>([
  [
    'an origin',
    { where: { origins: ['ar'], regions: ['egypt'] } },
    ['where.origins', 'where.regions'],
  ],
  ['no year', { where: { undated: true } }, ['where.undated']],
  ['the best', { where: {}, order: 'top' }, ['order']],
])(
  '400 for what only the rail of films and series asks (%s), which no answer here can hold yet: the capabilities say so',
  async (_what, asked, fields) => {
    await put([item('movie', '1', 'Phare Un', { categoryIds: ['1'] })]);
    await start();
    const answer = await ask100({ ...filmsWhere(), ...asked });
    expect([answer.statusCode, answer.json()]).toEqual([400, { error: 'invalid-body', fields }]);
    const { features } = (await ask(test.app, { url: '/api/v1/capabilities' })).json<{
      features: unknown;
    }>();
    expect(features).toMatchObject({ salonTitles: true, titleOrigins: false });
  },
);

it('P7 the log holds neither the filter, nor a title, nor the index ID', async () => {
  await put([item('movie', '1', 'Phare Un', { categoryIds: ['shown-one'], rating: 8 })]);
  await start();
  const before = test.lines.length;
  const where = { ratingMin: 8, languages: ['dub-ar'], genres: ['comedy'] } as const;
  await pageOf(filmsWhere(where, { excludeCategoryIds: ['hidden-one'] }));
  expect((await pageOf(filmsWhere({ ratingMin: 8 }, { alsoIn: ['named-one'] }))).total).toBe(1);
  expect((await ask100({ ...filmsWhere(where), leaveOut: ['FR | Concerts'] })).statusCode).toBe(
    400,
  );
  const lines = test.lines.slice(before);
  // The file was opened for the first one; then each request has its line, and no other.
  expect(lines.map((line) => (JSON.parse(line) as { msg: string }).msg)).toEqual([
    'index opened',
    ...['request', 'request', 'request'],
  ]);
  expect(lines[1]).toContain('/api/v1/index/:indexId/titles');
  const words = ['phare', 'shown-one', 'hidden-one', 'named-one', 'dub-ar', 'comedy', 'concerts'];
  expect(foundIn(lines.join('\n'), [...words, 'leaveOut', 'ratingMin', A])).toEqual([]);
});
