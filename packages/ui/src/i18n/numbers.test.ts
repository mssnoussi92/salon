import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatNumber } from './numbers.ts';

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
});

describe('formatNumber (05 §7.6: "1,240" · "1 240")', () => {
  it('uses Intl.NumberFormat in the language', () => {
    expect(formatNumber('en', 1240)).toBe('1,240');
    expect(formatNumber('fr', 1240)).toBe('1\u202f240');
    expect(formatNumber('en', 1240.5678)).toBe('1,240.568');
    expect(formatNumber('fr', 1240.5678)).toBe('1\u202f240,568');
  });

  it('groups by hand the same way when the engine has no data for the language', async () => {
    vi.spyOn(Intl.NumberFormat, 'supportedLocalesOf').mockReturnValue([]);
    const fresh = await import('./numbers.ts');
    const en = (n: number) => fresh.formatNumber('en', n);
    const fr = (n: number) => fresh.formatNumber('fr', n);
    expect([1240, 1_234_567.891, 999, -3, -1240.5, 1.5, 0.0001, -0.0001].map(en)).toEqual([
      '1,240',
      '1,234,567.891',
      '999',
      '-3',
      '-1,240.5',
      '1.5',
      '0',
      '0',
    ]);
    expect([1240, 1.5, 1_000_000].map(fr)).toEqual(['1\u202f240', '1,5', '1\u202f000\u202f000']);
    expect(en(Number.NaN)).toBe('NaN');
  });
});
