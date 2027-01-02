// What share of the films and series TMDB recognises, and how many were made where and when (CMP-08),
// from what the companion has on the disk already (CMP-06, US-72): its index files and TMDB's answers.
// The orchestrator runs it once in the container, through infra/bin/tmdb-share.sh; tmdb-share-build.ts
// makes one file of it.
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
  ARAB_PLACES,
  arabPlaceOf,
  isAdultCategory,
  LANG_TAGS,
  NO_ORIGIN,
  ORIGIN_GROUPS,
  originFrom,
  originOf,
  readCategory,
  titleFactsOf,
  type ArabPlace,
  type ItemSummary,
  type LangTag,
  type Origin,
  type OriginGroup,
  type SmartKind,
} from '@salon/core/domain';
import { SOURCE_HOST } from '@salon/core/search';
import { someOf, yearByte } from '../src/modules/search-index/facts.ts';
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
import type { Listed } from '../src/modules/search-index/fill-file.ts';
import { listFactsAmong } from '../src/modules/search-index/list-facts.ts';
import {
  FILLED,
  itemOf,
  NUMBERS,
  type FileHeader,
  type ItemRow,
} from '../src/modules/search-index/rows.ts';
import { listOriginsAmong, originBits } from '../src/modules/search-index/title-origins.ts';
import { agreed, answerTo } from '../src/modules/tmdb/answer.ts';
import { CACHE_FILES, openTmdbCache, type TmdbCache } from '../src/modules/tmdb/cache.ts';
import type { TmdbFacts } from '../src/modules/tmdb/look-up.ts';
import {
  isNameAlone,
  isOfYearBeside,
  questionsOf,
  type TmdbQuestion,
} from '../src/modules/tmdb/question.ts';
import { bareOf, closeKeyOf, saysEnough } from '../src/modules/tmdb/title-words.ts';

/** As fill-file.ts writes them in `FILLED`; tmdb-share.test.ts compares them with a file it filled. */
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
/** Confirmed by its number, of the year beside the title's: by the rule of today, or not yet. */
const BESIDE = 1 << (FIRST_MARK + LANG_TAGS.length);
const BESIDE_BEFORE = BESIDE << 1;
/** Nothing by its name and its year when the match was stricter, and not asked again yet. */
const WIDENED = BESIDE << 2;

/** What came of a title by its name alone (CMP-08, K19), the best first: that of a title's best copy. */
const ALONE = [
  ...(['sure', 'disagrees', 'several', 'none', 'waiting', 'short', 'unsaid'] as const),
] as const;
type Alone = (typeof ALONE)[number];
/** Beside the place in `ALONE`. */
const IN_ARABIC_LIST = 1 << 3;
const WITH_ARAB_COUNTRY = 1 << 4;
const IS_SERIES = 1 << 5;
const IN_LATIN = 1 << 6;

/** How many have exactly these bits. */
type Tally = Map<number, number>;
const addTo = (tally: Tally, bits: number, times = 1): void => {
  tally.set(bits, (tally.get(bits) ?? 0) + times);
};

/** Who says a title's year, the surest first (ADR-0024 §1.2). */
const YEAR_FROM = ['own', 'tmdb', 'list', 'nobody'] as const;
/** Where and when a title was made, as fill-file.ts puts it into a file. */
interface Made {
  /** `originBits` of what TMDB says, then of what the lists say in its place, then the flags. */
  readonly origin: number;
  /** The place in `YEAR_FROM`, then the year's byte. */
  readonly year: number;
}
const ORIGIN_BITS = ORIGIN_GROUPS.length + ARAB_PLACES.length;
const FLAG = {
  /** Made in Arabic, by TMDB: a Gulf country beside another Arab one, so not in that region. */
  gulfMoved: 1 << (2 * ORIGIN_BITS),
  /** An Arab country beside one outside the Arab world. */
  besideOutside: 1 << (2 * ORIGIN_BITS + 1),
  /** A country of a region beside an Arab one of no region. */
  besideNoRegion: 1 << (2 * ORIGIN_BITS + 2),
} as const;

/** Of one index, or of all. */
interface Measured {
  /** By a hash of the kind, the words and the year: no name stays in memory. */
  readonly titles: Map<number, number>;
  readonly origins: Map<number, number>;
  readonly years: Map<number, number>;
  /** Only the titles that have nothing but a name, by a hash of it without what a list adds. */
  readonly alone: Map<number, number>;
  readonly copies: Tally;
  adult: number;
}
const nothingYet = (): Measured => ({
  ...{ titles: new Map(), origins: new Map(), years: new Map(), copies: new Map() },
  alone: new Map(),
  adult: 0,
});
function addAlone(to: Measured, key: number, bits: number): void {
  const before = to.alone.get(key) ?? bits;
  to.alone.set(key, Math.min(bits & 7, before & 7) | ((bits | before) & ~7));
}
function addTitle(to: Measured, key: number, bits: number, { origin, year }: Made): void {
  to.titles.set(key, (to.titles.get(key) ?? 0) | bits);
  to.origins.set(key, (to.origins.get(key) ?? 0) | origin);
  to.years.set(key, Math.min(to.years.get(key) ?? Infinity, year));
}

/** What the rules of ADR-0024 §1.1 did with the countries of a title in Arabic. */
function flagsOf(countries: readonly string[]): number {
  const places = countries.map(arabPlaceOf);
  const arab = new Set(places.filter((place) => place !== undefined));
  const hasRegion = [...arab].some((place) => place !== 'elsewhere');
  return (
    (arab.has('gulf') && arab.size > 1 ? FLAG.gulfMoved : 0) |
    (arab.size > 0 && places.includes(undefined) ? FLAG.besideOutside : 0) |
    (hasRegion && arab.has('elsewhere') ? FLAG.besideNoRegion : 0)
  );
}

function originIn(facts: TmdbFacts | null | undefined, lists: Origin): number {
  const said = facts ? originOf(facts.language, facts.countries) : NO_ORIGIN;
  const { groups, places } = originFrom(said, lists);
  // The lists may say the place alone.
  const ofLists: Origin = {
    groups: said.groups.length > 0 ? [] : groups,
    places: said.places.length > 0 ? [] : places,
  };
  const flags = facts && said.groups.includes('ar') ? flagsOf(facts.countries) : 0;
  return originBits(said) | (originBits(ofLists) << ORIGIN_BITS) | flags;
}

function yearIn(own: number, facts: TmdbFacts | null | undefined, list: number): number {
  const years = [own, facts?.year ?? 0, list];
  const from = years.findIndex((year) => year > 0);
  return from < 0 ? years.length << 8 : (from << 8) | (years[from] as number);
}

/** None too for a name that hides the provider's host, as in stretch.ts. */
function askable(
  item: ItemSummary,
  tags: readonly LangTag[],
  listed: Listed,
): readonly TmdbQuestion[] {
  const isHidden = item.name.includes(SOURCE_HOST) || item.title.includes(SOURCE_HOST);
  return isHidden ? [] : questionsOf(item, tags, listed);
}

/** Whatever its age: one of more than 150 days is still there. */
const factsIn = (questions: readonly TmdbQuestion[], cache: TmdbCache): TmdbFacts | undefined =>
  questions
    .map((question) => agreed(question, cache.get(question)?.facts ?? null))
    .find((facts) => facts !== null) ?? undefined;

type Answer = NonNullable<ReturnType<TmdbCache['get']>>;
/** Of a question by the provider's number. */
function numberBits(question: TmdbQuestion, { facts, isWhole }: Answer): number {
  if (facts === null) return BIT.numberNothing;
  if (!isOfYearBeside(question, facts.year)) return BIT.numberSure;
  return BIT.numberSure | (isWhole ? BESIDE : BESIDE_BEFORE);
}

function stateOf(
  questions: readonly TmdbQuestion[],
  cache: TmdbCache,
  facts: TmdbFacts | undefined,
  lacks: boolean,
): number {
  const answers = questions.map((question) => cache.get(question));
  if (answers.every((answer) => answer === undefined)) {
    if (!lacks) return BIT.complete;
    return questions.length === 0 ? 0 : BIT.waiting;
  }
  const ofNumber =
    questions[0] !== undefined && 'number' in questions[0].by ? answers[0] : undefined;
  const number = ofNumber === undefined ? 0 : numberBits(questions[0] as TmdbQuestion, ofNumber);
  if (facts) return BIT.sure | number | (facts.genres === 0 ? 0 : BIT.tmdbGenre);
  const { next } = answerTo(questions, cache);
  // A number that isn't confirmed is followed by the name.
  if (next === undefined || next.why === 'again') return number | BIT.nothing;
  return number | BIT.waiting | (next.why === 'widened' ? WIDENED : 0);
}

/** Of a title without a year whose number, if it has one, isn't confirmed; undefined for any other. */
function aloneOf(
  kind: SmartKind,
  words: readonly string[],
  questions: readonly TmdbQuestion[],
  cache: TmdbCache,
): Alone | undefined {
  const isNumberOpen = questions.some(
    (one) => 'number' in one.by && cache.get(one)?.facts !== null,
  );
  if (isNumberOpen) return undefined;
  const question = questions.find(isNameAlone);
  if (question === undefined) return saysEnough(bareOf(words, kind).words) ? 'unsaid' : 'short';
  const answer = cache.get(question);
  if (answer === undefined) return 'waiting';
  if (answer.facts !== null) return agreed(question, answer.facts) ? 'sure' : 'disagrees';
  return answer.isSeveral ? 'several' : 'none';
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
    const genres = await listOf('genres', 2);
    const languages = await listOf('languages', 1);
    const categoriesIn = categoriesOf(header);
    const listFactsOf = listFactsAmong(header.categories);
    const listOriginOf = listOriginsAmong(header.categories);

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
        const kind = item.kind as SmartKind;
        const ownYear = yearByte(item.year);
        const listYear = listFactsOf(kind, item).years;
        const hasYear = ownYear + listYear > 0;
        const hasGenre = has(genres.readUInt16LE(row * 2), FILLED_GENRE);
        const said = listOriginOf(kind, item, someOf(LANG_TAGS, languages[row] as number));
        const questions = askable(item, tags, { said, years: listYear });
        // The question has them already, and reading a name is nearly all the time this takes. That of
        // a name alone has fewer words.
        const question = questions.find((one) => !isNameAlone(one));
        const named = question === undefined ? titleFactsOf(item, tags) : null;
        const words = question?.words ?? named?.key ?? item.title;
        const year = question?.year ?? named?.year;
        const marks = (languages[row] as number) << FIRST_MARK;
        const facts = factsIn(questions, cache);
        const isArabic = /\p{Script=Arabic}/u.test(item.title);

        let bits = stateOf(questions, cache, facts, !(hasRating && hasYear && hasGenre)) | marks;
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
        const made = { origin: originIn(facts, said), year: yearIn(ownYear, facts, listYear) };
        addTitle(own, hashOf(item, words, year), bits, made);

        const all = words.split(' ');
        const alone = year === undefined ? aloneOf(kind, all, questions, cache) : undefined;
        if (alone === undefined) continue;
        const { groups = [] } = facts ? originOf(facts.language, facts.countries) : {};
        const hasArabCountry = facts?.countries.some((one) => arabPlaceOf(one) !== undefined);
        const flags =
          (said.groups.includes('ar') ? IN_ARABIC_LIST : 0) |
          (groups.includes('ar') && hasArabCountry === true ? WITH_ARAB_COUNTRY : 0) |
          (kind === 'series' ? IS_SERIES : 0) |
          ((bits & BIT.latin) === 0 ? 0 : IN_LATIN);
        addAlone(own, hashOf(item, closeKeyOf(all, kind), undefined), ALONE.indexOf(alone) | flags);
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
    `confirmed, of the year before or after the title's: ${of(has(BESIDE | BESIDE_BEFORE))}, of these to be asked once more ${of(has(BESIDE_BEFORE))}`,
    `nothing by a name and a year, to be asked once more by the wider match: ${of((bits) => has(WIDENED)(bits) && lacks(BIT.sure)(bits))}`,
    `theme "others": a genre from the provider ${repaired(has(BIT.ownGenre))}, from TMDB alone ${repaired((bits) => lacks(BIT.ownGenre)(bits) && has(BIT.tmdbGenre)(bits))}, no genre though asked ${repaired((bits) => bare(bits) && has(BIT.sure | BIT.nothing)(bits))}, no genre and never asked ${repaired((bits) => bare(bits) && lacks(BIT.sure | BIT.nothing)(bits))}`,
  ];
}

/** K19: what the search by a name alone is worth. */
function aloneTable(name: string, alone: ReadonlyMap<number, number>, isSeries: boolean) {
  const tally: Tally = new Map();
  for (const bits of alone.values()) if (has(IS_SERIES)(bits) === isSeries) addTo(tally, bits);
  const groups: readonly (readonly [string, Test])[] = [
    ['all', () => true],
    ['of an Arabic list', has(IN_ARABIC_LIST)],
  ];
  const isForeignName = (bits: number): boolean =>
    ALONE[bits & 7] === 'disagrees' && has(IN_ARABIC_LIST)(bits) && has(IN_LATIN)(bits);
  return [
    '',
    `== ${name} that have only a name, equal ones counted once`,
    lineOf([
      ...['', 'titles', 'asked', 'sure', 'sure/asked'],
      ...['disagrees', 'several', 'none', 'waiting', 'short name', 'no list'],
    ]),
    ...groups.map(([group, isIn]) => {
      const counts = ALONE.map((_, at) =>
        countIn(tally, (bits) => isIn(bits) && (bits & 7) === at),
      );
      const [sure = 0, ...others] = counts;
      const unsure = others.slice(0, 3);
      return lineOf([
        ...[group, sumOf(counts), sumOf([sure, ...unsure]), shown(sure)],
        ...[shareOf(sure, sum(unsure)), ...others.map(shown)],
      ]);
    }),
    `sure, in Arabic, and with an Arab country: ${shown(countIn(tally, has(WITH_ARAB_COUNTRY)))}`,
    `disagrees, of an Arabic list and in Latin letters: ${shown(countIn(tally, isForeignName))}`,
  ];
}

// ---- Where and when they were made (ADR-0024 §1.1, §1.2) ----

const GROUP_NAMES: Readonly<Record<OriginGroup, string>> = {
  ...{ ar: 'Arabic', fr: 'French', en: 'English', turkish: 'Turkish', asian: 'Asian' },
  ...{ indian: 'Indian', spanish: 'Spanish', other: 'other' },
};
const PLACE_NAMES: Readonly<Record<ArabPlace, string>> = {
  ...{ egypt: '- Egyptian', tunisia: '- Tunisian', gulf: '- Khaliji' },
  ...{ levant: '- Syrian, Lebanese', elsewhere: '- other Arab' },
};
const NOT_SAID = 'not said';
const NO_COUNTRY = '- no country said';
const MANY = { groups: (1 << ORIGIN_GROUPS.length) - 1, all: (1 << ORIGIN_BITS) - 1 } as const;

/** What the rail would file a title under, and who says it. */
function filed(origin: number) {
  const tmdb = origin & MANY.all;
  const lists = (origin >> ORIGIN_BITS) & MANY.all;
  const byTmdb = (tmdb & MANY.groups) !== 0;
  const groups = (byTmdb ? tmdb : lists) & MANY.groups;
  const placesOfTmdb = tmdb >> ORIGIN_GROUPS.length;
  // One copy may be known by its number, and the other's lists say something else.
  const isArabic = (groups & 1) !== 0;
  const placesOfLists = isArabic && placesOfTmdb === 0 ? lists >> ORIGIN_GROUPS.length : 0;
  return { byTmdb, groups, isArabic, placesOfTmdb, placesOfLists };
}

interface Counted {
  /** Each row's titles by TMDB, and by the lists. */
  readonly rows: Map<string, [tmdb: number, lists: number]>;
  /** By the name of a year's row, then by the name of a group; `all`, and `not said`. */
  readonly years: Map<string, Map<string, number>>;
  readonly yearFrom: number[];
  readonly flags: Record<keyof typeof FLAG, number>;
}

const FIRST_YEAR = 2020;
/** `yearByte` counts from it. */
const YEAR_BEFORE = 1900 - yearByte(1900);
const LATER = 'later';
const NO_YEAR = 'not known';
function yearRow(byte: number, thisYear: number): string {
  if (byte === 0) return NO_YEAR;
  const year = byte + YEAR_BEFORE;
  if (year > thisYear) return LATER;
  if (year >= FIRST_YEAR) return String(year);
  const decade = Math.floor(year / 10) * 10;
  return `${String(decade)} to ${String(decade + 9)}`;
}

function countMade({ titles, origins, years }: Measured, isSeries: boolean, thisYear: number) {
  const counted: Counted = {
    ...{ rows: new Map(), years: new Map(), yearFrom: YEAR_FROM.map(() => 0) },
    flags: { gulfMoved: 0, besideOutside: 0, besideNoRegion: 0 },
  };
  const addRow = (name: string, isLists: boolean): void => {
    const row = counted.rows.get(name) ?? [0, 0];
    row[isLists ? 1 : 0] += 1;
    counted.rows.set(name, row);
  };
  for (const [key, bits] of titles) {
    if (has(BIT.series)(bits) !== isSeries) continue;
    const origin = origins.get(key) as number;
    const { byTmdb, groups, isArabic, placesOfTmdb, placesOfLists } = filed(origin);
    const names = someOf(ORIGIN_GROUPS, groups).map((group) => GROUP_NAMES[group]);
    for (const name of names) addRow(name, !byTmdb);
    if (names.length === 0) addRow(NOT_SAID, true);
    for (const place of someOf(ARAB_PLACES, placesOfTmdb)) addRow(PLACE_NAMES[place], false);
    for (const place of someOf(ARAB_PLACES, placesOfLists)) addRow(PLACE_NAMES[place], true);
    if (isArabic && (placesOfTmdb | placesOfLists) === 0) addRow(NO_COUNTRY, !byTmdb);
    for (const flag of Object.keys(FLAG) as (keyof typeof FLAG)[]) {
      if ((origin & FLAG[flag]) !== 0) counted.flags[flag] += 1;
    }
    const year = years.get(key) as number;
    counted.yearFrom[year >> 8] = (counted.yearFrom[year >> 8] as number) + 1;
    const name = yearRow(year & 255, thisYear);
    const row = counted.years.get(name) ?? new Map<string, number>();
    counted.years.set(name, row);
    for (const column of ['all', ...(names.length === 0 ? [NOT_SAID] : names)]) {
      row.set(column, (row.get(column) ?? 0) + 1);
    }
  }
  return counted;
}

function madeTables(name: string, { rows, years, yearFrom, flags }: Counted): readonly string[] {
  const places = ARAB_PLACES.map((place) => PLACE_NAMES[place]);
  const groups = ORIGIN_GROUPS.map((group) => GROUP_NAMES[group]);
  const [arabic = '', ...others] = groups;
  const columns = ['all', ...groups, NOT_SAID];
  // `later` first, then the newest; the years nobody knows last.
  const inOrder = [...years.keys()].sort((a, b) => {
    const rank = (row: string): number => (row === LATER ? 0 : row === NO_YEAR ? 2 : 1);
    return rank(a) - rank(b) || b.localeCompare(a);
  });
  const [own = 0, tmdb = 0, list = 0, nobody = 0] = yearFrom;
  return [
    '',
    `== ${name} by where they were made, equal ones counted once`,
    lineOf(['', 'titles', 'by TMDB', 'by lists']),
    ...[arabic, ...places, NO_COUNTRY, ...others, NOT_SAID].map((row) => {
      const [byTmdb, byLists] = rows.get(row) ?? [0, 0];
      return lineOf([row, sumOf([byTmdb, byLists]), shown(byTmdb), shown(byLists)]);
    }),
    `Arabic by TMDB: a Gulf country beside another Arab one, so not under Khaliji ${shown(flags.gulfMoved)}`,
    `Arabic by TMDB: an Arab country beside one outside the Arab world ${shown(flags.besideOutside)}, a region beside an Arab country of no region ${shown(flags.besideNoRegion)}`,
    '',
    `== ${name} by year, and by where they were made`,
    lineOf(['', ...columns]),
    ...inOrder.map((row) =>
      lineOf([row, ...columns.map((column) => shown(years.get(row)?.get(column) ?? 0))]),
    ),
    `who says the year: the title ${shown(own)}, TMDB ${shown(tmdb)}, the name of a list ${shown(list)}, nobody ${shown(nobody)}`,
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
  ...['unconfirmedFound', 'othersAsked', 'othersFound', 'widenedAsked', 'widenedFound'],
  ...['sampleAsked', 'sampleFound', 'nameAloneAsked', 'nameAloneFound', 'several'],
  ...['againAsked', 'againFound', 'failed', 'left'],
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
  'cannot    never asked: neither a year nor a number, and a name or lists that say too little',
  'A title is in the row of each mark that one of its copies has.',
  'by TMDB   the group, or the country, that TMDB says; by lists: TMDB is not sure of the title, or was',
  '          not asked yet, and the names of its lists say it. A title may be in two rows',
  'Only a name: no year, and no number that TMDB confirms. One title of that name in all of TMDB is sure',
  'when the lists may hold it; "disagrees": they say another language, country or year; "several": TMDB',
  'has more than one of that name; "short name": under two words that tell something; "no list": its lists',
  'say nothing that a film can agree with. These last two are never asked.',
];
const WARNING = [
  '',
  '== What these numbers cannot say',
  '- While the long pass runs, titles of 2020 and later are asked first: "sure/asked" is then no share',
  '  of the whole catalogue.',
  '- Titles that have only a name are asked last of all. One in 64 of them goes first, whichever it is:',
  '  until the others have their turn, "sure/asked" in their tables is that of this sample.',
  '- "nothing" is also a film that TMDB has twice, or under another year: not only one it lacks.',
  '- A title whose TMDB number from the provider is wrong is then looked for by its name: until that is',
  '  done it is "waiting", and "not confirmed" says how many there are.',
  '- A film of the year before or after that of the title may be another one of that name: nothing says',
  '  which ones are. "To be asked once more" are those that the first rule for them let through.',
  '- "by lists" grows small while the pass runs; what is left at its end is what the lists must say.',
  '- What TMDB said to the release before has no language: such a title counts "by lists" until it is',
  '  asked again. Two countries of a title are kept, so a third one is in no count.',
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
    for (const [key, bits] of own.titles) {
      const [origin = 0, year = 0] = [own.origins.get(key), own.years.get(key)];
      addTitle(all, key, bits, { origin, year });
    }
    for (const [key, bits] of own.alone) addAlone(all, key, bits);
  }
  const titles: Tally = new Map();
  for (const bits of all.titles.values()) addTo(titles, bits);
  // The cache opens as an empty one when it can't be read: that would look like "never asked".
  if (answers >= SMALLEST && countIn(titles, has(BIT.sure | BIT.nothing)) === 0) {
    throw new Refusal(
      'no answer of the cache belongs to a title: it is broken, or not of these files',
    );
  }
  const thisYear = new Date().getFullYear();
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
    ...madeTables('FILMS', countMade(all, false, thisYear)),
    ...madeTables('SERIES', countMade(all, true, thisYear)),
    ...aloneTable('FILMS', all.alone, false),
    ...aloneTable('SERIES', all.alone, true),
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
