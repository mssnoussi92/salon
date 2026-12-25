// TMDB's genres as ours (CMP-06; docs/briefs/CMP-06.md §3, §7).
import { GENRE_IDS, genresOf, type GenreId } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { genreBitsOf, TMDB_GENRES } from './genres.ts';

/**
 * Their numbers with the English word for each, from the two genre pages of the public documentation
 * (2026-12-25), and where it goes.
 */
const TABLE: readonly (readonly [number: number, word: string, ours: readonly GenreId[]])[] = [
  [28, 'Action', ['action']],
  [12, 'Adventure', ['action']],
  [16, 'Animation', ['animation']],
  [35, 'Comedy', ['comedy']],
  [80, 'Crime', ['crime']],
  [99, 'Documentary', ['documentary']],
  [18, 'Drama', ['drama']],
  [10751, 'Family', ['family']],
  [14, 'Fantasy', ['fantasy']],
  [36, 'History', ['history']],
  [27, 'Horror', ['horror']],
  [10402, 'Music', ['music']],
  [9648, 'Mystery', ['thriller']],
  [10749, 'Romance', ['romance']],
  [878, 'Science Fiction', ['science-fiction']],
  [10770, 'TV Movie', []],
  [53, 'Thriller', ['thriller']],
  [10752, 'War', ['war']],
  [37, 'Western', ['western']],
  [10759, 'Action & Adventure', ['action']],
  [10762, 'Kids', ['family']],
  [10763, 'News', []],
  [10764, 'Reality', []],
  [10765, 'Sci-Fi & Fantasy', ['fantasy', 'science-fiction']],
  [10766, 'Soap', []],
  [10767, 'Talk', []],
  [10768, 'War & Politics', ['war']],
];

describe('the genres of TMDB', () => {
  it.each(TABLE)('%i, %s', (number, word, ours) => {
    expect(TMDB_GENRES.get(number)).toEqual(ours);
    // The same as when a provider writes that word: a title doesn't change its genre with its source.
    expect(genresOf(word)).toEqual(ours);
  });

  it('knows these and no other, and each of ours has one of theirs', () => {
    expect([...TMDB_GENRES.keys()].sort((a, b) => a - b)).toEqual(
      TABLE.map(([number]) => number).sort((a, b) => a - b),
    );
    expect(new Set([...TMDB_GENRES.values()].flat())).toEqual(new Set(GENRE_IDS));
  });

  it('gives a bit for each, once, and none for what it doesn’t know', () => {
    expect(genreBitsOf([28, 12, 35])).toBe(0b101);
    expect(genreBitsOf([10765])).toBe((1 << 7) | (1 << 12));
    expect(genreBitsOf([])).toBe(0);
    expect(genreBitsOf([10770, 1, '28', null, undefined])).toBe(0);
  });
});
