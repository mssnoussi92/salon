// Language chips (CORE-18a; ADR-0019 §5; PRD US-29 AC2).
import { describe, expect, it } from 'vitest';
import { LANG_TAGS } from '../catalogue.ts';
import { LANGUAGE_CHIPS } from '../language-prefs.ts';
import { languageChips } from './chips.ts';

describe('languageChips (ADR-0019 §5)', () => {
  it('maps each tag to its chip, and other to none', () => {
    expect(languageChips(['fr'])).toEqual(['FR']);
    expect(languageChips(['ar'])).toEqual(['AR']);
    expect(languageChips(['en'])).toEqual(['EN']);
    expect(languageChips(['sub'])).toEqual(['SUB']);
    expect(languageChips(['dub-ar'])).toEqual(['DUB_AR']);
    expect(languageChips(['other'])).toEqual([]);
  });

  it('always returns FR, AR, EN, SUB, DUB_AR in that order, each once', () => {
    expect(languageChips([...LANG_TAGS].reverse())).toEqual([...LANGUAGE_CHIPS]);
    expect(languageChips(['sub', 'other', 'fr', 'sub', 'dub-ar', 'fr'])).toEqual([
      'FR',
      'SUB',
      'DUB_AR',
    ]);
  });

  it('gives no chip for a "not sure" category', () => {
    expect(languageChips([])).toEqual([]);
  });

  it('takes the union of several categories and a marker from the title', () => {
    const categoryA = ['ar', 'other'] as const;
    const categoryB = ['en'] as const;
    const fromTitle = ['sub'] as const;
    expect(languageChips([...categoryA, ...categoryB, ...fromTitle])).toEqual(['AR', 'EN', 'SUB']);
  });
});
