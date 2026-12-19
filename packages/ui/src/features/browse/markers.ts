// Watched and progress markers (US-31; PRD MOV-10, US-33 AC2; 05 §2.3, §4.7, §4.9). Pure: CORE-11b's
// badge (one O(1) lookup in the badge index, CORE-09a's rule already applied) becomes what a poster
// or an episode row draws, and a progress record becomes the facts its words say ("52 min left",
// "12:30 of 44:00"). The Movies and Series grids, the episode rows and Home's posters share them.
import type { LibraryBadge } from '@salon/core/app';
import { progressShare, type Progress } from '@salon/core/domain';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** What a `PosterCard` or an `EpisodeRow` spreads: the Watched tick, or the bar's share. */
export interface Marker {
  readonly watched: boolean;
  /** 0–1 while in progress with a known duration (no bar can be drawn to scale without one). */
  readonly progress?: number;
}

const NONE: Marker = { watched: false };
const WATCHED: Marker = { watched: true };

/** The marker of a badge: nothing below 60 s, the bar while in progress, the tick once watched. */
export function markerOf(badge: LibraryBadge | undefined): Marker {
  if (badge === undefined || badge.progress === 'none') return NONE;
  if (badge.progress === 'watched') return WATCHED;
  return badge.pct === undefined ? NONE : { watched: false, progress: badge.pct };
}

/** Where a started item stands, for its words: "12:30 of 44:00", "52 min left". */
export interface ProgressFacts {
  /** The saved position, in seconds. */
  readonly atSec: number;
  /** The duration the record or its saved details know, in seconds; the bar is drawn from it. */
  readonly durationSec?: number;
  /** What is left to watch, in ms, when the duration is known. */
  readonly leftMs?: number;
}

/**
 * The facts of a progress record, with the duration as the library's rule reads it: the record's,
 * else its saved details' (CORE-11b). An unusable duration (zero, not finite) counts as unknown.
 */
export function progressFacts(record: Progress): ProgressFacts {
  const duration = record.durationSec ?? record.snapshot.durationSec;
  const facts: Mutable<ProgressFacts> = { atSec: record.positionSec };
  if (duration !== undefined && progressShare(record.positionSec, duration) !== undefined) {
    facts.durationSec = duration;
    facts.leftMs = Math.max(0, duration - record.positionSec) * 1000;
  }
  return facts;
}
