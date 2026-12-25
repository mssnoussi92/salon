// What FILE_FORMAT covers (CMP-03a, F7; DESIGN.md §5). The query is cut into words by today's code,
// the titles in a file were cut by the code that built it: when the two differ, a search misses
// titles and nothing says so. So the words, the tags and the layout that a format stands for are
// written down here. The title and language rules have versions of their own in the header (RULES,
// CHORE-SEARCH-17): they move a word from the title to the words beside it, or change a tag, and a
// search misses a title for that in one corner only (DESIGN.md §5). So are the facts (US-64): what a
// number and each of its bits says of a title. Invented names only.
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import {
  classifyCategory,
  CONTENT_LANGUAGE_RULES,
  GENRE_IDS,
  itemTitleOf,
  LANG_TAGS,
  type CatalogueKind,
  type ItemSummary,
  type LangTag,
} from '@salon/core/domain';
import { searchRowOf } from '@salon/core/search';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { asFormat1, category, item } from './index.test-support.ts';
import { createIndexFileMaker } from './index-file.ts';
import { FILE_FORMAT, ITEMS_PER_BLOCK } from './rows.ts';

const WHAT_TO_DO = `
What an index file holds of the same names is no longer what FORMAT in this test says.

The files on the server were made by the code before yours. If you meant this change, it is one of three:
  - a word is on the other side of the |, or a tag or a genre differs, because you changed TITLE_RULES,
    CONTENT_LANGUAGE_RULES or GENRE_RULES and raised their dataVersion. Leave FILE_FORMAT: a file says
    which rules made it, still answers, and is built again when a device asks. In
    index-format.test.ts, put in FORMAT what was received below;
  - there is one list of numbers more beside the facts, under a name of its own in the header, and
    FACT_LISTS doesn't have it: the builds before yours pass over it (DESIGN.md §5, N4). Leave
    FILE_FORMAT, and put the new layout in FORMAT;
  - anything else: names are cut into other words, the layout is another, or a number of a title's
    facts says something else (another order of LANG_TAGS or GENRE_IDS, another limit of the ratings).
    With the same number the old files would still be opened, and searches would miss titles in them
    without a word:
      1. raise FILE_FORMAT by one, in server/companion/src/modules/search-index/rows.ts, and take
         FORMAT_WITHOUT_FACTS out with its test here: the files of the old formats are then removed,
         and each index is built again when a device asks for it;
      2. put the new number in FORMAT together with what was received. Never the one without the other.
If you did not mean it, the change is in core/search, core/domain (text, language, smart), rows.ts,
facts.ts or index-file.ts.
`;

/** What the format of this number holds of the names below. */
const FORMAT = {
  number: 2,
  /** A name: the words of its title | its other words. */
  words: {
    'FR: Brivo Tena FHD': 'brivo tena | fr fhd',
    '|AR| نوفا بريفو 4K': 'نوفا بريفو | ar 4k',
    'FR - Le Phare Gris (2019) 4K': 'le phare gris | fr 2019 4k',
    '[VOSTFR] L’Été des Cœurs': 'l ete des coeurs | vostfr',
    'Quill-Snout & Bone! MULTI': 'quill snout bone | multi 1998',
    'EN | It | 2031': 'it 2031 | en',
    'أسرار آل زعتر ٢٠٢٤': 'اسرار ال زعتر 2024 | ',
    'The Paper Bridge | جسر الورق': 'the paper bridge جسر الورق | ',
    'م\u064Fن\u064Eار\u0629 الضبـ\u0640اب [مترجم]': 'مناره الضباب | مترجم',
    'AR-SUB Kervanlı Yol S01': 'ar sub kervanlı yol s01 | ',
  },
  /** The name of a category: its language tags. */
  tags: {
    'FR | Sports News': 'fr',
    'Tunisia تونس': 'ar',
    'Films VOSTFR': 'sub',
    'مدبلج عربي': 'ar dub-ar',
    Kids: '',
    'English Sub': 'sub',
    Türkçe: 'other',
  },
  /** The bit of each, from the first; and a title's facts: rating, year, languages, genres. */
  languages: 'fr ar en sub dub-ar other',
  genres:
    'action animation comedy crime documentary drama family fantasy history horror music romance science-fiction thriller war western',
  facts: {
    'Le Phare Gris (2019) VOSTFR': [82, 120, 0b001001, 0b100100],
    'Moth Season': [95, 1, 0b010110, 2 ** 15],
    'Quill-Snout & Bone!': [0, 201, 0b100000, 0b1],
  },
  /** These few names fill no block, so the layout below doesn't show it. */
  titlesToABlock: 500,
  /** The SHA-256 of all that follows the header, unzipped, in a file of these names. */
  layout: '542b5ee58d5c8794a20f21c96e3cf0991253e5db79d66ed3b30a9f4d405320bf',
  /** The same of format 1, as the release that wrote it had it here: today's without the facts. */
  layoutWithoutFacts: 'c1c5cf24cd044859a2eabdf3addc61fe6b9605eb75cec55c6a729e22c16d56c4',
};

const NAMES: readonly (readonly [kind: CatalogueKind, name: string, year?: number])[] = [
  ['live', 'FR: Brivo Tena FHD'],
  ['live', '|AR| نوفا بريفو 4K'],
  ['movie', 'FR - Le Phare Gris (2019) 4K'],
  ['movie', '[VOSTFR] L’Été des Cœurs'],
  ['movie', 'Quill-Snout & Bone! MULTI', 1998],
  ['movie', 'EN | It | 2031'],
  ['movie', 'أسرار آل زعتر ٢٠٢٤'],
  ['movie', 'The Paper Bridge | جسر الورق'],
  ['series', 'م\u064Fن\u064Eار\u0629 الضبـ\u0640اب [مترجم]'],
  ['series', 'AR-SUB Kervanlı Yol S01'],
];
const CATEGORIES: readonly (readonly [kind: CatalogueKind, name: string])[] = [
  ['live', 'FR | Sports News'],
  ['live', 'Tunisia تونس'],
  ['movie', 'Films VOSTFR'],
  ['movie', 'مدبلج عربي'],
  ['movie', 'Kids'],
  ['series', 'English Sub'],
  ['series', 'Türkçe'],
];

const ITEMS = NAMES.map(([kind, name, year], at): ItemSummary => {
  const titled = kind === 'live' ? { title: name } : itemTitleOf(name, year);
  // In the facts alone, both bytes of it: a title's line has no genre.
  const genre = kind === 'live' ? {} : { genre: 'Drama, Western' };
  return { kind, id: String(at), name, ...titled, categoryIds: ['1'], addedAt: at, ...genre };
});

/** Titles that say more of themselves, and the tags of the category each is in. */
const TOLD: readonly (readonly [name: string, langTags: LangTag[], more: Partial<ItemSummary>])[] =
  [
    ['Le Phare Gris (2019) VOSTFR', ['fr'], { rating: 8.2, genre: 'Comédie, Drame' }],
    ['Moth Season', ['ar', 'en', 'dub-ar'], { rating: 9.5, year: 1900, genre: 'Western' }],
    ['Quill-Snout & Bone!', ['other'], { rating: 9.6, year: 2100, genre: 'Action' }],
  ];

it('F7 other words or tags from the same names fail this test, which says what to raise', () => {
  const words = ITEMS.map((item) => {
    const { titleWords, otherWords } = searchRowOf(item.kind as CatalogueKind, item);
    return [item.name, `${titleWords} | ${otherWords}`];
  });
  const tags = CATEGORIES.map(([kind, name]) => [
    name,
    classifyCategory(name, kind, CONTENT_LANGUAGE_RULES).tags.join(' '),
  ]);
  expect(
    {
      number: FILE_FORMAT,
      words: Object.fromEntries(words) as unknown,
      tags: Object.fromEntries(tags) as unknown,
    },
    WHAT_TO_DO,
  ).toEqual({ number: FORMAT.number, words: FORMAT.words, tags: FORMAT.tags });
});

it('F7, N7b so do other facts of the same titles, or another order of the tags or the genres', () => {
  const maker = createIndexFileMaker(TOLD.map(([, tags], at) => category('movie', `${at}`, tags)));
  const facts = TOLD.map(([name, , more], at) => {
    const { kept } = maker.add('movie', {
      ...item('movie', String(at), name, { categoryIds: [String(at)] }),
      ...more,
    });
    const { ratings, years, languages, genres } = kept;
    return [name, [ratings, years, languages, genres]];
  });
  expect(
    {
      number: FILE_FORMAT,
      languages: LANG_TAGS.join(' '),
      genres: GENRE_IDS.join(' '),
      facts: Object.fromEntries(facts) as unknown,
    },
    WHAT_TO_DO,
  ).toEqual({
    number: FORMAT.number,
    languages: FORMAT.languages,
    genres: FORMAT.genres,
    facts: FORMAT.facts,
  });
});

describe('the bytes of a file of these names', () => {
  let folder: string;
  let path: string;
  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'salon-index-format-'));
    path = join(folder, 'names.part');
    const maker = createIndexFileMaker([]);
    for (const one of ITEMS) maker.add(one.kind as CatalogueKind, one);
    await maker.write(path, 1);
  });
  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  /** Of all that follows the header, unzipped. */
  const layoutOf = (): string => {
    const file = readFileSync(path);
    const content = gunzipSync(file.subarray(file.indexOf('\n') + 1));
    return createHash('sha256').update(content).digest('hex');
  };

  it('F7 another layout of the same titles fails this test too', () => {
    const layout = layoutOf();
    expect({ number: FILE_FORMAT, titlesToABlock: ITEMS_PER_BLOCK, layout }, WHAT_TO_DO).toEqual({
      number: FORMAT.number,
      titlesToABlock: FORMAT.titlesToABlock,
      layout: FORMAT.layout,
    });
  });

  it('F7, N1 a file of format 1 is this one without the facts, so it still answers a search', () => {
    asFormat1(path);
    expect(layoutOf(), WHAT_TO_DO).toBe(FORMAT.layoutWithoutFacts);
  });
});
