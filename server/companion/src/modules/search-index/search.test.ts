// One search in one index (CMP-03b, S1 to S7 and S17; DESIGN.md §12; US-37 AC1, AC2, AC6; US-38;
// US-29 AC5; ADR-0019 §5). What is found and in which order is core/search's, and tested there.
// Invented names only.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CatalogueKind, Category, IndexId, ItemSummary } from '@salon/core/domain';
import type { SearchHit, SearchRequest, SearchResults } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { category, item, putIndex, searchFor } from './index.test-support.ts';
import { indexFileOf, openIndexFile, type OpenIndex } from './index-file.ts';
import { createIndexFiles } from './index-files.ts';
import { ANSWER_BYTES, searchIn } from './search.ts';

const A = 'a'.repeat(32) as IndexId;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'salon-search-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function indexOf(
  items: readonly ItemSummary[],
  categories: readonly Category[] = [],
): Promise<OpenIndex> {
  const files = createIndexFiles({ dir, budgetBytes: 1024 ** 2, now: () => 0 });
  await putIndex(files, A, items, { categories });
  const index = await openIndexFile(indexFileOf(dir, A));
  if (!index.ok) throw new Error(index.error);
  return index.value;
}

async function resultsOf(index: OpenIndex, request: SearchRequest): Promise<SearchResults> {
  const results = await searchIn(index, request);
  if (!results.ok) throw new Error(results.error);
  return results.value;
}

/** The IDs found, by kind. */
async function idsIn(index: OpenIndex, q: string, more?: Partial<SearchRequest>) {
  const { groups } = await resultsOf(index, searchFor(q, more));
  const kinds = Object.entries(groups) as [CatalogueKind, readonly SearchHit[]][];
  return Object.fromEntries(kinds.map(([kind, hits]) => [kind, hits.map(({ id }) => id)]));
}

describe('a search', () => {
  it('S1 gives whole titles, grouped by kind, and each kind asked for has its list', async () => {
    const film = item('movie', '7', 'Le Phare Gris (2024)', {
      image: 'http://images.example/7.png',
      container: 'mkv',
      addedAt: 1_798_000_000_000,
    });
    const channel = item('live', '7', 'Phare Un', { num: 3, archiveDays: 7 });
    const index = await indexOf([channel, film, item('series', '9', 'Paper Bridge')]);
    expect(await resultsOf(index, searchFor('phare'))).toStrictEqual({
      scope: 'full',
      groups: {
        live: [{ ...channel, langTags: [], rank: 1 }],
        movie: [{ ...film, title: 'Le Phare Gris', year: 2024, langTags: [], rank: 2 }],
        series: [],
      },
    });
    expect(await idsIn(index, 'phare', { kinds: ['series', 'live'] })).toEqual({
      live: ['7'],
      series: [],
    });
    expect(await idsIn(index, 'phare', { kinds: [] })).toEqual({});
    expect(await idsIn(index, '  ')).toEqual({ live: [], movie: [], series: [] });
  });

  it('S2 finds a title typed without its accents, and one in Arabic without its marks', async () => {
    const index = await indexOf([
      item('movie', '1', 'L’Été des Phares'),
      item('movie', '2', 'مَنَارَةُ الضَّبَاب'),
    ]);
    expect((await idsIn(index, 'ete phares'))['movie']).toEqual(['1']);
    expect((await idsIn(index, 'مناره'))['movie']).toEqual(['2']);
  });

  it('S3 a title has the languages of its categories and of its name, in one order', async () => {
    const index = await indexOf(
      [
        item('movie', '1', 'AR - Phare Un', { categoryIds: ['2', '1', '9'] }),
        item('movie', '2', 'Phare Deux', { categoryIds: ['3'] }),
        // The same category IDs in another kind are other categories.
        item('live', '3', 'FR: Phare Trois', { categoryIds: ['1'] }),
      ],
      [
        category('movie', '1', ['en']),
        category('movie', '2', ['sub', 'fr']),
        category('movie', '3'),
        category('live', '1', ['ar']),
      ],
    );
    const { groups } = await resultsOf(index, searchFor('phare'));
    const tagsOf = (hits: readonly SearchHit[] = []) =>
      Object.fromEntries(hits.map(({ id, langTags }) => [id, langTags]));
    expect(tagsOf(groups.movie)).toEqual({ 1: ['fr', 'ar', 'en', 'sub'], 2: [] });
    expect(tagsOf(groups.live)).toEqual({ 3: ['ar'] });
  });

  it('S4 a title in two categories is one result, there while one of them is shown', async () => {
    const index = await indexOf([
      item('movie', '1', 'Phare Un', { categoryIds: ['1', '2'] }),
      item('movie', '2', 'Phare Deux', { categoryIds: ['2'] }),
      item('movie', '3', 'Phare Trois', { categoryIds: [] }),
      item('series', '4', 'Phare Quatre', { categoryIds: ['2'] }),
    ]);
    const hiding = async (excludeCategoryIds: SearchRequest['excludeCategoryIds']) => {
      const { movie, series } = await idsIn(index, 'phare', { excludeCategoryIds });
      return [movie?.toSorted(), series];
    };
    expect(await hiding({})).toEqual([['1', '2', '3'], ['4']]);
    expect(await hiding({ movie: ['2'] })).toEqual([['1', '3'], ['4']]);
    expect(await hiding({ movie: ['1', '2'], live: ['1'] })).toEqual([['3'], ['4']]);
    expect(await hiding({ series: ['2'] })).toEqual([['1', '2', '3'], []]);
  });

  it('S5 adult titles only when asked for', async () => {
    const index = await indexOf([
      item('movie', '1', 'Phare Un', { adult: true }),
      item('movie', '2', 'Phare Deux'),
    ]);
    expect((await idsIn(index, 'phare'))['movie']).toEqual(['2']);
    const { movie } = await idsIn(index, 'phare', { includeAdultItems: true });
    expect(movie?.toSorted()).toEqual(['1', '2']);
  });

  it('S7 says what is wrong with a file whose titles cannot be read', async () => {
    const index = await indexOf([item('movie', '1', 'Phare')]);
    const path = indexFileOf(dir, A);
    const bytes = Buffer.from(readFileSync(path));
    writeFileSync(path, bytes.fill(0, bytes.length - 12));
    const damaged = await openIndexFile(path);
    expect(damaged.ok && (await searchIn(damaged.value, searchFor('phare')))).toEqual({
      ok: false,
      error: 'broken',
    });
    // So it is for the one that was opened before: its titles are on the disk.
    expect((await searchIn(index, searchFor('phare'))).ok).toBe(false);
  });
});

it('S17 each title has the rank the matcher gave it, also after one that has no room', async () => {
  const items = [
    item('live', '0', 'Phare Un'),
    item('movie', '1', 'Le Vieux Phare'),
    item('movie', '2', 'Phare', { image: 'x'.repeat(ANSWER_BYTES) }),
    item('movie', '3', 'Phares du Nord'),
    item('series', '4', 'Phrae'),
    item('series', '5', 'Phare'),
  ];
  const index = await indexOf(items);
  const { groups } = await resultsOf(index, searchFor('phare'));
  const ranksOf = (hits: readonly SearchHit[] = []) => hits.map(({ id, rank }) => [id, rank]);
  const { live, movie, series } = groups;
  expect({ live: ranksOf(live), movie: ranksOf(movie), series: ranksOf(series) }).toEqual({
    live: [['0', 1]],
    movie: [
      ['3', 1],
      ['1', 2],
    ],
    series: [
      ['5', 0],
      ['4', 3],
    ],
  });
  // The matcher's own, for each title by its place in the file.
  const own = Object.values(index.search(searchFor('phare'))).flat();
  const ownRank = new Map(own.map(({ at, rank }) => [items[at]?.id, rank]));
  expect(ownRank.size).toBe(items.length);
  for (const { id, rank } of Object.values(groups).flat()) expect(rank, id).toBe(ownRank.get(id));
});

describe('S6 the size of an answer', () => {
  const KINDS = ['live', 'movie', 'series'] as const;
  const many = (count: number, more: Partial<ItemSummary>) =>
    KINDS.flatMap((kind) =>
      Array.from({ length: count }, (_, at) => item(kind, `${at}`, `Phare ${at}`, more)),
    );
  const bytesOf = (results: SearchResults) => Buffer.byteLength(JSON.stringify(results));

  it('is 50 titles of each kind at most, or as many as were asked for', async () => {
    const index = await indexOf(many(60, {}));
    for (const limitPerKind of [50, 7]) {
      const found = await idsIn(index, 'phare', { limitPerKind });
      expect(KINDS.map((kind) => found[kind]?.length)).toEqual(KINDS.map(() => limitPerKind));
    }
  });

  it('stays under 50 KB: each kind loses its last titles', async () => {
    const long = { image: `http://images.example/${'é'.repeat(300)}.png` };
    const index = await indexOf(many(60, long));
    const results = await resultsOf(index, searchFor('phare'));
    expect(bytesOf(results)).toBeLessThanOrEqual(ANSWER_BYTES);
    expect(bytesOf(results)).toBeGreaterThan(ANSWER_BYTES - 1_000);
    const found = await idsIn(index, 'phare');
    const all = index.search(searchFor('phare'));
    for (const kind of KINDS) {
      const hits = found[kind] ?? [];
      expect(hits.length).toBeGreaterThan(15);
      expect(hits.length).toBeLessThan(50);
      const first = await index.itemsAt(
        (all[kind] ?? []).slice(0, hits.length).map(({ at }) => at),
      );
      expect(first.ok && first.value.map(({ id }) => id)).toEqual(hits);
    }
  });

  it('leaves out the one title that has no room, and not those after it', async () => {
    const huge = item('movie', '1', 'Phare', { image: 'x'.repeat(ANSWER_BYTES) });
    const others = [item('movie', '2', 'Phares'), item('live', '3', 'Phare')];
    const index = await indexOf([huge, ...others, item('series', '4', 'Phare')]);
    const { movie = [] } = index.search(searchFor('phare'));
    const first = await index.itemsAt(movie.slice(0, 1).map(({ at }) => at));
    expect(first.ok && first.value[0]?.id).toBe('1');
    expect(await idsIn(index, 'phare')).toEqual({ live: ['3'], movie: ['2'], series: ['4'] });
  });
});
