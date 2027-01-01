// Where a title was made (US-74; ADR-0024 §1.1): data and rules over what the film database says, for
// the home server. Countries are ISO 3166-1's two capital letters, as TMDB writes them.

/** The countries of the Arab League: what "Arabic" says more than the language. */
const GULF = ['SA', 'AE', 'QA', 'KW', 'BH', 'OM'] as const;
const OTHER_ARAB = [
  ...['EG', 'TN', 'SY', 'LB'],
  ...['MA', 'DZ', 'LY', 'MR', 'SD', 'SO', 'DJ', 'KM', 'IQ', 'JO', 'PS', 'YE'],
] as const;

const rankOf = (country: string): number =>
  (OTHER_ARAB as readonly string[]).includes(country)
    ? 0
    : (GULF as readonly string[]).includes(country)
      ? 1
      : 2;

/**
 * The same countries, each once: the Arab ones first, and a Gulf one after the others, since it is
 * often the money alone (ADR-0024 §1.1). So that what says a region isn't lost where only the first
 * ones are kept.
 */
export const arabFirst = (countries: readonly string[]): readonly string[] =>
  [...new Set(countries)].sort((a, b) => rankOf(a) - rankOf(b));
