// A smart category's titles in one index (US-64 PR 2, P1 to P5 and P7; core/app/smart/DESIGN.md §5),
// over HTTP, from index files put in the folder: no build runs. The pass over the numbers has its own
// tests in smart-titles.test.ts. P6, the account's host, is in module.test.ts, on an index that a build
// made. P8 is the benchmark's (bench/, `pnpm companion:memory`). Invented names only.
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
import { ask, STAGING_ENV, TAILNET_CLIENT, testApp, type TestApp } from '../../test-support.ts';
import { foundIn } from './build.test-support.ts';
import { asFormat1, category, item, putIndex, searchFor } from './index.test-support.ts';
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
async function put(items: readonly ItemSummary[], categories: readonly Category[] = []) {
  const files = createIndexFiles({ dir: folder, budgetBytes: 1024 ** 2, now: () => 0 });
  await putIndex(files, A, items, { categories, builtAt: BUILT_AT });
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
async function pageOf(request: TitlesRequest): Promise<TitlesPage> {
  const answer = await ask100(request);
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

  it.each<[string, Partial<TitlesRequest>, string[]]>([
    ['lists alone', { where: null, alsoIn: ['1'] }, ['where', 'alsoIn']],
    ['lists beside a filter', { where: { genres: ['action'] }, alsoIn: ['1'] }, ['alsoIn']],
    ['a language not said', { unsaid: true }, ['unsaid']],
    ['the genres of a year', { where: { yearFrom: 2026 }, countGenres: true }, ['countGenres']],
    [
      'the adult entry',
      { where: null, alsoIn: ['1'], alsoMarkedAdult: true, includeAdultItems: true },
      ['where', 'alsoIn', 'alsoMarkedAdult'],
    ],
  ])(
    '400 for what only Salon’s own categories ask (%s), which no answer here can hold yet: the capabilities say so',
    async (_what, asked, fields) => {
      await put([item('movie', '1', 'Phare Un', { categoryIds: ['1'], adult: true })]);
      await start();
      const answer = await ask100({ ...filmsWhere(), ...asked });
      expect([answer.statusCode, answer.json()]).toEqual([400, { error: 'invalid-body', fields }]);
      const { features } = (await ask(test.app, { url: '/api/v1/capabilities' })).json<{
        features: unknown;
      }>();
      expect(features).toMatchObject({ titles: true, salonTitles: false });
    },
  );

  it('the largest request of 22 accounts at once is read whole, each of them', async () => {
    await start();
    const idsFrom = (first: number) => Array.from({ length: 1_000 }, (_, at) => String(first + at));
    const largest = filmsWhere(null, {
      ...{ alsoIn: idsFrom(1_000_000), excludeCategoryIds: idsFrom(2_000_000) },
      countGenres: true,
    });
    const answers = await Promise.all(
      Array.from({ length: 22 }, (_, n) => ask100(largest, String(n).padStart(32, 'a'))),
    );
    // Not 413, and not 429: refused by the names of its parts alone.
    for (const answer of answers) {
      expect([answer.statusCode, answer.json()]).toEqual([
        400,
        { error: 'invalid-body', fields: ['where', 'alsoIn', 'countGenres'] },
      ]);
    }
  });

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

  it('429 after 600 pages a minute from one device, and its searches are counted apart', async () => {
    await put([item('movie', '1', 'Phare Un')]);
    await start();
    for (let times = 0; times < TITLES_PER_MINUTE; times += 1) {
      expect((await ask100(filmsWhere())).statusCode).toBe(200);
    }
    const refused = await ask100(filmsWhere());
    expect([refused.statusCode, refused.json()]).toEqual([429, { error: 'rate-limited' }]);
    expect(await searchedWith([], false)).toEqual(['1']);
    expect((await post(`${A}/titles`, filmsWhere(), TAILNET_CLIENT)).statusCode).toBe(200);
  });
});

it('P7 the log holds neither the filter, nor a title, nor the index ID', async () => {
  await put([item('movie', '1', 'Phare Un', { categoryIds: ['shown-one'], rating: 8 })]);
  await start();
  const before = test.lines.length;
  const where = { ratingMin: 8, languages: ['dub-ar'], genres: ['comedy'] } as const;
  await pageOf(filmsWhere(where, { excludeCategoryIds: ['hidden-one'] }));
  expect((await pageOf(filmsWhere({ ratingMin: 8 }))).total).toBe(1);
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
  const words = ['phare', 'shown-one', 'hidden-one', 'dub-ar', 'comedy', 'concerts', 'leaveOut'];
  expect(foundIn(lines.join('\n'), [...words, 'ratingMin', A])).toEqual([]);
});
