// Where a title was made (US-74; ADR-0024 §1.1): data and rules over what the film database says, for
// the home server. Countries are ISO 3166-1's two capital letters, as TMDB writes them. What a title's
// lists say when that doesn't know it: list-origin.ts.

/**
 * The orders of `ORIGIN_GROUPS` and `ARAB_PLACES` are the bits of an index file (the companion's
 * search-index/title-origins.ts): a new one goes to the end.
 */
export const ORIGIN_GROUPS = [
  ...(['ar', 'fr', 'en', 'turkish', 'asian', 'indian', 'spanish', 'other'] as const),
] as const;
export type OriginGroup = (typeof ORIGIN_GROUPS)[number];
/** Where each title stands on the rail: in a group at least, or where nobody says one. */
export const TITLE_ORIGINS = [...ORIGIN_GROUPS, 'unsaid'] as const;
export type TitleOrigin = (typeof TITLE_ORIGINS)[number];

/** Inside Arabic. `levant`: Syria and Lebanon. */
export const ARAB_REGIONS = ['egypt', 'tunisia', 'gulf', 'levant'] as const;
export type ArabRegion = (typeof ARAB_REGIONS)[number];
/** And `elsewhere`: an Arab country of no region. */
export const ARAB_PLACES = [...ARAB_REGIONS, 'elsewhere'] as const;
export type ArabPlace = (typeof ARAB_PLACES)[number];

/** No group: nobody says it. Places are there in `ar` alone, and only when somebody says them. */
export interface Origin {
  readonly groups: readonly OriginGroup[];
  readonly places: readonly ArabPlace[];
}
export const NO_ORIGIN: Origin = { groups: [], places: [] };

/** TMDB's `original_language`. Any other is `other`; its `cn` is Cantonese. */
const LANGUAGES: Readonly<Partial<Record<OriginGroup, readonly string[]>>> = {
  ar: ['ar'],
  fr: ['fr'],
  en: ['en'],
  turkish: ['tr'],
  asian: [
    ...[
      'ja',
      'ko',
      'zh',
      'cn',
      'th',
      'vi',
      'id',
      'ms',
      'tl',
      'jv',
      'su',
      'km',
      'lo',
      'my',
      'mn',
      'bo',
    ],
  ],
  indian: [
    ...['hi', 'ta', 'te', 'ml', 'kn', 'bn', 'mr', 'pa', 'gu', 'or', 'as', 'sa', 'ks', 'sd', 'ur'],
    ...['ne', 'si'],
  ],
  spanish: ['es', 'ca', 'gl', 'eu'],
};
/** Not known, and TMDB's "no language": a silent film, a concert. */
const NO_LANGUAGE = ['', 'xx'];

/** Only for a title without a language, and only those whose films are nearly all of one group. */
const COUNTRIES: Readonly<Partial<Record<OriginGroup, readonly string[]>>> = {
  fr: ['FR'],
  en: ['US', 'GB', 'IE', 'AU', 'NZ'],
  turkish: ['TR'],
  asian: [
    ...['JP', 'KR', 'KP', 'CN', 'HK', 'TW', 'MO', 'TH', 'VN', 'ID', 'MY', 'SG', 'PH', 'KH', 'LA'],
    ...['MM', 'MN'],
  ],
  indian: ['IN', 'PK', 'BD', 'NP', 'LK'],
  spanish: [
    ...['ES', 'MX', 'AR', 'CO', 'CL', 'PE', 'VE', 'EC', 'BO', 'UY', 'PY', 'CU', 'DO', 'PR', 'GT'],
    ...['CR', 'PA', 'HN', 'NI', 'SV'],
  ],
};

/** The countries of the Arab League: what "Arabic" says more than the language. */
const PLACES: Readonly<Record<ArabPlace, readonly string[]>> = {
  egypt: ['EG'],
  tunisia: ['TN'],
  gulf: ['SA', 'AE', 'QA', 'KW', 'BH', 'OM'],
  levant: ['SY', 'LB'],
  elsewhere: ['MA', 'DZ', 'LY', 'MR', 'SD', 'SO', 'DJ', 'KM', 'IQ', 'JO', 'PS', 'YE'],
};

/** The first of `all` whose line in the table has this code. */
const lineWith = <T extends string>(
  all: readonly T[],
  table: Readonly<Partial<Record<T, readonly string[]>>>,
  code: string,
): T | undefined => all.find((one) => table[one]?.includes(code) === true);

/** Undefined: outside the Arab world. */
export const arabPlaceOf = (country: string): ArabPlace | undefined =>
  lineWith(ARAB_PLACES, PLACES, country);

const rankOf = (country: string): number => {
  const place = arabPlaceOf(country);
  if (place === undefined) return 2;
  return place === 'gulf' ? 1 : 0;
};

/**
 * The same countries, each once: the Arab ones first, and a Gulf one after the others, since it is
 * often the money alone (ADR-0024 §1.1). So that what says a region isn't lost where only the first
 * ones are kept.
 */
export const arabFirst = (countries: readonly string[]): readonly string[] =>
  [...new Set(countries)].sort((a, b) => rankOf(a) - rankOf(b));

const groupOfCountry = (country: string): OriginGroup | undefined =>
  arabPlaceOf(country) === undefined ? lineWith(ORIGIN_GROUPS, COUNTRIES, country) : 'ar';

/**
 * What TMDB says: the original language alone decides the group, and the countries the places inside
 * `ar`. A Gulf country beside another Arab one is none of these: it is nearly always the money or the
 * broadcaster of an Egyptian or a Syrian work (our rule, UNVERIFIED until it is counted).
 *
 *   originOf('ar', ['EG', 'SA'])   // groups ['ar'], places ['egypt']
 *   originOf('ar', ['FR'])         // groups ['ar'], no place
 *   originOf('fr', ['MA', 'FR'])   // groups ['fr']
 *   originOf('xx', ['JP'])         // groups ['asian']: no language, so the first country that is known
 */
export function originOf(language: string, countries: readonly string[]): Origin {
  const group = NO_LANGUAGE.includes(language)
    ? countries.map(groupOfCountry).find((one) => one !== undefined)
    : (lineWith(ORIGIN_GROUPS, LANGUAGES, language) ?? 'other');
  if (group === undefined) return NO_ORIGIN;
  if (group !== 'ar') return { groups: [group], places: [] };
  const said = new Set(countries.map(arabPlaceOf));
  const isGulfAlone = ARAB_PLACES.every((place) => place === 'gulf' || !said.has(place));
  const places = ARAB_PLACES.filter((p) => said.has(p) && (p !== 'gulf' || isGulfAlone));
  return { groups: ['ar'], places };
}

/**
 * What a title is filed under: what the film database says of it, else what its lists say. These say
 * the place too when the database knows that a title is Arabic, and no Arab country of it.
 */
export function originFrom(said: Origin, lists: Origin): Origin {
  if (said.groups.length === 0) return lists;
  const isPlaceUnknown = said.groups.includes('ar') && said.places.length === 0;
  return isPlaceUnknown ? { groups: said.groups, places: lists.places } : said;
}
