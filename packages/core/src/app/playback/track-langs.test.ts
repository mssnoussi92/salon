// The track language table (PLY-01f; ADR-0019 §6): codes and names → fr, ar, en.
import { describe, expect, it } from 'vitest';
import { carriesLanguage, trackLangOf } from './track-langs.ts';

describe('trackLangOf (ADR-0019 §6 table)', () => {
  it.each([
    ['fr', 'fr'],
    ['fre', 'fr'],
    ['fra', 'fr'],
    ['FR', 'fr'],
    ['fr-CA', 'fr'],
    [' fr_FR ', 'fr'],
    ['ar', 'ar'],
    ['ara', 'ar'],
    ['ar-EG', 'ar'],
    ['en', 'en'],
    ['eng', 'en'],
    ['en-GB', 'en'],
  ] as const)('reads the code %j as %s', (lang, expected) => {
    expect(trackLangOf({ lang })).toBe(expected);
  });

  it.each([
    ['Français', 'fr'],
    ['francais', 'fr'],
    ['FRENCH', 'fr'],
    ['Audio en français', 'fr'],
    ['العربية', 'ar'],
    ['العربيّة', 'ar'],
    ['عربي', 'ar'],
    ['Arabic SDH', 'ar'],
    ['Arabe', 'ar'],
    ['English Sub', 'en'],
    ['Anglais', 'en'],
    ['FR', 'fr'],
    ['ar', 'ar'],
    ['EN', 'en'],
  ] as const)('reads the label %j as %s', (label, expected) => {
    expect(trackLangOf({ label })).toBe(expected);
  });

  it('reads a name given as the language, and the code before the label', () => {
    expect(trackLangOf({ lang: 'French' })).toBe('fr');
    expect(trackLangOf({ lang: 'العربية' })).toBe('ar');
    expect(trackLangOf({ lang: 'en', label: 'Français' })).toBe('en');
    expect(trackLangOf({ lang: 'und', label: 'Arabic' })).toBe('ar');
  });

  it.each([
    [{}],
    [{ lang: '' }],
    [{ lang: 'und' }],
    [{ lang: 'tr', label: 'Türkçe' }],
    [{ lang: 'deu' }],
    [{ label: 'Track 2' }],
    [{ label: 'Audio' }],
    [{ label: 'fr en' }],
  ])('names none of the three for %j', (track) => {
    expect(trackLangOf(track)).toBeUndefined();
  });
});

describe('carriesLanguage', () => {
  it('is true for one of the three, or another language given as a code', () => {
    expect(carriesLanguage({ lang: 'fre' })).toBe(true);
    expect(carriesLanguage({ label: 'English' })).toBe(true);
    expect(carriesLanguage({ lang: 'tr' })).toBe(true);
    expect(carriesLanguage({ lang: 'kor', label: 'Track 1' })).toBe(true);
  });

  it('is false with no code, an "unknown" code, or a label in another language only', () => {
    expect(carriesLanguage({})).toBe(false);
    expect(carriesLanguage({ label: 'Track 1' })).toBe(false);
    for (const lang of ['', ' ', 'und', 'UND', 'mis', 'mul', 'zxx', 'unknown']) {
      expect(carriesLanguage({ lang })).toBe(false);
    }
    expect(carriesLanguage({ label: 'Türkçe' })).toBe(false);
  });
});
