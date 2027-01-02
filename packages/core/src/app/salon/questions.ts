// What an index is asked for an entry of Salon's own list (US-72 PR 6; ADR-0024 §6), pure: the entry's
// filter, then the request to one account's index. The request itself is the contract's
// (`TitlesRequest`, core/ports).
//
// - **By title:** the entry's language and genres, whatever list a title is in. A language that the
//   account's library has switched off isn't asked of it: such a title stays with its list.
// - **By name:** `alsoIn`, the account's lists in the entry, whatever language and genre their titles
//   say. Not for a year: the index has the title's own, or its list's when it says none.
// - **Left out:** the lists that say the language and stand elsewhere, as an Arabic list with subtitles
//   (./stands.ts): a title that another list has too stays. What the household hides, and the adult lists,
//   but by the adult entry; it alone asks for adult titles. "Language not said" also leaves out the lists
//   that a signal placed with a language (ADR-0024 §4): the index knows no language of their titles, and
//   they are in that language's entry.
// - **By where a film was made** (US-74; ./origins): the filter alone, without any list beside it, and the
//   same left out as the shelves of its rail have, so that an entry holds what its shelf says.
import {
  FILM_YEARS,
  GENRES_OF,
  type Category,
  type FilmYear,
  type SalonCategory,
  type SalonGroup,
  type SmartKind,
  type SmartLanguage,
  type SmartWhere,
  type ThemeId,
  type TrackLang,
} from '../../domain/index.ts';
import type { TitlesRequest } from '../../ports/index.ts';
import type { ContentLanguageState } from '../languages/types.ts';
import { categoriesShown, isAdult } from '../sources/shown.ts';
import { saidGroups, standsIn } from './stands.ts';

/** The chips that say a group's language. `other` isn't one that can be asked for. */
const LANGUAGES_OF: Readonly<Partial<Record<SalonGroup, readonly SmartLanguage[]>>> = {
  ar: ['ar', 'dub-ar'],
  fr: ['fr'],
  en: ['en'],
  sub: ['sub'],
};

/** US-64's "Top rated". */
const TOP_RATED: SmartWhere = { ratingMin: 8 };

/**
 * `SalonEntry.where`. Null: only a list's name can say it. `year`: this one. `folded`: the themes that
 * stand in "Others", whose genres are asked for there.
 *
 * "All genres" is every title of the language, "New arrivals" those of this year and the two before
 * it, newest added first in both: an index has the day a title came, not whether that is new.
 */
export function whereOfEntry(
  { kind, group, about }: SalonCategory,
  year: FilmYear,
  folded: readonly ThemeId[] = [],
): SmartWhere | null {
  if (kind === 'live') return null;
  const languages = LANGUAGES_OF[group];
  const inGroup = languages === undefined ? {} : { languages };
  if (typeof about === 'number') return { ...inGroup, yearFrom: about, yearTo: about };
  if (about === 'top') return TOP_RATED;
  // Only these and the years are of all languages together, and nobody can ask for the others by title.
  if (group === 'all' || group === 'other') return null;
  if (about === 'general') return inGroup;
  if (about === 'new') return { ...inGroup, yearFrom: year - FILM_YEARS + 1 };
  if (about === 'dubbed') return group === 'ar' ? { languages: ['dub-ar'] } : null;
  const themes = about === 'other' ? folded : [about];
  const genres = themes.flatMap((theme) => GENRES_OF[kind][theme] ?? []);
  return genres.length === 0 ? null : { ...inGroup, genres: [...new Set(genres)] };
}

/** An entry, or a row under it. */
export interface EntryQuestion {
  readonly category: SalonCategory;
  readonly where: SmartWhere | null;
}

/** What is known of one account. */
export interface AskedLibrary {
  /** Every category of the kind, the hidden ones too. */
  readonly categories: readonly Category[];
  /** Its library's choices, once they are read. */
  readonly choices: ContentLanguageState;
  /** Its lists in the entry, by ID. */
  readonly lists: readonly string[];
  /** Its lists whose name says no language, and which stand with one (`SalonRails.placed`). */
  readonly placed: readonly string[];
}

export type EntryRequest = Omit<TitlesRequest, 'offset' | 'limit'>;

/** What the household hides, and the adult lists: the rail by where films were made has none of them. */
export function leftOutByOrigin(
  kind: SmartKind,
  choices: ContentLanguageState,
  categories: readonly Category[],
): readonly string[] {
  const isShown = categoriesShown(choices, kind, categories);
  return categories.filter((one) => !isShown(one) || isAdult(one)).map(({ id }) => id);
}

/** An entry of that rail. */
export const requestByOrigin = (
  kind: SmartKind,
  where: SmartWhere,
  order: 'top' | undefined,
  { categories, choices }: Pick<AskedLibrary, 'categories' | 'choices'>,
): EntryRequest => ({
  kind,
  where,
  ...(order === undefined ? {} : { order }),
  excludeCategoryIds: leftOutByOrigin(kind, choices, categories),
  includeAdultItems: false,
});

/** The contract's bound (`TitlesRequest.alsoIn`). */
const MOST_LISTS = 1_000;

/** Null: this account's index has nothing to say of the entry, or can't be asked for so many lists. */
export function requestOf(
  { category: { kind, group, about }, where }: EntryQuestion,
  { categories, choices, lists, placed }: AskedLibrary,
): EntryRequest | null {
  if (lists.length > MOST_LISTS) return null;
  const isAdultEntry = about === 'adult';
  if (isAdultEntry && !choices.showAdult) return null;
  const isShown = categoriesShown(choices, kind, categories);
  const isOn = (one: SalonGroup): boolean => choices.selection?.[one as TrackLang] !== false;
  const isElsewhere = (one: Category): boolean =>
    saidGroups(one).includes(group) && !standsIn(one, isOn).includes(group);
  const isOut = (one: Category): boolean =>
    !isShown(one) ||
    isElsewhere(one) ||
    (!isAdultEntry && isAdult(one)) ||
    (group === 'unsaid' && placed.includes(one.id));
  const isOff =
    (group === 'ar' || group === 'fr' || group === 'en' || group === 'sub') &&
    choices.selection?.[group] === false;
  const alsoIn = typeof about === 'number' ? [] : lists;
  const byTitle = isOff ? null : where;
  if (byTitle === null && alsoIn.length === 0 && !isAdultEntry) return null;
  return {
    kind: kind as SmartKind,
    where: byTitle,
    ...(alsoIn.length === 0 ? {} : { alsoIn }),
    ...(isAdultEntry ? { alsoMarkedAdult: true as const } : {}),
    ...(group === 'unsaid' && byTitle !== null ? { unsaid: true as const } : {}),
    excludeCategoryIds: categories.filter(isOut).map(({ id }) => id),
    includeAdultItems: isAdultEntry,
  };
}
