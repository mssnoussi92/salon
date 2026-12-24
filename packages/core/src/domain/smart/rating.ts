// Which ratings a filter believes (US-64; DESIGN.md §4). They are the provider's own (`rating`, else
// `rating_5based` twice), and nobody has measured them (UNVERIFIED): a list never says how many
// people voted, and a film rated 10 by its only viewer must not fill "Top rated".

/**
 * Above this a rating isn't believed, in tenths. No title with many votes gets there: the best films
 * and series of the public databases stand between 8.5 and 9.5. A 10 is one vote, or a panel's
 * filler.
 */
const MOST_TENTHS = 95;

/**
 * A rating as a filter compares it: whole tenths, as a card shows it, so a film shown as 7.0 is in
 * "7 and more". 0 when there is none to believe: such a title is in no filter that asks for one.
 */
export function ratingTenths(rating: number | undefined): number {
  const tenths = Math.round((rating ?? 0) * 10);
  return tenths > 0 && tenths <= MOST_TENTHS ? tenths : 0;
}
