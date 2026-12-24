// The detail page's field rules (US-27 AC3, AC4; 05 §4.8): each part only when it holds something.
import type { ItemSummary, MovieDetail } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { creditsOf, metaOf, rawNameOf, shownRating, shownText, tagsOf } from './meta.ts';

const item = (extra: Partial<ItemSummary> = {}): ItemSummary => ({
  kind: 'movie',
  id: '1',
  name: 'Film One',
  title: 'Film One',
  categoryIds: [],
  ...extra,
});

const detail = (extra: Partial<MovieDetail> = {}): MovieDetail => ({ id: '1', tags: [], ...extra });

describe('shownText and shownRating (AC3)', () => {
  it('keeps real words, trimmed', () => {
    expect(shownText('  Drama  ')).toBe('Drama');
    expect(shownText('Nullarbor')).toBe('Nullarbor');
  });

  it('drops nothing-words, blanks and absent values', () => {
    for (const value of [undefined, '', '   ', 'undefined', 'NULL', ' null ', 'N/A', 'none', '0']) {
      expect(shownText(value)).toBeUndefined();
    }
  });

  it('rounds a rating to one decimal; 0, below it and NaN are none', () => {
    expect(shownRating(7.24)).toBe(7.2);
    expect(shownRating(10)).toBe(10);
    for (const value of [undefined, 0, 0.04, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(shownRating(value)).toBeUndefined();
    }
  });
});

describe('metaOf', () => {
  it('year, duration, rating and genre when known', () => {
    expect(
      metaOf(item({ year: 2021, rating: 7.24 }), detail({ durationSec: 6120, genre: 'Drama' })),
    ).toEqual({ year: 2021, durationMs: 6_120_000, rating: 7.2, genre: 'Drama' });
  });

  it('leaves out what is missing, zero or nonsense', () => {
    expect(metaOf(null, null)).toEqual({});
    expect(
      metaOf(item({ year: 0, rating: 0 }), detail({ durationSec: 30, genre: 'undefined' })),
    ).toEqual({});
    expect(metaOf(item({ year: 2021.5 }), detail({ durationSec: Number.NaN }))).toEqual({});
  });
});

describe('creditsOf and tagsOf', () => {
  it('the plot, the director and the cast when shown', () => {
    expect(creditsOf(detail({ plot: ' A plot. ', director: 'Someone', cast: 'null' }))).toEqual({
      plot: 'A plot.',
      director: 'Someone',
    });
    expect(creditsOf(null)).toEqual({});
  });

  it('the tags the clean title removed, without blanks', () => {
    expect(tagsOf([], detail({ tags: ['MULTI', ' ', '4K'] }))).toEqual(['MULTI', '4K']);
    expect(tagsOf([], null)).toEqual([]);
  });

  it('the tags of the shown name first, then what the details add, each once (US-29b)', () => {
    expect(tagsOf(['MULTI'], detail({ tags: ['4K', 'Multi'] }))).toEqual(['MULTI', '4K']);
    expect(tagsOf(['MULTI'], null)).toEqual(['MULTI']);
  });
});

describe('rawNameOf (AC4)', () => {
  it('only when it differs from the clean title', () => {
    expect(rawNameOf(item({ name: 'FR - Film One [MULTI]' }))).toBe('FR - Film One [MULTI]');
    expect(rawNameOf(item())).toBeUndefined();
    expect(rawNameOf(item({ name: ' Film One ' }))).toBeUndefined();
    expect(rawNameOf(item({ name: 'null' }))).toBeUndefined();
    expect(rawNameOf(null)).toBeUndefined();
  });
});
