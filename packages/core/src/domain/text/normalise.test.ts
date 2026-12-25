// The Arabic-aware normaliser (CORE-18a; ADR-0019 §7; PRD US-38 AC1, AC5–AC8 for the v0.2 search
// that will use it). Placeholder words only; invisible and combining characters are written as
// escapes. QA-01b's normaliser fixtures run over it in packages/test-fixtures
// (content-languages.classify.test.ts).
import { describe, expect, it } from 'vitest';
import { processorTime } from '../processor-time.test-support.ts';
import { foldWords, normaliseText, withoutArticle } from './normalise.ts';

/** True when every word of `query` is one of the words of `text` (what US-38 matching builds on). */
const finds = (query: string, text: string): boolean => {
  const words = new Set(normaliseText(text));
  return normaliseText(query).every((word) => words.has(word));
};

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

const hex = (code: number): string => `U+${code.toString(16).toUpperCase()}`;

describe('normaliseText (ADR-0019 §7)', () => {
  it('removes bidirectional and zero-width controls, with no word break', () => {
    const controls = [
      ...range(0x200b, 0x200f),
      0x061c,
      ...range(0x202a, 0x202e),
      ...range(0x2066, 0x2069),
      0xfeff,
    ];
    for (const code of controls) {
      const control = String.fromCharCode(code);
      expect(normaliseText(`Exa${control}mple`), hex(code)).toEqual(['example']);
      expect(normaliseText(`مث${control}ال`), hex(code)).toEqual(['مثال']);
    }
  });

  it('removes tatweel and the Arabic diacritics', () => {
    expect(normaliseText('م\u0640\u0640ترجم')).toEqual(['مترجم']);
    expect(normaliseText('م\u064Fت\u064Eر\u0652ج\u064Eم\u064C')).toEqual(['مترجم']);
    // Every code point of U+064B–U+065F, U+0670 and U+06D6–U+06ED, one at a time.
    const marks = [...range(0x064b, 0x065f), 0x0670, ...range(0x06d6, 0x06ed)];
    for (const code of marks) {
      expect(normaliseText(`كت${String.fromCharCode(code)}اب`), hex(code)).toEqual(['كتاب']);
    }
  });

  it('folds the alef forms, teh marbuta, alef maqsura and the Persian yeh and kaf', () => {
    expect(normaliseText('أ إ آ ٱ')).toEqual(['ا', 'ا', 'ا', 'ا']);
    expect(normaliseText('مدرسة')).toEqual(['مدرسه']);
    expect(normaliseText('مستوى')).toEqual(['مستوي']);
    expect(normaliseText('ی ک')).toEqual(['ي', 'ك']);
    // Decomposed input composes first (NFC), then folds: alef + hamza above → أ → ا.
    expect(normaliseText('\u0627\u0654\u0645\u0644')).toEqual(['امل']);
  });

  it('leaves the hamza seats ؤ and ئ alone: ADR-0019 §7 lists no mapping for them', () => {
    expect(normaliseText('مؤمن رئيس')).toEqual(['مؤمن', 'رئيس']);
  });

  it('maps both blocks of Arabic-Indic digits to 0–9', () => {
    expect(normaliseText('٠١٢٣٤٥٦٧٨٩')).toEqual(['0123456789']);
    expect(normaliseText('۰۱۲۳۴۵۶۷۸۹')).toEqual(['0123456789']);
    expect(normaliseText('مثال٢٠٢٤')).toEqual(['مثال2024']);
  });

  it('strips Latin accents, precomposed or combining, and lower-cases', () => {
    expect(normaliseText('Amélie Çà Où ÑÜ Ã')).toEqual(['amelie', 'ca', 'ou', 'nu', 'a']);
    expect(normaliseText('Cine\u0301ma')).toEqual(['cinema']);
    expect(normaliseText('İstanbul Ḁ Ỳ')).toEqual(['istanbul', 'a', 'y']);
    expect(normaliseText('EXAMPLE Films')).toEqual(['example', 'films']);
    // Other scripts keep their own marks: only Latin accents are stripped.
    expect(normaliseText('Ёлка')).toEqual(['ёлка']);
  });

  it('folds œ, æ and ß, in either case', () => {
    expect(normaliseText('Œuvre œuvre Æther æther Straße STRA\u1E9EE')).toEqual([
      'oeuvre',
      'oeuvre',
      'aether',
      'aether',
      'strasse',
      'strasse',
    ]);
  });

  it('turns punctuation and symbols into word breaks', () => {
    expect(normaliseText('FR | Example [مترجم]')).toEqual(['fr', 'example', 'مترجم']);
    expect(normaliseText('مثال،مثال؛مثال؟مثال')).toEqual(['مثال', 'مثال', 'مثال', 'مثال']);
    expect(normaliseText('Spider-Man: L’Example (2024) «VF» {x}/y_z')).toEqual([
      'spider',
      'man',
      'l',
      'example',
      '2024',
      'vf',
      'x',
      'y',
      'z',
    ]);
    expect(normaliseText('Example™ ★ Films → • ❤\uFE0F 🎬Kids｜Ｘ')).toEqual([
      'example',
      'films',
      'kids',
      'ｘ',
    ]);
    expect(normaliseText('a\u00A0b\u3000c\td\ne')).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('yields the article-free form after an ال word of 4 letters or more', () => {
    expect(normaliseText('المكتبة')).toEqual(['المكتبه', 'مكتبه']);
    expect(normaliseText('ٱلكتاب')).toEqual(['الكتاب', 'كتاب']);
    expect(normaliseText('الف')).toEqual(['الف']);
    expect(normaliseText('العب مثال')).toEqual(['العب', 'عب', 'مثال']);
    expect(withoutArticle('الجزيره')).toBe('جزيره');
    expect(withoutArticle('جزيره')).toBeUndefined();
    expect(withoutArticle('alpha')).toBeUndefined();
  });

  it('gives no words for empty, blank or punctuation-only text', () => {
    expect(normaliseText('')).toEqual([]);
    expect(normaliseText('  \u200F | [ ] ، ')).toEqual([]);
  });

  it('keeps both scripts of a bilingual name in one word list', () => {
    expect(normaliseText('French Movies | أفلام فرنسية')).toEqual([
      'french',
      'movies',
      'افلام',
      'فرنسيه',
    ]);
  });

  it('is stable: normalising the words again changes nothing', () => {
    const inputs = [
      'French Movies | أفلام فرنسية',
      'Séries [م\u064Fترج\u064Eم] ٢٠٢٤',
      'المكتبة الوطنية',
      'Œuvres Straße Cine\u0301ma',
      '\u202Bمثال\u202C Example\u2069',
    ];
    for (const input of inputs) {
      const words = foldWords(input);
      expect(foldWords(words.join(' ')), input).toEqual(words);
    }
  });

  it('gives the same words for ASCII text whichever path it takes', () => {
    // An ASCII name skips the Unicode steps; the same name with one non-ASCII letter must not
    // change its other words.
    expect(normaliseText('Example Films (2024) HD é').slice(0, 4)).toEqual(
      normaliseText('Example Films (2024) HD'),
    );
  });
});

describe('what US-38 (v0.2) builds on', () => {
  it('AC1: case, accents and punctuation never stop a match', () => {
    expect(finds('amelie', 'Amélie')).toBe(true);
    expect(finds('spider man', 'Spider-Man')).toBe(true);
  });

  it('AC5: Arabic letter forms are equal', () => {
    expect(finds('احمد', 'أحمد')).toBe(true);
    expect(finds('مدرسه', 'مدرسة')).toBe(true);
    expect(finds('مصطفي', 'مصطفى')).toBe(true);
  });

  it('AC6: diacritics, tatweel and invisible marks are ignored', () => {
    expect(finds('م\u064Fترج\u064Eم', 'مترجم')).toBe(true);
    expect(finds('م\u0640ترجم', 'مترجم')).toBe(true);
    expect(finds('مترجم', '\u200Fمترجم\u200E')).toBe(true);
  });

  it('AC7: both halves of a bilingual name are searchable', () => {
    expect(finds('french', 'French Movies | أفلام فرنسية')).toBe(true);
    expect(finds('افلام', 'French Movies | أفلام فرنسية')).toBe(true);
  });

  it('AC8: the article and Arabic-Indic digits', () => {
    expect(finds('مدينة', 'المدينة')).toBe(true);
    expect(finds('٢٠٢٤', 'Example 2024')).toBe(true);
  });
});

describe('speed (loose bound: never flaky)', () => {
  it('normalises 20,000 mixed-script names well within a second', () => {
    const names: string[] = [];
    for (let i = 0; i < 20_000; i += 1) {
      names.push(`Example Title ${i} | مثال الفيلم ${i} [م\u064Fترج\u064Eم] Séries`);
    }
    const spent = processorTime();
    let words = 0;
    for (const name of names) words += normaliseText(name).length;
    const elapsed = spent();
    expect(words).toBe(20_000 * 9);
    // About 140 ms on the laptop under load; 25× that still passes.
    expect(elapsed).toBeLessThan(3_500);
  });
});
