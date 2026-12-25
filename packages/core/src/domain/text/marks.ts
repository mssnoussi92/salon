// The marks around a name (CHORE-NAMES-20): the signs that providers put before and after a name,
// which are no letters and say nothing that Salon doesn't know from a field: `↺ Larkhollow News`
// (catch-up: `ItemSummary.archiveDays`), `Quillsnout ✅✅`, `🔴 Larkhollow Sport`. A clean name goes
// without them, a channel's too; the raw name keeps them.
//
// Only at an end of the name, or beside a separator (`FR | ↺ Larkhollow`): between two words a sign
// is part of a title (`Lucky ☆ Umbrella`). In doubt a sign stays, so these are no marks:
// - what stands for a word or a number: hearts of every colour (`I ♥ …`, `🖤`), with what is joined
//   to them (`❤️‍🔥`), ♯ and ♭, circled and squared letters and digits (`🆕`, `①`), crosses that may be
//   a plus (`✚`), infinity (`∞`, `♾`) and the signs of mathematics that are read as a word (`√`,
//   `∑`, `≠`), and everything in ASCII and Latin-1;
// - what says something that no field says: flags (a country), 🔞;
// - a star beside a number, in the name of a film or a series: `Quill 5★` may be five stars, and
//   `Quill 5` would be another film.
// Engine floor (03 §1.3): code points in pairs of surrogates, no `u` flag, no lookbehind.

/** `|` and what providers draw one with (│ ┃ ❘ ¦ ｜), for a character class. */
export const PIPES = '|\\u2502\\u2503\\u2758\\u00A6\\uFF5C';
/** The hyphen and the dashes, to end a character class: a hyphen elsewhere is a range. */
export const DASHES = '\\u2010-\\u2015\\u2212-';
/** A longer name is no name: it comes back as it is, so none can keep the worker busy. */
export const MAX_LENGTH = 300;

/**
 * One mark: bullets, arrows, signs of mathematics and technology, what draws boxes (not its pipes) and blocks, shapes,
 * miscellaneous signs, dingbats, more arrows, and the emoji but the ones above.
 */
export const MARK =
  '(?:[\\u2022\\u2023\\u2043\\u2190-\\u21FF\\u220E\\u2212-\\u2219\\u221F-\\u2247\\u2249-\\u225F\\u2261-\\u2263\\u2266-\\u23FF\\u2500\\u2501\\u2504-\\u2660\\u2662-\\u2664\\u2666-\\u266C\\u2670-\\u267D\\u267F-\\u2718\\u271D-\\u2757\\u2759-\\u2762\\u2765-\\u2775\\u2794\\u2796-\\u27BF\\u2B00-\\u2BFF]' +
  '|\\uD83C[\\uDC00-\\uDCFF\\uDF00-\\uDFF3\\uDFF5-\\uDFFF]' +
  '|\\uD83D[\\uDC00-\\uDC92\\uDCA0-\\uDD1D\\uDD25-\\uDDA3\\uDDA5-\\uDFFF]' +
  '|\\uD83E[\\uDC00-\\uDD0C\\uDD0F-\\uDDE0\\uDDE2-\\uDE74\\uDE78-\\uDEFF])';
/** What may follow a sign and belongs to it: variation selectors, and what joins two emoji. */
export const JOINERS = '\\uFE00-\\uFE0F\\u200D';

/** Most names have none: they are read no further. */
const HAS_MARK = new RegExp(MARK);
const SPACES = '[\\s\\u200B\\u200E\\u200F\\u061C]*';
const RUN = new RegExp(`${MARK}[${JOINERS}]*(?:${SPACES}${MARK}[${JOINERS}]*)*`, 'g');
/** What stands before a run, and after it, at an end of the name or beside a separator. */
const BEFORE = new RegExp(`(?:^|[:)\\]}${PIPES}]|[${DASHES}]\\s)${SPACES}$`);
const AFTER = new RegExp(`^${SPACES}(?:$|[([{${PIPES}]|[${DASHES}]+\\s)`);
/** The signs that ratings are written with. */
const STAR = /[\u22C6\u2605\u2606\u2729-\u2730\u2B50-\u2B52]|\uD83C\uDF1F/;
const DIGITS = '0-9\\u0660-\\u0669\\u06F0-\\u06F9';
/** `5`, `8.2`, `8/10` before a star, and after one: no year (four digits), no `4K`. */
const RATED_BEFORE = new RegExp(`(?:^|[^${DIGITS}])[${DIGITS}]{1,3}${SPACES}$`);
const RATED_AFTER = new RegExp(`^${SPACES}[${DIGITS}]{1,3}(?![${DIGITS}A-Za-z])`);
/** A separator that divides nothing any more: `↺ | Larkhollow`, `Larkhollow - ✅`. */
const LOOSE = new RegExp(`^[:${PIPES}${DASHES}]+\\s+|\\s+[:${PIPES}${DASHES}]+$`, 'g');
const OUTSIDE = new RegExp(`^${SPACES}|${SPACES}$`, 'g');
const NOTHING = new RegExp(`^[\\s:()[\\]{}${PIPES}${DASHES}]*$`);

/**
 * A name without the marks around it; the name itself when it has none, or is nothing else.
 *
 *   withoutMarks('↺ Larkhollow News')     // 'Larkhollow News'
 *   withoutMarks('FR | 🔴 Larkhollow HD') // 'FR | Larkhollow HD'
 *   withoutMarks('Lucky ☆ Umbrella')      // 'Lucky ☆ Umbrella'
 *   withoutMarks('Quill 5★')              // 'Quill 5★'
 *
 * `mayBeRated` is false for a channel: many end on a number of their own (`Larkhollow Sport 1 ★`).
 */
export function withoutMarks(name: string, mayBeRated = true): string {
  if (name.length > MAX_LENGTH || !HAS_MARK.test(name)) return name;
  const left = name.replace(RUN, (run: string, at: number) => {
    const before = name.slice(0, at);
    const after = name.slice(at + run.length);
    // Joined to a sign that stays, it stays too: a heart on fire is a heart.
    if (before.endsWith('\u200D') || !(BEFORE.test(before) || AFTER.test(after))) return run;
    const isRating =
      mayBeRated && STAR.test(run) && (RATED_BEFORE.test(before) || RATED_AFTER.test(after));
    return isRating ? run : ' ';
  });
  if (left === name) return name;
  const bare = left.replace(/\s+/g, ' ').replace(OUTSIDE, '').replace(LOOSE, '');
  return NOTHING.test(bare) ? name : bare;
}
