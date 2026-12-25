// Salon's own categories (US-72's DESIGN pull request; OD-29; ADR-0024): the shapes. A Salon category
// is a language and a theme for one kind, "Arabic, sport", made of every account's lists that say so.
// A name is read by read.ts, and a run over real names counted by measure.ts (US-72 PR 1).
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
  'platform',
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

/**
 * The streaming services that providers name lists of films and series after, in the order of their rows
 * under `platform` (ADR-0024 §3, AM-53). Names of public services to read a name by, and nothing else of
 * theirs: no logo, no picture, no address (ADR-0001).
 */
export const PLATFORM_IDS = [
  'netflix',
  'disney',
  'prime',
  'apple',
  'max',
  'paramount',
  'hulu',
  'peacock',
  'shahid',
  'osn',
  'starzplay',
  'tod',
  'showtime',
  'discovery',
] as const;
export type PlatformId = (typeof PLATFORM_IDS)[number];

/** Films only: a year of its own, `2026`. */
export type FilmYear = number;

/**
 * `live/ar/sport`, `movie/all/2026`, `movie/fr/2025`, `live/all/adult`: kept in settings and in the
 * focus memory, so never renamed. An Arab country has none: it is a row under the open entry (OD-30).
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
  /** As the name writes them, "2026", "2025-2026": in order, and of a span its two ends. */
  readonly years: readonly FilmYear[];
  /** Of an Arabic list, or of one that says no language: a signal may still place that one. */
  readonly countries: readonly CountryId[];
  /** Of the theme `platform` alone. None: the name doesn't say which ("Originals"). */
  readonly platforms: readonly PlatformId[];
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
  /** They say nothing either: they join two words ("of"), or say "all of them". */
  readonly links: readonly string[];
  /**
   * They say nothing next to a neutral word or to each other (`VIP PLAY`, `BOX OFFICE`). Alone, or next
   * to any other word, they are part of a name (`EXAMPLE PLUS`, `The Office`).
   */
  readonly neutralBeside: readonly string[];
  /** Before a marker of subtitles they say the contrary: `غير مترجم`, not subtitled. Else nothing. */
  readonly not: readonly string[];
  /**
   * False takes the theme `platform` away, and its lists go back to `other`: the household sees it once
   * and may say no (AM-53). Live TV has no such theme, and there these words say nothing.
   */
  readonly readsPlatforms: boolean;
  /** Each says `platform`, and which one. */
  readonly platforms: Readonly<Record<PlatformId, readonly string[]>>;
  /**
   * Words of `platform` that are ordinary words, or a person's name, as well: they count when the rules
   * know every other word of their part. `PRIME` is a platform, `Prime Minister` isn't.
   */
  readonly ordinary: readonly string[];
  /**
   * These words and those of `platform` give way to another theme that the name says: the comedies of a
   * platform are looked for among the comedies, and `beIN Movies` is no sport. But not to a theme of
   * `besides`, which says when a list came or how it looks: the list is then in both.
   */
  readonly yielding: { readonly words: readonly string[]; readonly besides: readonly ThemeId[] };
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

/**
 * One category of a list to count (`measureReading`). The kind and the name are enough. The rest says
 * which lists are the same, and lets the signals be tried.
 */
export interface MeasuredList {
  readonly kind: CatalogueKind;
  readonly name: string;
  /** The provider's ID: two lists of one server and one name are then two. */
  readonly id?: string;
  /** Any text that tells the accounts, and the servers, apart. An account without a server is one. */
  readonly account?: string;
  readonly server?: string;
  /** The names of its titles or channels, as the provider writes them. */
  readonly items?: readonly string[];
}

/** How a signal did over the lists of one kind (ADR-0024 §4). */
export interface SignalCount {
  /** Lists for which the file has what this signal reads. 0: it wasn't tried at all. */
  readonly given: number;
  /** Lists whose name says a language, and the signal one too; of these, those where it is right. */
  readonly tried: number;
  readonly right: number;
  /** Lists whose name says no language, and which the signal would place. */
  readonly wouldPlace: number;
}

export interface KindCount {
  /** A list that two accounts of one server have counts once, here and everywhere below. */
  readonly lists: number;
  /** Adult lists: read no further, and in no other number. */
  readonly adult: number;
  /** A language and a theme; a language alone; a theme alone; neither. With `adult`: `lists`. */
  readonly both: number;
  readonly language: number;
  readonly theme: number;
  readonly neither: number;
  readonly year: number;
  readonly country: number;
  /** Not a language, a theme, a year or a country: part of `neither`. */
  readonly nothing: number;
  readonly signals: Readonly<Record<Exclude<LanguageSignal, 'name'>, SignalCount>>;
}

/** What a run over real names may say (US-72 PR 1): numbers, and phrases of our own rules. */
export interface ReadingReport {
  readonly rules: { readonly languages: number; readonly themes: number };
  readonly kinds: Readonly<Record<CatalogueKind, KindCount>>;
  /**
   * The bound of ADR-0024 §5: how many lists, and how many servers (0: the file doesn't say), one
   * entry gathers. The largest first, before any theme joins `other`, and without the adult entry.
   */
  readonly entries: readonly {
    readonly id: SalonCategoryId;
    readonly lists: number;
    readonly servers: number;
  }[];
  /** In how many lists each phrase of our rules was read. */
  readonly phrases: Readonly<Record<string, number>>;
}

/** What no rule knew: the provider's own words, so never printed, logged or kept in the repository. */
export interface UnreadLists {
  /** The lists from which nothing was read (`KindCount.nothing`). */
  readonly lists: readonly Pick<MeasuredList, 'kind' | 'name'>[];
  /** The words that no rule knows, and in how many lists each is: the most frequent first. */
  readonly words: readonly { readonly word: string; readonly lists: number }[];
}
