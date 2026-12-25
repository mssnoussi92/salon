// Salon's own categories (US-72's DESIGN pull request; OD-29; ADR-0024): the shapes. A Salon category
// is a language and a theme for one kind, "Arabic, sport", made of every account's lists that say so.
//
// Nothing here reads a name yet: the reader and the count are US-72's first pull request.
import type { CatalogueKind } from '../catalogue.ts';
import type { TrackLang } from '../language-prefs.ts';
import type { GenreId } from '../smart/types.ts';

/**
 * Whose entry it is, in the order of the rail. Between `all` and `sub` the household's languages
 * stand in its own order (`SalonChoices.languages`).
 *
 * - `all`: every language together: the years, the best rated;
 * - `sub`: another language, with subtitles;
 * - `unsaid`: no name says the language. The names say the theme all the same;
 * - `other`: languages outside the household's, when it shows them (US-63).
 */
export const SALON_GROUPS = ['all', 'ar', 'fr', 'en', 'sub', 'unsaid', 'other'] as const;
export type SalonGroup = (typeof SALON_GROUPS)[number];

/** What a list is about. Their names are the screens', by these IDs. */
export const THEME_IDS = [
  'new',
  'general',
  'ramadan',
  'news',
  'sport',
  'cinema',
  'action',
  'comedy',
  'drama',
  'crime',
  'horror',
  'science-fiction',
  'kids',
  'documentary',
  'saga',
  'uhd',
  'shows',
  'music',
  'religion',
  'dubbed',
  'events',
  'top',
  'adult',
  'other',
] as const;
export type ThemeId = (typeof THEME_IDS)[number];

/** Films only: a year of its own, `2026`. */
export type FilmYear = number;

/**
 * `live/ar/sport`, `movie/all/2026`, `movie/fr/2025`, `live/all/adult`: kept in settings and in the
 * focus memory, so never renamed. Should the owner want an entry for each Arab country, a third form
 * joins these: `live/ar/tn`.
 */
export type SalonCategoryId = `${CatalogueKind}/${SalonGroup}/${ThemeId | FilmYear}`;

export interface SalonCategory {
  readonly id: SalonCategoryId;
  readonly kind: CatalogueKind;
  readonly group: SalonGroup;
  readonly about: ThemeId | FilmYear;
}

/** The Arab countries, by ISO code, and the Gulf, which many names say as one. */
export const COUNTRY_IDS = [
  'ae',
  'bh',
  'dz',
  'eg',
  'iq',
  'jo',
  'kw',
  'lb',
  'ly',
  'ma',
  'mr',
  'om',
  'ps',
  'qa',
  'sa',
  'sd',
  'sy',
  'tn',
  'ye',
  'gulf',
] as const;
export type CountryId = (typeof COUNTRY_IDS)[number];

/** What one category's name says. It is never empty: an unknown name is `unsaid` and `other`. */
export interface CategoryReading {
  /** One at least, never `all`. `other` only when the name says other languages and no more. */
  readonly groups: readonly SalonGroup[];
  /**
   * One at least. `general`: the name says nothing more ("Arabic films"). `other`: it does, in words
   * that no rule knows. `adult` is alone, and such a list has no year: its one entry is
   * `‹kind›/all/adult`, whatever else its name says.
   */
  readonly themes: readonly ThemeId[];
  /** Films: "2026", "2025-2026". */
  readonly years: readonly FilmYear[];
  readonly countries: readonly CountryId[];
  /** The rules' own phrases that matched: what a count may say. */
  readonly matched: readonly string[];
  /** The provider's words that no rule knows: they stay on the device, and out of every count. */
  readonly unread: readonly string[];
}

/** The words of a theme, as a person writes them: matched folded (domain/text), whole words only. */
export interface ThemeRule {
  readonly en: readonly string[];
  readonly fr: readonly string[];
  readonly ar: readonly string[];
  /** The genres it gathers: each has one theme in each kind. Their words are `GENRE_RULES`'. */
  readonly genres?: readonly GenreId[];
}

/** Matched like the language rules' phrases: the longest wins, each part of a name on its own. */
export interface ThemeRules {
  /** Raised by every change: the names are read again, and an index counts as old. */
  readonly dataVersion: number;
  /** By kind: "Films" is a theme of Live TV, and says nothing in a list of films. */
  readonly themes: Readonly<Record<CatalogueKind, Readonly<Partial<Record<ThemeId, ThemeRule>>>>>;
  /**
   * Words that say nothing here. With them alone beside a language, a list is `general`. So do the
   * quality marks (`MATCH_RULES`) that no theme has (`uhd` has some, for films), what the language
   * rules know, and the countries.
   */
  readonly neutral: Readonly<Record<CatalogueKind, readonly string[]>>;
  /**
   * `codes` only where the language rules read a code ("MA | …"), `words` anywhere in a name.
   */
  readonly countries: Readonly<
    Record<CountryId, { readonly codes: readonly string[]; readonly words: readonly string[] }>
  >;
}

/**
 * Who says the language of a list whose name doesn't, the surest first (ADR-0024 §4). It places the
 * list, nothing else: no chip, no tag, and never a reason to hide it. A language that the list's
 * library has switched off isn't one it can be placed in: it then stays in `unsaid`.
 */
export const LANGUAGE_SIGNALS = ['name', 'items', 'account'] as const;
export type LanguageSignal = (typeof LANGUAGE_SIGNALS)[number];

/** What the setting `smart.categories` (US-64) gains: one setting, one list, not two. */
export interface SalonChoices {
  /** `provider`: the rail as it was before US-72. */
  readonly view: 'salon' | 'provider';
  /** The order of the languages on the rail. Not the sound's order (`playback.trackPrefs`). */
  readonly languages: readonly TrackLang[];
  /** Off the rail. The lists behind stay in the search and in the provider's categories. */
  readonly hidden: readonly SalonCategoryId[];
}

/** What a run over real names may say (US-72 PR 1): numbers, and phrases of our own rules. */
export interface ReadingReport {
  readonly rules: { readonly languages: number; readonly themes: number };
  readonly kinds: Readonly<
    Record<
      CatalogueKind,
      {
        readonly lists: number;
        /** Adult lists: read no further, and in no other number. */
        readonly adult: number;
        /** A language and a theme; a language alone; a theme alone; neither. With `adult`: `lists`. */
        readonly both: number;
        readonly language: number;
        readonly theme: number;
        readonly neither: number;
      }
    >
  >;
  /** The bound of ADR-0024 §5: how many lists, and how many servers, one entry gathers. */
  readonly entries: readonly {
    readonly id: SalonCategoryId;
    readonly lists: number;
    readonly servers: number;
  }[];
  readonly phrases: Readonly<Record<string, number>>;
  /**
   * How often each signal is right about the lists whose name does say a language: §4 turns one on
   * from 95 in 100.
   */
  readonly signals: Readonly<
    Record<
      Exclude<LanguageSignal, 'name'>,
      { readonly tried: number; readonly right: number; readonly wouldPlace: number }
    >
  >;
}
