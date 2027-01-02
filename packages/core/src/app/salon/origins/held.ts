// What one account has, for the rail of films and series by language and by year (US-74; ADR-0024 §6.1),
// pure: from its index's shelves, or from the names of its lists. There or not, never how many: an
// index counts copies, and a film that two accounts have is in both.
import {
  ARAB_REGIONS,
  GENRES_OF,
  type Category,
  type FilmYear,
  type GenreId,
  type Origin,
  type SmartKind,
  type SmartLanguage,
} from '../../../domain/index.ts';
import type { Shelves } from '../../../ports/index.ts';
import type { CategoryGroupMember } from '../../sources/types.ts';
import { isByLanguage, type PlaceHeld, type RailWhere } from './places.ts';
import type { OriginPlace, OriginRow } from './types.ts';

export interface Held {
  /** By the film database; else by the names of its lists. */
  readonly isSorted: boolean;
  readonly places: ReadonlyMap<OriginPlace, PlaceHeld>;
  /** The copies' languages, whatever "available in" says. */
  readonly languages: ReadonlySet<SmartLanguage>;
  readonly markedAdult: boolean;
}

interface Gathering {
  readonly years: Set<FilmYear>;
  undated: boolean;
  scored: boolean;
}

const gather = (places: Map<OriginPlace, Gathering>, place: OriginPlace): Gathering => {
  const known = places.get(place) ?? { years: new Set(), undated: false, scored: false };
  places.set(place, known);
  return known;
};

function add(to: Gathering, { years, undated, scored }: PlaceHeld): void {
  for (const year of years) to.years.add(year);
  to.undated ||= undated;
  to.scored ||= scored;
}

/** A place in several accounts; undefined: in none. */
export function inAll(all: readonly Held[], place: OriginPlace): PlaceHeld | undefined {
  const those = all.flatMap((one) => one.places.get(place) ?? []);
  if (those.length === 0) return undefined;
  const whole: Gathering = { years: new Set(), undated: false, scored: false };
  for (const one of those) add(whole, one);
  return whole;
}

export function heldByIndex({ isSorted, shelves, languages, markedAdult = 0 }: Shelves): Held {
  const places = new Map<OriginPlace, Gathering>();
  for (const { origin, region, years, undated = 0, scored = 0 } of shelves) {
    const here: PlaceHeld = {
      years: new Set(Object.keys(years).map(Number)),
      undated: undated > 0,
      scored: scored > 0,
    };
    add(gather(places, region === undefined ? origin : `ar/${region}`), here);
    if (region === undefined) add(gather(places, 'all'), here);
  }
  const said = Object.entries(languages).filter(([, count]) => count > 0);
  return {
    isSorted,
    places,
    languages: new Set(said.map(([language]) => language as SmartLanguage)),
    markedAdult: markedAdult > 0,
  };
}

// --- By the names of its lists -------------------------------------------------------------------

/** A list that shows, and what its name says of its titles. */
export interface NamedList {
  readonly member: CategoryGroupMember;
  readonly places: readonly OriginPlace[];
  /** Those that its name says, all of `2024-2026`. */
  readonly years: readonly FilmYear[];
  readonly genres: readonly GenreId[];
}

/** No list has more years than this, and a name with two numbers in it may say no years at all. */
const LONGEST_SPAN = 100;

function yearsOf({ about }: Category): readonly FilmYear[] {
  const said = about?.years ?? [];
  if (said.length === 0) return [];
  const first = Math.min(...said);
  const length = Math.max(...said) - first + 1;
  return length > LONGEST_SPAN ? said : Array.from({ length }, (_, n) => first + n);
}

/** `saidBy`: where its name says that its titles were made. */
export function namedList(
  kind: SmartKind,
  member: CategoryGroupMember,
  { groups, places }: Origin,
): NamedList {
  const { category } = member;
  const genres = (category.about?.themes ?? []).flatMap((theme) => GENRES_OF[kind][theme] ?? []);
  return {
    member,
    places: [
      'all',
      ...(groups.length > 0 ? groups : (['unsaid'] as const)),
      ...ARAB_REGIONS.filter((one) => places.includes(one)).map((one) => `ar/${one}` as const),
      ...category.langTags.filter((tag) => tag === 'sub' || tag === 'dub-ar'),
    ],
    years: yearsOf(category),
    genres,
  };
}

/** Its name alone says that all its titles meet it: a rating, no name says. */
function meets({ member, genres }: NamedList, where: RailWhere): boolean {
  const { langTags } = member.category;
  return (
    where.ratingMin === undefined &&
    (where.genres === undefined || genres.some((one) => where.genres?.includes(one))) &&
    (where.languages === undefined || where.languages.some((one) => langTags.includes(one)))
  );
}

/** What is there by the names, for a question of the rail. */
export function heldByNames(lists: readonly NamedList[], where: RailWhere): Held {
  const places = new Map<OriginPlace, Gathering>();
  const languages = new Set<SmartLanguage>();
  for (const list of lists) {
    // The filter by language takes nothing from what "available in" offers, as in the shelves.
    const others: RailWhere = {
      ...(where.genres && { genres: where.genres }),
      ...(where.ratingMin === undefined ? {} : { ratingMin: where.ratingMin }),
    };
    if (meets(list, others)) {
      for (const tag of list.member.category.langTags) if (tag !== 'other') languages.add(tag);
    }
    if (!meets(list, where)) continue;
    // What one reads or hears is a question of its own.
    for (const place of list.places.filter((one) => !isByLanguage(one))) {
      add(gather(places, place), { years: new Set(list.years), undated: false, scored: false });
    }
  }
  return { isSorted: true, places, languages, markedAdult: false };
}

/** The lists whose names say a place, for a question of the rail. */
export const listsIn = (
  lists: readonly NamedList[],
  place: OriginPlace,
  where: RailWhere,
): readonly NamedList[] => lists.filter((one) => one.places.includes(place) && meets(one, where));

/** Those of a place that say a row of it too. None for what no name can say. */
export function listsSaying(
  lists: readonly NamedList[],
  row: OriginRow,
): readonly CategoryGroupMember[] {
  if (row.by === 'best' || row.by === 'undated' || row.by === 'theme') return [];
  const isIn = (year: FilmYear): boolean =>
    row.by === 'years'
      ? row.from <= year && year <= row.to
      : row.by === 'before' && year < row.year;
  const those = row.by === 'all' ? lists : lists.filter((one) => one.years.some(isIn));
  return those.map(({ member }) => member);
}
