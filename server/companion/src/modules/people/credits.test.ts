// What is read of the film database's answers about people (UI-23, A4), by the shapes of its public
// documentation. Every title and every person is invented.
import { describe, expect, it } from 'vitest';
import { MOST_PEOPLE, playersOf, somebodyOf } from './credits.ts';

const MARCHELIN = { id: 11, name: 'Théo Marchelin', profile_path: '/aB3.jpg', adult: false };

describe('who plays in a title', () => {
  it('in the order of the credits, each with a role and a photo when there is one', () => {
    const cast = [
      { ...MARCHELIN, character: ' Le capitaine Brenn ', order: 1 },
      { id: 12, name: 'سمير الورداني', character: '', profile_path: null, order: 0 },
      { id: 13, name: 'Ada Quill', character: 'Self', order: 2 },
    ];
    expect(playersOf({ id: 1, cast, crew: [{ id: 99, name: 'Director' }] })).toEqual([
      { number: 12, name: 'سمير الورداني' },
      { number: 11, name: 'Théo Marchelin', photo: '/aB3.jpg', role: 'Le capitaine Brenn' },
      { number: 13, name: 'Ada Quill', role: 'Self' },
    ]);
  });

  it('twenty at most, each once, and nobody who is marked as adult', () => {
    const cast = Array.from({ length: 30 }, (_, at) => ({ id: at + 1, name: `P${at}`, order: at }));
    const marked = cast.map((one) => (one.id === 2 ? { ...one, adult: true } : one));
    const twice = [...marked, { id: 1, name: 'P0', character: 'Another role', order: 0.5 }];
    const players = playersOf({ cast: twice }) ?? [];
    expect(players).toHaveLength(MOST_PEOPLE);
    expect(players.map(({ number }) => number).slice(0, 3)).toEqual([1, 3, 4]);
    expect(players[0]).toEqual({ number: 1, name: 'P0' });
  });

  it('in a series, the role of the most episodes', () => {
    const roles = [
      { character: 'A passer-by', episode_count: 1 },
      { character: 'Inspector Vale', episode_count: 48 },
      { character: '', episode_count: 90 },
    ];
    expect(playersOf({ cast: [{ ...MARCHELIN, roles, order: 0 }] })).toMatchObject([
      { role: 'Inspector Vale' },
    ]);
    expect(playersOf({ cast: [{ ...MARCHELIN, roles: [], order: 0 }] })?.[0]).not.toHaveProperty(
      'role',
    );
  });

  it.each([
    '//evil.example/a.jpg',
    '/a/../b.jpg',
    '/a.jpg?x=1',
    '/a.png',
    'https://elsewhere.example/a.jpg',
    '/.jpg',
    `/${'a'.repeat(65)}.jpg`,
    7,
  ])('%j is no photo’s address', (profile_path) => {
    expect(playersOf({ cast: [{ ...MARCHELIN, profile_path }] })?.[0]).not.toHaveProperty('photo');
  });

  it('leaves out what isn’t a person, and refuses what isn’t a cast', () => {
    const wrong = [null, 7, {}, { id: 0, name: 'X' }, { id: 1.5, name: 'X' }, { id: 2 ** 32 }];
    expect(playersOf({ cast: [...wrong, { id: 5, name: ' ' }, MARCHELIN] })).toHaveLength(1);
    expect(playersOf({ cast: [] })).toEqual([]);
    for (const answer of [undefined, null, [], {}, { cast: 'x' }]) {
      expect(playersOf(answer)).toBeUndefined();
    }
  });
});

describe('what somebody plays in', () => {
  it('films and series apart, without their talk shows and the news', () => {
    const cast = [
      { id: 1, media_type: 'movie', genre_ids: [18] },
      { id: 1, media_type: 'tv', genre_ids: [18, 35] },
      { id: 2, media_type: 'tv', genre_ids: [10767] },
      { id: 3, media_type: 'tv', genre_ids: [10763, 18] },
      { id: 4, media_type: 'tv' },
      // Films have no such genre: the number would be another thing.
      { id: 5, media_type: 'movie', genre_ids: [10767] },
      { id: 6, media_type: 'podcast' },
      null,
    ];
    const crew = [{ id: 7, media_type: 'movie' }];
    expect(somebodyOf({ ...MARCHELIN, combined_credits: { cast, crew } })).toEqual({
      name: 'Théo Marchelin',
      photo: '/aB3.jpg',
      titles: { movie: new Set([1, 5]), series: new Set([1, 4]) },
    });
  });

  it('somebody marked as adult is nobody here, and another answer is refused', () => {
    const combined_credits = { cast: [] };
    expect(somebodyOf({ ...MARCHELIN, adult: true, combined_credits })).toBeNull();
    expect(somebodyOf({ ...MARCHELIN, combined_credits })?.titles.movie.size).toBe(0);
    for (const answer of [null, {}, MARCHELIN, { combined_credits }]) {
      expect(somebodyOf(answer)).toBeUndefined();
    }
  });
});
