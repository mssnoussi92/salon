// The indexes of an invented household (CMP-08): accounts of 20,000 to 45,000 titles, written as a build
// writes them. Their providers sell much the same films, so most titles are in several accounts under a
// name of the list's own (`FR - …`, `… 4K`), and some are in one alone.
//
// Every word is made of syllables, and none is kept for being a real one: QA-04's generator knows a
// thousand words, where the matcher of a real account has tens of thousands. The same household each time.
import { rename } from 'node:fs/promises';
import {
  itemTitleOf,
  type CatalogueKind,
  type Category,
  type IndexId,
  type ItemSummary,
} from '@salon/core/domain';
import {
  createIndexFileMaker,
  indexFileOf,
  partFileOf,
} from '../src/modules/search-index/index-file.ts';

/** Numbers from 0 to 1, always the same ones (mulberry32). */
export function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

const LATIN = {
  starts: [...'bcdfglmnprstv', 'br', 'ch', 'cl', 'dr', 'fr', 'gr', 'pl', 'st', 'tr', ''],
  vowels: ['a', 'e', 'i', 'o', 'u', 'é', 'ou', 'an', 'on', 'ai'],
  ends: ['', '', '', 'r', 's', 'l', 'n', 't', 'nt', 'rd'],
};
const ARABIC = {
  starts: [...'بتثجحخدرزسشصطعغفقكلمنهو'],
  vowels: ['ا', 'ي', 'و', '', '', 'ا'],
  ends: ['', '', 'ة', 'ن', 'ر', 'ى', 'ء'],
};

const WORDS = 60_000;
const WORKS = 90_000;
/** A few words are in many titles, and most in few. */
const often = (random: () => number, count: number): number => Math.floor(count * random() ** 2.6);
const oneOf = <T>(random: () => number, list: readonly T[]): T =>
  list[Math.floor(random() * list.length)] as T;

function wordsFrom(random: () => number): { readonly latin: string[]; readonly arabic: string[] } {
  const wordOf = ({ starts, vowels, ends }: typeof LATIN): string =>
    Array.from({ length: 1 + Math.floor(random() * 3) }, () =>
      [starts, vowels, ends].map((part) => oneOf(random, part)).join(''),
    ).join('');
  const listOf = (letters: typeof LATIN, count: number, more: (word: string) => string) =>
    [...new Set(Array.from({ length: count }, () => more(wordOf(letters))))].filter(
      (word) => word.length > 1,
    );
  return {
    latin: listOf(LATIN, WORDS, (word) => word),
    arabic: listOf(ARABIC, WORDS / 3, (word) => {
      const given = random();
      return given < 0.3 ? `ال${word}` : given < 0.4 ? `أ${word}` : word;
    }),
  };
}

const KINDS: readonly (readonly [kind: CatalogueKind, share: number])[] = [
  ['movie', 0.68],
  ['series', 0.14],
  ['live', 0.18],
];
const TAGS = ['', '', 'FR - ', 'FR - ', 'EN: ', '|AR| ', 'AR - ', 'TR | '];
const AFTER = ['', '', '', '', ' 4K', ' FHD', ' VOSTFR', ' HD'];
const LISTS = 120;
const DAY_MS = 86_400_000;
const NOW = 1_798_000_000_000;

/** Puts the household's indexes in the folder; gives their IDs and how many titles each has. */
export async function writeHousehold(
  folder: string,
  accounts: number,
): Promise<readonly { readonly indexId: IndexId; readonly titles: number }[]> {
  const random = randomFrom(20);
  const { latin, arabic } = wordsFrom(random);
  const nameOf = (): string => {
    const words = random() < 0.3 ? arabic : latin;
    const count = 1 + Math.floor(random() * 4);
    const name = Array.from({ length: count }, () => words[often(random, words.length)]).join(' ');
    return random() < 0.06 ? `${name} ${String(1 + Math.floor(random() * 9))}` : name;
  };
  const works = Array.from({ length: WORKS }, () => ({
    name: nameOf(),
    year: 1960 + Math.floor(67 * random() ** 0.4),
  }));

  const household: { indexId: IndexId; titles: number }[] = [];
  for (let account = 0; account < accounts; account += 1) {
    const indexId = (account + 1).toString(16).padStart(32, 'a') as IndexId;
    const titles = 20_000 + Math.round((25_000 * ((account * 7) % accounts)) / (accounts - 1));
    const categories = KINDS.flatMap(([kind]) =>
      Array.from({ length: LISTS }, (_, at): Category => {
        const tag = (['ar', 'fr', 'en', 'other'] as const)[at % 4] ?? 'other';
        const name = `${tag.toUpperCase()} | ${String(at)}`;
        return { kind, id: String(at), name, order: at, adult: at === 7, langTags: [tag] };
      }),
    );
    const maker = createIndexFileMaker(categories);
    for (const [kind, share] of KINDS) {
      for (let at = 0; at < Math.round(titles * share); at += 1) {
        const work = random() < 0.9 ? oneOf(random, works) : { name: nameOf(), year: 2020 };
        const year = kind === 'live' || random() < 0.2 ? '' : ` (${String(work.year)})`;
        const name = `${oneOf(random, TAGS)}${work.name}${year}${oneOf(random, AFTER)}`;
        const list = Math.floor(random() * LISTS);
        const item: ItemSummary = {
          ...{ kind, id: String(at), name },
          ...(kind === 'live' ? { title: name } : itemTitleOf(name)),
          categoryIds: random() < 0.1 ? [String(list), String((list + 9) % LISTS)] : [String(list)],
          ...(random() < 0.05 ? {} : { addedAt: NOW - Math.floor(random() * 2_000) * DAY_MS }),
          ...(random() < 0.8 ? { image: `http://images.example/t/w300/${String(at)}x.jpg` } : {}),
          ...(list === 7 ? { adult: true } : {}),
        };
        maker.add(kind, item);
      }
    }
    await maker.write(partFileOf(folder, indexId), NOW);
    await rename(partFileOf(folder, indexId), indexFileOf(folder, indexId));
    household.push({ indexId, titles });
  }
  return household;
}
