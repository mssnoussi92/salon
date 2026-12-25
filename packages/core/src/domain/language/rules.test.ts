// The keyword rules v3 are well-formed data (CORE-18a, CORE-18c; ADR-0019 §1). Their content is the
// PO's; these checks catch a malformed or contradictory entry in a data PR before it reaches a device.
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { LangTag } from '../catalogue.ts';
import { foldWords } from '../text/normalise.ts';
import { classifyCategory } from './classify.ts';
import { CONTENT_LANGUAGE_RULES } from './rules.ts';
import type { ContentLanguageRules, LanguagePhrases } from './types.ts';

const rules = CONTENT_LANGUAGE_RULES;
const KINDS = ['markers', 'prefixes', 'words'] as const;

const entries = (phrases: LanguagePhrases<LangTag>): (readonly [LangTag, string])[] =>
  Object.entries(phrases).flatMap(([tag, list]) =>
    (list ?? []).map((text) => [tag as LangTag, text] as const),
  );

const key = (text: string): string => foldWords(text).join(' ');

describe('CONTENT_LANGUAGE_RULES v3', () => {
  it('is typed by ContentLanguageRules and is dataVersion 3', () => {
    expectTypeOf(rules).toEqualTypeOf<ContentLanguageRules>();
    expect(rules.dataVersion).toBe(3);
  });

  it('uses the separators of ADR-0019 §1: | : - before a prefix, | between parts', () => {
    expect(rules.prefixSeparators).toEqual(['|', ':', '-']);
    expect(rules.partSeparators).toEqual(['|']);
  });

  it.each(KINDS)('%s: every phrase normalises to at least one word, and is listed once', (kind) => {
    const seen = new Map<string, LangTag>();
    for (const [tag, text] of entries(rules[kind])) {
      const folded = key(text);
      expect(folded, `${kind} ${tag} "${text}"`).not.toBe('');
      expect(seen.get(folded), `${kind} "${text}" is listed twice`).toBeUndefined();
      seen.set(folded, tag);
    }
    expect(seen.size).toBeGreaterThan(0);
  });

  it('gives sub and dub-ar from markers only, and markers give nothing else', () => {
    expect(new Set(entries(rules.markers).map(([tag]) => tag))).toEqual(new Set(['sub', 'dub-ar']));
    for (const kind of ['prefixes', 'words'] as const) {
      const tags = new Set(entries(rules[kind]).map(([tag]) => tag));
      expect(tags.has('sub') || tags.has('dub-ar'), kind).toBe(false);
    }
  });

  it('lists prefixes as one word of 2–3 letters', () => {
    for (const [tag, code] of entries(rules.prefixes)) {
      expect(foldWords(code), `${tag} "${code}"`).toHaveLength(1);
      expect(key(code), `${tag} "${code}"`).toMatch(/^[a-z]{2,3}$/);
    }
  });

  it('never lists a language word as a marker word too (a marker would hide it)', () => {
    const markerWords = new Set(entries(rules.markers).map(([, text]) => key(text)));
    for (const [tag, text] of entries(rules.words)) {
      expect(markerWords.has(key(text)), `${tag} "${text}"`).toBe(false);
    }
  });

  it('holds the examples ADR-0019 §1 names', () => {
    const tagOf = (name: string, kind: 'live' | 'movie' = 'movie') =>
      classifyCategory(name, kind, rules).tags;
    for (const marker of ['[مترجم]', 'Subtitled', 'English Sub', 'Multi-Sub', 'VOSTFR']) {
      expect(tagOf(`Example ${marker}`), marker).toEqual(['sub']);
    }
    for (const marker of ['[مدبلج]', 'MODBLJ', '[AR-DUB]']) {
      expect(tagOf(`Example ${marker}`), marker).toEqual(['dub-ar']);
    }
    const prefixes = { FR: 'fr', AR: 'ar', EN: 'en', DE: 'other', IT: 'other' } as const;
    for (const [code, tag] of Object.entries(prefixes)) {
      expect(tagOf(`${code} | Example`), code).toEqual([tag]);
    }
    const words = {
      French: 'fr',
      Français: 'fr',
      فرنسي: 'fr',
      Arabic: 'ar',
      عربي: 'ar',
      English: 'en',
      German: 'other',
      Turkish: 'other',
    } as const;
    for (const [word, tag] of Object.entries(words)) {
      expect(tagOf(`Example ${word}`), word).toEqual([tag]);
    }
    const countries = { France: 'fr', Tunisia: 'ar', تونس: 'ar', Germany: 'other' } as const;
    for (const [country, tag] of Object.entries(countries)) {
      expect(tagOf(`Example ${country}`, 'live'), country).toEqual([tag]);
    }
  });

  it('names no host, address or credential (ADR-0001)', () => {
    const text = JSON.stringify(rules);
    expect(text).not.toMatch(/https?:|www\.|\.example|@|password|username/i);
  });
});

describe('the rules for a category’s name alone (version 2)', () => {
  const { categories } = rules;
  const lines = Object.entries(categories.places).flatMap(([tag, places]) =>
    places.map((line) => {
      const [codes = '', names = '', words = ''] = line.split(';').map((part) => part.trim());
      return {
        tag,
        codes: codes.split(' ').filter((text) => text !== ''),
        names: names.split(', ').filter((text) => text !== ''),
        words: words.split(', ').filter((text) => text !== ''),
      };
    }),
  );
  const codes = lines.flatMap((line) => line.codes.map(key));

  it('every separator and every dash is a space to the normaliser, so it is in no word', () => {
    const isOne = new RegExp(`[${categories.separators}${categories.dashes}]`);
    const kept: string[] = [];
    for (let code = 0; code <= 0xffff; code += 1) {
      // Half an emoji: the normaliser takes the two together.
      if (code >= 0xd800 && code <= 0xdfff) continue;
      const char = String.fromCharCode(code);
      if (isOne.test(char) && foldWords(`a${char}b`).length !== 2) kept.push(code.toString(16));
    }
    expect(kept).toEqual([]);
    expect(foldWords('a🎬b')).toEqual(['a', 'b']);
  });

  it('leaves out what ordinary names hold between two words that belong together', () => {
    const isOne = new RegExp(`[${categories.separators}]`);
    for (const char of ['-', '–', '·', '/', '&', '+', ',', '.', "'", ' ', '(', '[']) {
      expect(isOne.test(char), char).toBe(false);
    }
  });

  it.each(['codes', 'names', 'words'] as const)('lists each of the %s once', (part) => {
    const all = lines.flatMap((line) => line[part].map(key));
    expect(all.filter((text, at) => text === '' || all.indexOf(text) !== at)).toEqual([]);
  });

  it('writes every code in capitals, of two to six letters', () => {
    for (const code of lines.flatMap((line) => line.codes)) {
      expect(code).toMatch(/^[A-Z]{2,6}$|^EX-YU$/);
    }
  });

  it('gives version 1’s codes and words the tags they had, each in a line', () => {
    for (const [list, part] of [
      [rules.prefixes, 'codes'],
      [rules.words, 'words'],
    ] as const) {
      for (const [tag, text] of entries(list)) {
        const line = lines.find((each) => each[part].map(key).includes(key(text)));
        expect(line?.tag, text).toBe(tag);
      }
    }
  });

  it('names codes of the tables only, and none that is also skipped', () => {
    const { besideSpace, beforeLowerCase, afterLowerCase, articles, onlyFirst } = categories;
    const { qualities, leads } = categories;
    const beside = [...besideSpace, ...beforeLowerCase, ...afterLowerCase, ...articles];
    for (const code of [...beside, ...onlyFirst]) expect(codes, code).toContain(key(code));
    expect(onlyFirst.filter((code) => beside.includes(code))).toEqual([]);
    const skipped = [
      ...Object.values(leads.kinds).flat(),
      ...leads.regions,
      ...leads.others,
      ...leads.elsewhere,
      ...qualities,
    ];
    for (const lead of skipped) expect(codes, lead).not.toContain(key(lead));
    expect(new Set(skipped.map(key)).size).toBe(skipped.length);
  });

  it('has no code of a place that mixes languages, and none that two places share', () => {
    for (const code of ['be', 'ch', 'ca', 'af', 'lu', 'sw', 'su', 'am', 'as', 'sp', 'crb']) {
      expect(codes).not.toContain(code);
    }
  });

  it('knows each word of an Arabic name that says it isn’t Arabic once, and none that says it is', () => {
    const doubts = categories.notArabic.map(key);
    // Two spellings that fold alike are listed as people write them.
    expect(new Set(doubts).size).toBeGreaterThan(doubts.length - 3);
    const arabic = lines.flatMap((line) => (line.tag === 'ar' ? line.words.map(key) : []));
    expect(doubts.filter((word) => arabic.includes(word))).toEqual([]);
  });
});
