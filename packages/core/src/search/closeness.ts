// How close a word of the catalogue is to a word of a query (US-38; PRD US-38 AC2, AC3, AC5, AC8).
// Both are normalised words (core/domain/text).
import { withoutArticle } from '../domain/index.ts';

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
  readonly text: string;
  /** The word without the article ال it was typed with. */
  readonly bare: string | undefined;
  /** It may hold one typing mistake. */
  readonly mayMistype: boolean;
}

export function typedWordOf(text: string): TypedWord {
  return {
    text,
    bare: withoutArticle(text),
    mayMistype: text.length >= TYPO_MIN_LETTERS && !DIGITS_ONLY.test(text),
  };
}

/** Whether `word` has the rest of `typed`, from letter `typedAt`, at `wordAt`. */
function hasRest(word: string, wordAt: number, typed: string, typedAt: number): boolean {
  for (let i = typedAt; i < typed.length; i += 1) {
    if (word.charCodeAt(wordAt + i - typedAt) !== typed.charCodeAt(i)) return false;
  }
  return true;
}

/**
 * Whether one mistake turns `typed` into the start of `word`, read from letter `from`: another
 * letter, one too many, one missing, or two neighbours swapped. The first letter that differs is
 * where the mistake is, or as good a place as any, so only that one is tried.
 */
export function isOneMistakeAway(word: string, from: number, typed: string): boolean {
  let at = 0;
  while (at < typed.length && word.charCodeAt(from + at) === typed.charCodeAt(at)) at += 1;
  const here = from + at;
  return (
    hasRest(word, here + 1, typed, at + 1) ||
    hasRest(word, here, typed, at + 1) ||
    hasRest(word, here + 1, typed, at) ||
    (word.charCodeAt(here) === typed.charCodeAt(at + 1) &&
      word.charCodeAt(here + 1) === typed.charCodeAt(at) &&
      hasRest(word, here + 2, typed, at + 2))
  );
}

/**
 * How close `word` is to what was typed. `bareAt` is where the word starts without its article: a
 * word is found with it and without it (AC8). 0 when it has none.
 *
 *   closenessOf('المدينه', 2, typedWordOf('مدينه'))   // same
 *   closenessOf('pirates', 0, typedWordOf('pirats'))  // near
 */
export function closenessOf(word: string, bareAt: number, typed: TypedWord): number {
  const { text, bare, mayMistype } = typed;
  if (word.startsWith(text)) {
    return word.length === text.length ? CLOSENESS.same : CLOSENESS.starts;
  }
  if (bareAt > 0 && word.startsWith(text, bareAt)) {
    return word.length - bareAt === text.length ? CLOSENESS.same : CLOSENESS.starts;
  }
  const isNear =
    (bare !== undefined && word.startsWith(bare)) ||
    (mayMistype &&
      (isOneMistakeAway(word, 0, text) || (bareAt > 0 && isOneMistakeAway(word, bareAt, text))));
  return isNear ? CLOSENESS.near : CLOSENESS.none;
}
