// What the detail page shows of a film's fields (US-27 AC3, AC4; 05 §4.8): each part only when it
// holds something worth showing. The source adapter already drops empty and placeholder values
// (CORE-04c); the page checks again, because "undefined", "null" and a rating of "0" must never
// show, whatever a cache or a provider sends. Pure, so the rules are tested without a view.
import type { ItemSummary, MovieDetail } from '@salon/core/domain';

/** Words that mean "nothing" when a provider sends them as text. */
const NOTHING: ReadonlySet<string> = new Set(['undefined', 'null', 'none', 'n/a', '0']);

/** Provider text worth showing: trimmed, never empty, "undefined", "null" or "0" (AC3). */
export function shownText(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const text = value.trim();
  return text === '' || NOTHING.has(text.toLowerCase()) ? undefined : text;
}

/** A rating out of 10, to one decimal; none for 0, below it, or not a number (AC3). */
export function shownRating(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  const rounded = Math.round(value * 10) / 10;
  return rounded > 0 ? rounded : undefined;
}

/** The meta line's parts (05 §4.8: year · duration · rating · genre), each absent when unknown. */
export interface MetaParts {
  readonly year?: number;
  readonly durationMs?: number;
  readonly rating?: number;
  readonly genre?: string;
}

/** The film's meta line from what the list knew and what the detail added. */
export function metaOf(item: ItemSummary | null, detail: MovieDetail | null): MetaParts {
  const parts: { -readonly [K in keyof MetaParts]: MetaParts[K] } = {};
  const year = item?.year;
  if (year !== undefined && Number.isInteger(year) && year > 0) parts.year = year;
  const seconds = detail?.durationSec;
  // Under a minute reads as nothing: the duration is written in hours and minutes.
  if (seconds !== undefined && Number.isFinite(seconds) && seconds >= 60) {
    parts.durationMs = seconds * 1000;
  }
  const rating = shownRating(item?.rating);
  if (rating !== undefined) parts.rating = rating;
  const genre = shownText(detail?.genre);
  if (genre !== undefined) parts.genre = genre;
  return parts;
}

/** The plot, the director and the cast, each absent when unknown (AC1, AC3). */
export interface Credits {
  readonly plot?: string;
  readonly director?: string;
  readonly cast?: string;
}

export function creditsOf(detail: MovieDetail | null): Credits {
  const credits: { -readonly [K in keyof Credits]: Credits[K] } = {};
  const plot = shownText(detail?.plot);
  if (plot !== undefined) credits.plot = plot;
  const director = shownText(detail?.director);
  if (director !== undefined) credits.director = director;
  const cast = shownText(detail?.cast);
  if (cast !== undefined) credits.cast = cast;
  return credits;
}

/** The provider's raw name, when it differs from the clean title (AC4, MOV-05); else undefined. */
export function rawNameOf(item: ItemSummary | null): string | undefined {
  if (item === null) return undefined;
  const raw = shownText(item.name);
  return raw !== undefined && raw !== item.title.trim() ? raw : undefined;
}

/**
 * The tags the clean title removed (`MULTI`, `4K`; US-29 AC3), the shown ones only: `own`, those of
 * the name the page shows, then what the details' name adds, each once whatever its case. The two
 * differ when the page keeps the list's name (`completed`, handoff.ts).
 */
export function tagsOf(own: readonly string[], detail: MovieDetail | null): readonly string[] {
  const shown = new Map<string, string>();
  for (const tag of [...own, ...(detail?.tags ?? [])]) {
    const text = shownText(tag);
    if (text === undefined || shown.has(text.toLowerCase())) continue;
    shown.set(text.toLowerCase(), text);
  }
  return [...shown.values()];
}
