// The signs that providers draw around names (CHORE-NAMES-20), as character classes for the marks
// (marks.ts) and the headings (heading.ts). Without either beside them, because the first download
// needs the headings alone: CH+ and CH− pass over them.
//
// In doubt a sign is no mark, so these are none:
// - what stands for a word or a number: hearts (`I ♥ …`), ♯ and ♭, circled and squared letters and
//   digits (`🆕`, `①`), crosses that may be a plus (`✚`), and everything in ASCII and Latin-1;
// - what says something that no field says: flags (a country), 🔞.
// Engine floor (03 §1.3): code points in pairs of surrogates, no `u` flag, no lookbehind.

/** `|` and what providers draw one with (│ ┃ ❘ ¦ ｜), for a character class. */
export const PIPES = '|\\u2502\\u2503\\u2758\\u00A6\\uFF5C';
/** The hyphen and the dashes, to end a character class: a hyphen elsewhere is a range. */
export const DASHES = '\\u2010-\\u2015\\u2212-';
/** A longer name is no name: it comes back as it is, so none can keep the worker busy. */
export const MAX_LENGTH = 300;

/**
 * One mark: bullets, arrows, technical signs, what draws boxes (not its pipes) and blocks, shapes,
 * miscellaneous signs, dingbats, more arrows, and the emoji but the ones above.
 */
export const MARK =
  '(?:[\\u2022\\u2023\\u2043\\u2190-\\u23FF\\u2500\\u2501\\u2504-\\u2660\\u2662-\\u2664\\u2666-\\u266C\\u2670-\\u2718\\u271D-\\u2757\\u2759-\\u2762\\u2765-\\u2775\\u2794\\u2796-\\u27BF\\u2B00-\\u2BFF]' +
  '|\\uD83C[\\uDC00-\\uDCFF\\uDF00-\\uDFF3\\uDFF5-\\uDFFF]' +
  '|\\uD83D[\\uDC00-\\uDC92\\uDCA0-\\uDD1D\\uDD25-\\uDFFF]' +
  '|\\uD83E[\\uDC00-\\uDEFF])';
/** What may follow a sign and belongs to it: variation selectors, and what joins two emoji. */
export const JOINERS = '\\uFE00-\\uFE0F\\u200D';
