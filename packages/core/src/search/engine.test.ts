// The matcher (US-38; PRD US-38 AC1–AC9; ADR-0011 §3): what is found, in which order, and what is
// left out. Every name is invented (ADR-0001).
import { describe, expect, it, vi } from 'vitest';
import type { CatalogueKind, ItemSummary } from '../domain/index.ts';
import { cleanTitle, foldWords, itemFactsOf, itemTitleOf } from '../domain/index.ts';
import { NAME_CASES } from '../domain/text/clean-title.names.ts';
import type { SearchRequest } from '../ports/index.ts';
import {
  createSearchEngine,
  packRows,
  searchEngineOf,
  searchRowOf,
  type PackedRows,
  type SearchMatch,
  type SearchMatches,
  type SearchRow,
} from './index.ts';
import { SEARCH_CASES } from './search.names.ts';
import { wordListOf } from './word-list.ts';

/** What this test reads of the synthetic catalogue (packages/test-fixtures/generate-catalogue). */
interface Generator {
  readonly SAMPLE_SPEC: { readonly live: object; readonly vod: object; readonly series: object };
  createCatalogue(spec: unknown): {
    liveStreams(): Iterable<{ readonly name: string }>;
    vodStreams(): Iterable<Titled>;
    series(): Iterable<Titled>;
  };
}

interface Titled {
  readonly name: string;
  readonly year: string;
}

function titled(kind: CatalogueKind, { name, year }: Titled): ItemSummary {
  return item(kind, { name, year: Number(year) });
}

type Given = Partial<Omit<ItemSummary, 'kind'>> & { readonly name: string };

/** An item as the adapter gives it: a clean title and the raw name, but for a channel. */
function item(kind: CatalogueKind, given: string | Given): ItemSummary {
  const { name, year, ...rest } = typeof given === 'string' ? { name: given } : given;
  const titled = kind === 'live' ? { title: name } : itemTitleOf(name, year);
  return { kind, id: name, name, ...titled, categoryIds: ['1'], ...rest };
}

const EVERYTHING: Omit<SearchRequest, 'q'> = {
  kinds: ['live', 'movie', 'series'],
  excludeCategoryIds: {},
  includeAdultItems: true,
  limitPerKind: 50,
};

/** A search among items of one kind: the raw names found, best first. */
function among(kind: CatalogueKind, given: readonly (string | Given)[]) {
  const items = given.map((one) => item(kind, one));
  const search = createSearchEngine(items.map((one) => searchRowOf(kind, one)));
  return (q: string, asked: Partial<SearchRequest> = {}): string[] =>
    (search({ ...EVERYTHING, ...asked, q })[kind] ?? []).map(
      ({ at }) => (items[at] as ItemSummary).name,
    );
}

const positionsOf = (found: readonly SearchMatch[] = []): number[] => found.map(({ at }) => at);

describe('what a film is found by', () => {
  it('AC1: ignores case, accents and punctuation', () => {
    const find = among('movie', ['Mérédine', 'Quill-Snout', 'L’Été des Cœurs', 'Brass & Bone!']);
    expect(find('meredine')).toEqual(['Mérédine']);
    expect(find('MÉRÉDINE')).toEqual(['Mérédine']);
    expect(find('quill snout')).toEqual(['Quill-Snout']);
    expect(find("l'ete des coeurs")).toEqual(['L’Été des Cœurs']);
    expect(find('ete')).toEqual(['L’Été des Cœurs']);
    expect(find('brass, bone')).toEqual(['Brass & Bone!']);
  });

  const TAGGED = [
    { name: 'FR - Larkhollow (2019) 4K', addedAt: 4 },
    { name: 'EN - Larkhollow (2019)', addedAt: 3 },
    { name: '|AR| Larkhollow MULTI', addedAt: 2 },
    { name: 'Larkhollow VF', addedAt: 1 },
    { name: 'Larkhollow' },
  ];

  it.each([
    ['fr - larkhollow (2019) 4k', 'FR - Larkhollow (2019) 4K'],
    ['larkhollow fr', 'FR - Larkhollow (2019) 4K'],
    ['fr larkhollow', 'FR - Larkhollow (2019) 4K'],
    ['larkhollow en', 'EN - Larkhollow (2019)'],
    ['larkhollow multi', '|AR| Larkhollow MULTI'],
    ['|ar| larkhollow multi', '|AR| Larkhollow MULTI'],
    ['larkhollow vf', 'Larkhollow VF'],
  ])('AC1, US-29 AC5: "%s" finds its copy first, in any case', (q, first) => {
    const find = among('movie', TAGGED);
    expect(find(q)[0]).toBe(first);
    expect(find(q.toUpperCase())).toEqual(find(q));
  });

  it('AC1: a tag typed leaves out no copy, whichever it is of', () => {
    const find = among('movie', TAGGED);
    const names = TAGGED.map(({ name }) => name);
    expect(find('larkhollow')).toEqual(names);
    expect(find('larkhollow fr')).toEqual(names);
    expect(find('larkhollow vf')).toEqual(['Larkhollow VF', ...names.filter((n) => !/VF/.test(n))]);
    expect(find('larkhollow full hd')).toHaveLength(names.length);
    // The year is no tag, and a word of a tag is none by itself.
    expect(find('larkhollow 2019 vf')).toEqual(names.slice(0, 2));
    expect(find('larkhollow full')).toEqual([]);
  });

  it('US-29 AC5: a tag alone finds the films that have it, after every title it starts a word of', () => {
    const find = among('movie', [
      { name: 'FR - Larkhollow 4K', addedAt: 9 },
      { name: 'Larkhollow VOSTFR', addedAt: 8 },
      { name: 'Un frère', addedAt: 2 },
      { name: 'Frostgate', addedAt: 1 },
    ]);
    expect(find('fr')).toEqual(['Frostgate', 'Un frère', 'FR - Larkhollow 4K']);
    expect(find('4k')).toEqual(['FR - Larkhollow 4K']);
    expect(find('vostfr')).toEqual(['Larkhollow VOSTFR']);
    // Several tags and no title, or a year: the films that have them all.
    expect(find('fr 4k')).toEqual(['FR - Larkhollow 4K']);
    expect(find('fr vostfr')).toEqual([]);
    expect(among('movie', TAGGED)('2019 4k')).toEqual(['FR - Larkhollow (2019) 4K']);
  });

  it('US-29 AC5: finds a film by its raw name when the provider gives another title', () => {
    const find = among('movie', [
      { name: 'FR - The Paper Bridge', title: 'Le Pont de Papier', addedAt: 1 },
      { name: 'Paper Bridges' },
    ]);
    expect(find('pont papier')).toEqual(['FR - The Paper Bridge']);
    expect(find('paper bridge')).toEqual(['Paper Bridges', 'FR - The Paper Bridge']);
  });

  it('US-29 AC5: every name of the clean-title set is found by itself, in any case', () => {
    const items = NAME_CASES.map(({ raw, given }) =>
      item('movie', { name: raw, ...(given === undefined ? {} : { year: given }) }),
    );
    const search = createSearchEngine(items.map((one) => searchRowOf('movie', one)));
    items.forEach(({ name }, at) => {
      if (foldWords(name).length === 0) return;
      for (const q of [name, name.toLowerCase()]) {
        const { movie } = search({ ...EVERYTHING, q, limitPerKind: 1_000 });
        expect(positionsOf(movie), q).toContain(at);
      }
    });
  });

  it('reads a word that is a tag and starts a title word in the better of the two ways', () => {
    const find = among('movie', [
      { name: 'Frostgate Frieze', addedAt: 9 },
      { name: 'FR - Frostgate', addedAt: 1 },
    ]);
    expect(find('fr - frostgate')).toEqual(['FR - Frostgate', 'Frostgate Frieze']);
    expect(find('frostgate fr')).toEqual(['FR - Frostgate', 'Frostgate Frieze']);
    expect(find('fr')).toEqual(['Frostgate Frieze', 'FR - Frostgate']);
  });

  it('AC2: each word typed may be the start of a title word, in any order', () => {
    const find = among('movie', ['Harbour Lantern', 'Harbour Moth']);
    expect(find('harb lan')).toEqual(['Harbour Lantern']);
    expect(find('lan har')).toEqual(['Harbour Lantern']);
    expect(find('harb')).toHaveLength(2);
    // Every word typed must be found, and only at the start of a word.
    expect(find('harbour teapot')).toEqual([]);
    expect(find('tern')).toEqual([]);
  });

  it('AC3: takes one typing mistake in each word of five letters or more', () => {
    const find = among('movie', ['Lanterns of Wick', 'Two Moths']);
    expect(find('lantrns')).toEqual(['Lanterns of Wick']);
    expect(find('lnaterns wick')).toEqual(['Lanterns of Wick']);
    expect(find('lanterns wikc')).toEqual([]);
  });

  it('is found by its year, with its title or alone', () => {
    const find = among('movie', [
      { name: 'Larkhollow (2019)' },
      { name: 'Larkhollow', year: 1998 },
      { name: 'Class of 2019', year: 2003 },
    ]);
    expect(find('larkhollow 2019')).toEqual(['Larkhollow (2019)']);
    expect(find('larkhollow (2019)')).toEqual(['Larkhollow (2019)']);
    expect(find('larkhollow 20')).toEqual(['Larkhollow (2019)']);
    // A title that says it comes before a film of that year.
    expect(find('2019')).toEqual(['Class of 2019', 'Larkhollow (2019)']);
    expect(find('٢٠١٩')).toEqual(['Class of 2019', 'Larkhollow (2019)']);
  });

  it('finds nothing for a query without a word', () => {
    const find = among('movie', ['Larkhollow']);
    expect(find('')).toEqual([]);
    expect(find('  - | …')).toEqual([]);
  });

  it('finds a title of one word that is also a tag', () => {
    expect(among('movie', ['EN | It | 2031'])('it')).toEqual(['EN | It | 2031']);
  });
});

describe('what a channel is found by', () => {
  const find = among('live', [
    'FR: Brivo Tena HD',
    'FR: Brivo Tena FHD',
    'AR: Nova Brivo',
    'Brivo 4K',
  ]);

  it('is found by the words of its raw name: they tell two copies apart', () => {
    expect(find('brivo tena hd')).toEqual(['FR: Brivo Tena HD']);
    expect(find('fr brivo')).toEqual(['FR: Brivo Tena HD', 'FR: Brivo Tena FHD']);
    expect(find('4k')).toEqual(['Brivo 4K']);
  });

  it('wants every word typed: a tag tells two copies of a channel apart', () => {
    expect(find('brivo tena 4k')).toEqual([]);
    expect(find('nova brivo fr')).toEqual([]);
  });

  it('a copy is asked for by the name without its quality, and finds the others however theirs is written (CHORE-NAMES-21)', () => {
    const copies = ['Brivo Tena', 'FR: Brivo Tenaᶠᴴᴰ', 'Brivo Tena ᴴᴰ', 'Brivo Tena 1080 RAW'];
    for (const name of copies) {
      const key = itemFactsOf({ kind: 'live', name }, [])?.key ?? '';
      expect(among('live', copies)(key).sort(), name).toEqual([...copies].sort());
    }
  });

  it('ranks by the name without them', () => {
    expect(find('brivo')).toEqual([
      'Brivo 4K',
      'FR: Brivo Tena HD',
      'FR: Brivo Tena FHD',
      'AR: Nova Brivo',
    ]);
    expect(among('live', ['Freya', 'FR: Brivo'])('fr')).toEqual(['Freya', 'FR: Brivo']);
  });
});

describe('the ranking (AC4)', () => {
  it('puts the exact title first, then its start, then a word of it, then near matches', () => {
    const find = among('movie', [
      { name: 'Lanterm', addedAt: 9 },
      { name: 'The Lantern', addedAt: 8 },
      { name: 'Lanterns', addedAt: 7 },
      { name: 'Lantern Bay', addedAt: 6 },
      { name: 'Lantern', addedAt: 1 },
    ]);
    expect(find('lantern')).toEqual([
      'Lantern',
      'Lanterns',
      'Lantern Bay',
      'The Lantern',
      'Lanterm',
    ]);
  });

  it('reads a query of several words as the start of a title only when it is', () => {
    const find = among('movie', [
      { name: 'Starry Warsum', addedAt: 9 },
      { name: 'Wars of the Star', addedAt: 8 },
      { name: 'Star Wardrobe', addedAt: 1 },
      { name: 'Star War', addedAt: 0 },
    ]);
    expect(find('star war')).toEqual([
      'Star War',
      'Star Wardrobe',
      'Starry Warsum',
      'Wars of the Star',
    ]);
  });

  it('gives ties to the most recently added, then to the order of the provider', () => {
    const find = among('movie', [
      { name: 'Moth One' },
      { name: 'Moth Two', addedAt: 1_000 },
      { name: 'Moth Three', addedAt: 3_000 },
      { name: 'Moth Four', addedAt: 1_000 },
    ]);
    expect(find('moth')).toEqual(['Moth Three', 'Moth Two', 'Moth Four', 'Moth One']);
  });

  it('reads the article ال as no part of a title', () => {
    const find = among('movie', [
      { name: 'سكان مدينة', addedAt: 9 },
      { name: 'المدينة القديمة', addedAt: 8 },
      { name: 'المدينة', addedAt: 1 },
    ]);
    expect(find('مدينة')).toEqual(['المدينة', 'المدينة القديمة', 'سكان مدينة']);
    // The article typed: the titles that have it, then the one that has not.
    expect(find('المدينة')).toEqual(['المدينة', 'المدينة القديمة', 'سكان مدينة']);
  });

  /** Films as given, and more newer ones than the limit that have the word in their titles. */
  const amongMany = (word: string, given: readonly string[]) =>
    among('movie', [
      ...given.map((name, at) => ({ name, addedAt: given.length - at })),
      ...Array.from({ length: 60 }, (_, n) => ({ name: `Lamp ${n} of ${word}`, addedAt: 100 + n })),
    ]);

  it('AC1: a tag typed keeps the title in its rank, the copies that have the tag first', () => {
    const find = amongMany('Mothers', ['FR - Moth', 'Moth VF', 'Moth Season']);
    const inOrder = ['FR - Moth', 'Moth VF', 'Moth Season'];
    const vfFirst = ['Moth VF', 'FR - Moth', 'Moth Season'];
    for (const [q, first] of [
      ['moth', inOrder],
      // One copy has the tag.
      ['moth vf', vfFirst],
      ['vf moth', vfFirst],
      ['MOTH VF', vfFirst],
      ['moth fr', inOrder],
      // None has it.
      ['moth 4k', inOrder],
      ['Moth VOSTFR', inOrder],
      ['moth full hd', inOrder],
    ] as const) {
      const found = find(q);
      expect(found.slice(0, 3), q).toEqual(first);
      // The newest of the others fill the rest.
      expect(found, q).toHaveLength(50);
      expect(found[3], q).toBe('Lamp 59 of Mothers');
    }
  });

  it('AC1: of several tags typed, the copies that lack the fewest come first', () => {
    const find = amongMany('Mothers', ['EN - Moth', 'Moth 4K', 'FR - Moth 4K VF', 'FR - Moth 4K']);
    expect(find('fr moth 4k').slice(0, 4)).toEqual([
      'FR - Moth 4K VF',
      'FR - Moth 4K',
      'Moth 4K',
      'EN - Moth',
    ]);
  });

  it('AC1: a tag typed that is close to a word of the title or to another tag is only a tag', () => {
    // "fr" starts "frostgate", and is not the title's next word.
    const frostgate = amongMany('Frostgate', ['EN - Frostgate', 'FR - Frostgate']);
    expect(frostgate('frostgate fr').slice(0, 2)).toEqual(['FR - Frostgate', 'EN - Frostgate']);
    expect(frostgate('fr - frostgate').slice(0, 2)).toEqual(['FR - Frostgate', 'EN - Frostgate']);
    // So does "frets"; "it" is a tag as well, but here it is the title's next word.
    expect(amongMany('It Frets', ['EN - It Frets'])('it frets fr')[0]).toBe('EN - It Frets');
    // One letter apart.
    expect(amongMany('Mufti', ['EN - Mufti'])('mufti multi')[0]).toBe('EN - Mufti');
    expect(amongMany('Mothers', ['Moth 1080i'])('moth 1080p')[0]).toBe('Moth 1080i');
  });

  it('AC1: a word typed that is a tag too is looked for in the title, and not required', () => {
    const find = among('movie', [
      { name: 'Moves Like Fog', addedAt: 9 },
      { name: 'It Moves On', addedAt: 8 },
      { name: 'Moves', addedAt: 7 },
      { name: 'It Moves', addedAt: 1 },
    ]);
    expect(find('it moves')).toEqual(['It Moves', 'Moves', 'It Moves On', 'Moves Like Fog']);
  });

  it('ranks as the words of the criterion say, on 2,000 made-up titles, with a tag or without', () => {
    const LETTERS = ['ba', 'be', 'bi', 'ra', 're'];
    let seed = 38;
    const pick = (size: number): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((seed / 2_147_483_648) * size);
    };
    const word = (): string =>
      Array.from({ length: 1 + pick(2) }, () => LETTERS[pick(LETTERS.length)]).join('');
    const title = (): string => Array.from({ length: 1 + pick(3) }, word).join(' ');
    const titles = Array.from({ length: 2_000 }, title);
    const rankOf = (name: string, q: string): number => {
      if (name === q) return 0;
      if (name.startsWith(q)) return 1;
      const starts = (typed: string): boolean => name.split(' ').some((w) => w.startsWith(typed));
      return q.split(' ').every(starts) ? 2 : 3;
    };
    // One in three has a tag.
    const isTagged = (at: number): boolean => at % 3 === 0;
    const rows = titles.map((name, at) =>
      searchRowOf('movie', item('movie', isTagged(at) ? `${name} VF` : name)),
    );
    const search = createSearchEngine(rows);
    for (const q of Array.from({ length: 40 }, title)) {
      const find = (asked: string) =>
        search({ ...EVERYTHING, q: asked, limitPerKind: 2_000 }).movie;
      // No typed word has five letters: a title is found when every word starts one of its words.
      const expected = titles
        .map((name, at) => ({ at, rank: rankOf(name, q) }))
        .filter(({ rank }) => rank < 3)
        .sort((a, b) => a.rank - b.rank || a.at - b.at);
      const typed = q.split(' ').length;
      expect(find(q), q).toEqual(expected.map(({ at, rank }) => ({ at, rank: rank * typed })));
      // One word more is typed, and none has it.
      expect(find(`${q} 4k`), q).toEqual(
        expected.map(({ at, rank }) => ({ at, rank: rank * (typed + 1) + 1 })),
      );
      const taggedFirst = expected
        .map(({ at, rank }) => ({ at, rank: rank * (typed + 1) + (isTagged(at) ? 0 : 1) }))
        .sort((a, b) => a.rank - b.rank);
      expect(find(`${q} vf`), q).toEqual(taggedFirst);
      expect(find(`vf ${q}`), q).toEqual(taggedFirst);
    }
  });
});

describe('the rank a match gives (CORE-16)', () => {
  const ranked = (kind: CatalogueKind, names: readonly string[], q: string) => {
    const rows = names.map((name, at) =>
      searchRowOf(kind, item(kind, { name, addedAt: names.length - at })),
    );
    const found = createSearchEngine(rows)({ ...EVERYTHING, q })[kind] ?? [];
    return found.map(({ at, rank }) => [names[at], rank]);
  };

  // From one rank of AC4 to the next: the number of words typed.
  it.each<[language: string, q: string, expected: readonly [name: string, rank: number][]]>([
    [
      'English, one word',
      'lantern',
      [
        ['Lantern', 0],
        ['Lantern Bay', 1],
        ['Lanterns', 1],
        ['The Lantern', 2],
        ['Lanterm', 3],
      ],
    ],
    [
      'English, two words',
      'paper lantern',
      [
        ['Paper Lantern', 0],
        ['Paper Lanterns', 2],
        ['Lantern of Paper', 4],
        ['Paper Lanterm', 6],
      ],
    ],
    [
      'French',
      'etoile doree',
      [
        ['Étoile dorée', 0],
        ['Étoile dorée du nord', 2],
        ['L’Étoile dorée', 4],
        ['Étiole dorée', 6],
      ],
    ],
    [
      'Arabic, one word',
      'مدينة',
      [
        ['المدينة', 0],
        ['المدينة القديمة', 1],
        ['سكان المدينة', 2],
        ['مدرنة', 3],
      ],
    ],
    [
      'Arabic, two words, other letter forms',
      'مناره الضباب',
      [
        ['منارة الضباب', 0],
        ['منارة الضباب البعيدة', 2],
        ['الضباب فوق المنارة', 4],
        ['منارة الضبان', 6],
      ],
    ],
  ])('R1 is right in %s: "%s"', (_language, q, expected) => {
    const names = expected.map(([name]) => name);
    expect(ranked('movie', names, q)).toEqual(expected);
    expect(ranked('series', names, q)).toEqual(expected);
    // The oldest first: only the two of one rank change places.
    const byRank = [...expected].reverse().sort(([, a], [, b]) => a - b);
    expect(ranked('movie', names.reverse(), q)).toEqual(byRank);
  });

  it('R1 counts the tags typed that a film lacks, inside the rank of its title', () => {
    const names = ['FR - Moth 4K', 'FR - Moth', 'Moth', 'Moth Season 4K', 'Of a Moth'];
    expect(ranked('movie', names, 'moth fr 4k')).toEqual([
      ['FR - Moth 4K', 0],
      ['FR - Moth', 1],
      ['Moth', 2],
      ['Moth Season 4K', 4],
      ['Of a Moth', 8],
    ]);
    // A tag alone is a near match. A channel's must be there.
    expect(ranked('movie', names, 'fr')).toEqual([
      ['FR - Moth 4K', 3],
      ['FR - Moth', 3],
    ]);
    expect(ranked('live', ['FR: Brivo HD', 'FR: Brivo Tena HD', 'Brivo'], 'brivo hd')).toEqual([
      ['FR: Brivo HD', 0],
      ['FR: Brivo Tena HD', 2],
    ]);
  });

  const names = [...SEARCH_CASES, ...NAME_CASES].map(({ raw }) => raw);
  const typed = SEARCH_CASES.flatMap(({ found }) => found);

  it('R2 is the same alone in a catalogue as among all the others', () => {
    const rows = names.map((name) => searchRowOf('movie', item('movie', name)));
    const together = createSearchEngine(rows);
    // One in seven, and the texts that find any of the names.
    const alone = rows.flatMap((row, at) =>
      at % 7 === 0 ? [{ at, search: createSearchEngine([row]) }] : [],
    );
    for (const q of typed) {
      const request = { ...EVERYTHING, q, limitPerKind: rows.length };
      const ranks = new Map(together(request).movie?.map(({ at, rank }) => [at, rank]));
      expect(ranks.size, q).toBeGreaterThan(0);
      expect(
        alone.map(({ search }) => search(request).movie?.[0]?.rank),
        q,
      ).toEqual(alone.map(({ at }) => ranks.get(at)));
    }
  });

  it('R3 puts the answers of two catalogues in the order of one that has both', () => {
    const all = names.map((name, at) => ({
      at,
      addedAt: (at * 7) % 11,
      row: searchRowOf('movie', item('movie', { name, addedAt: (at * 7) % 11 })),
    }));
    const searchIn = (part: typeof all) => {
      const search = createSearchEngine(part.map(({ row }) => row));
      return (q: string) =>
        (search({ ...EVERYTHING, q, limitPerKind: 5 }).movie ?? []).map(({ at, rank }) => ({
          ...(part[at] as (typeof all)[number]),
          rank,
        }));
    };
    const whole = searchIn(all);
    const parts = [0, 1].map((part) => searchIn(all.filter(({ at }) => at % 2 === part)));
    for (const q of [...typed, 'a', 'l', 'ا', 'larkhollow 4k', 'the fr']) {
      const merged = parts
        .flatMap((search) => search(q))
        .sort((a, b) => a.rank - b.rank || b.addedAt - a.addedAt || a.at - b.at);
      expect(merged.slice(0, 5), q).toEqual(whole(q));
    }
  });
});

describe('what a search leaves out', () => {
  const items = [
    item('live', { name: 'Moth News', categoryIds: ['1'] }),
    item('movie', { name: 'Moth', categoryIds: ['1'], addedAt: 5 }),
    item('movie', { name: 'Moth Two', categoryIds: ['1', '2'], addedAt: 4 }),
    item('movie', { name: 'Moth Three', categoryIds: [], addedAt: 3 }),
    item('movie', { name: 'Moth Four', categoryIds: ['3'], adult: true, addedAt: 2 }),
    item('series', { name: 'Moth Tales', categoryIds: ['1'] }),
  ];
  const search = createSearchEngine(
    items.map((one) => searchRowOf(one.kind as CatalogueKind, one)),
  );
  const find = (asked: Partial<SearchRequest>) => {
    const { live, movie, series }: SearchMatches = search({ ...EVERYTHING, q: 'moth', ...asked });
    return {
      ...(live && { live: positionsOf(live) }),
      ...(movie && { movie: positionsOf(movie) }),
      ...(series && { series: positionsOf(series) }),
    };
  };

  it('answers each kind asked for, and only those, with positions among the rows', () => {
    expect(find({})).toEqual({ live: [0], movie: [1, 2, 3, 4], series: [5] });
    expect(find({ kinds: ['series'] })).toEqual({ series: [5] });
    expect(find({ kinds: ['live', 'series'], q: 'tales' })).toEqual({ live: [], series: [5] });
  });

  it('leaves out an item whose categories are all excluded, within its kind', () => {
    expect(find({ excludeCategoryIds: { movie: ['1'] } })).toEqual({
      live: [0],
      movie: [2, 3, 4],
      series: [5],
    });
    expect(find({ excludeCategoryIds: { movie: ['1', '2', '3'] } }).movie).toEqual([3]);
  });

  it('leaves out the items the panel marks as adult, unless asked', () => {
    expect(find({ includeAdultItems: false }).movie).toEqual([1, 2, 3]);
  });

  it('gives at most the limit of each kind, and counts only what it may show', () => {
    expect(find({ limitPerKind: 2 })).toEqual({ live: [0], movie: [1, 2], series: [5] });
    expect(find({ limitPerKind: 2, excludeCategoryIds: { movie: ['1'] } }).movie).toEqual([2, 3]);
    // Over the ranks together: the exact title, then one of the three that start with it.
    expect(find({ limitPerKind: 2, q: 'moth two' }).movie).toEqual([2]);
  });

  it('answers an empty catalogue', () => {
    expect(createSearchEngine([])({ ...EVERYTHING, q: 'moth' })).toEqual({
      live: [],
      movie: [],
      series: [],
    });
  });
});

describe('a prepared row', () => {
  it('is the name without its tags, and beside it the rest of the raw name and the year', () => {
    const film = item('movie', { name: 'FR - Le Phare Gris (2019) 4K', addedAt: 7, adult: false });
    expect(searchRowOf('movie', film)).toEqual({
      kind: 'movie',
      titleWords: 'le phare gris',
      otherWords: 'fr 2019 4k',
      categoryIds: ['1'],
      addedAt: 7,
      adult: false,
    });
    expect(searchRowOf('live', item('live', '|FR| Brivo Tena HD'))).toEqual({
      kind: 'live',
      titleWords: 'brivo tena',
      otherWords: 'fr hd',
      categoryIds: ['1'],
    });
    expect(searchRowOf('series', item('series', 'Moth'))).toMatchObject({ otherWords: '' });
    // The provider's year, once, and only when the name doesn't say it.
    const otherWordsOf = (name: string): string =>
      searchRowOf('series', item('series', { name, year: 2019 })).otherWords;
    expect(otherWordsOf('Moth HD')).toBe('hd 2019');
    expect(otherWordsOf('Moth 2019 HD')).toBe('2019 hd');
    expect(otherWordsOf('Class of 2019')).toBe('');
  });

  it('is plain data: JSON gives it back as it was', () => {
    const rows = SEARCH_CASES.map(({ raw }) => searchRowOf('movie', item('movie', raw)));
    const reloaded = JSON.parse(JSON.stringify(rows)) as SearchRow[];
    expect(reloaded).toEqual(rows);
  });

  it('packed, may be kept and searched by another run: the companion does (CMP-03a)', () => {
    const rows = [...SEARCH_CASES, ...NAME_CASES].map(({ raw }, at) =>
      searchRowOf('movie', item('movie', { name: raw, addedAt: at % 9, adult: at % 5 === 0 })),
    );
    const { words, places, ranges, ...numbers } = packRows(rows);
    const kept = JSON.parse(JSON.stringify({ words, places, ranges })) as Pick<
      PackedRows,
      'words' | 'places' | 'ranges'
    >;
    const [fromRows, fromKept] = [
      createSearchEngine(rows),
      searchEngineOf({ ...kept, ...numbers, words: wordListOf(kept.words) }),
    ];
    // Nothing beside the text but typed arrays: bytes, for the one who writes them.
    expect(Object.values(numbers).every((list) => ArrayBuffer.isView(list))).toBe(true);
    for (const q of SEARCH_CASES.flatMap(({ found }) => found)) {
      const request = { ...EVERYTHING, q, includeAdultItems: q.length % 2 === 0 };
      expect(fromKept(request), q).toEqual(fromRows(request));
    }
  });

  it('is made of a name of any length in a time that grows with it, no faster', () => {
    // Every word of the title was looked up in a list: 80,000 letters took a second or two, and this
    // name, which a provider can send, a minute.
    const film = item('movie', { name: `FR ${'a '.repeat(200_000)}`, title: 'a '.repeat(199_999) });
    expect(searchRowOf('movie', film)).toMatchObject({ otherWords: 'fr a' });
  });

  it('is what it was before that, for the titles of the synthetic catalogue', async () => {
    const lookedUp = (raw: readonly string[], clean: readonly string[]): string => {
      const left = raw.slice();
      for (const word of clean) {
        const at = left.indexOf(word);
        if (at >= 0) left.splice(at, 1);
      }
      return left.join(' ');
    };
    const generator = await vi.importActual<Generator>(
      '../../../test-fixtures/generate-catalogue/index.ts',
    );
    // A category gives its titles their tags: many small ones, not the full catalogue, whose lists
    // are made whole (71,234 films) and begin with two large categories that have hardly any.
    const wide = { categories: 60, maxCategorySize: 40 };
    const small = generator.SAMPLE_SPEC;
    const catalogue = generator.createCatalogue({
      ...small,
      live: { ...small.live, channels: 300, ...wide },
      vod: { ...small.vod, films: 300, ...wide },
      series: { ...small.series, series: 300, ...wide },
    });
    // It repeats no word in a name. Here the title has one of the copies, or two of three.
    const repeated = [
      { name: 'FR Moth HD Moth', title: 'Moth' },
      { name: 'FR Moth HD Moth Moth', title: 'Moth Moth' },
      { name: 'HD Moth 4K HD', title: 'Moth HD' },
      { name: 'Moth 2019 FR 2019', title: 'Moth 2019', year: 2019 },
    ];
    const items = [
      ...[...catalogue.liveStreams()].map(({ name }) => item('live', name)),
      ...[...catalogue.vodStreams()].map((one) => titled('movie', one)),
      ...[...catalogue.series()].map((one) => titled('series', one)),
      ...[...SEARCH_CASES, ...NAME_CASES].map(({ raw }) => item('movie', raw)),
      ...repeated.map((one) => item('movie', one)),
    ];
    const seen = new Set<string>();
    const others = items.filter((one) => {
      const title = one.kind === 'live' ? cleanTitle(one.name).title : one.title;
      const raw = foldWords(one.name);
      if (one.year !== undefined && !raw.includes(String(one.year))) raw.push(String(one.year));
      const { otherWords } = searchRowOf(one.kind as CatalogueKind, one);
      seen.add(otherWords);
      return otherWords !== lookedUp(raw, foldWords(title));
    });
    expect(others).toEqual([]);
    expect(items.length).toBeGreaterThan(900);
    expect(seen.size).toBeGreaterThan(100);
  });

  it('is not needed any more once the engine is made', () => {
    const rows = [searchRowOf('movie', item('movie', 'Moth'))];
    const search = createSearchEngine(rows);
    rows.length = 0;
    expect(search({ ...EVERYTHING, q: 'moth' }).movie).toEqual([{ at: 0, rank: 0 }]);
  });
});

describe('Arabic and mixed-script names (AC5–AC9)', () => {
  const find = among(
    'movie',
    SEARCH_CASES.map(({ raw }) => raw),
  );

  it('has at least 50 of them, each once', () => {
    expect(new Set(SEARCH_CASES.map(({ raw }) => raw)).size).toBe(SEARCH_CASES.length);
    expect(SEARCH_CASES.length).toBeGreaterThanOrEqual(50);
  });

  it.each(SEARCH_CASES)('$raw', ({ raw, found, notFound = [] }) => {
    for (const q of found) expect(find(q), q).toContain(raw);
    for (const q of notFound) expect(find(q), q).not.toContain(raw);
  });
});
