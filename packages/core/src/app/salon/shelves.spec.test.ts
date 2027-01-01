// What the rail of films and series can ask the home server (US-74; ADR-0024 §6.1, AM-78), as the
// contract's own answers give it (./indexes.test-support.ts): the two questions that the contract must
// settle before a screen or a route is built on it. The rail itself is CMP-08's PR 6. Every name is
// invented.
import { afterEach, describe, expect, it } from 'vitest';
import type { Origin } from '../../domain/index.ts';
import type { Shelves, ShelvesRequest, TitlesPage, TitlesRequest } from '../../ports/index.ts';
import { setupIndexed, type IndexedOptions } from './indexes.test-support.ts';
import { closeTitles, passing, type Panel, type Title } from './titles.test-support.ts';

afterEach(closeTitles);

const EGYPT: Origin = { groups: ['ar'], places: ['egypt'] };
const TURKISH: Origin = { groups: ['turkish'], places: [] };
const film = (id: number, name: string, more: Partial<Exclude<Title, string>> = {}): Title => ({
  id: String(id),
  name,
  ...more,
});

/** One provider's lists: an American film and a Turkish one stand among the Arabic ones. */
const LISTS: Panel = {
  'AR | New': [
    film(1, 'Lantern (2026)', { origin: EGYPT, score: 812 }),
    film(2, 'Harbour (2026)', { origin: { groups: ['en'], places: [] }, score: 730 }),
    film(3, 'Quince (1994)', { origin: TURKISH }),
    film(4, 'Umbrella'),
  ],
  'AR | Egyptian': [film(5, 'Kettle (2024)'), film(6, 'Thimble (2024)', { adult: true })],
  'TR • DUBBED AR': [film(7, 'Cloud (2024)', { origin: TURKISH, score: 640 })],
};
/** Another's. */
const OTHERS: Panel = {
  'AR | Tunisian': [film(1, 'Jasmine (2023)'), film(2, 'Sail')],
  'FR | Séries turques': [film(3, 'Ferry (2023)')],
};

const RAIL: ShelvesRequest = {
  ...{ kind: 'movie', where: {}, excludeCategoryIds: [], includeAdultItems: false },
};
const pageOf = (where: TitlesRequest['where'], more: Partial<TitlesRequest> = {}) => ({
  ...{ ...RAIL, where, offset: 0, limit: 100 },
  ...more,
});

/** The accounts' lists are there, as when the section is open: the indexes read what they say. */
async function setupRail(panels: Readonly<Record<number, Panel>>, options: IndexedOptions) {
  const s = await setupIndexed(panels, options);
  const visit = s.rails.movie.open('movie/all/new');
  await passing(s.t, 1_000);
  visit.close();
  return s;
}

describe('one account', () => {
  async function setup() {
    const s = await setupRail({ 1: LISTS }, { sorted: [1] });
    const at = s.indexId(1);
    const done = async <T>(asked: Promise<T>): Promise<T> => {
      await passing(s.t, 1_000);
      return asked;
    };
    return {
      ...s,
      shelves: (more: Partial<ShelvesRequest> = {}) =>
        done(s.index.shelves(at, { ...RAIL, ...more })),
      titles: (request: TitlesRequest) => done(s.index.titles(at, request)),
    };
  }

  it('each number is the total of the request that opens its entry', async () => {
    const { shelves, titles } = await setup();
    const wheres: ShelvesRequest['where'][] = [
      {},
      { languages: ['dub-ar'] },
      { languages: ['ar'] },
    ];
    const entries: number[] = [];
    for (const where of wheres) {
      const rail = await shelves({ where });
      entries.push(rail.shelves.length);
      const wrong: unknown[] = [];
      for (const { origin, region, years, undated, scored } of rail.shelves) {
        const of = { ...where, origins: [origin], ...(region && { regions: [region] }) };
        const totals = [
          ...Object.entries(years).map(
            ([year, n]) =>
              [pageOf({ ...of, yearFrom: Number(year), yearTo: Number(year) }), n] as const,
          ),
          [pageOf({ ...of, undated: true }), undated ?? 0] as const,
          [pageOf(of, { order: 'top' }), scored ?? 0] as const,
        ];
        for (const [request, n] of totals) {
          const { total } = await titles(request);
          if (total !== n) wrong.push({ request, n, total });
        }
      }
      for (const tag of ['fr', 'ar', 'en', 'sub', 'dub-ar'] as const) {
        // In the place of the filter that is on, or "Dubbed into Arabic" would be empty under "Arabic".
        const { total } = await titles(pageOf({ ...where, languages: [tag] }));
        if (total !== (rail.languages[tag] ?? 0)) wrong.push({ where, tag, total });
      }
      expect(wrong).toEqual([]);
      expect(rail.languages).toEqual({ ar: 5, 'dub-ar': 1 });
    }
    expect(entries).toEqual([4, 1, 4]);
  });

  it('another writing of the index is seen, also when nothing was built', async () => {
    const { shelves, titles, filled } = await setup();
    const first = pageOf({ origins: ['ar'] }, { limit: 1 });
    expect(await titles(first)).toMatchObject({ builtAt: 1, filledAt: 2 });
    // The film database goes over it, between two pages.
    filled.set(1, 3);
    expect(await titles({ ...first, offset: 1 })).toMatchObject({ builtAt: 1, filledAt: 3 });
    expect(await shelves()).toMatchObject({ builtAt: 1, filledAt: 3 });
  });

  it('a title is where it was made, and not in the list’s language', async () => {
    const { shelves } = await setup();
    expect(await shelves({ countMarkedAdult: true })).toEqual({
      ...{ isSorted: true, builtAt: 1, filledAt: 2, markedAdult: 1 },
      languages: { ar: 5, 'dub-ar': 1 },
      shelves: expect.arrayContaining([
        { origin: 'ar', years: { '2024': 1, '2026': 1 }, undated: 1, scored: 1 },
        { origin: 'ar', region: 'egypt', years: { '2024': 1, '2026': 1 }, scored: 1 },
        { origin: 'en', years: { '2026': 1 }, scored: 1 },
        { origin: 'turkish', years: { '1994': 1, '2024': 1 }, scored: 1 },
      ]) as unknown,
    });
  });
});

describe('several accounts (ADR-0024 §6.1)', () => {
  it('one question each draws one rail, also when one of the indexes isn’t sorted yet', async () => {
    const s = await setupRail({ 1: LISTS, 2: OTHERS, 3: LISTS }, { indexed: [1, 2], sorted: [1] });
    const asked = Promise.all([1, 2].map((n) => s.index.shelves(s.indexId(n), RAIL)));
    await passing(s.t, 1_000);
    const answers: readonly Shelves[] = await asked;
    expect(answers.map(({ isSorted }) => isSorted)).toEqual([true, false]);
    // The rail is the union of the two. Account 3 has no index: it joins by its lists' names.
    const entries = answers.flatMap(({ shelves }) =>
      shelves.flatMap(({ origin, region, years }) =>
        Object.keys(years).map((year) => [origin, region, year].filter(Boolean).join(' ')),
      ),
    );
    expect([...new Set(entries)].sort()).toEqual([
      ...['ar 2023', 'ar 2024', 'ar 2026', 'ar egypt 2024', 'ar egypt 2026', 'ar tunisia 2023'],
      ...['en 2026', 'turkish 1994', 'turkish 2023', 'turkish 2024'],
    ]);
  });

  it('the pages of a Top 500 go into one order by their scores', async () => {
    const more: Panel = { 'EN | New': [film(9, 'Atlas (2020)', { score: 700 })] };
    const s = await setupRail({ 1: LISTS, 2: more }, { sorted: [1, 2] });
    const asked = Promise.all(
      [1, 2].map((n) => s.index.titles(s.indexId(n), pageOf({}, { order: 'top' }))),
    );
    await passing(s.t, 1_000);
    const pages: readonly TitlesPage[] = await asked;
    const best = pages
      .flatMap(({ items, scores = [] }) =>
        items.map((item, at) => [item.title, scores[at] ?? 0] as const),
      )
      .sort(([, a], [, b]) => b - a);
    expect(best.map(([title]) => title)).toEqual(['Lantern', 'Harbour', 'Atlas', 'Cloud']);
  });
});
