// How close a word of the catalogue is to a word of a query (US-38; PRD US-38 AC2, AC3, AC5, AC8).
// Both are normalised words (core/domain/text).
import { withoutArticle } from '../domain/index.ts';
import { wordListOf } from './word-list.ts';

/** From worst to best, so the better of two is the larger one. */
export const CLOSENESS = {
  /** Another word. */
  none: 0,
  /** One typing mistake away, or the article was typed and the word has none. */
  near: 1,
  /** The word starts with what was typed. */
  starts: 2,
  /** The same word, its article ال aside. */
  same: 3,
} as const;

/** "Words of 5 letters or more tolerate one typing mistake" (AC3). */
const TYPO_MIN_LETTERS = 5;
/** A number is not a word of letters: 10000 is no typing mistake for 10001. */
const DIGITS_ONLY = /^[0-9]+$/;

/** One word of a query, read once for a whole search. */
interface TypedWord {
  readonly letters: Uint16Array;
  /** The word without the article ال it was typed with. */
  readonly bare: Uint16Array | undefined;
  /** It may hold one typing mistake. */
  readonly mayMistype: boolean;
}

const lettersOf = (text: string): Uint16Array => wordListOf([text]).letters;

export function typedWordOf(text: string): TypedWord {
  const bare = withoutArticle(text);
  return {
    letters: lettersOf(text),
    bare: bare === undefined ? undefined : lettersOf(bare),
    mayMistype: text.length >= TYPO_MIN_LETTERS && !DIGITS_ONLY.test(text),
  };
}

/** Whether the word that ends at `to` has the rest of `typed`, from letter `typedAt`, at `at`. */
function hasRest(
  letters: Uint16Array,
  at: number,
  to: number,
  typed: Uint16Array,
  typedAt: number,
): boolean {
  const shift = at - typedAt;
  if (typedAt < typed.length && typed.length + shift > to) return false;
  for (let i = typedAt; i < typed.length; i += 1) {
    if (letters[shift + i] !== typed[i]) return false;
  }
  return true;
}

/**
 * Whether one mistake turns `typed` into the start of the word in `letters` from `from` to `to`: another
 * letter, one too many, one missing, or two neighbours swapped. The first letter that differs is
 * where the mistake is, or as good a place as any, so only that one is tried.
 */
export function isOneMistakeAway(
  letters: Uint16Array,
  from: number,
  to: number,
  typed: Uint16Array,
): boolean {
  const most = Math.min(typed.length, to - from);
  let at = 0;
  while (at < most && letters[from + at] === typed[at]) at += 1;
  const here = from + at;
  return (
    hasRest(letters, here + 1, to, typed, at + 1) ||
    hasRest(letters, here, to, typed, at + 1) ||
    hasRest(letters, here + 1, to, typed, at) ||
    (here + 1 < to &&
      at + 1 < typed.length &&
      letters[here] === typed[at + 1] &&
      letters[here + 1] === typed[at] &&
      hasRest(letters, here + 2, to, typed, at + 2))
  );
}

/**
 * How close the word in `letters` from `from` to `to` is to what was typed. `bareAt` is how many letters
 * its article has: a word is found with it and without it (AC8). 0 when it has none.
 *
 *   المدينه, 2, typedWordOf('مدينه')   // same
 *   pirates, 0, typedWordOf('pirats')  // near
 */
export function closenessOf(
  letters: Uint16Array,
  from: number,
  to: number,
  bareAt: number,
  typed: TypedWord,
): number {
  const { letters: text, bare, mayMistype } = typed;
  if (hasRest(letters, from, to, text, 0)) {
    return to - from === text.length ? CLOSENESS.same : CLOSENESS.starts;
  }
  const bareFrom = from + bareAt;
  if (bareAt > 0 && hasRest(letters, bareFrom, to, text, 0)) {
    return to - bareFrom === text.length ? CLOSENESS.same : CLOSENESS.starts;
  }
  const isNear =
    (bare !== undefined && hasRest(letters, from, to, bare, 0)) ||
    (mayMistype &&
      (isOneMistakeAway(letters, from, to, text) ||
        (bareAt > 0 && isOneMistakeAway(letters, bareFrom, to, text))));
  return isNear ? CLOSENESS.near : CLOSENESS.none;
}
