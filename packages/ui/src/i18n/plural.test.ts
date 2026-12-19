import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatNumber } from './numbers.ts';
import { plural, type PluralForms } from './plural.ts';

/** The same words in both languages; only the rules differ. */
const FILMS: PluralForms = { one: '# film', other: '# films' };

/** An engine with `Intl` but no data for any language: `supportedLocalesOf` finds none. */
function withoutIntlData(): void {
  for (const service of [
    'DateTimeFormat',
    'NumberFormat',
    'PluralRules',
    'RelativeTimeFormat',
  ] as const) {
    vi.spyOn(Intl[service], 'supportedLocalesOf').mockReturnValue([]);
  }
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
});

describe('plural (Intl.PluralRules)', () => {
  it('English: one is exactly 1', () => {
    expect([0, 1, 2, 1.5].map((n) => plural('en', n, FILMS))).toEqual([
      '0 films',
      '1 film',
      '2 films',
      '1.5 films',
    ]);
  });

  it('French uses the singular for 0 and 1 (US-61 AC3)', () => {
    expect([0, 1, 1.5, 2].map((n) => plural('fr', n, FILMS))).toEqual([
      '0 film',
      '1 film',
      '1,5 film',
      '2 films',
    ]);
  });

  it('writes # as the number in the language, and uses other for a form left out', () => {
    expect(plural('en', 1240, FILMS)).toBe('1,240 films');
    // CLDR 38+ gives French `many` for a million; the forms have none, so `other` is used.
    expect(plural('fr', 1_000_000, FILMS)).toBe(`${formatNumber('fr', 1_000_000)} films`);
    expect(plural('fr', 1_000_000, FILMS)).toBe('1\u202f000\u202f000 films');
    expect(plural('en', 3, { other: 'several' })).toBe('several');
  });
});

describe('plural without Intl data for the language', () => {
  it('applies the same CLDR rules by hand', async () => {
    withoutIntlData();
    const fresh = await import('./plural.ts');
    expect([0, 1, 2, 1.5, -1].map((n) => fresh.plural('en', n, FILMS))).toEqual([
      '0 films',
      '1 film',
      '2 films',
      '1.5 films',
      '-1 film',
    ]);
    expect([0, 1, 1.5, 2, 1240].map((n) => fresh.plural('fr', n, FILMS))).toEqual([
      '0 film',
      '1 film',
      '1,5 film',
      '2 films',
      '1\u202f240 films',
    ]);
  });
});
