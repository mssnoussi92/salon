// What the names of its lists say of a film or a series (US-72 PR 5; ADR-0024 §6): the genre, for a
// title that gives none, and the year, for a film without one. Each name is read once a build, by the
// devices' own reader (`readCategory`), so a list that a device puts under "comedy" gives comedies here.
//
//   'FR | Comédies'        comedy
//   'EN | Drama, Romance'  drama, romance
//   'FR | FILMS 2026'      2026
import {
  GENRE_IDS,
  genresOf,
  readCategory,
  THEME_RULES,
  type CatalogueKind,
  type Category,
  type GenreId,
  type ItemSummary,
  type ThemeId,
} from '@salon/core/domain';
import { bitsOf, yearByte, type TitleFact } from './facts.ts';

type ListFacts = Pick<TitleFact, 'years' | 'genres'>;
const NOTHING: ListFacts = { years: 0, genres: 0 };

/**
 * The genre that a theme is by itself, for a name in words that no genre has (`Comédies`, `Polars`,
 * `Cartoons`). A theme that is no genre gives none: a TV programme isn't music, though its theme
 * gathers that genre. Nor does one that these rules don't know yet.
 */
const genreOfTheme = (theme: ThemeId, gathered: readonly GenreId[]): GenreId | undefined =>
  gathered.find((genre) => genre === (theme === 'kids' ? 'family' : theme));

/** The genres of a name: those that its words say, else its theme's own. */
function genresIn(kind: CatalogueKind, themes: readonly ThemeId[], phrases: readonly string[]) {
  const said = new Set(phrases.flatMap((phrase) => genresOf(phrase)));
  return themes.flatMap((theme) => {
    // Theme by theme: in "Drama & Comedies" a word says the one, and the theme alone the other.
    const gathered = THEME_RULES.themes[kind][theme]?.genres ?? [];
    const own = gathered.filter((genre) => said.has(genre));
    return own.length > 0 ? own : (genreOfTheme(theme, gathered) ?? []);
  });
}

/**
 * A name has a few words. The reader goes over them again for each one, so a name of a megabyte, which
 * a header has room for, would take the build's five minutes.
 */
export const MOST_NAME_LETTERS = 200;

function factsOfName(kind: CatalogueKind, name: string): ListFacts {
  const { themes, matched, years } = readCategory(name.slice(0, MOST_NAME_LETTERS), kind);
  return {
    genres: bitsOf(GENRE_IDS, genresIn(kind, themes, matched)),
    // Films alone have entries by year (ADR-0024 §2). "2025-2026" doesn't say which of the two.
    years: kind === 'movie' && years.length === 1 ? yearByte(years[0]) : 0,
  };
}

/**
 * Gives what the names of a title's lists say among these categories: the genres of all of them, and
 * the year when they say one and the same. 0: nothing. A name is read when a title of its list comes:
 * one without titles never is.
 */
export function listFactsAmong(
  categories: readonly Pick<Category, 'kind' | 'id' | 'name'>[],
): (kind: CatalogueKind, item: Pick<ItemSummary, 'categoryIds'>) => ListFacts {
  const keyOf = (kind: CatalogueKind, id: string): string => `${kind}:${id}`;
  const names = new Map(categories.map(({ kind, id, name }) => [keyOf(kind, id), name]));
  const read = new Map<string, ListFacts>();
  const factsIn = (kind: CatalogueKind, id: string): ListFacts => {
    const key = keyOf(kind, id);
    let facts = read.get(key);
    if (facts === undefined) {
      const name = names.get(key);
      facts = name === undefined ? NOTHING : factsOfName(kind, name);
      read.set(key, facts);
    }
    return facts;
  };
  return (kind, { categoryIds }) => {
    // Nothing asks an index for channels by genre or by year (`SmartKind`).
    if (kind === 'live') return NOTHING;
    const said = categoryIds.map((id) => factsIn(kind, id));
    const years = new Set(said.map((one) => one.years).filter((year) => year > 0));
    const [year = 0] = years.size === 1 ? years : [];
    return { years: year, genres: said.reduce((all, one) => all | one.genres, 0) };
  };
}
