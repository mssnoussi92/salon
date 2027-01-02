// The rail of films, or the one of series, in one index (CMP-08; US-74; ADR-0024 §6.1): how many titles
// are in each group and region, year by year, in one answer and one pass over the kind's rows. Each
// number is the total of the request for titles that opens its entry: the same doors and the same filter
// (pick-titles.ts), and a test that compares them.
import {
  ARAB_PLACES,
  ARAB_REGIONS,
  LANG_TAGS,
  ORIGIN_GROUPS,
  TITLE_ORIGINS,
  type Result,
} from '@salon/core/domain';
import type { Shelf, Shelves, ShelvesRequest } from '@salon/core/ports';
import { bitsOf, YEAR_BEFORE } from './facts.ts';
import { writingOf, type TitlesIndex } from './index-file.ts';
import { doorsOf, filterOf, knownOf } from './pick-titles.ts';
import type { FileProblem } from './types.ts';

/** The groups, `unsaid`, then the regions: one column each. */
const COLUMNS: readonly Pick<Shelf, 'origin' | 'region'>[] = [
  ...TITLE_ORIGINS.map((origin) => ({ origin })),
  ...ARAB_REGIONS.map((region) => ({ origin: 'ar' as const, region })),
];
const UNSAID = TITLE_ORIGINS.indexOf('unsaid');
/** Each column's bit in `originBits`; 0 for `unsaid`, which has none. */
const BITS = COLUMNS.map(({ origin, region }) =>
  region === undefined
    ? origin === 'unsaid'
      ? 0
      : 1 << ORIGIN_GROUPS.indexOf(origin)
    : 1 << (ORIGIN_GROUPS.length + ARAB_PLACES.indexOf(region)),
);
const GROUPS = (1 << ORIGIN_GROUPS.length) - 1;
/** A year is one byte; 0: not known. */
const YEARS = 256;

const withSome = <K extends string>(entries: readonly (readonly [K, number])[]) =>
  Object.fromEntries(entries.filter(([, count]) => count > 0)) as Partial<Record<K, number>>;

/** undefined: a file of format 1, as for the titles. */
export function shelvesIn(
  index: Pick<TitlesIndex, 'header' | 'rows' | 'facts' | 'rail'>,
  request: ShelvesRequest,
): Promise<Result<Shelves | undefined, FileProblem>> {
  const known = knownOf(index);
  const value = known && countedIn(index, known, request);
  return Promise.resolve({ ok: true, value });
}

function countedIn(
  { header, rows }: Pick<TitlesIndex, 'header' | 'rows'>,
  known: NonNullable<ReturnType<typeof knownOf>>,
  request: ShelvesRequest,
): Shelves {
  const { kind, countMarkedAdult = false } = request;
  const { languages: asked, ...others } = request.where;
  const { places, placeOf, ranges } = rows;
  const { years, languages } = known.facts;
  const { isSorted, origins, scores } = known.rail();
  const isShown = doorsOf(places, request);
  const meetsOthers = filterOf(known, others);
  const wanted = asked === undefined ? null : bitsOf<string>(LANG_TAGS, asked);
  const inYear = new Uint32Array(COLUMNS.length * YEARS);
  const scored = new Uint32Array(COLUMNS.length);
  const inLanguage = new Uint32Array(LANG_TAGS.length);

  const addTo = (column: number, row: number): void => {
    (inYear[column * YEARS + (years[row] as number)] as number) += 1;
    if (scores[row] !== 0) (scored[column] as number) += 1;
  };
  const [first, end] = ranges[kind];
  for (let row = first; row < end; row += 1) {
    if (isShown[placeOf[row] as number] === 0 || !meetsOthers(row)) continue;
    // Each language counts in the place of the filter's: that one takes nothing from them.
    const tags = languages[row] as number;
    for (let tag = 0; tag < inLanguage.length; tag += 1) {
      if ((tags & (1 << tag)) !== 0) (inLanguage[tag] as number) += 1;
    }
    if (wanted !== null && (tags & wanted) === 0) continue;
    const origin = origins[row] as number;
    if ((origin & GROUPS) === 0) addTo(UNSAID, row);
    for (let column = 0; column < BITS.length; column += 1) {
      if ((origin & (BITS[column] as number)) !== 0) addTo(column, row);
    }
  }

  const shelves = COLUMNS.flatMap((of, column): Shelf[] => {
    const counts = inYear.subarray(column * YEARS, (column + 1) * YEARS);
    if (counts.every((count) => count === 0)) return [];
    const [undated = 0, ...byYear] = counts;
    const itsScored = scored[column] as number;
    return [
      {
        ...of,
        years: withSome(
          byYear.map((count, at) => [String(YEAR_BEFORE + 1 + at), count]),
        ) as Shelf['years'],
        ...(undated > 0 && { undated }),
        ...(itsScored > 0 && { scored: itsScored }),
      },
    ];
  });
  return {
    isSorted,
    ...writingOf(header),
    shelves,
    languages: withSome(
      LANG_TAGS.flatMap((tag, at) =>
        tag === 'other' ? [] : [[tag, inLanguage[at] as number] as const],
      ),
    ),
    ...(countMarkedAdult && { markedAdult: markedIn(rows, request) }),
  };
}

/** As `alsoMarkedAdult` opens them, whatever the filters are. */
function markedIn(
  { places, placeOf, ranges }: Pick<TitlesIndex['rows'], 'places' | 'placeOf' | 'ranges'>,
  { kind, excludeCategoryIds }: ShelvesRequest,
): number {
  const isShown = doorsOf(places, { kind, excludeCategoryIds, includeAdultItems: true });
  const isMarked = places.map(({ adult }, at) => adult === true && isShown[at] !== 0);
  return placeOf.subarray(...ranges[kind]).filter((at) => isMarked[at]).length;
}
