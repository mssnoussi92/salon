import { describe, expect, it } from 'vitest';
import { intlSupports } from './intl.ts';
import {
  DIRECTIONS,
  INTL_TAGS,
  deviceLocale,
  parseLanguageChoice,
  parseLocale,
  resolveLocale,
} from './locale.ts';

describe('deviceLocale (US-61 AC2: French when the language starts with fr)', () => {
  it.each([
    ['fr', 'fr'],
    ['fr-FR', 'fr'],
    ['fr-CA', 'fr'],
    ['FR-be', 'fr'],
    ['fr_TN', 'fr'],
    ['en-US', 'en'],
    ['en', 'en'],
    ['ar-TN', 'en'],
    ['fry', 'en'],
    ['', 'en'],
    [undefined, 'en'],
  ] as const)('%s → %s', (language, locale) => {
    expect(deviceLocale(language)).toBe(locale);
  });
});

describe('resolveLocale', () => {
  it('follows the device on auto, and the user otherwise', () => {
    expect(resolveLocale('auto', 'fr')).toBe('fr');
    expect(resolveLocale('auto', 'en')).toBe('en');
    expect(resolveLocale('en', 'fr')).toBe('en');
    expect(resolveLocale('fr', 'en')).toBe('fr');
  });

  it('both v0.1 languages are left to right, English formats day before month', () => {
    expect(DIRECTIONS).toEqual({ en: 'ltr', fr: 'ltr' });
    expect(INTL_TAGS.en).toBe('en-GB');
  });
});

describe('stored values (UI-09: the Setting record, salon.boot’s copy)', () => {
  it('reads a language or auto; anything else is undefined', () => {
    expect(parseLocale('fr')).toBe('fr');
    expect(parseLocale('en')).toBe('en');
    expect(parseLocale('auto')).toBeUndefined();
    expect(parseLanguageChoice('auto')).toBe('auto');
    expect(parseLanguageChoice('fr')).toBe('fr');
    for (const value of ['FR', 'fr-FR', 'ar', '', null, undefined, 1, {}]) {
      expect(parseLanguageChoice(value)).toBeUndefined();
    }
  });
});

describe('intlSupports', () => {
  const service = (supported: string[]) => ({ supportedLocalesOf: () => supported });

  it('needs the service and its data for the language', () => {
    expect(intlSupports('PluralRules', 'fr', {})).toBe(false);
    expect(intlSupports('PluralRules', 'fr', { PluralRules: service([]) })).toBe(false);
    expect(intlSupports('PluralRules', 'fr', { PluralRules: service(['fr']) })).toBe(true);
  });

  it("reads the engine's own Intl by default", () => {
    expect(intlSupports('RelativeTimeFormat', 'fr')).toBe(true);
    expect(intlSupports('DateTimeFormat', 'en-GB')).toBe(true);
  });
});
