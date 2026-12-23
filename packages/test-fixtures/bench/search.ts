// The search benchmark (US-38; ADR-0011 §4, §6): how long a search over a whole catalogue takes, and
// what a prepared row weighs. The QA-04 synthetic catalogue: 85,807 channels, films and series, every
// name invented. Run by hand, never by `pnpm verify`:
//
//   pnpm --filter @salon/test-fixtures bench:search
//
// The catalogue is made of about 1,000 words, where a real one has tens of thousands, and the matcher
// compares each distinct word. And only one film in 14 has a tag in its name, where some providers
// tag them all. So a second run ends each title's words in one of 100 ways, which makes more distinct
// words than a real catalogue should have, and gives every row two tags.
import {
  CATALOGUE_KINDS,
  itemTitleOf,
  type CatalogueKind,
  type ItemSummary,
} from '@salon/core/domain';
import { createSearchEngine, searchRowOf, type SearchRow } from '@salon/core/search';
import {
  containsArabic,
  containsLatin,
  createCatalogue,
  FULL_SPEC,
  type XtreamLiveStream,
  type XtreamSeries,
  type XtreamVodStream,
} from '../generate-catalogue/index.ts';

const QUERIES_OF_EACH = 50;
const LIMIT_PER_KIND = 50;

const print = (line: string): void => void process.stdout.write(`${line}\n`);
const inMs = (ms: number): string => ms.toFixed(1).padStart(7);

/** Bytes in use once everything unused is let go. */
function bytesInUse(): number {
  if (globalThis.gc === undefined) throw new Error('run with node --expose-gc');
  globalThis.gc();
  globalThis.gc();
  const { heapUsed, external } = process.memoryUsage();
  return heapUsed + external;
}

/** What the Xtream adapter makes of an entry (core/sources/xtream `readItem`). */
function itemOf(
  kind: CatalogueKind,
  id: number,
  raw: XtreamLiveStream | XtreamVodStream | XtreamSeries,
): ItemSummary {
  const added = 'added' in raw ? raw.added : raw.last_modified;
  const image = 'stream_icon' in raw ? raw.stream_icon : raw.cover;
  return {
    kind,
    id: String(id),
    name: raw.name,
    ...('title' in raw
      ? { ...itemTitleOf(raw.name, Number(raw.year), raw.title), rating: Number(raw.rating) }
      : { title: raw.name, num: raw.num }),
    ...(image === '' ? {} : { image }),
    addedAt: Number(added) * 1000,
    categoryIds: [raw.category_id],
    ...('container_extension' in raw ? { container: raw.container_extension } : {}),
  };
}

const LATIN_ENDS = [...'abcdefghij'];
const ARABIC_ENDS = [...'بتثجحخدذرز'];

const TAGS = ['fr 4k', 'en hd', 'ar multi', 'vf fhd'];

/** The row with its title's words ended in one of 100 ways, and two more tags. */
function withMoreWords(row: SearchRow, at: number): SearchRow {
  const end = (letters: readonly string[]): string =>
    `${letters[at % 10] ?? ''}${letters[Math.floor(at / 10) % 10] ?? ''}`;
  const titleWords = row.titleWords
    .split(' ')
    .map((word) => word + end(containsArabic(word) ? ARABIC_ENDS : LATIN_ENDS))
    .join(' ');
  const otherWords = `${TAGS[at % TAGS.length] ?? ''} ${row.otherWords}`.trim();
  return { ...row, titleWords, otherWords };
}

type Words = readonly string[];
const isLong = (word: string): boolean => word.length >= 5;
/** Two letters swapped in the middle, or one more where both are the same. */
function mistyped(word: string): string {
  const at = Math.floor(word.length / 2);
  const [before, a, b, after] = [word.slice(0, at - 1), word[at - 1], word[at], word.slice(at + 1)];
  return a === b ? `${before}${a}${b}${b}${after}` : `${before}${b}${a}${after}`;
}

/** The queries a title can give, each as a person would type it; none when it is too short. */
const FORMS: Readonly<Record<string, (words: Words) => string | undefined>> = {
  'one letter': ([a = '']) => a.slice(0, 1),
  'three letters': ([a = '']) => (a.length > 3 ? a.slice(0, 3) : undefined),
  'one word': ([a]) => a,
  'one word, a typo': (words) => words.filter(isLong).slice(0, 1).map(mistyped)[0],
  'one word and a tag': ([a]) => `${a} vf`,
  'two words begun': ([a, b]) =>
    b === undefined ? undefined : `${a?.slice(0, 4)} ${b.slice(0, 3)}`,
  'two words': ([a, b]) => (b === undefined ? undefined : `${a} ${b}`),
  'four words': (words) => (words.length < 4 ? undefined : words.slice(0, 4).join(' ')),
  'four words, a typo': (words) => {
    const at = words.findIndex(isLong);
    if (words.length < 4 || at < 0 || at > 3) return undefined;
    return words
      .slice(0, 4)
      .map((word, i) => (i === at ? mistyped(word) : word))
      .join(' ');
  },
};

/** The generator's Latin words with accents stand for French, those without for English. */
const LANGUAGES: Readonly<Record<string, (title: string) => boolean>> = {
  French: (title) => !containsArabic(title) && /[^\u0000-\u007F]/.test(title),
  English: (title) => /^[\u0000-\u007F]*$/.test(title),
  Arabic: (title) => containsArabic(title) && !containsLatin(title),
};

interface Query {
  readonly language: string;
  readonly form: string;
  readonly q: string;
}

/** The same queries at each run: taken from films spread over the whole catalogue. */
function queriesFrom(items: readonly ItemSummary[], rows: readonly SearchRow[]): Query[] {
  const queries: Query[] = [];
  for (const [language, isIn] of Object.entries(LANGUAGES)) {
    for (const [form, make] of Object.entries(FORMS)) {
      const found: Query[] = [];
      // 7,919 is a prime that shares no factor with the number of rows.
      for (let i = 0; i < items.length && found.length < QUERIES_OF_EACH; i += 1) {
        const at = (i * 7_919) % items.length;
        const row = rows[at] as SearchRow;
        const { title, year = '' } = items[at] as ItemSummary;
        if (row.kind === 'live' || !isIn(title)) continue;
        // A title of three words is typed with its year.
        const q = make([...row.titleWords.split(' '), String(year)]);
        if (q !== undefined && q !== '') found.push({ language, form, q });
      }
      queries.push(...found);
    }
  }
  return queries;
}

const percentile = (sorted: readonly number[], share: number): number =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? Number.NaN;

function printTimes(label: string, times: readonly number[]): void {
  const sorted = times.slice().sort((a, b) => a - b);
  const [p50, p95, max] = [0.5, 0.95, 1].map((share) => inMs(percentile(sorted, share)));
  print(`  ${label.padEnd(22)}${String(times.length).padStart(6)}${p50}${p95}${max}`);
}

function run(name: string, items: readonly ItemSummary[], makeRows: () => SearchRow[]): void {
  const empty = bytesInUse();
  let start = performance.now();
  let rows = makeRows();
  const rowsTook = performance.now() - start;
  const withRows = bytesInUse();
  start = performance.now();
  const search = createSearchEngine(rows);
  const engineTook = performance.now() - start;
  const prepared = bytesInUse() - withRows;
  const distinct = new Set(rows.flatMap((row) => row.titleWords.split(' '))).size;
  const queries = queriesFrom(items, rows);
  rows = [];

  const perRow = (bytes: number): string => `${Math.round(bytes / items.length)} bytes a row`;
  const inMb = (bytes: number): string => `${(bytes / 1e6).toFixed(1)} MB`;
  print(`\n${name}: ${items.length} rows, ${distinct} distinct words in the titles`);
  print(`  rows made (searchRowOf)   ${inMs(rowsTook)} ms  ${perRow(withRows - empty)}`);
  print(
    `  engine made               ${inMs(engineTook)} ms  ${perRow(prepared)}, ${inMb(prepared)}`,
  );

  // A household that hides a third of the categories.
  const hidden = [...new Set(items.flatMap((item) => item.categoryIds))].filter(
    (_, i) => i % 3 === 0,
  );
  const searchFor = (q: string): number => {
    const from = performance.now();
    search({
      q,
      kinds: CATALOGUE_KINDS,
      excludeCategoryIds: { live: hidden, movie: hidden, series: hidden },
      includeAdultItems: false,
      limitPerKind: LIMIT_PER_KIND,
    });
    return performance.now() - from;
  };
  for (const { q } of queries.slice(0, 100)) searchFor(q);
  const timed = queries.map((query) => ({ ...query, took: searchFor(query.q) }));

  print(
    `  ${'search, in ms'.padEnd(22)}${'count'.padStart(6)}${'P50'.padStart(7)}${'P95'.padStart(7)}${'max'.padStart(7)}`,
  );
  for (const form of Object.keys(FORMS)) {
    printTimes(
      form,
      timed.filter((query) => query.form === form).map(({ took }) => took),
    );
  }
  for (const language of Object.keys(LANGUAGES)) {
    printTimes(
      language,
      timed.filter((query) => query.language === language).map(({ took }) => took),
    );
  }
  printTimes(
    'all',
    timed.map(({ took }) => took),
  );
}

const catalogue = createCatalogue(FULL_SPEC);
const before = bytesInUse();
const items = [
  ...catalogue.liveStreams().map((raw) => itemOf('live', raw.stream_id, raw)),
  ...catalogue.vodStreams().map((raw) => itemOf('movie', raw.stream_id, raw)),
  ...catalogue.series().map((raw) => itemOf('series', raw.series_id, raw)),
];
const itemBytes = bytesInUse() - before;
print(
  `Node ${process.version}. The items themselves, kept as objects: ${(itemBytes / 1e6).toFixed(1)} MB.`,
);
const rowsOf = (): SearchRow[] =>
  items.map((item) => searchRowOf(item.kind as CatalogueKind, item));
run('As generated', items, rowsOf);
run('With more words and tags', items, () => rowsOf().map(withMoreWords));
