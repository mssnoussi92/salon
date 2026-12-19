// The player's times (US-42 AC1; 05 §4.11.1): the clock text beside the seek bar, and how far the
// one `<video>` has buffered around the position. Pure, so the model and the view share them.

const pad = (n: number): string => (n < 10 ? `0${String(n)}` : String(n));

/**
 * "42:10", "1:09:50": minutes and seconds, with the hours when there are any. Rounded down, as a
 * clock reads; a negative, unknown or infinite time reads as "0:00". The same digits in English
 * and French (05 §7.6: a 24-hour clock in both).
 */
export function clockOf(sec: number): string {
  const total = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return hours > 0
    ? `${String(hours)}:${pad(minutes)}:${pad(seconds)}`
    : `${String(minutes)}:${pad(seconds)}`;
}

/** What `HTMLMediaElement.buffered` gives: the ranges the engine holds, in seconds. */
export interface BufferedRanges {
  readonly length: number;
  start(index: number): number;
  end(index: number): number;
}

/**
 * Within this much of a range's start, the position counts as inside it: the engine has fetched
 * from a little after a seek target.
 */
const NEAR_SEC = 1;

/**
 * The end of the buffered range around `at`, in seconds: what the seek bar draws under the played
 * part. `at` itself when nothing is buffered there (a fresh seek, a live stream, no ranges).
 */
export function bufferedEnd(ranges: BufferedRanges | null | undefined, at: number): number {
  if (ranges === null || ranges === undefined) return at;
  for (let i = 0; i < ranges.length; i += 1) {
    const start = ranges.start(i);
    const end = ranges.end(i);
    if (at >= start - NEAR_SEC && at <= end && Number.isFinite(end)) return Math.max(at, end);
  }
  return at;
}
