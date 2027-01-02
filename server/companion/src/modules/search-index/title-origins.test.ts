// Where a title was made, as the two bytes of an index file (CMP-08; ADR-0024 §6.1). Invented lists.
import { ARAB_PLACES, NO_ORIGIN, ORIGIN_GROUPS } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { category } from './index.test-support.ts';
import { listOriginsAmong, originBits } from './title-origins.ts';

it('a bit each: the eight groups, then the five places; a file on the server has these', () => {
  const groups = ORIGIN_GROUPS.map((group) => originBits({ groups: [group], places: [] }));
  const places = ARAB_PLACES.map((place) => originBits({ groups: [], places: [place] }));
  expect([...groups, ...places]).toEqual(Array.from({ length: 13 }, (_, at) => 1 << at));
  expect(originBits({ groups: ['ar'], places: ['egypt', 'levant'] })).toBe(0b0_1001_0000_0001);
  expect(originBits(NO_ORIGIN)).toBe(0);
});

describe('what its lists say of a title', () => {
  const of = listOriginsAmong([
    { ...category('movie', '1'), name: 'AR | Egypt' },
    { ...category('movie', '2'), name: 'FR | ACTION' },
    { ...category('series', '1'), name: 'TR | ACTION' },
    { ...category('movie', '3'), name: `${'x'.repeat(200)} FR` },
  ]);

  it('is read by kind, and of all its lists', () => {
    expect(of('movie', { categoryIds: ['1', '2'] }, ['ar', 'fr'])).toEqual({
      ...{ groups: ['ar', 'fr'], places: ['egypt'], notIn: [] },
    });
    expect(of('series', { categoryIds: ['1'] }, ['other']).groups).toEqual(['turkish']);
  });

  it('a list that isn’t there says nothing, nor does what comes after 200 letters', () => {
    expect(of('movie', { categoryIds: ['9', '3'] }, [])).toEqual({ ...NO_ORIGIN, notIn: [] });
  });
});
