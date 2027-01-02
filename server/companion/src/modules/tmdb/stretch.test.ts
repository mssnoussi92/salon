// A stretch of a pass (CMP-06, CMP-08; US-73 AC1 to AC5; docs/briefs/CMP-08.md §2): real files, a stand-in
// for TMDB without a network, and a clock that is at once where the stretch waits for it to be. Every
// film and series is invented, and so is every number.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { NO_ORIGIN, type IndexId, type ItemSummary } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { yearByte } from '../search-index/facts.ts';
import { FILL_AGAIN_MS } from '../search-index/fill-file.ts';
import {
  category,
  item,
  pairsIn,
  putIndex,
  withoutLists,
} from '../search-index/index.test-support.ts';
import { indexFileOf, openIndexFile } from '../search-index/index-file.ts';
import { createIndexFiles } from '../search-index/index-files.ts';
import { FILMS, IDS, ORIGINS, SCORES } from '../search-index/rows.ts';
import { filmOf } from '../search-index/title-film.ts';
import { originBits } from '../search-index/title-origins.ts';
import type { IndexFiles } from '../search-index/types.ts';
import { SERVES_DAYS } from './answer.ts';
import { keyOf, openTmdbCache } from './cache.ts';
import type { TmdbClient, TmdbFailure } from './client.ts';
import { questionsOf, type TmdbQuestion } from './question.ts';
import { AFTER_FAILURE_MS, runStretch, type StretchOrder } from './stretch.ts';
import {
  jumpingClock,
  mockTmdb,
  withFirstRule,
  withoutWhy,
  type Invented,
} from './tmdb.test-support.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const NOON = Date.parse('2026-12-25T12:00:00Z');
const [A, B] = ['a', 'b'].map((digit) => digit.repeat(32)) as [IndexId, IndexId];

let dir: string;
let cacheFile: string;
let files: IndexFiles;
let clock: ReturnType<typeof jumpingClock>;
beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
  const base = mkdtempSync(join(tmpdir(), 'salon-stretch-'));
  dir = join(base, 'index');
  cacheFile = join(base, 'tmdb', 'titles.bin');
  for (const folder of ['index', 'tmdb']) mkdirSync(join(base, folder));
  clock = jumpingClock(NOON);
  files = createIndexFiles({ dir, budgetBytes: 1024 ** 3, now: () => clock.now() });
});
afterEach(() => {
  rmSync(join(dir, '..'), { recursive: true, force: true });
  vi.unstubAllEnvs();
});

/** `Film 7` of 2026, whose number is 2,000,000,007: action, 7.2. */
const invented = (at: number): Invented => ({
  id: 2_000_000_000 + at,
  original: `Larkhollow Part ${String(at)}`,
  date: '2026-02-03',
  genres: [28],
  average: 7.2,
  votes: 300,
});
const film = (at: number, more: Partial<ItemSummary> = {}): ItemSummary =>
  item('movie', String(at), `Larkhollow Part ${String(at)}`, {
    tmdbId: 2_000_000_000 + at,
    addedAt: 1_000 - at,
    year: 2026,
    ...more,
  });
const films = (count: number, more: Partial<ItemSummary> = {}): ItemSummary[] =>
  Array.from({ length: count }, (_, at) => film(at + 1, more));

/** `answers.bin` as the release before wrote it (cache.test.ts has its bytes): comedies, asked today. */
function fileOfBefore(found: readonly ItemSummary[], nothing: readonly ItemSummary[] = []): Buffer {
  const all = [...found, ...nothing];
  const records = Buffer.concat(
    all.map((title) => {
      const [question] = questionsOf(title, []);
      if (question === undefined) throw new Error('no question');
      const record = Buffer.alloc(16);
      Buffer.from(keyOf(question), 'base64url').copy(record);
      record.writeUInt16LE(Math.floor(clock.now() / DAY), 8);
      record.writeUInt16LE(0b100, 10);
      record.set(found.includes(title) ? [1, 127, 72, 6] : [2], 12);
      return record;
    }),
  );
  const header = Buffer.from('SALTMDB1--------');
  header.writeUInt32LE(all.length, 8);
  header.writeUInt32LE(crc32(records), 12);
  return Buffer.concat([header, records]);
}

interface TmdbOptions {
  readonly all?: readonly Invented[];
  /** Before each request, whose place among them it is told: a failure takes the answer's place. */
  readonly before?: (at: number) => TmdbFailure | undefined;
  /** What a request takes. */
  readonly ms?: number;
}
function tmdb({
  all = Array.from({ length: 20 }, (_, at) => invented(at + 1)),
  before = () => undefined,
  ms = 250,
}: TmdbOptions = {}) {
  const answer = mockTmdb(all);
  const asked: { readonly address: string; readonly at: number }[] = [];
  const client: TmdbClient = {
    get(path, params, signal) {
      const address = `${path}?${new URLSearchParams(params).toString()}`;
      const failure = before(asked.length);
      asked.push({ address, at: clock.monotonic() });
      clock.spend(ms);
      if (signal.aborted) return Promise.resolve({ ok: false, error: { code: 'stopped' } });
      if (failure !== undefined) return Promise.resolve({ ok: false, error: failure });
      const { status, body } = answer(`/3/${address}`);
      return Promise.resolve(
        status === 200 ? { ok: true, value: body } : { ok: false, error: { code: 'not-found' } },
      );
    },
    sent: () => ({ requests: asked.length, bytes: asked.length * 1024 }),
    close: () => undefined,
  };
  const numbers = () =>
    asked.map(({ address }) => Number(/\/(\d+)\?/.exec(address)?.[1]) - 2_000_000_000);
  return { client, asked, numbers };
}

const stretch = (
  client: TmdbClient | undefined,
  order: Partial<StretchOrder> = {},
  signal = new AbortController().signal,
) =>
  runStretch(
    {
      ...{ dir, cacheFile, indexes: files.all().map(([indexId]) => indexId) },
      ...{ checkGenres: false, failed: [], failuresInRow: 0, waitsInRow: 0 },
      ...order,
    },
    {
      ...{ client, clock, signal },
      unbroken: (make) => make(),
      onFilled: ({ indexId, ...filled }) => files.fill(indexId, filled),
      onProblem: (indexId, problem) => void files.lost(indexId, problem),
    },
  );

/** How many titles of the index have a genre. */
async function withGenre(indexId: IndexId = A): Promise<number> {
  const index = await openIndexFile(indexFileOf(dir, indexId));
  if (!index.ok || index.value.facts === undefined) throw new Error('no index');
  return index.value.facts.genres.filter((genres) => genres !== 0).length;
}

describe('a stretch', () => {
  it('asks about every title, and what it learns is in the file at its end', async () => {
    // The fourth lacks nothing that the file has a place for, and nobody knows where it was made.
    await putIndex(files, A, [...films(3), film(4, { genre: 'Drama', rating: 6 })]);
    const { client, numbers } = tmdb();
    const end = await stretch(client);
    expect(numbers()).toEqual([1, 2, 3, 4]);
    expect(end).toMatchObject({ why: 'done', failed: [], failuresInRow: 0 });
    expect(end.counts).toEqual({
      ...{ titles: 4, withNumber: 4, noGenre: 3, noYear: 0, noRating: 3, filled: 4 },
      ...{ files: 1, written: 1, withoutNumbers: 0, requests: 4, kb: 4 },
      ...{ asked: 4, byNumber: 4, ownNumber: 4, byTitle: 0, matched: 4, secondLanguage: 0 },
      ...{ forCountry: 0, afterNumber: 0, foundAfterNumber: 0, failed: 0, left: 0 },
      ...{ recentAsked: 4, recentFound: 4, unconfirmedAsked: 0, unconfirmedFound: 0 },
      ...{ othersAsked: 0, othersFound: 0, againAsked: 0, againFound: 0, several: 0 },
      ...{ widenedAsked: 0, widenedFound: 0, sampleAsked: 0, sampleFound: 0 },
      ...{ nameAloneAsked: 0, nameAloneFound: 0 },
    });
    expect(await withGenre()).toBe(4);
  });

  it('counts what §11 of the brief asks: numbers that are the title’s own, and second languages', async () => {
    const french: Invented = { ...invented(9), titles: { 'fr-FR': 'Le Phare Gris' } };
    const all = [invented(1), invented(2), french];
    await putIndex(files, A, [
      film(1),
      // Another film's number.
      film(2, { tmdbId: 2_000_000_001 }),
      // In English it has other words, so it is asked about in French too.
      item('movie', '3', 'Le Phare Gris', { year: 2026 }),
      item('movie', '4', 'Nobody Knows It', { year: 2026 }),
      // Neither a number nor a year: nothing can be asked.
      item('movie', '5', 'Fog'),
    ]);
    const { client } = tmdb({ all });
    const { counts } = await stretch(client);
    expect(counts).toMatchObject({
      ...{ titles: 5, withNumber: 2, noGenre: 5, noYear: 1 },
      // The second is asked about by its name too.
      ...{ asked: 5, byNumber: 2, ownNumber: 1, byTitle: 3, matched: 3, secondLanguage: 1 },
      ...{ afterNumber: 1, foundAfterNumber: 1 },
    });
  });

  it('looks for a title by its name, at once, when its number isn’t confirmed (K5)', async () => {
    const wrong = { tmdbId: 2_000_000_099 };
    await putIndex(files, A, [
      film(1, wrong),
      // Without a year its name says too little.
      item('movie', '2', 'Larkhollow Part 2', { ...wrong, addedAt: 1 }),
      // The same film without a number: the same question, asked once.
      item('movie', '3', 'Larkhollow Part 1', { year: 2026 }),
    ]);
    const { client, asked } = tmdb();
    const { counts } = await stretch(client);
    expect(asked.map(({ address }) => address.split('?')[0])).toEqual([
      ...['movie/2000000099', 'search/movie', 'movie/2000000099'],
    ]);
    expect(counts).toMatchObject({ asked: 3, afterNumber: 1, foundAfterNumber: 1, filled: 2 });
    expect((await stretch(client)).counts).toMatchObject({ asked: 0, left: 0 });
  });

  it('a stop between the two requests loses nothing: the name is asked by the next one (K5, K7)', async () => {
    await putIndex(files, A, [film(1, { tmdbId: 2_000_000_099 })]);
    const stop = new AbortController();
    const first = tmdb({ before: (at) => void (at === 1 && stop.abort()) });
    await stretch(first.client, {}, stop.signal);
    const { client, asked } = tmdb();
    const { counts } = await stretch(client);
    expect(asked.map(({ address }) => address.split('?')[0])).toEqual(['search/movie']);
    expect(counts).toMatchObject({ asked: 1, afterNumber: 1, foundAfterNumber: 1 });
    expect(await withGenre()).toBe(1);
  });

  it('counts the films asked about once more for their countries (K2)', async () => {
    const arabic = { ...invented(1), language: 'ar', countries: ['TN'] };
    await putIndex(files, A, [item('movie', '1', 'Larkhollow Part 1', { year: 2026 }), film(2)]);
    const { client } = tmdb({ all: [arabic, invented(2)] });
    expect((await stretch(client)).counts).toMatchObject({
      ...{ asked: 2, requests: 3, forCountry: 1, secondLanguage: 0 },
    });
  });

  it('counts the answers of each step of the order, so that it can be judged (K7)', async () => {
    const old = { ...invented(4), date: '1998-03-01' };
    const wrong = { tmdbId: 2_000_000_099 };
    const unconfirmed = item('movie', '6', 'Larkhollow Part 4', {
      year: 1998,
      tmdbId: 2_000_000_098,
    });
    await putIndex(files, A, [
      film(1),
      item('movie', '2', 'Nobody Knows It', { year: 2026 }),
      item('movie', '4', 'Larkhollow Part 4', { year: 1998, tmdbId: 2_000_000_004 }),
      item('movie', '5', 'Larkhollow Part 5', { ...wrong, year: 1998 }),
      unconfirmed,
    ]);
    writeFileSync(join(cacheFile, '..', 'answers.bin'), fileOfBefore([], [unconfirmed]));
    const { client } = tmdb({ all: [invented(1), old] });
    const { counts } = await stretch(client);
    expect(counts).toMatchObject({
      ...{ recentAsked: 2, recentFound: 1 },
      // By its number, whose rule is another one since, then by its name.
      ...{ unconfirmedAsked: 2, unconfirmedFound: 1 },
      ...{ othersAsked: 3, othersFound: 1, againAsked: 0, asked: 7, matched: 3 },
    });
  });

  it('what the release before kept serves at once, and is asked once more (K3)', async () => {
    await putIndex(files, A, films(2));
    const before = join(cacheFile, '..', 'answers.bin');
    writeFileSync(before, fileOfBefore([film(1)]));
    let atFirst: Promise<number> | undefined;
    const { client, numbers } = tmdb({ before: () => void (atFirst ??= withGenre()) });
    await stretch(client);
    expect(await atFirst).toBe(1);
    expect(numbers()).toEqual([1, 2]);
    expect(readFileSync(before).equals(fileOfBefore([film(1)]))).toBe(true);
    const next = tmdb();
    await stretch(next.client);
    expect(next.asked).toEqual([]);
  });

  it('repairs what the first rule took from the year beside, and asks about nothing else (K6)', async () => {
    const [comedy, horror, action] = [0b100, 0b10_0000_0000, 1];
    const gala = (id: number, year: string, genre: number): Invented => ({
      ...{ id: 2_000_000_000 + id, original: `Gala Night ${year}`, date: `${year}-12-31` },
      ...{ titles: { 'en-US': `Gala Night ${year}`, 'fr-FR': 'Gala Night' }, genres: [genre] },
    });
    // Its number leads to the show of the next year; the second film's is right, and so is its year.
    const shown = item('movie', '9', 'Gala Night 2023', { tmdbId: 2_000_000_009, year: 2023 });
    const titles = [shown, film(1, { year: 2025 }), film(2)];
    await putIndex(files, A, titles);
    const cache = await openTmdbCache(cacheFile, () => clock.now());
    const kept = { rating: 7200, votes: 300, language: 'en', countries: [], tmdbId: 0, imdbId: 0 };
    for (const [title, year, genres] of [
      [shown, 2024, horror],
      [titles[1], 2026, action],
      [titles[2], 2026, action],
    ] as const) {
      const [question] = questionsOf(title as ItemSummary, []);
      cache.set(question as TmdbQuestion, { ...kept, genres, year: yearByte(year) });
    }
    await cache.save();
    writeFileSync(cacheFile, withFirstRule(readFileSync(cacheFile)));

    const all = [gala(9, '2024', 27), gala(8, '2023', 35), invented(1), invented(2)];
    const { client, asked } = tmdb({ all });
    const { counts } = await stretch(client);
    expect(asked.map(({ address }) => address.split('?')[0]).sort()).toEqual([
      ...['movie/2000000001', 'movie/2000000009', 'search/movie'],
    ]);
    expect(counts).toMatchObject({ asked: 3, afterNumber: 1, foundAfterNumber: 1 });
    expect(pairsIn(indexFileOf(dir, A), 'genres')?.toSorted((a, b) => a - b)).toEqual([
      action,
      action,
      comedy,
    ]);
    expect((await stretch(client)).counts).toMatchObject({ asked: 0, left: 0 });
  });

  it('puts where a title was made and its score in the file, as TMDB says them (CMP-08)', async () => {
    const tunisian = { ...invented(1), language: 'ar', countries: ['TN'] };
    await putIndex(files, A, [film(1)]);
    await stretch(tmdb({ all: [tunisian] }).client);
    const path = indexFileOf(dir, A);
    const bits = originBits({ groups: ['ar'], places: ['tunisia'] });
    expect(pairsIn(path, ORIGINS)).toEqual([bits]);
    expect(pairsIn(path, SCORES)).toEqual([685]);
  });

  it('puts the film that each title was found as in the file, from the cache without a request (UI-23 A1)', async () => {
    await putIndex(files, A, [
      film(1),
      // Another film's number, so it is found by its name.
      film(2, { tmdbId: 2_000_000_099 }),
      item('movie', '3', 'Nobody Knows It', { tmdbId: 2_000_000_098, year: 2026 }),
    ]);
    await stretch(tmdb().client);
    const path = indexFileOf(dir, A);
    // As the release before left it: the next stretch, with no key and nothing new, writes them.
    withoutLists(path, [FILMS, IDS]);
    const { counts } = await stretch(undefined);
    expect(counts).toMatchObject({ written: 1, requests: 0 });
    const index = await openIndexFile(path);
    if (!index.ok) throw new Error(index.error);
    const found = await Promise.all(['1', '2', '3'].map((id) => filmOf(index.value, 'movie', id)));
    expect(found.map((film) => film.ok && film.value)).toEqual([2_000_000_001, 2_000_000_002, 0]);
  });

  it('a name alone is asked once, after all others, and counts where the lists may hold it (K15, K18)', async () => {
    const list = (id: string, name: string) => ({ ...category('movie', id), name });
    const categories = [list('1', 'AR | Egypt'), list('2', 'FR | Brumeval'), list('3', 'Zorblax')];
    const alone = (id: string, name: string, list: string) =>
      item('movie', id, name, { categoryIds: [list], addedAt: 2_000 });
    const fog = {
      ...invented(8),
      original: 'Fog over Brumeval',
      language: 'ar',
      countries: ['EG'],
    };
    const gala = { ...invented(9), original: 'Gala Night' };
    const old = { ...invented(1), date: '1998-01-01' };
    const all = [old, fog, gala, { ...gala, id: 2_000_000_010 }];
    const egyptian = [
      alone('7', 'Fog over Brumeval', '1'),
      alone('8', 'Gala Night', '1'),
      alone('9', 'Larkhollow', '1'),
      film(1, { year: 1998, categoryIds: ['1'] }),
    ];
    await putIndex(files, A, egyptian, { categories });
    await putIndex(
      files,
      B,
      [alone('7', 'Fog over Brumeval', '2'), alone('8', 'The Other Shore', '3')],
      {
        categories,
      },
    );
    const { client, asked } = tmdb({ all });
    const { counts } = await stretch(client);
    expect(asked.map(({ address }) => address.split(/[?&]/).slice(0, 2).join(' '))).toEqual([
      ...['movie/2000000001 append_to_response=translations'],
      ...['search/movie query=Fog+over+Brumeval', 'movie/2000000008 '],
      ...['search/movie query=Gala+Night'],
    ]);
    expect(counts).toMatchObject({
      ...{ othersAsked: 1, nameAloneAsked: 2, nameAloneFound: 1, several: 1, sampleAsked: 0 },
    });
    const egypt = originBits({ groups: ['ar'], places: ['egypt'] });
    const french = originBits({ groups: ['fr'], places: [] });
    const unsaid = originBits(NO_ORIGIN);
    // The Egyptian film of that name isn't the one of a French list, nor is anything said of one alone.
    expect(pairsIn(indexFileOf(dir, B), ORIGINS)?.toSorted()).toEqual([unsaid, french].toSorted());
    expect(await withGenre(B)).toBe(0);
    // The first by TMDB, two by their list; the numbered one is English.
    expect(pairsIn(indexFileOf(dir, A), ORIGINS)?.filter((bits) => bits === egypt)).toHaveLength(3);
    expect((await stretch(client)).counts).toMatchObject({ asked: 0, left: 0 });
  });

  it('asks once more what found nothing when the match was stricter (K16)', async () => {
    const arabic = { ...invented(1), original: 'أسرار الضباب', date: '1998-02-03' };
    await putIndex(files, A, [
      item('movie', '1', 'اسرار الضباب', { year: 1998 }),
      item('movie', '2', 'Nobody Knows It', { year: 1998 }),
    ]);
    await stretch(tmdb({ all: [] }).client);
    const again = tmdb({ all: [arabic] });
    expect((await stretch(again.client)).counts).toMatchObject({ asked: 0 });
    writeFileSync(cacheFile, withoutWhy(readFileSync(cacheFile)));
    const { counts } = await stretch(again.client);
    expect(counts).toMatchObject({ asked: 1, widenedAsked: 1, widenedFound: 1, left: 0 });
    expect(await withGenre()).toBe(1);
  });

  it('asks once about a title of two accounts, and fills both', async () => {
    await putIndex(files, A, films(2));
    await putIndex(files, B, films(3));
    const { client, numbers } = tmdb();
    expect((await stretch(client)).counts).toMatchObject({ files: 2, written: 2, titles: 5 });
    expect(numbers()).toEqual([1, 2, 3]);
    expect([await withGenre(A), await withGenre(B)]).toEqual([2, 3]);
  });

  it('a new file of a build gets what is known before anything is asked, also when nothing is left', async () => {
    await putIndex(files, A, films(2));
    await stretch(tmdb().client);
    await putIndex(files, A, films(2), { builtAt: NOON + 1 });
    expect(await withGenre()).toBe(0);
    const { client, asked } = tmdb();
    expect((await stretch(client)).counts).toMatchObject({ written: 1, filled: 2, asked: 0 });
    expect(asked).toEqual([]);
    expect(await withGenre()).toBe(2);
    // With a new title: the others are in the file when the first request leaves.
    await putIndex(files, A, films(3), { builtAt: NOON + 2 });
    let atFirst: Promise<number> | undefined;
    const next = tmdb({ before: () => void (atFirst ??= withGenre()) });
    await stretch(next.client);
    expect(next.numbers()).toEqual([3]);
    expect(await atFirst).toBe(2);
    expect(await withGenre()).toBe(3);
  });

  it('never asks about a title for adults, nor one whose name held the provider’s host', async () => {
    await putIndex(
      files,
      A,
      [
        film(1, { adult: true }),
        film(2, { categoryIds: ['2'] }),
        item('movie', '3', 'Larkhollow source.invalid', { year: 2026 }),
        item('live', '4', 'Larkhollow Part 4'),
      ],
      { categories: [{ ...category('movie', '2'), adult: true }] },
    );
    const { client, asked } = tmdb();
    expect((await stretch(client)).why).toBe('done');
    expect(asked).toEqual([]);
  });

  it('is an hour at most, keeps what it has, and the next one goes on', async () => {
    await putIndex(files, A, films(10));
    const { client, numbers } = tmdb({ ms: 10 * MINUTE });
    const end = await stretch(client);
    expect(end).toMatchObject({ why: 'hour', counts: { asked: 6, left: 4, filled: 6 } });
    expect(await withGenre()).toBe(6);
    expect((await stretch(client)).why).toBe('done');
    expect(numbers()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(await withGenre()).toBe(10);
  });

  it('compares the genres before its first title, when it is asked to and has one', async () => {
    const { client, asked } = tmdb();
    const none = await stretch(client, { checkGenres: true });
    expect(none.counts).not.toHaveProperty('genresUnknown');
    await putIndex(files, A, films(1));
    const { counts } = await stretch(client, { checkGenres: true });
    expect(counts).toMatchObject({ genresUnknown: 0, genresChanged: 0, asked: 1 });
    expect(asked.map(({ address }) => address.split('?')[0])).toEqual([
      ...['genre/movie/list', 'genre/tv/list', 'movie/2000000001'],
    ]);
  });
});

describe('a failure', () => {
  it('five in a row end the pass, whatever they are, 10 s apart at least', async () => {
    await putIndex(files, A, films(10));
    const all = ['unavailable', 'timeout', 'bad-answer', 'too-large', 'unavailable'] as const;
    // One that answers in between begins the count again.
    const { client, asked } = tmdb({
      before: (at) => (at === 1 ? undefined : { code: all[(at + 3) % 5] ?? 'timeout' }),
    });
    const end = await stretch(client);
    expect(end).toMatchObject({ why: 'failures', failuresInRow: 5, counts: { failed: 6 } });
    expect(end.failed).toHaveLength(6);
    const starts = asked.map(({ at }) => at);
    expect(starts).toHaveLength(7);
    for (const at of [0, 2, 3, 4, 5]) {
      const gap = (starts[at + 1] as number) - (starts[at] as number);
      expect(gap).toBeGreaterThanOrEqual(AFTER_FAILURE_MS);
    }
    // The one that answered is kept, and the others are not "nothing".
    expect(await withGenre()).toBe(1);
  });

  it('those of the stretch before count too, and what failed in the pass isn’t asked again', async () => {
    await putIndex(files, A, films(3));
    const down = tmdb({ before: () => ({ code: 'timeout' }) });
    const first = await stretch(down.client, { failuresInRow: 3 });
    expect(first).toMatchObject({ why: 'failures', failuresInRow: 5 });
    const { client, numbers } = tmdb();
    await stretch(client, { failed: first.failed });
    expect(numbers()).toEqual([3]);
    // The next pass gives them another chance.
    await stretch(client);
    expect(numbers()).toEqual([3, 1, 2]);
  });

  it('after five, one request tells whether the way is free', async () => {
    await putIndex(files, A, films(4));
    const down = tmdb({ before: () => ({ code: 'timeout' }) });
    const last = { failed: [], failuresInRow: 5, waitsInRow: 0 };
    const still = await stretch(down.client, last);
    expect(still).toMatchObject({ why: 'failures', failuresInRow: 6, counts: { asked: 0 } });
    expect(down.asked).toHaveLength(1);
    const up = tmdb();
    const end = await stretch(up.client, { ...last, failed: still.failed });
    expect(end).toMatchObject({ why: 'done', failuresInRow: 0, counts: { asked: 3 } });
  });

  it('a short 429 is waited for; a long one gives the memory back meanwhile', async () => {
    await putIndex(files, A, films(4));
    const { client, asked } = tmdb({
      before: (at) => {
        if (at === 0) return { code: 'limited', waitMs: 30_000 };
        return at === 2 ? { code: 'limited', waitMs: HOUR } : undefined;
      },
    });
    const end = await stretch(client);
    expect(end).toMatchObject({ why: 'wait', waitMs: HOUR, failuresInRow: 1 });
    expect(asked).toHaveLength(3);
    expect((asked[1]?.at ?? 0) - (asked[0]?.at ?? 0)).toBeGreaterThanOrEqual(30_000);
    expect(await withGenre()).toBe(1);
  });

  it.each([HOUR, 30_000])(
    'the fifth in a row is a 429: its wait of %i ms is told all the same',
    async (waitMs) => {
      await putIndex(files, A, films(2));
      const limited = () => tmdb({ before: () => ({ code: 'limited', waitMs }) }).client;
      const end = await stretch(limited(), { failuresInRow: 4, waitsInRow: 4 });
      expect(end).toMatchObject({ why: 'limited', waitMs, failuresInRow: 5, waitsInRow: 5 });
      // Also when it is the genres that were asked for.
      const genres = await stretch(limited(), {
        ...{ failuresInRow: 4, waitsInRow: 4, checkGenres: true },
      });
      expect(genres).toMatchObject({ why: 'limited', waitMs, counts: { asked: 0 } });
      // One 429 after four cuts of the way isn't TMDB that keeps saying it.
      const one = await stretch(limited(), { failuresInRow: 4 });
      expect(one).toMatchObject({ why: 'failures', waitMs, failuresInRow: 5, waitsInRow: 1 });
    },
  );

  it('what is left of a short wait is told when a build stops it, and nothing once it is over', async () => {
    await putIndex(files, A, films(2));
    const stop = new AbortController();
    const { client } = tmdb({
      before: () => {
        queueMicrotask(() => {
          stop.abort();
        });
        return { code: 'limited', waitMs: 30_000 };
      },
    });
    const end = await stretch(client, {}, stop.signal);
    expect(end).toMatchObject({ why: 'stopped', waitMs: 30_000 });
    const over = tmdb({
      before: (at) => (at === 0 ? { code: 'limited', waitMs: 30_000 } : undefined),
    });
    expect(await stretch(over.client)).not.toHaveProperty('waitMs');
  });

  it('a refused key ends it at once, and is no failure of a title', async () => {
    await putIndex(files, A, films(3));
    const { client, asked } = tmdb({ before: () => ({ code: 'refused' }) });
    const end = await stretch(client);
    expect(end).toMatchObject({ why: 'refused', failed: [], counts: { asked: 0, failed: 0 } });
    expect(asked).toHaveLength(1);
  });

  it('a disk that refuses the answers says so', async () => {
    await putIndex(files, A, films(1));
    const nowhere = join(dir, 'not-there', 'answers.bin');
    expect((await stretch(tmdb().client, { cacheFile: nowhere })).why).toBe('disk');
  });

  it('a file that is broken is told, and the others go on', async () => {
    await putIndex(files, A, films(1));
    await putIndex(files, B, films(1));
    rmSync(indexFileOf(dir, A));
    const end = await stretch(tmdb().client, { indexes: [A, B] });
    expect(end).toMatchObject({ why: 'done', counts: { written: 1 } });
    expect(files.get(A)).toBeUndefined();
    expect(await withGenre(B)).toBe(1);
  });

  it('a stop in the middle loses nothing that was answered', async () => {
    await putIndex(files, A, films(5));
    const stop = new AbortController();
    const first = tmdb({ before: (at) => void (at === 2 && stop.abort()) });
    const end = await stretch(first.client, {}, stop.signal);
    expect(end).toMatchObject({ why: 'stopped', failed: [], counts: { asked: 2, failed: 0 } });
    const { client, numbers } = tmdb();
    await stretch(client);
    expect(numbers()).toEqual([3, 4, 5]);
    expect(await withGenre()).toBe(5);
  });
});

describe('the age of an answer (US-73 AC4)', () => {
  it('after 150 days it is asked again, from 01:00 to 07:00 only', async () => {
    await putIndex(files, A, films(3));
    await stretch(tmdb().client);
    clock.spend(150 * DAY);
    const { client, asked } = tmdb({ ms: 40 * MINUTE });
    expect((await stretch(client)).why).toBe('done');
    expect(asked).toEqual([]);
    // It serves meanwhile (CMP-08, K13).
    expect(await withGenre()).toBe(3);
    // 06:00 the next morning: two of them, and it is 07:20.
    clock.spend(18 * HOUR);
    const morning = await stretch(client);
    expect(asked).toHaveLength(2);
    expect(morning).toMatchObject({ why: 'hour', counts: { asked: 2, left: 1 } });
    await stretch(client);
    expect(asked).toHaveLength(2);
    clock.spend(18 * HOUR);
    expect((await stretch(client)).why).toBe('done');
    expect(asked).toHaveLength(3);
  });

  it('ends at 07:00, in the middle of a stretch too', async () => {
    await putIndex(files, A, films(3));
    await stretch(tmdb().client);
    clock.spend(150 * DAY + 18 * HOUR + 50 * MINUTE);
    const { client, asked } = tmdb({ ms: 6 * MINUTE });
    expect(await stretch(client)).toMatchObject({ why: 'done', counts: { left: 1 } });
    expect(asked).toHaveLength(2);
  });

  it('without a key nothing is asked, and what is too old goes: from the file, then from the cache', async () => {
    await putIndex(files, A, films(1));
    await stretch(tmdb().client);
    clock.spend(FILL_AGAIN_MS);
    // Still good, so the file is written again with it.
    expect((await stretch(undefined)).counts).toMatchObject({ written: 1, filled: 1, requests: 0 });
    // The last day that it serves.
    clock.spend((SERVES_DAYS - 1) * DAY - FILL_AGAIN_MS);
    expect((await stretch(undefined)).counts).toMatchObject({ written: 1, filled: 1 });
    clock.spend(DAY);
    expect((await stretch(undefined)).counts).toMatchObject({ written: 1, filled: 0 });
    expect(await withGenre()).toBe(0);
    expect(files.get(A)?.filledAt).toBeUndefined();
    // A header, and a record: cache.ts.
    expect(statSync(cacheFile).size).toBe(48);
    clock.spend(10 * DAY);
    await stretch(undefined);
    expect(statSync(cacheFile).size).toBe(16);
  });

  it('nothing older than 180 days is left after two months without the server', async () => {
    await putIndex(files, A, films(1));
    await stretch(tmdb().client);
    clock.spend(125 * DAY);
    await stretch(undefined);
    expect(await withGenre()).toBe(1);
    clock.spend(61 * DAY);
    await stretch(undefined);
    expect(await withGenre()).toBe(0);
    expect(statSync(cacheFile).size).toBe(16);
  });
});
