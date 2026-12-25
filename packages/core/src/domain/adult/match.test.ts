// The adult keyword match and its default list (CORE-09a; PRD US-49 AC1, PAR-02 lite). Placeholder
// category names around "Example" and "مثال" only.
import { describe, expect, expectTypeOf, it } from 'vitest';
import { foldWords } from '../text/normalise.ts';
import { isAdultCategory } from './match.ts';
import { ADULT_KEYWORD_RULES, type AdultKeywordRules } from './rules.ts';

const DEFAULT = ADULT_KEYWORD_RULES.keywords;
const adult = (name: string): boolean => isAdultCategory(name, DEFAULT);

describe('ADULT_KEYWORD_RULES v1', () => {
  it('is data with a dataVersion, typed by AdultKeywordRules', () => {
    expectTypeOf(ADULT_KEYWORD_RULES).toEqualTypeOf<AdultKeywordRules>();
    expect(ADULT_KEYWORD_RULES.dataVersion).toBe(1);
  });

  it('holds US-49 AC1’s examples', () => {
    for (const keyword of ['xxx', 'adult', '18+', '+18']) expect(DEFAULT).toContain(keyword);
  });

  it('lists each keyword once, and each one folds to at least one word', () => {
    const seen = new Set<string>();
    for (const keyword of DEFAULT) {
      const key = keyword.toLowerCase();
      expect(seen.has(key), keyword).toBe(false);
      seen.add(key);
      // `+` aside, a keyword is made of words the normaliser keeps.
      expect(foldWords(keyword).length, keyword).toBeGreaterThan(0);
    }
  });

  it('matches every keyword of the list on its own', () => {
    for (const keyword of DEFAULT) expect(adult(`Example ${keyword}`), keyword).toBe(true);
  });
});

describe('isAdultCategory: whole words, ignoring case (US-49 AC1)', () => {
  it('finds a keyword anywhere in the name, in any case', () => {
    expect(adult('XXX')).toBe(true);
    expect(adult('Example XXX')).toBe(true);
    expect(adult('EXAMPLE | xXx')).toBe(true);
    expect(adult('Adult Example')).toBe(true);
    expect(adult('Example ADULTS')).toBe(true);
    expect(adult('VOD: Example Adultes')).toBe(true);
  });

  it('treats punctuation and brackets as word edges', () => {
    expect(adult('Example [XXX]')).toBe(true);
    expect(adult('Example (18+)')).toBe(true);
    expect(adult('Example|+18|')).toBe(true);
    expect(adult('XXX-Example')).toBe(true);
    expect(adult('Example: adult')).toBe(true);
  });

  it('keeps + inside a word: 18+ and +18 match, 18 alone and other numbers don’t', () => {
    expect(adult('Example 18+')).toBe(true);
    expect(adult('Example +18')).toBe(true);
    expect(adult('+18 Example')).toBe(true);
    expect(adult('Example 18')).toBe(false);
    expect(adult('Example 2018+')).toBe(false);
    expect(adult('Example +180')).toBe(false);
    expect(adult('Example 18++')).toBe(false);
    expect(adult('Example 18 +')).toBe(false);
    // The full-width plus some names use counts as +.
    expect(adult('Example 18＋')).toBe(true);
  });

  it('never matches inside a longer word', () => {
    expect(adult('Example XXXL')).toBe(false);
    expect(adult('Examplexxx')).toBe(false);
    expect(adult('Example Adulthood')).toBe(false);
    expect(adult('Example Young Adulte Stories')).toBe(true);
    expect(isAdultCategory('Example Adulte', ['adult'])).toBe(false);
  });

  it('folds accents and Arabic forms the way the language rules do', () => {
    expect(isAdultCategory('Example ADULTÉ', ['adulte'])).toBe(true);
    expect(isAdultCategory('Example adulte', ['Adulté'])).toBe(true);
    // Diacritics and tatweel in the name don't hide the Arabic keyword.
    expect(adult('مثال ل\u0650ل\u0652ك\u0650ب\u064Eار')).toBe(true);
    expect(adult('مثال للكب\u0640ار')).toBe(true);
    expect(adult('مثال | للكبار فقط')).toBe(true);
    expect(adult('مثال الكبار')).toBe(false);
  });

  it('reads styled letters and digits as plain ones', () => {
    for (const name of [
      ...['Example ＡＤＵＬＴ', 'Example 𝐀𝐝𝐮𝐥𝐭', 'Example 𝔁𝔁𝔁', 'Example 𝚇𝚇𝚇', 'Example ⓍⓍⓍ'],
      ...['Example 🅇🅇🅇', 'Example 🆇🆇🆇', 'Example ᴀᴅᴜʟᴛꜱ', 'ᴀᴅᴜʟᴛᴇ | Example', 'Exampleˣˣˣ'],
      ...['Example ᴬᴰᵁᴸᵀ', '🅐🅓🅤🅛🅣 Example'],
      ...[
        'Example １８+',
        'Example 𝟏𝟖+',
        'Example ¹⁸⁺',
        'Example¹⁸⁺',
        'Example 18⁺',
        'Example +¹⁸',
      ],
    ]) {
      expect(adult(name), name).toBe(true);
    }
    for (const name of ['Example ᴋɪᴅꜱ', 'Example ¹⁸', 'Example 20¹⁸⁺', 'Example ＸＸＸＬ', 'Ex²']) {
      expect(adult(name), name).toBe(false);
    }
    // A household's own word, however it is written.
    expect(isAdultCategory('Example word', ['ᴡᴏʀᴅ'])).toBe(true);
  });

  it('gives "not adult" for names without a keyword', () => {
    for (const name of ['Example', 'مثال', 'Example Kids', 'FR | Example', 'Example 4K', '']) {
      expect(adult(name), name).toBe(false);
    }
  });
});

describe('isAdultCategory: the list can be changed (US-49 AC1)', () => {
  it('uses the list it is given, not the default', () => {
    expect(isAdultCategory('Example XXX', ['example-word'])).toBe(false);
    expect(isAdultCategory('Example Word', ['word'])).toBe(true);
    expect(isAdultCategory('Example XXX', [])).toBe(false);
  });

  it('matches a keyword of several words only as those words in a row', () => {
    const list = ['late night', 'example zone'];
    expect(isAdultCategory('Late Night Example', list)).toBe(true);
    expect(isAdultCategory('Example | LATE-NIGHT', list)).toBe(true);
    expect(isAdultCategory('Late Example Night', list)).toBe(false);
    expect(isAdultCategory('Night Late', list)).toBe(false);
    expect(isAdultCategory('Example', list)).toBe(false);
  });

  it('ignores a blank or punctuation-only keyword', () => {
    expect(isAdultCategory('Example', ['', '  ', '|', '-'])).toBe(false);
    expect(isAdultCategory('Example | -', ['', '|'])).toBe(false);
  });

  it('gives the same answers for the same list, called again', () => {
    const list = ['word'];
    expect(isAdultCategory('Example Word', list)).toBe(true);
    expect(isAdultCategory('Example Word', list)).toBe(true);
    expect(isAdultCategory('Example', list)).toBe(false);
  });
});
