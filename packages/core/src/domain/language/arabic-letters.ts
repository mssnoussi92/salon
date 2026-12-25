// Is a name written in Arabic letters? For the fifth rule of the languages (classify.ts) and for the
// place of a list that says none (../salon/signals.ts, US-72): apart from both, because the screens need
// the second one and none of the rules. Engine floor (03 §1.3): no Unicode property escapes.
import { foldWords } from '../text/normalise.ts';

/**
 * Letters that Arabic doesn't have, in the blocks of its script: Persian, Urdu, Kurdish and others
 * write them, the Persian yeh and kaf among them, which the normaliser folds. So look in the raw name.
 */
export const NOT_ARABIC_LETTER =
  /[\u063B-\u063F\u066E-\u066F\u0672-\u06D3\u06D5\u06EE-\u06EF\u06FA-\u06FF\u0750-\u077F\u08A0-\u08D2\uFB50-\uFDFF\uFE70-\uFEFC]/;
/** A folded word of two letters at least. */
export const ARABIC_WORD = /^[\u0621-\u063A\u0641-\u064A]{2,}$/;

/**
 * Whether one word at least is in Arabic letters, and none has a letter that Arabic hasn't.
 *
 *   isInArabicLetters('Action | أكشن')   // true
 *   isInArabicLetters('فیلم')            // false: a Persian letter
 */
export const isInArabicLetters = (name: string): boolean =>
  !NOT_ARABIC_LETTER.test(name) && foldWords(name).some((word) => ARABIC_WORD.test(word));
