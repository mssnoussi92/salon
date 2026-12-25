// TMDB's genres as ours (CMP-06; docs/briefs/CMP-06.md §3, §7).
import { GENRE_IDS, genresOf } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import type { TmdbClient } from './client.ts';
import { checkGenres, genreBitsOf, TMDB_GENRES } from './genres.ts';
import { clientOf, GENRE_TABLE } from './tmdb.test-support.ts';

describe('the genres of TMDB', () => {
  it.each(GENRE_TABLE)('%i, %s', (number, word, ours) => {
    expect(TMDB_GENRES.get(number)).toEqual(ours);
    // The same as when a provider writes that word: a title doesn't change its genre with its source.
    expect(genresOf(word)).toEqual(ours);
  });

  it('knows these and no other, and each of ours has one of theirs', () => {
    expect([...TMDB_GENRES.keys()].sort((a, b) => a - b)).toEqual(
      GENRE_TABLE.map(([number]) => number).sort((a, b) => a - b),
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

describe('their lists of today, against the table', () => {
  const never = new AbortController().signal;
  /** Their lists, with these entries more or in the place of others. */
  const listing = (...more: readonly object[]): Pick<TmdbClient, 'get'> => ({
    async get(path, params, signal) {
      const answer = await clientOf([]).client.get(path, params, signal);
      if (!answer.ok || path !== 'genre/tv/list') return answer;
      const { genres } = answer.value as { readonly genres: readonly object[] };
      return { ok: true, value: { genres: [...genres, ...more] } };
    },
  });

  it('are two requests, and nothing is unknown or changed when they are the documentation’s', async () => {
    const { client, asked } = clientOf([]);
    expect(await checkGenres(client, never)).toEqual({
      ok: true,
      value: { unknown: 0, changed: 0 },
    });
    expect(asked).toEqual([
      '/3/genre/movie/list?language=en-US',
      '/3/genre/tv/list?language=en-US',
    ]);
  });

  it('counts a number that the table doesn’t have, and one that means something else', async () => {
    const more = [
      { id: 4_001, name: 'Drama' },
      { id: 35, name: 'Horror' },
      { id: 10770, name: 'War' },
    ];
    expect(await checkGenres(listing(...more), never)).toEqual({
      ok: true,
      value: { unknown: 1, changed: 2 },
    });
    // An unknown one is counted, never guessed: no title gets a genre from it, whatever its name.
    expect(genreBitsOf([4_001])).toBe(0);
  });

  it('passes a failure on, and what is no list is one', async () => {
    const refused = { ok: false, error: { code: 'refused' } } as const;
    expect(await checkGenres({ get: () => Promise.resolve(refused) }, never)).toEqual(refused);
    for (const value of [null, {}, { genres: 'x' }]) {
      const client = { get: () => Promise.resolve({ ok: true, value } as const) };
      expect(await checkGenres(client, never)).toEqual({
        ok: false,
        error: { code: 'bad-answer' },
      });
    }
  });
});
