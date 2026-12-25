// The adult keyword match (CORE-09a; PRD PAR-02 lite: US-49 AC1; 03 §3.4.1; ADR-0019 §2 rule 1).
// "Categories whose name contains a whole word from the adult keyword list, ignoring case." The
// visibility function (CORE-18b) hides such a category, like one the panel flags `is_adult`,
// before any language choice or override is looked at.
//
// Names and keywords are folded the same way as the content-language rules (the domain's text
// normaliser: case, Latin accents, Arabic diacritics and letter forms), with one difference: `+`
// stays part of a word, so `18+` and `+18` are words of their own, and "2018+" or "18" alone match
// neither. Styled letters and digits are read as plain ones (`ᴀᴅᴜʟᴛ`, `𝐗𝐗𝐗`, `¹⁸⁺`): a name in them
// says the same to who reads it.
import { withPlainLetters } from '../language/plain-letters.ts';
import { foldWords } from '../text/normalise.ts';

/** `+` and the full-width `＋`, which the normaliser would turn into spaces. */
const PLUS = /[+\uFF0B]/g;
/**
 * A private-use character that stands for `+` while the normaliser runs: none of its steps maps,
 * removes or splits on U+E000 (normalise.ts), so it survives inside a word and turns back into `+`.
 */
const PLUS_STAND_IN = '\uE000';
const STAND_IN = /\uE000/g;

/** Raised digits and `⁺`, which `withPlainLetters` leaves, and what stands before them. */
const RAISED =
  /([^\d+\uFF0B\u00B2\u00B3\u00B9\u2070-\u207A]?)([\u00B2\u00B3\u00B9\u2070\u2074-\u207A]+)/g;

/** `18⁺` and `+¹⁸` are one word, `Example¹⁸⁺` two. */
const withPlainMarks = (text: string): string =>
  withPlainLetters(text).replace(
    RAISED,
    (_, before: string, run: string) =>
      `${before === '' ? '' : `${before} `}${run.normalize('NFKC')}`,
  );

/** The folded words of a name or a keyword, `+` kept inside them. */
function keywordWords(text: string): string[] {
  return foldWords(withPlainMarks(text).replace(PLUS, PLUS_STAND_IN)).map((word) =>
    word.replace(STAND_IN, '+'),
  );
}

/** Each keyword list folded once: the same list is checked against every category of a load. */
const folded = new WeakMap<readonly string[], readonly (readonly string[])[]>();

function phrasesOf(keywords: readonly string[]): readonly (readonly string[])[] {
  let phrases = folded.get(keywords);
  if (phrases === undefined) {
    // A keyword that folds to nothing (blank, punctuation only) matches nothing.
    phrases = keywords.map(keywordWords).filter((words) => words.length > 0);
    folded.set(keywords, phrases);
  }
  return phrases;
}

/** Whether `phrase` appears in `words` as a run of whole words. */
function containsRun(words: readonly string[], phrase: readonly string[]): boolean {
  for (let start = 0; start + phrase.length <= words.length; start += 1) {
    if (phrase.every((word, i) => words[start + i] === word)) return true;
  }
  return false;
}

/**
 * Whether a category's name marks it as adult: it contains one of `keywords` as a whole word, or a
 * keyword of several words as those words in a row, ignoring case, accents and Arabic diacritics
 * (US-49 AC1), in styled letters or plain ones. Pass the household's list, or `ADULT_KEYWORD_RULES.keywords` by default. The
 * panel's own flag (`Category.adult`, `is_adult`) is separate: either one makes a category adult.
 *
 *   isAdultCategory('Example 18+', ['18+'])       // true
 *   isAdultCategory('Example 2018+', ['18+'])     // false: not a whole word
 *   isAdultCategory('EXAMPLE | XXX', ['xxx'])     // true
 *   isAdultCategory('Example Adulte', ['adult'])  // false: list "adulte" too
 */
export function isAdultCategory(name: string, keywords: readonly string[]): boolean {
  const phrases = phrasesOf(keywords);
  if (phrases.length === 0) return false;
  const words = keywordWords(name);
  return phrases.some((phrase) => containsRun(words, phrase));
}
