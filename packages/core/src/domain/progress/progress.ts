// Progress and the watched state (CORE-09a; PRD LIB-02, MOV-10: US-31 AC1, US-40 AC2; 03 §3.4.1,
// §4.6). One rule for every reader: the repository stamps `Progress.watched` with it, the badges
// draw the bar or the tick from it, the detail page offers "Resume" from it, and the next episode
// (next-episode.ts) is chosen with it. Pure; from v0.2 the companion can share it.

/** The two numbers of the rule (US-31 AC1, US-40 AC2). */
export const PROGRESS_RULE = {
  /** Watched for more than this many seconds: in progress (a bar, "Resume from …"). */
  startedAfterSec: 60,
  /** This share of the duration or more, in per cent: watched (the tick, `Progress.watched`). */
  watchedAtPercent: 95,
} as const;

/**
 * `none`: never started, or 60 s or less, so no marker and no resume offer. `inProgress`: a
 * progress bar and "Resume from …". `watched`: the Watched tick. Names as in 03 §3.4.1.
 */
export const PROGRESS_STATES = ['none', 'inProgress', 'watched'] as const;
export type ProgressState = (typeof PROGRESS_STATES)[number];

/** What `progressStateOf` reads of a stored record; a `Progress` is one. */
export interface ProgressFacts {
  readonly positionSec: number;
  readonly durationSec?: number | undefined;
  /** Stamped when the record was saved: 95 % or more, or the end was reached. */
  readonly watched: boolean;
}

/** A duration the rule can use: finite and above zero. Live, unknown and broken ones aren't. */
function usableDuration(durationSec: number | undefined): number | undefined {
  return durationSec !== undefined && Number.isFinite(durationSec) && durationSec > 0
    ? durationSec
    : undefined;
}

/** A position the rule can use: a broken or negative one counts as not started. */
const usablePosition = (positionSec: number): number =>
  Number.isFinite(positionSec) && positionSec > 0 ? positionSec : 0;

/**
 * The state of a film or an episode at `positionSec`. Watched at 95 % or more of a known duration,
 * or when playback reached the end (`ended`); otherwise in progress after more than 60 s, even when
 * the duration is unknown; otherwise none. Compared as `position × 100 ≥ duration × 95`, which is
 * exact for whole seconds: 95 s of 100 s is watched, and no rounding of a 0.95 factor decides it.
 *
 *   progressState(61, 3600)     // 'inProgress'
 *   progressState(3420, 3600)   // 'watched' (95 %)
 *   progressState(30, 40, true) // 'watched' (the end of a short one)
 *   progressState(600)          // 'inProgress' (no duration known)
 */
export function progressState(
  positionSec: number,
  durationSec?: number,
  ended = false,
): ProgressState {
  if (ended) return 'watched';
  const position = usablePosition(positionSec);
  const duration = usableDuration(durationSec);
  if (duration !== undefined && position * 100 >= duration * PROGRESS_RULE.watchedAtPercent) {
    return 'watched';
  }
  return position > PROGRESS_RULE.startedAfterSec ? 'inProgress' : 'none';
}

/**
 * The state of a stored record. Its `watched` flag wins, because it also says "the end was
 * reached", which the position alone can't show; otherwise the position decides.
 */
export function progressStateOf(record: ProgressFacts): ProgressState {
  return record.watched ? 'watched' : progressState(record.positionSec, record.durationSec);
}

/**
 * How much of the item has been watched, from 0 to 1, for the width of the progress bar (US-31
 * AC1); `undefined` when the duration isn't known, and then no bar can be drawn to scale.
 */
export function progressShare(positionSec: number, durationSec?: number): number | undefined {
  const duration = usableDuration(durationSec);
  return duration === undefined ? undefined : Math.min(1, usablePosition(positionSec) / duration);
}
