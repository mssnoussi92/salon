// What FILE_FORMAT covers (CMP-03a, F7; DESIGN.md §5). The query is cut into words by today's code,
// the titles in a file were cut by the code that built it: when the two differ, a search misses
// titles and nothing says so. So the words, the tags and the layout that a format stands for are
// written down here. The title and language rules have versions of their own in the header (RULES,
// CHORE-SEARCH-17): they move a word from the title to the words beside it, or change a tag, and a
// search misses a title for that in one corner only (DESIGN.md §5). Invented names only.
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import {
  classifyCategory,
  CONTENT_LANGUAGE_RULES,
  itemTitleOf,
  type CatalogueKind,
  type ItemSummary,
} from '@salon/core/domain';
import { searchRowOf } from '@salon/core/search';
import { expect, it } from 'vitest';
import { createIndexFileMaker } from './index-file.ts';
import { FILE_FORMAT, ITEMS_PER_BLOCK } from './rows.ts';

const WHAT_TO_DO = `
What an index file holds of the same names is no longer what FORMAT in this test says.

The files on the server were made by the code before yours. If you meant this change, it is one of two:
  - a word is on the other side of the |, or a tag differs, because you changed TITLE_RULES or
    CONTENT_LANGUAGE_RULES and raised their dataVersion. Leave FILE_FORMAT: a file says which rules
    made it, still answers, and is built again when a device asks. In index-format.test.ts, put in
    FORMAT what was received below;
  - anything else: names are cut into other words, or the layout is another. With the same number the
    old files would still be opened, and searches would miss titles in them without a word:
      1. raise FILE_FORMAT by one, in server/companion/src/modules/search-index/rows.ts: the files of
         the old format are then removed, and each index is built again when a device asks for it;
      2. put the new number in FORMAT together with what was received. Never the one without the other.
If you did not mean it, the change is in core/search, core/domain (text, language), rows.ts or
index-file.ts.
`;

/** What the format of this number holds of the names below. */
const FORMAT = {
  number: 1,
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
  /** These few names fill no block, so the layout below doesn't show it. */
  titlesToABlock: 500,
  /** The SHA-256 of all that follows the header, unzipped, in a file of these names. */
  layout: 'c1c5cf24cd044859a2eabdf3addc61fe6b9605eb75cec55c6a729e22c16d56c4',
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
  return { kind, id: String(at), name, ...titled, categoryIds: ['1'], addedAt: at };
});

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

it('F7 so does another layout of the same titles', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'salon-index-format-'));
  try {
    const path = join(folder, 'names.part');
    const maker = createIndexFileMaker();
    for (const item of ITEMS) maker.add(item.kind as CatalogueKind, item);
    await maker.write(path, 1, []);
    const file = readFileSync(path);
    const content = gunzipSync(file.subarray(file.indexOf('\n') + 1));
    const layout = createHash('sha256').update(content).digest('hex');
    expect({ number: FILE_FORMAT, titlesToABlock: ITEMS_PER_BLOCK, layout }, WHAT_TO_DO).toEqual({
      number: FORMAT.number,
      titlesToABlock: FORMAT.titlesToABlock,
      layout: FORMAT.layout,
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
