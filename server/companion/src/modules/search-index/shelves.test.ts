// The rail of films and of series in one index, and the titles of its entries (CMP-08 PR 5, S1 to S11;
// US-74; ADR-0024 §6.1), over HTTP, from index files put in the folder: no build runs, and the film
// database is what each test says. What the two lists of a file are is fill-file.test.ts's. Invented
// names only.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  GENRE_IDS,
  LANG_TAGS,
  ORIGIN_GROUPS,
  originOf,
  type Category,
  type IndexId,
  type ItemSummary,
  type LangTag,
  type Origin,
  type SmartWhere,
} from '@salon/core/domain';
import type { Shelves, ShelvesRequest, TitlesPage, TitlesRequest } from '@salon/core/ports';
import { parseWith, ShelvesSchema, TitlesPageSchema } from '@salon/core/schemas';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../../config.ts';
import { ask, limitOf, STAGING_ENV, testApp, type TestApp } from '../../test-support.ts';
import { foundIn } from './build.test-support.ts';
import { yearByte } from './facts.ts';
import type { FileTitle, Filling } from './fill-file.ts';
import {
  asFormat1,
  category,
  item,
  putIndex,
  sortIndex,
  withoutFilledAt,
} from './index.test-support.ts';
import { indexFileOf, openIndexFile } from './index-file.ts';
import { createIndexFiles } from './index-files.ts';
import { SEARCH_BODY_LIMIT, TITLES_PER_MINUTE } from './module.ts';
import { ANSWER_BYTES } from './search.ts';
import { shelvesIn } from './shelves.ts';
import { titlesIn } from './titles.ts';
import type { IndexFiles } from './types.ts';

const A = 'a'.repeat(32) as IndexId;
const BUILT_AT = 1_798_000_000_000;

let folder: string;
let files: IndexFiles;
let test: TestApp;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'salon-shelves-'));
  files = createIndexFiles({ dir: folder, budgetBytes: 1024 ** 3, now: () => Date.now() });
});
afterEach(async () => {
  await test.app.close();
  rmSync(folder, { recursive: true, force: true });
});

/** The index of an account, as its last build left it. */
const put = (items: readonly ItemSummary[], categories: readonly Category[]): Promise<void> =>
  putIndex(files, A, items, { categories, builtAt: BUILT_AT });
const named = (
  id: string,
  name: string,
  tags: readonly LangTag[] = [],
  kind: 'movie' | 'series' = 'movie',
) => ({
  ...category(kind, id, tags),
  name,
});
/** As a stretch of the film database does it. It is off in these tests, so nothing changes the file. */
async function sort(known?: Parameters<typeof sortIndex>[3]): Promise<void> {
  await sortIndex(files, folder, A, known);
  if (known !== undefined) withoutFilledAt(indexFileOf(folder, A));
}
async function start(): Promise<void> {
  test = await testApp({ config: loadConfig({ ...STAGING_ENV, SALON_INDEX_DIR: folder }) });
  await test.app.ready();
}

const post = (path: string, payload: object) =>
  ask(test.app, {
    ...{ method: 'POST', url: `/api/v1/index/${A}/${path}`, payload },
    headers: { 'content-type': 'application/json' },
  });
const railOf = (more: Partial<ShelvesRequest> = {}): ShelvesRequest => ({
  ...{ kind: 'movie', where: {}, excludeCategoryIds: [], includeAdultItems: false },
  ...more,
});
async function shelvesOf(more: Partial<ShelvesRequest> = {}): Promise<Shelves> {
  const answer = await post('shelves', railOf(more));
  if (answer.statusCode !== 200) throw new Error(`${answer.statusCode} ${answer.body}`);
  return answer.json<Shelves>();
}
async function pageOf(
  where: TitlesRequest['where'],
  more: Partial<TitlesRequest> = {},
): Promise<TitlesPage> {
  const answer = await post('titles', { ...railOf(), where, offset: 0, limit: 100, ...more });
  if (answer.statusCode !== 200) throw new Error(`${answer.statusCode} ${answer.body}`);
  return answer.json<TitlesPage>();
}
const idsOf = ({ items }: TitlesPage) => items.map(({ id }) => id);

const LISTS = [
  named('1', 'AR | New', ['ar']),
  named('2', 'AR | Egyptian', ['ar']),
  named('3', 'AR | DUBBED', ['ar']),
  named('4', 'ACTION'),
  named('5', 'FR | VOSTFR', ['fr', 'sub']),
  named('1', 'AR | Series', ['ar'], 'series'),
];
const MOVIE_LISTS = LISTS.filter(({ kind }) => kind === 'movie');
const film = (id: number, name: string, list: string, more: Partial<ItemSummary> = {}) =>
  item('movie', String(id), name, { categoryIds: [list], addedAt: id * 1_000, ...more });
const FILMS = [
  film(1, 'Lantern (2026)', '1'),
  film(2, 'Harbour (2026)', '1'),
  film(3, 'Quince', '1'),
  film(4, 'Kettle (2024)', '2'),
  film(5, 'Cloud (2024)', '3'),
  film(6, 'Atlas (1994)', '4'),
  film(7, 'Ferry (2025)', '5'),
  film(8, 'Thimble (2024)', '2', { adult: true }),
  item('series', '9', 'Moth (2024)', { categoryIds: ['1'] }),
  // Its own name says that it has subtitles: no list makes it Arabic.
  film(10, 'Pebble VOSTFR (2026)', '1'),
];
const SAID: Readonly<Record<string, Filling>> = Object.fromEntries(
  (
    [
      ['1', originOf('ar', ['TN']), 812],
      ['2', originOf('en', ['US']), 730],
      ['3', originOf('tr', ['TR']), 0],
      ['6', originOf('ja', ['JP']), 812],
    ] as const
  ).map(([id, origin, score]) => [id, { ratings: 0, years: 0, genres: 0, origin, score }]),
);
const saidOf = ({ item: { id } }: FileTitle): Filling | undefined => SAID[id];

describe('the rail of one index', () => {
  it('S1 says where the titles were made, year by year, and nothing that has none', async () => {
    await put(FILMS, LISTS);
    await sort(saidOf);
    await start();
    const answer = await shelvesOf({ countMarkedAdult: true });
    expect(answer).toStrictEqual({
      isSorted: true,
      builtAt: BUILT_AT,
      shelves: [
        { origin: 'ar', years: { 2024: 1, 2026: 1 }, scored: 1 },
        { origin: 'en', years: { 2026: 1 }, scored: 1 },
        { origin: 'turkish', years: {}, undated: 1 },
        { origin: 'asian', years: { 1994: 1 }, scored: 1 },
        { origin: 'unsaid', years: { 2024: 1, 2025: 1, 2026: 1 } },
        { origin: 'ar', region: 'egypt', years: { 2024: 1 } },
        { origin: 'ar', region: 'tunisia', years: { 2026: 1 }, scored: 1 },
      ],
      languages: { fr: 1, ar: 6, sub: 2 },
      markedAdult: 1,
    });
    // Nothing is dropped on the way: the answer is the contract and no more.
    expect(parseWith(ShelvesSchema, answer)).toStrictEqual({ ok: true, value: answer });
    expect((await shelvesOf({ kind: 'series' })).shelves).toEqual([
      { origin: 'ar', years: { 2024: 1 } },
    ]);
  });

  it('S2 by the names of its lists until the film database has been through', async () => {
    await put(FILMS, LISTS);
    await start();
    expect(await shelvesOf()).toMatchObject({
      isSorted: false,
      shelves: [
        { origin: 'ar', years: { 2024: 1, 2026: 2 }, undated: 1 },
        { origin: 'unsaid', years: { 1994: 1, 2024: 1, 2025: 1, 2026: 1 } },
        { origin: 'ar', region: 'egypt', years: { 2024: 1 } },
      ],
    });
    expect((await pageOf({}, { order: 'top' })).total).toBe(0);
    expect(idsOf(await pageOf({ origins: ['ar'], regions: ['egypt'] }))).toEqual(['4']);
  });

  it('S3 is sorted once it has been through, also when it knows none of the titles', async () => {
    await put(FILMS, LISTS);
    await start();
    const before = await shelvesOf();
    await test.app.close();
    await sort();
    await start();
    expect(await shelvesOf()).toEqual({ ...before, isSorted: true });
  });

  it('S4 a hidden list and adult titles are nowhere, as in the pages', async () => {
    await put(FILMS, LISTS);
    await sort(saidOf);
    await start();
    const hidden = { excludeCategoryIds: ['1', '5'] };
    const { shelves, languages } = await shelvesOf(hidden);
    expect(shelves.map(({ origin, region }) => region ?? origin)).toEqual([
      ...['ar', 'asian', 'unsaid', 'egypt'],
    ]);
    expect(languages).toEqual({ ar: 2 });
    expect((await shelvesOf({ ...hidden, includeAdultItems: true })).shelves[0]).toEqual({
      ...{ origin: 'ar', years: { 2024: 2 } },
    });
    const marked = { countMarkedAdult: true } as const;
    expect((await shelvesOf({ ...hidden, ...marked })).markedAdult).toBe(1);
    expect((await shelvesOf({ excludeCategoryIds: ['2'], ...marked })).markedAdult).toBe(0);
  });
});

/** Mulberry32: the same numbers for the same seed. */
function randomOf(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

it('S5 each number is the total of the page that opens its entry, whatever is asked', async () => {
  const random = randomOf(8);
  const below = (most: number): number => Math.floor(random() * most);
  const oneOf = <T>(all: readonly T[]): T => all[below(all.length)] as T;
  const films = Array.from({ length: 400 }, (_, at) => {
    const year = oneOf([undefined, 1957, 2019, 2024, 2025, 2026]);
    const list = oneOf(MOVIE_LISTS).id;
    const both = random() < 0.2 ? [list, oneOf(MOVIE_LISTS).id] : [list];
    const more = {
      ...(year === undefined ? {} : { year }),
      ...(random() < 0.1 ? { adult: true } : {}),
      ...(random() < 0.5 ? { rating: 5 + below(45) / 10 } : {}),
      ...(random() < 0.5 ? { genre: oneOf(['Comedy', 'Drama, War']) } : {}),
    };
    return film(at + 1, `Example ${String(at)}`, list, {
      ...more,
      categoryIds: [...new Set(both)],
    });
  });
  const origins: readonly Origin[] = [
    ...['ar', 'fr', 'en', 'tr', 'ko', 'hi', 'es', 'it'].map((language) => originOf(language, [])),
    ...['EG', 'TN', 'SA', 'LB', 'MA'].map((country) => originOf('ar', [country])),
  ];
  await put(films, LISTS);
  await sort(() =>
    random() < 0.3
      ? undefined
      : {
          ...{ ratings: 0, genres: 0, years: random() < 0.5 ? yearByte(1975) : 0 },
          ...{ origin: oneOf(origins), score: random() < 0.5 ? 0 : 400 + below(500) },
        },
  );
  await start();

  const railWheres: readonly ShelvesRequest['where'][] = [
    {},
    { languages: ['sub'] },
    { ratingMin: 7, genres: ['comedy'] },
  ];
  const wrong: unknown[] = [];
  let compared = 0;
  for (const where of railWheres) {
    for (const seen of [{}, { excludeCategoryIds: ['1', '4'], includeAdultItems: true }]) {
      const rail = await shelvesOf({ where, countMarkedAdult: true, ...seen });
      const compare = async (
        n: number,
        its: SmartWhere | null,
        more: Partial<TitlesRequest> = {},
      ): Promise<void> => {
        const { total } = await pageOf(its, { limit: 1, ...seen, ...more });
        compared += 1;
        if (total !== n) wrong.push({ its, more, seen, n, total });
      };
      for (const { origin, region, years, undated = 0, scored = 0 } of rail.shelves) {
        const of: SmartWhere = {
          ...where,
          origins: [origin],
          ...(region && { regions: [region] }),
        };
        for (const [year, n] of Object.entries(years)) {
          await compare(n, { ...of, yearFrom: Number(year), yearTo: Number(year) });
        }
        await compare(undated, { ...of, undated: true });
        await compare(scored, of, { order: 'top' });
        const all = Object.values(years).reduce((sum, n) => sum + n, undated);
        await compare(all, of);
      }
      for (const tag of LANG_TAGS) {
        if (tag === 'other') continue;
        await compare(rail.languages[tag] ?? 0, { ...where, languages: [tag] });
      }
      const adult = { alsoMarkedAdult: true, includeAdultItems: true } as const;
      await compare(rail.markedAdult ?? -1, null, adult);
    }
  }
  expect(wrong).toEqual([]);
  expect(compared).toBeGreaterThan(200);
});

describe('S6 the best first', () => {
  const some = Array.from({ length: 7 }, (_, at) => film(at + 1, `Example ${String(at)}`, '1'));
  const scores = [0, 640, 812, 640, 0, 905, 640];
  beforeEach(async () => {
    await put(some, LISTS);
    await sort(({ item: { id } }) => ({
      ...{ ratings: 0, years: 0, genres: 0, origin: originOf('ar', []) },
      score: scores[Number(id) - 1] as number,
    }));
    await start();
  });

  it('by their scores, the newest first of those that have the same, and none without', async () => {
    const page = await pageOf({ origins: ['ar'] }, { order: 'top' });
    expect([idsOf(page), page.scores, page.total]).toEqual([
      ['6', '3', '7', '4', '2'],
      [905, 812, 640, 640, 640],
      5,
    ]);
    expect(parseWith(TitlesPageSchema, page)).toStrictEqual({ ok: true, value: page });
    expect((await pageOf({ origins: ['fr'] }, { order: 'top' })).scores).toEqual([]);
  });

  it('page after page, each title once', async () => {
    const pages = await Promise.all(
      [0, 2, 4, 6].map((offset) => pageOf({}, { order: 'top', offset, limit: 2 })),
    );
    expect(pages.map(idsOf)).toEqual([['6', '3'], ['7', '4'], ['2'], []]);
    expect(pages.map(({ total }) => total)).toEqual([5, 5, 5, 5]);
  });

  it('also of what a list or a mark lets in', async () => {
    const page = await pageOf(null, { alsoIn: ['1'], order: 'top' });
    expect(idsOf(page)).toEqual(['6', '3', '7', '4', '2']);
  });
});

it('S7 an answer stays under 50 KB, with its scores and in the largest rail there can be', async () => {
  const films = Array.from({ length: 2_000 }, (_, at) =>
    film(at + 1, `${'Harbour '.repeat(70)}${String(at)}`, '4', { year: 1900 + (at % 130) }),
  );
  await put(films, LISTS);
  await sort(({ item: { id } }) => ({
    ...{ ratings: 0, years: 0, genres: 0, score: 1_000 },
    origin: {
      groups: Number(id) % 2 === 0 ? ['ar', 'fr'] : ORIGIN_GROUPS,
      places: ['egypt', 'tunisia', 'gulf', 'levant'],
    },
  }));
  await start();
  const rail = await post('shelves', railOf());
  expect(rail.json<Shelves>().shelves).toHaveLength(12);
  expect(Buffer.byteLength(rail.body)).toBeLessThan(ANSWER_BYTES);
  const top = await post('titles', { ...railOf(), order: 'top', offset: 0, limit: 100 });
  const { items, scores, total } = top.json<TitlesPage>();
  expect(Buffer.byteLength(top.body)).toBeLessThanOrEqual(ANSWER_BYTES);
  expect(items.length).toBeLessThan(100);
  expect([scores?.length, total]).toEqual([items.length, 2_000]);
});

it('S12 the scores of a page have their part of the 50 KB, however full its titles make it', async () => {
  const widths = Array.from({ length: 12 }, (_, at) => String(at + 1));
  const films = widths.flatMap((list) =>
    Array.from({ length: 100 }, (_, at) =>
      film(Number(list) * 1_000 + at, 'Harbour '.repeat(35 + Number(list)).trim(), list),
    ),
  );
  await put(
    films,
    widths.map((list) => named(list, `List ${list}`)),
  );
  await sort(() => ({
    ...{ ratings: 0, years: 0, genres: 0, score: 1_000, origin: originOf('en', []) },
  }));
  await start();
  const asked = { ...railOf(), where: null, order: 'top', offset: 0, limit: 100 } as const;
  const sizes: number[] = [];
  for (const list of widths) {
    const answer = await post('titles', { ...asked, alsoIn: [list] });
    const { items, scores } = answer.json<TitlesPage>();
    expect(items.length, list).toBeLessThan(100);
    expect(scores, list).toHaveLength(items.length);
    sizes.push(Buffer.byteLength(answer.body));
  }
  expect(Math.max(...sizes)).toBeLessThanOrEqual(ANSWER_BYTES);
  // Full ones: less room is left than their scores take.
  expect(Math.max(...sizes)).toBeGreaterThan(ANSWER_BYTES - 200);
});

it('S8 `features.titleOrigins` is true, and a file of format 1 is no index here', async () => {
  await put(FILMS, LISTS);
  asFormat1(indexFileOf(folder, A));
  await start();
  const { features } = (await ask(test.app, { url: '/api/v1/capabilities' })).json<{
    features: unknown;
  }>();
  expect(features).toMatchObject({ salonTitles: true, titleOrigins: true });
  expect((await post('shelves', railOf())).statusCode).toBe(404);
  expect((await post('search', {})).statusCode).toBe(400);
});

it('S9 refuses what it doesn’t know, and a body of more than 64 KB; 1,800 a minute, counted apart', async () => {
  await put(FILMS, LISTS);
  await start();
  const wrong = await post('shelves', { ...railOf(), where: { yearFrom: 2026 } });
  expect([wrong.statusCode, wrong.json()]).toEqual([
    400,
    { error: 'invalid-body', fields: ['where.yearFrom'] },
  ]);
  const large = await post('shelves', { ...railOf(), more: 'x'.repeat(SEARCH_BODY_LIMIT) });
  expect(large.statusCode).toBe(413);
  await pageOf({});
  expect(limitOf(await post('shelves', railOf()))).toEqual([TITLES_PER_MINUTE, 1_797]);
});

it('S10 the log holds neither a filter, nor a list, nor a number of titles', async () => {
  await put(FILMS, LISTS);
  await start();
  const before = test.lines.length;
  await shelvesOf({ where: { genres: [GENRE_IDS[0]] }, excludeCategoryIds: ['hidden-one'] });
  const lines = test.lines.slice(before);
  expect(lines.map((line) => (JSON.parse(line) as { msg: string }).msg)).toEqual([
    ...['index opened', 'request'],
  ]);
  const words = ['hidden-one', 'egyptian', 'unsaid', GENRE_IDS[0], A];
  expect(foundIn(lines.join('\n'), words)).toEqual([]);
});

it('S11 both answers say which writing of the file they are from', async () => {
  // Without HTTP: a companion whose film database is off removes a file with its facts.
  await put(FILMS, LISTS);
  const before = Date.now();
  await sortIndex(files, folder, A, saidOf);
  const opened = await openIndexFile(indexFileOf(folder, A));
  if (!opened.ok) throw new Error(opened.error);
  const index = opened.value;
  const asked = { ...railOf(), order: 'top', offset: 0, limit: 100 } as const;
  const answers = [await shelvesIn(index, railOf()), await titlesIn(index, asked)];
  const writings = answers.map((answer) => {
    if (!answer.ok || answer.value === undefined) throw new Error('no answer');
    const { builtAt, filledAt } = answer.value;
    return { builtAt, filledAt };
  });
  const { filledAt = 0 } = index.header;
  expect(filledAt).toBeGreaterThanOrEqual(before);
  expect(writings).toEqual([
    { builtAt: BUILT_AT, filledAt },
    { builtAt: BUILT_AT, filledAt },
  ]);
  test = await testApp();
});
