// How close two words are (US-38 AC2, AC3, AC5, AC8), and the one typing mistake against every
// string one mistake can give.
import { describe, expect, it } from 'vitest';
import { withoutArticle } from '../domain/index.ts';
import { CLOSENESS, closenessOf, isOneMistakeAway, typedWordOf } from './closeness.ts';
import { wordListOf } from './word-list.ts';

/** With a word on each side: what is beside a word in the list is none of its own. */
function close(word: string, typed: string): number {
  const { letters, ends } = wordListOf(['lan', word, 'terns']);
  const bareAt = word.length - (withoutArticle(word) ?? word).length;
  return closenessOf(letters, ends[0] as number, ends[1] as number, bareAt, typedWordOf(typed));
}
const isNear = (word: string, from: number, typed: string): boolean => {
  const { letters, ends } = wordListOf([word, 'abcabc']);
  return isOneMistakeAway(letters, from, ends[0] as number, typedWordOf(typed).letters);
};

describe('closenessOf', () => {
  it('knows the same word, and one that starts with what was typed', () => {
    expect(close('lantern', 'lantern')).toBe(CLOSENESS.same);
    expect(close('lantern', 'lan')).toBe(CLOSENESS.starts);
    expect(close('lantern', 'tern')).toBe(CLOSENESS.none);
    expect(close('lan', 'lantern')).toBe(CLOSENESS.none);
  });

  it('AC3: takes each kind of typing mistake in a word of five letters or more', () => {
    expect(close('lantern', 'lamtern')).toBe(CLOSENESS.near);
    expect(close('lantern', 'lantren')).toBe(CLOSENESS.near);
    expect(close('lantern', 'lanten')).toBe(CLOSENESS.near);
    expect(close('lantern', 'lannterns')).toBe(CLOSENESS.none);
    expect(close('lantern', 'lannt')).toBe(CLOSENESS.near);
    // The first letter and the last one too, and one letter too many at the end.
    expect(close('lantern', 'mantern')).toBe(CLOSENESS.near);
    expect(close('lantern', 'lanterm')).toBe(CLOSENESS.near);
    expect(close('lantern', 'lanternz')).toBe(CLOSENESS.near);
  });

  it('AC3: takes no mistake in four letters, two mistakes, or a number', () => {
    expect(close('lantern', 'lamt')).toBe(CLOSENESS.none);
    expect(close('lantern', 'lamtren')).toBe(CLOSENESS.none);
    expect(close('10001', '10000')).toBe(CLOSENESS.none);
    expect(close('10001', '1000')).toBe(CLOSENESS.starts);
  });

  it('AC8: finds a word with and without its article', () => {
    expect(close('المدينه', 'مدينه')).toBe(CLOSENESS.same);
    expect(close('المدينه', 'مدي')).toBe(CLOSENESS.starts);
    expect(close('المدينه', 'المدي')).toBe(CLOSENESS.starts);
    expect(close('المدينه', 'مدبنه')).toBe(CLOSENESS.near);
    // The article typed for a word that has none: less sure.
    expect(close('مدينه', 'المدينه')).toBe(CLOSENESS.near);
    // Three letters are a word of their own, not an article and one letter.
    expect(close('الم', 'م')).toBe(CLOSENESS.none);
    expect(close('مدينه', 'الم')).toBe(CLOSENESS.none);
  });
});

describe('isOneMistakeAway', () => {
  const LETTERS = ['a', 'b', 'c'];
  const wordsOfLength = (length: number): string[] =>
    length === 0 ? [''] : wordsOfLength(length - 1).flatMap((w) => LETTERS.map((l) => w + l));

  /** What `typed` may have been meant to be: itself, or itself with one mistake put right. */
  const meant = (typed: string): Set<string> => {
    const all = new Set([typed]);
    for (let i = 0; i <= typed.length; i += 1) {
      const [before, after] = [typed.slice(0, i), typed.slice(i)];
      all.add(before + after.slice(1));
      for (const letter of LETTERS) {
        all.add(before + letter + after);
        if (after !== '') all.add(before + letter + after.slice(1));
      }
      if (after.length > 1) all.add(before + after.charAt(1) + after.charAt(0) + after.slice(2));
    }
    return all;
  };

  it('agrees with every string one mistake can give, on all words of three letters', () => {
    const words = [0, 1, 2, 3, 4, 5, 6].flatMap(wordsOfLength);
    const wrong: string[] = [];
    // One in eleven of the 243 typed words: 26,000 pairs.
    for (const typed of wordsOfLength(5).filter((_, i) => i % 11 === 0)) {
      const starts = [...meant(typed)];
      for (const word of words) {
        const expected = starts.some((start) => word.startsWith(start));
        if (isNear(word, 0, typed) !== expected) wrong.push(`${typed} / ${word}`);
      }
    }
    expect(words).toHaveLength(1_093);
    expect(wrong).toEqual([]);
  });

  it('reads a word from the letter it is given', () => {
    expect(isNear('xxabcde', 2, 'abxde')).toBe(true);
    expect(isNear('xxabcde', 0, 'abxde')).toBe(false);
  });
});
