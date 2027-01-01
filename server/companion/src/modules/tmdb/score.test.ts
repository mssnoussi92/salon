// The weighted rating (CMP-08; US-74; ADR-0024 §1.3; docs/briefs/CMP-08.md K11). Invented numbers.
import { GENRE_IDS, type GenreId } from '@salon/core/domain';
import { expect, it } from 'vitest';
import { bitsOf } from '../search-index/facts.ts';
import { scoreOf } from './score.ts';

const of = (rating: number, votes: number, ...genres: GenreId[]) => ({
  rating: rating * 1000,
  votes,
  genres: bitsOf(GENRE_IDS, genres),
});

it('few votes draw a rating towards the middle, many leave it as it is', () => {
  // (300 × 9 + 300 × 6.5) / 600
  expect(scoreOf('movie', of(9, 300, 'drama'))).toBe(775);
  expect(scoreOf('movie', of(9, 50, 'drama'))).toBe(686);
  expect(scoreOf('movie', of(8, 60_000, 'drama'))).toBe(799);
  expect(scoreOf('movie', of(4, 300, 'drama'))).toBe(525);
  // A series needs half as many.
  expect(scoreOf('series', of(9, 150, 'drama'))).toBe(775);
  // What ADR-0024 §1.3 says of the limit near 7.6.
  expect(scoreOf('movie', of(9, 240))).toBeGreaterThanOrEqual(760);
  expect(scoreOf('movie', of(8, 830))).toBeGreaterThanOrEqual(760);
  expect(scoreOf('movie', of(8, 700))).toBeLessThan(760);
});

it('none under 50 votes, nor for a rating that nobody believes', () => {
  expect(scoreOf('movie', of(9, 49, 'drama'))).toBe(0);
  expect(scoreOf('movie', of(9.6, 5_000, 'drama'))).toBe(0);
  expect(scoreOf('movie', of(0, 5_000, 'drama'))).toBe(0);
});

it('none for a concert or a documentary; a film with music among its genres has one', () => {
  expect(scoreOf('movie', of(9, 300, 'music'))).toBe(0);
  expect(scoreOf('series', of(9, 150, 'documentary'))).toBe(0);
  expect(scoreOf('movie', of(9, 300, 'documentary', 'music'))).toBe(0);
  expect(scoreOf('movie', of(9, 300, 'drama', 'music'))).toBe(775);
  expect(scoreOf('movie', of(9, 300))).toBe(775);
});
