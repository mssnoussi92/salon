// What share of the films and series TMDB recognises, from what the companion has on the disk already
// (CMP-06, US-72): its index files and TMDB's answers. The orchestrator runs it once in the container,
// through infra/bin/tmdb-share.sh; tmdb-share-build.ts makes one file of it.
//
//   node --permission --allow-fs-read=<indexes> --allow-fs-read=<titles.bin> \
//     --allow-fs-read=<answers.bin> tmdb-share.mjs <indexes> <titles.bin>
//
// The second file of answers is that of the release before, beside the first (cache.ts).
//
//   the companion's log lines come on file descriptor 3, when there is one
//
// It asks nobody and changes nothing, and doesn't rely on itself for that: it refuses to start unless
// Node keeps it from writing and from the network. `openTmdbCache` would delete a `.part` otherwise.
//
// It prints numbers alone, to the nearest 10 and none under 10, and never an error's own words: they
// may name a file, and so an index.
import { readFileSync } from 'node:fs';
import { open, readdir } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import {
  ADULT_KEYWORD_RULES,
  isAdultCategory,
  LANG_TAGS,
  readCategory,
  titleFactsOf,
  type ItemSummary,
  type LangTag,
} from '@salon/core/domain';
import { SOURCE_HOST } from '@salon/core/search';
import {
  bytesAt,
  check,
  factSizesOf,
  fromFile,
  headerIn,
  MAX_BYTES,
  numbersOf,
  POSITIONS_AT,
  sum,
} from '../src/modules/search-index/index-file.ts';
import {
  FILLED,
  itemOf,
  NUMBERS,
  type FileHeader,
  type ItemRow,
} from '../src/modules/search-index/rows.ts';
import { answerTo } from '../src/modules/tmdb/answer.ts';
import { CACHE_FILES, openTmdbCache, type TmdbCache } from '../src/modules/tmdb/cache.ts';
import { questionsOf, type TmdbQuestion } from '../src/modules/tmdb/question.ts';

/** As fill-file.ts writes them in `FILLED`; tmdb-share.test.ts compares them with a file it filled. */
const FILLED_YEAR = 2;
const FILLED_GENRE = 4;
const FILLED_RATING = 1;

/** What is known of a copy, a bit each; of a title, the bits of all its copies. */
const BIT = {
  series: 1 << 0,
  sure: 1 << 1,
  nothing: 1 << 2,
  waiting: 1 << 3,
  complete: 1 << 4,
  yearAndGenre: 1 << 5,
  ownGenre: 1 << 6,
  tmdbGenre: 1 << 7,
  useful: 1 << 8,
  dated: 1 << 9,
  arabic: 1 << 10,
  latin: 1 << 11,
  numbered: 1 << 12,
  numberSure: 1 << 13,
  numberNothing: 1 << 14,
  marked: 1 << 15,
} as const;
/** Then one for each of `LANG_TAGS`. */
const FIRST_MARK = 16;
const markBit = (tag: LangTag): number => 1 << (FIRST_MARK + LANG_TAGS.indexOf(tag));

/** How many have exactly these bits. */
type Tally = Map<number, number>;
const addTo = (tally: Tally, bits: number, times = 1): void => {
  tally.set(bits, (tally.get(bits) ?? 0) + times);
};

/** Of one index, or of all. */
interface Measured {
  /** By a hash of the kind, the words and the year: no name stays in memory. */
  readonly titles: Map<number, number>;
  readonly copies: Tally;
  adult: number;
}
const nothingYet = (): Measured => ({ titles: new Map(), copies: new Map(), adult: 0 });
const addTitle = ({ titles }: Measured, key: number, bits: number): void => {
  titles.set(key, (titles.get(key) ?? 0) | bits);
};

/** None too for a name that hides the provider's host, as in stretch.ts. */
function askable(item: ItemSummary, tags: readonly LangTag[]): readonly TmdbQuestion[] {
  const isHidden = item.name.includes(SOURCE_HOST) || item.title.includes(SOURCE_HOST);
  return isHidden ? [] : questionsOf(item, tags);
}

function stateOf(questions: readonly TmdbQuestion[], cache: TmdbCache, lacks: boolean): number {
  const answers = questions.map((question) => cache.get(question));
  if (answers.every((answer) => answer === undefined)) {
    if (!lacks) return BIT.complete;
    return questions.length === 0 ? 0 : BIT.waiting;
  }
  const ofNumber =
    questions[0] !== undefined && 'number' in questions[0].by ? answers[0] : undefined;
  const number =
    ofNumber === undefined ? 0 : ofNumber.facts === null ? BIT.numberNothing : BIT.numberSure;
  // Whatever its age: one of more than 150 days is still there.
  const facts = answers.find((answer) => answer !== undefined && answer.facts !== null)?.facts;
  if (facts) return BIT.sure | number | (facts.genres === 0 ? 0 : BIT.tmdbGenre);
  const { next } = answerTo(questions, cache);
  // A number that isn't confirmed is followed by the name.
  return number | (next === undefined || next.why === 'again' ? BIT.nothing : BIT.waiting);
}

function hashOf(item: ItemSummary, words: string, year: number | undefined): number {
  const whole = JSON.stringify([item.kind, words, year ?? null]);
  return createHash('sha256').update(whole).digest().readUIntBE(0, 6);
}

function categoriesOf({ categories }: FileHeader) {
  const about = new Map(
    categories.map(({ kind, id, name, adult, langTags }) => [
      `${kind}:${id}`,
      {
        langTags,
        isAdult: adult || isAdultCategory(name, ADULT_KEYWORD_RULES.keywords),
        // As core/app/salon/entries.ts: a name that says no theme is under "others".
        isUseful:
          kind !== 'live' &&
          readCategory(name.slice(0, 200), kind).themes.some((theme) => theme !== 'other'),
      },
    ]),
  );
  return ({ kind, categoryIds }: ItemSummary) =>
    categoryIds.flatMap((id) => about.get(`${kind}:${id}`) ?? []);
}

/**
 * One index file: its lists of numbers, then its titles, a block of 500 at a time. Undefined for one
 * of another format, made before the numbers were in the files, or broken, be it in its last block.
 */
async function measureFile(path: string, cache: TmdbCache): Promise<Measured | undefined> {
  const own = nothingYet();
  const read = await fromFile(path, async (file) => {
    const { header, end } = await headerIn(file);
    const { matcher, facts: lists = {}, counts } = header;
    if (!Object.hasOwn(lists, NUMBERS)) return false;
    const titles = counts.live + counts.movie + counts.series;
    const unzipAt = async (at: number, size: number, most: number): Promise<Buffer> =>
      gunzipSync(await bytesAt(file, at, size), { maxOutputLength: Math.max(1, most) });
    const factsAt = end + sum(matcher);
    const names = Object.keys(lists);
    const listOf = async (name: string, bytes: number): Promise<Buffer> => {
      const place = names.indexOf(name);
      if (place < 0) return Buffer.alloc(titles * bytes);
      const at = factsAt + sum(Object.values(lists).slice(0, place));
      const list = await unzipAt(at, lists[name] as number, titles * bytes);
      check(list.byteLength === titles * bytes, 'a list has another length');
      return list;
    };
    const positionsAt = end + sum(matcher.slice(0, POSITIONS_AT));
    const positions = numbersOf(
      await unzipAt(positionsAt, matcher[POSITIONS_AT] as number, titles * 4),
    );
    const rowAt = new Uint32Array(titles);
    positions.forEach((at, row) => (rowAt[at] = row));
    const numbers = numbersOf(await listOf(NUMBERS, 4));
    const filled = await listOf(FILLED, 1);
    const ratings = await listOf('ratings', 1);
    const years = await listOf('years', 1);
    const genres = await listOf('genres', 2);
    const languages = await listOf('languages', 1);
    const categoriesIn = categoriesOf(header);

    let at = 0;
    let blockAt = factsAt + sum(factSizesOf(header));
    for (const size of header.items) {
      const lines = (await unzipAt(blockAt, size, MAX_BYTES.member)).toString('utf8').split('\n');
      blockAt += size;
      check(lines.pop() === '', 'a block has no end');
      for (const line of lines) {
        const row = rowAt[at++] as number;
        if (line.startsWith('["live"')) continue;
        const listed = itemOf(JSON.parse(line) as ItemRow);
        const tmdbId = numbers[row] as number;
        const item = tmdbId > 0 ? { ...listed, tmdbId } : listed;
        const its = categoriesIn(item);
        if (item.adult === true || its.some(({ isAdult }) => isAdult)) {
          own.adult += 1;
          continue;
        }
        const tags = [...new Set(its.flatMap(({ langTags }) => langTags))];
        const mark = filled[row] as number;
        const has = (list: number, bit: number): boolean => list !== 0 && (mark & bit) === 0;
        const hasRating = has(ratings[row] as number, FILLED_RATING);
        const hasYear = has(years[row] as number, FILLED_YEAR);
        const hasGenre = has(genres.readUInt16LE(row * 2), FILLED_GENRE);
        const questions = askable(item, tags);
        const [question] = questions;
        // The question has them already, and reading a name is nearly all the time this takes.
        const facts = question === undefined ? titleFactsOf(item, tags) : null;
        const words = question?.words ?? facts?.key ?? item.title;
        const year = question?.year ?? facts?.year;
        const marks = (languages[row] as number) << FIRST_MARK;
        const isArabic = /\p{Script=Arabic}/u.test(item.title);

        let bits = stateOf(questions, cache, !(hasRating && hasYear && hasGenre)) | marks;
        if (marks !== 0) bits |= BIT.marked;
        if (item.kind === 'series') bits |= BIT.series;
        if (hasYear && hasGenre) bits |= BIT.yearAndGenre;
        if (hasGenre) bits |= BIT.ownGenre;
        if (its.some(({ isUseful }) => isUseful)) bits |= BIT.useful;
        if (year !== undefined) bits |= BIT.dated;
        if (isArabic) bits |= BIT.arabic;
        else if (/\p{Script=Latin}/u.test(item.title)) bits |= BIT.latin;
        if (tmdbId > 0) bits |= BIT.numbered;

        addTo(own.copies, bits);
        addTitle(own, hashOf(item, words, year), bits);
      }
    }
    check(at === titles, 'the titles do not add up');
    return true;
  });
  return read.ok && read.value ? own : undefined;
}

// ---- What is printed ----

const SMALLEST = 10;
const isSmall = (count: number): boolean => count > 0 && count < SMALLEST;
const rounded = (count: number): number => Math.round(count / 10) * 10;
/** Rounded, so that no small group is the difference of two large ones. */
const shown = (count: number): string => (isSmall(count) ? '<10' : String(rounded(count)));
/**
 * A sum and a share are made of the figures printed beside them, never of the exact ones: these would
 * give a small part away. One under 10 is 5 here, whatever it is.
 */
const printed = (count: number): number => (isSmall(count) ? 5 : rounded(count));
const sumOf = (parts: readonly number[]): string =>
  isSmall(sum(parts)) ? '<10' : String(rounded(sum(parts.map(printed))));
const shareOf = (part: number, rest: number): string =>
  part + rest === 0 || isSmall(part) || isSmall(rest)
    ? '-'
    : `${String(Math.round((100 * rounded(part)) / (rounded(part) + rounded(rest))))}%`;

const has = (bit: number) => (bits: number) => (bits & bit) !== 0;
const lacks = (bit: number) => (bits: number) => (bits & bit) === 0;
type Test = (bits: number) => boolean;

/** A title that one copy knows and another doesn't is known. */
const STATES: readonly (readonly [string, Test])[] = [
  ['sure', has(BIT.sure)],
  ['nothing', has(BIT.nothing)],
  ['waiting', has(BIT.waiting)],
  ['complete', has(BIT.complete)],
  ['cannot', () => true],
];
const stateIn = (bits: number): string => STATES.find(([, is]) => is(bits))?.[0] ?? '';

const MARKS: Readonly<Record<LangTag, string>> = {
  ar: 'Arabic mark',
  fr: 'French mark',
  en: 'English mark',
  sub: 'subtitled mark',
  'dub-ar': 'dubbed in Arabic',
  other: 'other language',
};
const GROUPS: readonly (readonly [string, Test])[] = [
  ['all', () => true],
  ...(['ar', 'fr', 'en', 'sub', 'dub-ar', 'other'] as const).map(
    (tag) => [MARKS[tag], has(markBit(tag))] as const,
  ),
  ['no mark', lacks(BIT.marked)],
  ['Arabic letters', has(BIT.arabic)],
  ['Latin letters', (bits) => has(BIT.latin)(bits) && lacks(BIT.arabic)(bits)],
  ['no year known', lacks(BIT.dated)],
  ['with a TMDB number', has(BIT.numbered)],
  ['theme "others"', lacks(BIT.useful)],
];

const COLUMNS = [
  ...['', 'titles', 'yr+genre', 'asked', 'sure', 'sure/asked'],
  ...['nothing', 'waiting', 'complete', 'cannot'],
];
const lineOf = (cells: readonly string[]): string =>
  cells.map((cell, at) => (at === 0 ? cell.padEnd(20) : cell.padStart(11))).join('');

function countIn(tally: Tally, is: Test): number {
  let count = 0;
  for (const [bits, times] of tally) if (is(bits)) count += times;
  return count;
}

function tableOf(name: string, tally: Tally): readonly string[] {
  const rows = GROUPS.map(([group, isIn]) => {
    const count = (is: Test): number => countIn(tally, (bits) => isIn(bits) && is(bits));
    const inState = (state: string): number => count((bits) => stateIn(bits) === state);
    if (isSmall(count(() => true))) return lineOf([group, '<10']);
    const sure = inState('sure');
    const rest = ['nothing', 'waiting', 'complete', 'cannot'].map(inState);
    const [nothing = 0] = rest;
    return lineOf([
      ...[group, sumOf([sure, ...rest]), shown(count(has(BIT.yearAndGenre)))],
      ...[sumOf([sure, nothing]), shown(sure), shareOf(sure, nothing), ...rest.map(shown)],
    ]);
  });
  const of = (is: Test): string => shown(countIn(tally, is));
  const isOther = lacks(BIT.useful);
  const repaired = (is: Test): string => of((bits) => isOther(bits) && is(bits));
  const bare = (bits: number): boolean => lacks(BIT.ownGenre)(bits) && lacks(BIT.tmdbGenre)(bits);
  return [
    '',
    `== ${name}`,
    lineOf(COLUMNS),
    ...rows,
    `provider's TMDB numbers: confirmed ${of(has(BIT.numberSure))}, not confirmed ${of((bits) => has(BIT.numberNothing)(bits) && lacks(BIT.numberSure)(bits))}, not asked ${of((bits) => has(BIT.numbered)(bits) && lacks(BIT.numberSure | BIT.numberNothing)(bits))}`,
    `theme "others": a genre from the provider ${repaired(has(BIT.ownGenre))}, from TMDB alone ${repaired((bits) => lacks(BIT.ownGenre)(bits) && has(BIT.tmdbGenre)(bits))}, no genre though asked ${repaired((bits) => bare(bits) && has(BIT.sure | BIT.nothing)(bits))}, no genre and never asked ${repaired((bits) => bare(bits) && lacks(BIT.sure | BIT.nothing)(bits))}`,
  ];
}

const LOG_LINE = 'film database stretch ended';
const REASONS = [
  ...['done', 'hour', 'wait', 'failures', 'limited', 'refused', 'disk', 'stopped'],
  ...['broken-off', 'heap-limit'],
];
const LOGGED = [
  ...['titles', 'withNumber', 'noGenre', 'noYear', 'noRating', 'filled', 'requests', 'asked'],
  ...['byNumber', 'ownNumber', 'byTitle', 'matched', 'secondLanguage', 'forCountry'],
  ...['afterNumber', 'foundAfterNumber', 'recentAsked', 'recentFound', 'unconfirmedAsked'],
  ...['unconfirmedFound', 'othersAsked', 'othersFound', 'againAsked', 'againFound'],
  ...['failed', 'left'],
];
const MOST_LOG_LINES = 60;

/** Only the names and the reasons above: nothing else of a line comes through. */
function logLinesOf(text: string): readonly string[] {
  const lines = text.split('\n').flatMap((line) => {
    let said: Readonly<Record<string, unknown>>;
    try {
      said = Object(JSON.parse(line)) as Readonly<Record<string, unknown>>;
    } catch {
      return [];
    }
    if (said['msg'] !== LOG_LINE) return [];
    const why = REASONS.find((reason) => reason === said['why']) ?? 'another reason';
    const counts = LOGGED.flatMap((name) => {
      const count = said[name];
      return Number.isSafeInteger(count) && (count as number) > 0
        ? [`${name} ${shown(count as number)}`]
        : [];
    });
    return [`${why}: ${counts.join(', ') || 'no count'}`];
  });
  const left = lines.length - MOST_LOG_LINES;
  return [
    '',
    '== The log of the last two days: why each stretch ended, and its counts (0 left out)',
    ...(left > 0 ? ['(the older ones are left out)'] : []),
    ...(lines.length === 0 ? ['no line'] : lines.slice(-MOST_LOG_LINES)),
  ];
}

const LEGEND = [
  'Counts to the nearest 10; "<10" for 1 to 9. Adult titles are in no table.',
  'titles and asked are the sums of the rounded columns; no share where a side is under 10.',
  'yr+genre  the year and the genre are there without TMDB (a list may say them: "Comedies 2026")',
  'sure      TMDB knows the title for sure; nothing: it was asked, and nothing is sure',
  'waiting   can be asked, not asked yet; complete: never asked, nothing was missing',
  'cannot    never asked: neither a year nor a number, or no word left of the name',
  'A title is in the row of each mark that one of its copies has.',
];
const WARNING = [
  '',
  '== What these numbers cannot say',
  '- While the long pass runs, titles of 2020 and later are asked first: "sure/asked" is then no share',
  '  of the whole catalogue.',
  '- Without a number, only a title with a year is asked: a film without one counts under "cannot".',
  '- "nothing" is also a film that TMDB has twice, or under another year: not only one it lacks.',
  '- A title whose TMDB number from the provider is wrong is then looked for by its name: until that is',
  '  done it is "waiting", and "not confirmed" says how many there are.',
];

/** By the headers of the two files: one of them may not be there. */
async function answersIn(path: string): Promise<number> {
  const counts = await Promise.all(
    CACHE_FILES.map(async (name) => {
      const file = await open(join(dirname(path), name), 'r').catch(() => undefined);
      if (file === undefined) return 0;
      try {
        return (await bytesAt(file, 0, 16)).readUInt32LE(8);
      } finally {
        await file.close();
      }
    }),
  );
  return sum(counts);
}

function logGiven(): string {
  try {
    return readFileSync(3, 'utf8');
  } catch {
    return '';
  }
}

/** Its message is ours: `main` prints it. */
class Refusal extends Error {}

async function run([dir, cacheFile]: readonly string[]): Promise<readonly string[]> {
  if (dir === undefined || cacheFile === undefined) throw new Refusal('two paths are needed');
  // Absent without --permission.
  const allowed = process.permission as typeof process.permission | undefined;
  if (allowed === undefined || allowed.has('fs.write') || allowed.has('net')) {
    throw new Refusal('it starts only when Node forbids it to write and to use the network');
  }
  const answers = await answersIn(cacheFile);
  const cache = await openTmdbCache(cacheFile, Date.now);
  const all = nothingYet();
  let files = 0;
  let leftOut = 0;
  for (const name of (await readdir(dir)).filter((one) => one.endsWith('.rows')).sort()) {
    const own = await measureFile(`${dir}/${name}`, cache);
    if (own === undefined) {
      leftOut += 1;
      continue;
    }
    files += 1;
    all.adult += own.adult;
    for (const [bits, times] of own.copies) addTo(all.copies, bits, times);
    for (const [key, bits] of own.titles) addTitle(all, key, bits);
  }
  const titles: Tally = new Map();
  for (const bits of all.titles.values()) addTo(titles, bits);
  // The cache opens as an empty one when it can't be read: that would look like "never asked".
  if (answers >= SMALLEST && countIn(titles, has(BIT.sure | BIT.nothing)) === 0) {
    throw new Refusal(
      'no answer of the cache belongs to a title: it is broken, or not of these files',
    );
  }
  const kindOf = (tally: Tally, isSeries: boolean): Tally =>
    new Map([...tally].filter(([bits]) => has(BIT.series)(bits) === isSeries));
  return [
    `Index files read: ${shown(files)}; left out (broken, or too old): ${shown(leftOut)}`,
    `Answers of TMDB on the disk, old and new: ${shown(answers)}; copies left out as adult: ${shown(all.adult)}`,
    ...LEGEND,
    ...tableOf('FILMS, equal ones counted once', kindOf(titles, false)),
    ...tableOf('SERIES, equal ones counted once', kindOf(titles, true)),
    ...tableOf('FILMS, every copy', kindOf(all.copies, false)),
    ...tableOf('SERIES, every copy', kindOf(all.copies, true)),
    ...logLinesOf(logGiven()),
    ...WARNING,
  ];
}

async function main(args: readonly string[]): Promise<number> {
  try {
    process.stdout.write(`${(await run(args)).join('\n')}\n`);
    return 0;
  } catch (error) {
    // Node's own messages name files, and an index file is named by its ID.
    process.stderr.write(`tmdb-share: ${error instanceof Refusal ? error.message : 'it failed'}\n`);
    return 1;
  }
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
