// The keyword rules v1 are well-formed data (CORE-18a; ADR-0019 §1). Their content is the PO's; these
// checks catch a malformed or contradictory entry in a data PR before it reaches a device.
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { LangTag } from '../catalogue.ts';
import { foldWords } from '../text/normalise.ts';
import { classifyCategory } from './classify.ts';
import { CONTENT_LANGUAGE_RULES } from './rules.ts';
import type { ContentLanguageRules, LanguagePhrases } from './types.ts';

const rules = CONTENT_LANGUAGE_RULES;
const KINDS = ['markers', 'prefixes', 'words', 'countries'] as const;

const entries = (phrases: LanguagePhrases<LangTag>): (readonly [LangTag, string])[] =>
  Object.entries(phrases).flatMap(([tag, list]) =>
    (list ?? []).map((text) => [tag as LangTag, text] as const),
  );

const key = (text: string): string => foldWords(text).join(' ');

describe('CONTENT_LANGUAGE_RULES v1', () => {
  it('is typed by ContentLanguageRules and is dataVersion 1', () => {
    expectTypeOf(rules).toEqualTypeOf<ContentLanguageRules>();
    expect(rules.dataVersion).toBe(1);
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
    for (const kind of ['prefixes', 'words', 'countries'] as const) {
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
