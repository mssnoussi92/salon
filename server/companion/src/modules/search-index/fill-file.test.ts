// A finished index file written again with the film database's facts (CMP-06; US-73 AC1, AC4;
// DESIGN.md §5), on real files. Every title and every number is invented.
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ARAB_PLACES,
  classifyCategory,
  CONTENT_LANGUAGE_RULES,
  ORIGIN_GROUPS,
  type IndexId,
  type Origin,
} from '@salon/core/domain';
import type { TitlesRequest } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { someOf, yearByte } from './facts.ts';
import { FILL_AGAIN_MS, fillIndexFile, type Filling, type FileTitle } from './fill-file.ts';
import {
  asFormat1,
  category,
  item,
  pairsIn,
  putIndex,
  searchFor,
  withList,
} from './index.test-support.ts';
import {
  fillFileOf,
  indexFileOf,
  openIndexFile,
  partFileOf,
  type OpenIndex,
} from './index-file.ts';
import { createIndexFiles } from './index-files.ts';
import { createResidents } from './residents.ts';
import { FILLED, ORIGINS, SCORES } from './rows.ts';
import { titlesIn } from './titles.ts';
import type { IndexFiles } from './types.ts';

const A = 'a'.repeat(32) as IndexId;
const NOW = 1_798_000_000_000;
const DAY = 24 * 60 * 60_000;
const COMEDY: Filling = { ratings: 72, years: yearByte(2021), genres: 0b100 };

let dir: string;
let now: number;
let files: IndexFiles;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'salon-fill-'));
  now = NOW;
  files = createIndexFiles({ dir, budgetBytes: 1024 ** 3, now: () => now });
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const fill = (
  known: (title: FileTitle) => Filling | undefined,
  signal = new AbortController().signal,
) =>
  fillIndexFile({
    ...{ dir, indexId: A, now: () => now, signal, known },
    unbroken: (make) => make(),
  });

/** Fills the file, and puts it in its place as run-stretch.ts does. */
async function filled(known: (title: FileTitle) => Filling | undefined) {
  const end = await fill(known);
  if (end === 'stopped' || !end.ok) throw new Error('it is not filled');
  const { builtAt, written } = end.value;
  if (written !== undefined) await files.fill(A, { builtAt, filledAt: written.filledAt });
  return end.value;
}

async function opened(): Promise<OpenIndex> {
  const index = await openIndexFile(indexFileOf(dir, A));
  if (!index.ok) throw new Error(index.error);
  return index.value;
}
/** The facts of each title in the file, by its ID. */
async function factsNow(): Promise<Record<string, Filling>> {
  const { rows, facts, itemsAt } = await opened();
  const items = await itemsAt([...rows.positions]);
  if (!items.ok || facts === undefined) throw new Error('no facts');
  return Object.fromEntries(
    items.value.map(({ id }, row) => [
      id,
      {
        ratings: facts.ratings[row] as number,
        years: facts.years[row] as number,
        genres: facts.genres[row] as number,
      },
    ]),
  );
}

describe('a file written again', () => {
  it('has the new facts where a title said nothing, and nothing else is changed', async () => {
    await putIndex(files, A, [
      item('movie', '1', 'Fog over Brumeval'),
      item('movie', '2', 'Larkhollow (1999)', { rating: 8.1, genre: 'Drama' }),
      item('movie', '3', 'Quill (2020)', { genre: 'Western' }),
      item('live', '4', 'Brumeval News'),
      item('series', '5', 'Moth', { rating: 6.5 }),
    ]);
    const before = await factsNow();
    const asked: string[] = [];
    const end = await filled(({ item: { id } }) => {
      asked.push(id);
      return COMEDY;
    });
    // Every film and series, also the one that lacks nothing (CMP-08); no channel.
    expect(asked.sort()).toEqual(['1', '2', '3', '5']);
    expect(await factsNow()).toEqual({
      ...before,
      1: COMEDY,
      3: { ...before['3'], ratings: 72 },
      5: { ...COMEDY, ratings: 65 },
    });
    expect(end).toEqual({
      ...{ builtAt: NOW, hasNumbers: true, written: { filledAt: NOW } },
      counts: { titles: 4, withNumber: 0, noGenre: 2, noYear: 2, noRating: 2, filled: 3 },
    });
  });

  it('finds the same titles as before, and shows them as their provider wrote them', async () => {
    const categories = [category('movie', '1', ['fr'])];
    const titles = [item('movie', '1', 'Fog over Brumeval', { tmdbId: 7 })];
    await putIndex(files, A, titles, { categories });
    const look = async () => {
      const { header, search, itemsAt } = await opened();
      const { builtAt, rules, counts, categories: lists } = header;
      const found = (search(searchFor('brume')).movie ?? []).map(({ at }) => at);
      return { builtAt, rules, counts, lists, found, items: await itemsAt(found) };
    };
    const before = await look();
    expect(before.found).toHaveLength(1);
    await filled(() => COMEDY);
    expect(await look()).toEqual(before);
    expect(statSync(indexFileOf(dir, A)).mode & 0o777).toBe(0o600);
  });

  it('says of a title its number, its lists’ languages, and whether it is for adults', async () => {
    const adult = { ...category('movie', '2'), adult: true };
    const named = { ...category('movie', '3'), name: 'XXX' };
    await putIndex(
      files,
      A,
      [
        item('movie', '1', 'Fog', { tmdbId: 2_000_000_001 }),
        item('movie', '2', 'Quill', { categoryIds: ['1', '2'] }),
        item('movie', '3', 'Moth', { categoryIds: ['3'] }),
        item('movie', '4', 'Lark', { adult: true, categoryIds: [] }),
      ],
      { categories: [category('movie', '1', ['fr']), adult, named] },
    );
    const seen: Record<string, unknown> = {};
    const { counts } = await filled(({ item: { id, tmdbId }, categoryTags, isAdult }) => {
      seen[id] = [tmdbId, categoryTags, isAdult];
      return undefined;
    });
    expect(seen).toEqual({
      1: [2_000_000_001, ['fr'], false],
      2: [undefined, ['fr'], true],
      3: [undefined, [], true],
      4: [undefined, [], true],
    });
    expect(counts).toMatchObject({ titles: 4, withNumber: 1, filled: 0 });
  });

  it('is left alone when nothing is new', async () => {
    await putIndex(files, A, [item('movie', '1', 'Fog')]);
    await filled(() => undefined);
    expect(await filled(() => undefined)).not.toHaveProperty('written');
    await filled(() => COMEDY);
    now += DAY;
    const bytes = readFileSync(indexFileOf(dir, A));
    expect(await filled(() => COMEDY)).not.toHaveProperty('written');
    expect(readFileSync(indexFileOf(dir, A))).toEqual(bytes);
    // Another answer about the same title is new.
    const { written } = await filled(() => ({ ...COMEDY, ratings: 80 }));
    expect(written).toEqual({ filledAt: now });
    expect((await factsNow())['1']).toEqual({ ...COMEDY, ratings: 80 });
  });
});

describe('where a title was made, and its score (CMP-08)', () => {
  const TUNISIAN: Origin = { groups: ['ar'], places: ['tunisia'] };
  const named = (id: string, name: string, kind: 'movie' | 'series' = 'movie') => ({
    ...category(kind, id, [...classifyCategory(name, kind, CONTENT_LANGUAGE_RULES).tags]),
    name,
  });
  /** Each title's groups, places and score, by its ID. */
  async function madeNow(): Promise<Record<string, string>> {
    const path = indexFileOf(dir, A);
    const [origins, scores] = [pairsIn(path, ORIGINS), pairsIn(path, SCORES)];
    if (origins === undefined || scores === undefined) throw new Error('the lists are not there');
    const { rows, itemsAt } = await opened();
    const items = await itemsAt([...rows.positions]);
    if (!items.ok) throw new Error(items.error);
    return Object.fromEntries(
      items.value.map(({ id }, row) => {
        const bits = origins[row] as number;
        const words = [
          ...someOf(ORIGIN_GROUPS, bits),
          ...someOf(ARAB_PLACES, bits >> ORIGIN_GROUPS.length),
        ];
        return [id, [...words, scores[row]].join(' ')];
      }),
    );
  }

  it('is what the film database says, else what the lists do, in two lists more', async () => {
    await putIndex(
      files,
      A,
      [
        item('movie', '1', 'Fog'),
        item('movie', '2', 'Quill', { categoryIds: ['fr', 'eg'] }),
        item('movie', '3', 'Moth', { categoryIds: ['eg'] }),
        item('movie', '4', 'EN - Lark', { categoryIds: ['none'] }),
        item('movie', '5', 'Brumeval', { categoryIds: ['none'] }),
        item('live', '6', 'Brumeval News', { categoryIds: ['none'] }),
        item('series', '7', 'Fogmarch', { categoryIds: ['tr'] }),
      ],
      {
        categories: [
          named('fr', 'FR | ACTION'),
          named('eg', 'AR | Egypt'),
          named('none', 'ACTION'),
          named('tr', 'AR | Turkish', 'series'),
        ],
      },
    );
    expect(pairsIn(indexFileOf(dir, A), ORIGINS)).toBeUndefined();
    const { counts } = await filled(({ item: { id } }) => {
      if (id === '1') return { ...COMEDY, origin: TUNISIAN, score: 712 };
      // It knows the language, and no country.
      return id === '3' ? { ...COMEDY, origin: { groups: ['ar'], places: [] } } : undefined;
    });
    expect(await madeNow()).toEqual({
      1: 'ar tunisia 712',
      2: 'ar fr egypt 0',
      3: 'ar egypt 0',
      4: 'en 0',
      5: '0',
      6: '0',
      7: 'turkish 0',
    });
    expect(counts.filled).toBe(2);
  });

  it('a file from before gets its two lists without a build, and then is left alone (K12)', async () => {
    await putIndex(files, A, [item('movie', '1', 'Fog')]);
    expect((await filled(() => undefined)).written).toEqual({ filledAt: undefined });
    expect(await madeNow()).toEqual({ 1: '0' });
    expect(await filled(() => undefined)).not.toHaveProperty('written');
    const known = { ...COMEDY, origin: TUNISIAN, score: 712 };
    expect((await filled(() => known)).written).toEqual({ filledAt: NOW });
    expect(await filled(() => known)).not.toHaveProperty('written');
  });

  it('another group or score for the same title is new', async () => {
    await putIndex(files, A, [item('movie', '1', 'Fog')]);
    await filled(() => ({ ...COMEDY, origin: TUNISIAN, score: 712 }));
    await filled(() => ({ ...COMEDY, origin: TUNISIAN, score: 713 }));
    expect(await madeNow()).toEqual({ 1: 'ar tunisia 713' });
    await filled(() => ({ ...COMEDY, origin: { groups: ['en'], places: [] }, score: 713 }));
    expect(await madeNow()).toEqual({ 1: 'en 713' });
  });

  it('goes out of the file at once when the film database’s answer is too old (K13)', async () => {
    const categories = [named('1', 'FR | ACTION')];
    await putIndex(files, A, [item('movie', '1', 'Fog')], { categories });
    const before = await factsNow();
    await filled(() => ({ ...COMEDY, origin: TUNISIAN, score: 712 }));
    expect((await filled(() => undefined)).written).toEqual({ filledAt: undefined });
    expect(await madeNow()).toEqual({ 1: 'fr 0' });
    expect(await factsNow()).toEqual(before);
    expect((await opened()).header.facts).not.toHaveProperty(FILLED);
  });

  it('a later release’s list stays in the file, as these two do in one that an older writes (K12)', async () => {
    await putIndex(files, A, [item('movie', '1', 'Fog')]);
    const path = indexFileOf(dir, A);
    withList(path, 'later', Uint8Array.of(7, 1));
    await filled(() => COMEDY);
    expect(pairsIn(path, 'later')).toEqual([263]);
    expect((await factsNow())['1']).toEqual(COMEDY);
  });

  it('the year: the title’s own, then the film database’s, then the list’s (K10)', async () => {
    const categories = [named('1', 'FILMS 2026')];
    const titles = [item('movie', '1', 'Fog (1999)'), item('movie', '2', 'Quill')];
    await putIndex(files, A, titles, { categories });
    const yearsNow = async () => Object.values(await factsNow()).map(({ years }) => years + 1899);
    expect(await yearsNow()).toEqual([1999, 2026]);
    const seen: number[] = [];
    const ask = (known?: Filling) =>
      filled(({ own }) => {
        seen.push(own.years + 1899);
        return known;
      });
    await ask(COMEDY);
    expect(await yearsNow()).toEqual([1999, 2021]);
    await ask();
    expect(await yearsNow()).toEqual([1999, 2026]);
    // What the order of the questions goes by stays what the title and its lists say.
    expect(seen).toEqual([1999, 2026, 1999, 2026]);
  });
});

describe('the end of a fact of the film database (US-73 AC4)', () => {
  it('goes out of the file at once when nobody knows it any more; the title’s own stay', async () => {
    await putIndex(files, A, [
      item('movie', '1', 'Fog', { genre: 'Drama' }),
      item('movie', '2', 'Quill'),
    ]);
    const before = await factsNow();
    await filled(() => COMEDY);
    expect((await filled(() => undefined)).written).toEqual({ filledAt: undefined });
    expect(await factsNow()).toEqual(before);
    expect((await opened()).header).not.toHaveProperty('filledAt');
    expect(files.get(A)?.filledAt).toBeUndefined();
    // And it is the file that a build made, but for the time.
    expect(await filled(() => undefined)).not.toHaveProperty('written');
  });

  it('those still known stay, with the new day after 8', async () => {
    await putIndex(files, A, [item('movie', '1', 'Fog'), item('movie', '2', 'Quill')]);
    const only = ({ item: { id } }: FileTitle) => (id === '1' ? COMEDY : undefined);
    await filled(only);
    now += FILL_AGAIN_MS - 1;
    expect(await filled(only)).not.toHaveProperty('written');
    now += 1;
    expect((await filled(only)).written).toEqual({ filledAt: now });
    const none = { ratings: 0, years: 0, genres: 0 };
    expect(await factsNow()).toEqual({ 1: COMEDY, 2: none });
  });

  it('a day to come was a wrong clock: the file is written again', async () => {
    await putIndex(files, A, [item('movie', '1', 'Fog')]);
    await filled(() => COMEDY);
    now -= DAY;
    expect((await filled(() => COMEDY)).written).toEqual({ filledAt: now });
  });
});

describe('a file that can’t be filled', () => {
  it('one made before the numbers were in it is left for its next build', async () => {
    await putIndex(files, A, [item('movie', '1', 'Fog')]);
    asFormat1(indexFileOf(dir, A));
    const bytes = readFileSync(indexFileOf(dir, A));
    expect(await filled(() => COMEDY)).toMatchObject({ hasNumbers: false });
    expect(readFileSync(indexFileOf(dir, A))).toEqual(bytes);
  });

  it('is told, and never thrown', async () => {
    expect(await fill(() => COMEDY)).toEqual({ ok: false, error: 'unreadable' });
    await putIndex(files, A, [item('movie', '1', 'Fog')]);
    const path = indexFileOf(dir, A);
    const bytes = readFileSync(path);
    writeFileSync(path, bytes.fill(0, bytes.length - 40));
    expect(await fill(() => COMEDY)).toEqual({ ok: false, error: 'broken' });
    expect(existsSync(fillFileOf(dir, A))).toBe(false);
  });

  it('a stop leaves nothing behind', async () => {
    await putIndex(files, A, [item('movie', '1', 'Fog')]);
    const stop = new AbortController();
    const end = await fill(() => {
      stop.abort();
      return COMEDY;
    }, stop.signal);
    expect(end).toBe('stopped');
    expect(readdirSync(dir)).toEqual([`${A}.rows`]);
  });
});

describe('in its place, while the index is in use', () => {
  it('its age and its last use stay, and a build’s part is left alone', async () => {
    await putIndex(files, A, [item('movie', '1', 'Fog')]);
    const lastUse = NOW - 12 * DAY;
    utimesSync(indexFileOf(dir, A), lastUse / 1000, lastUse / 1000);
    files = createIndexFiles({ dir, budgetBytes: 1024 ** 3, now: () => now });
    await files.sweep();
    writeFileSync(partFileOf(dir, A), 'the start of one');
    await filled(() => COMEDY);
    expect(files.get(A)).toMatchObject({ builtAt: NOW, filledAt: NOW });
    expect(Math.round(statSync(indexFileOf(dir, A)).mtimeMs)).toBe(lastUse);
    expect(readFileSync(partFileOf(dir, A), 'utf8')).toBe('the start of one');
    // The next start reads the same from the file.
    const again = createIndexFiles({ dir, budgetBytes: 1024 ** 3, now: () => now });
    await again.sweep();
    expect(again.get(A)).toMatchObject({ builtAt: NOW, filledAt: NOW });
  });

  it('a build that ended meanwhile wins', async () => {
    await putIndex(files, A, [item('movie', '1', 'Fog')]);
    const end = await fill(() => COMEDY);
    expect(end).toMatchObject({ ok: true, value: { written: { filledAt: NOW } } });
    await putIndex(files, A, [item('movie', '2', 'Quill')], { builtAt: NOW + 1 });
    await files.fill(A, { builtAt: NOW, filledAt: NOW });
    expect(readdirSync(dir)).toEqual([`${A}.rows`]);
    expect(Object.keys(await factsNow())).toEqual(['2']);
    expect(files.get(A)?.builtAt).toBe(NOW + 1);
    expect(files.get(A)?.filledAt).toBeUndefined();
  });

  it('an index that was removed meanwhile doesn’t come back', async () => {
    await putIndex(files, A, [item('movie', '1', 'Fog')]);
    await fill(() => COMEDY);
    await files.lost(A, 'broken');
    await files.fill(A, { builtAt: NOW, filledAt: NOW });
    expect(readdirSync(dir)).toEqual([]);
  });

  it('the index in memory is opened again, and a list being read through loses no title', async () => {
    // Every other film is a comedy already; the others become one between two pages.
    const titles = Array.from({ length: 40 }, (_, at) =>
      item('movie', String(at), `Film ${String(at)}`, {
        addedAt: at,
        ...(at % 2 === 0 ? { genre: 'Comedy' } : {}),
      }),
    );
    await putIndex(files, A, titles);
    const quiet = { info: () => undefined, warn: () => undefined };
    const residents = createResidents({ dir, files, isOnlyOneAllowed: () => false, log: quiet });
    const page = async (offset: number) => {
      const request: TitlesRequest = {
        ...{ kind: 'movie', where: { genres: ['comedy'] }, excludeCategoryIds: [] },
        ...{ includeAdultItems: false, offset, limit: 10 },
      };
      const answer = await residents.use(A, 'titles', (index) => titlesIn(index, request));
      if (answer === undefined) throw new Error('no page');
      return { total: answer.total, ids: answer.items.map(({ id }) => id) };
    };
    const first = await page(0);
    expect(first.total).toBe(20);
    const bits = (await factsNow())['0']?.genres as number;
    await filled(() => ({ ratings: 0, years: 0, genres: bits }));
    const second = await page(10);
    expect(second.total).toBe(40);
    const read = [...first.ids, ...second.ids, ...(await page(20)).ids, ...(await page(30)).ids];
    const comedies = titles.filter((_, at) => at % 2 === 0).map(({ id }) => id);
    expect(comedies.filter((id) => !read.includes(id))).toEqual([]);
  });

  it('what a filling left behind goes, but not one that is written now', async () => {
    await putIndex(files, A, [item('movie', '1', 'Fog')]);
    const left = fillFileOf(dir, A);
    now = Date.now();
    writeFileSync(left, 'the start of one');
    await files.sweep();
    expect(existsSync(left)).toBe(true);
    now += 60 * 60_000;
    await files.sweep();
    expect(readdirSync(dir)).toEqual([`${A}.rows`]);
  });

  it('taken away: the files with its facts go, and the others stay', async () => {
    const B = 'b'.repeat(32) as IndexId;
    await putIndex(files, A, [item('movie', '1', 'Fog')]);
    await putIndex(files, B, [item('movie', '1', 'Quill')]);
    await filled(() => COMEDY);
    writeFileSync(fillFileOf(dir, B), 'the start of one');
    await files.forgetFilled();
    expect(readdirSync(dir)).toEqual([`${B}.rows`]);
    expect(files.all().map(([indexId]) => indexId)).toEqual([B]);
  });
});
