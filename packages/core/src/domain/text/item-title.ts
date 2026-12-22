// The title and the year of a film or a series (US-29b; PRD US-29 AC1; 03 §3.4.2), from what its
// provider says: one function for the adapter that reads them, and for what a device saved before.
import { cleanTitle } from './clean-title.ts';

/** `ItemSummary`'s two fields. */
export interface ItemTitle {
  readonly title: string;
  readonly year?: number;
}

/**
 * The clean title of `shown`, the provider's own title when it sends one beside the raw `name`; and
 * the provider's year, else the one in brackets in either. All three as the provider sent them: a
 * title is never cleaned twice.
 *
 *   itemTitleOf('FR - Le Phare de Brumeval (2019) 4K')
 *   // { title: 'Le Phare de Brumeval', year: 2019 }
 */
export function itemTitleOf(name: string, year?: number, shown: string = name): ItemTitle {
  const clean = cleanTitle(shown, year);
  const known = year ?? clean.year ?? (shown === name ? undefined : cleanTitle(name).year);
  return known === undefined ? { title: clean.title } : { title: clean.title, year: known };
}
