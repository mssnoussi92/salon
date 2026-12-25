// The match (CMP-06; US-73 AC1; docs/briefs/CMP-06.md §3, §7) against a stand-in for TMDB. Every film
// and series here is invented, and so is every number.
import type { ItemSummary, LangTag } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { countedRating, lookUp, VOTE_STEPS, VOTES_THAT_COUNT } from './look-up.ts';
import { questionOf } from './question.ts';
import { clientOf, type Invented } from './tmdb.test-support.ts';

const never = new AbortController().signal;

async function ask(
  all: readonly Invented[],
  title: string,
  extra: Partial<ItemSummary> = { year: 2021 },
  tags: readonly LangTag[] = [],
) {
  const { client, asked } = clientOf(all);
  const film: ItemSummary = {
    kind: 'movie',
    id: '1',
    name: title,
    title,
    categoryIds: [],
    ...extra,
  };
  const question = questionOf(film, tags);
  if (question === null) return { asked, facts: undefined };
  const answer = await lookUp(client, question, never);
  return { asked, facts: answer.ok ? answer.value : answer.error };
}

const FOG: Invented = {
  id: 2_000_000_001,
  original: 'Fog over Brumeval',
  titles: { 'en-US': 'Fog over Brumeval', 'fr-FR': 'Le Phare Gris', 'ar-SA': 'منارة الضباب' },
  date: '2021-03-05',
  genres: [28, 35],
  average: 7.24,
  votes: 312,
};
/** Action and comedy; 2021; 7.2; 250 votes and more. */
const FOG_FACTS = { genres: 0b101, year: 122, rating: 72, votes: 6 };

describe('without a number: one film of the same words and the same year', () => {
  it('gives its genres, its year and its rating, for one request', async () => {
    const { asked, facts } = await ask([FOG], 'Fog over Brumeval', { year: 2021 }, ['en']);
    expect(facts).toEqual(FOG_FACTS);
    expect(asked).toEqual([
      '/3/search/movie?query=Fog+over+Brumeval&primary_release_year=2021&language=en-US',
    ]);
  });

  it('a series has other names for the same things', async () => {
    const show: Invented = { ...FOG, path: 'tv', genres: [10765] };
    const { asked, facts } = await ask(
      [show],
      'Fog over Brumeval',
      { kind: 'series', year: 2021 },
      ['en'],
    );
    expect(facts).toEqual({ ...FOG_FACTS, genres: (1 << 7) | (1 << 12) });
    expect(asked).toEqual([
      '/3/search/tv?query=Fog+over+Brumeval&first_air_date_year=2021&language=en-US',
    ]);
  });

  it.each([
    ['its French title, whose original is English', 'Le Phare Gris', ['fr']],
    ['its Arabic title', 'منارة الضباب', ['ar']],
    ['its Arabic title, though its list says nothing', 'منارة الضباب', []],
    ['its original title in a French list', 'Fog over Brumeval', ['fr']],
    ['accents and marks apart', 'LE PHARE-GRIS', ['fr']],
  ] as const)('knows it by %s', async (_, title, tags) => {
    const { asked, facts } = await ask([FOG], title, { year: 2021 }, tags);
    expect(facts).toEqual(FOG_FACTS);
    expect(asked).toHaveLength(1);
  });

  it('knows an Arabic film by its original title', async () => {
    const film: Invented = { id: 2_000_000_002, original: 'أسرار الميناء', date: '2019-10-01' };
    expect((await ask([film], 'اسرار الميناء', { year: 2019 }, ['ar'])).facts).toMatchObject({
      year: 120,
    });
  });

  it('nothing when the year is another one, by a year or by thirty', async () => {
    for (const year of [2020, 2022, 1991]) {
      expect((await ask([FOG], 'Fog over Brumeval', { year }, ['en'])).facts).toBeNull();
    }
  });

  it('nothing when the search gives a film of another year all the same', async () => {
    const { client } = clientOf([FOG]);
    const question = questionOf(
      { kind: 'movie', name: 'Fog over Brumeval', title: 'Fog over Brumeval', year: 2020 },
      ['en'],
    );
    const careless = {
      get: (path: string, params: Readonly<Record<string, string>>, signal: AbortSignal) =>
        client.get(path, { ...params, primary_release_year: '2021' }, signal),
    };
    expect(question && (await lookUp(careless, question, never))).toEqual({
      ok: true,
      value: null,
    });
  });

  it('nothing when a word is missing or added', async () => {
    expect((await ask([FOG], 'Fog Brumeval', { year: 2021 }, ['en'])).facts).toBeNull();
    const more = { ...FOG, original: 'Fog over Brumeval Again', titles: {} };
    expect((await ask([more], 'Fog over Brumeval', { year: 2021 }, ['en'])).facts).toBeNull();
  });

  it('nothing for two films of one title and one year', async () => {
    const other = { ...FOG, id: 2_000_000_003, genres: [27] };
    expect((await ask([FOG, other], 'Fog over Brumeval', { year: 2021 }, ['en'])).facts).toBeNull();
  });

  it('nothing for two that have no number to tell them apart', async () => {
    const one = { title: 'Fog', original_title: 'Fog', release_date: '2021-03-05' };
    const value = { results: [one, { ...one }], total_pages: 1 };
    const client = { get: () => Promise.resolve({ ok: true, value } as const) };
    const question = questionOf({ kind: 'movie', name: 'Fog', title: 'Fog', year: 2021 }, ['en']);
    expect(question && (await lookUp(client, question, never))).toEqual({ ok: true, value: null });
  });

  it('nothing when there is a second page: the other film may be on it', async () => {
    const more = Array.from({ length: 19 }, (_, at) => ({
      id: at + 1,
      original: `Fog over Brumeval ${at + 2}`,
    }));
    const other = { ...FOG, id: 2_000_000_003 };
    const { asked, facts } = await ask([FOG, ...more, other], 'Fog over Brumeval', { year: 2021 }, [
      'en',
    ]);
    expect(facts).toBeNull();
    expect(asked).toHaveLength(1);
    // Without it the twenty are one page, and the film is sure.
    expect((await ask([FOG, ...more], 'Fog over Brumeval', { year: 2021 }, ['en'])).facts).toEqual(
      FOG_FACTS,
    );
  });

  // A word of TMDB's own title is never a code or a mark, whatever it looks like: with the reading of
  // the lists' names each of these pairs was one film (review of #165).
  it.each([
    ['The Larkhollow Plan', 'The Backup Larkhollow Plan'],
    ['The Backup Larkhollow Plan', 'The Larkhollow Plan'],
    ['Larkhollow', 'It: Larkhollow'],
    ['Larkhollow', 'Larkhollow 4K'],
    ['Larkhollow', 'Fr Larkhollow'],
  ])('nothing for “%s” when TMDB has “%s” alone', async (ours, original) => {
    const film: Invented = { ...FOG, original, titles: {} };
    expect((await ask([film], ours, { year: 2021 }, ['en'])).facts).toBeNull();
    const { id: tmdbId } = FOG;
    expect((await ask([film], ours, { year: 2021, tmdbId }, ['en'])).facts).toBeNull();
  });

  it('knows a title that has such a word itself, with it or without', async () => {
    const other: Invented = { ...FOG, id: 2_000_000_003, original: 'It: Larkhollow', titles: {} };
    const plain: Invented = { ...FOG, original: 'Larkhollow', titles: {} };
    for (const film of [other, plain]) {
      const { facts } = await ask([film], 'It: Larkhollow', { year: 2021 }, ['en']);
      expect(facts, film.original).toEqual(FOG_FACTS);
    }
    // Both are there: which of the two it is, nobody can say.
    const both = await ask([other, plain], 'It: Larkhollow', { year: 2021 }, ['en']);
    expect(both.facts).toBeNull();
  });

  it('a year that TMDB writes in the title itself is none of its words', async () => {
    const film: Invented = { ...FOG, original: 'Larkhollow 2021', titles: {} };
    expect((await ask([film], 'Larkhollow', { year: 2021 }, ['en'])).facts).toEqual(FOG_FACTS);
    // Another number is: a second part.
    const part: Invented = { ...FOG, original: 'Larkhollow 2', titles: {} };
    expect((await ask([part], 'Larkhollow', { year: 2021 }, ['en'])).facts).toBeNull();
  });

  it('isn’t asked at all without a year', async () => {
    expect(await ask([FOG], 'Fog over Brumeval', {})).toEqual({ asked: [], facts: undefined });
  });
});

describe('without a number and without a language', () => {
  it('asks once when all that comes has our words, or when nothing does', async () => {
    const found = await ask([FOG], 'Fog over Brumeval');
    expect(found.facts).toEqual(FOG_FACTS);
    expect(found.asked).toHaveLength(1);
    const none = await ask([FOG], 'Nobody Knows This One');
    expect(none.facts).toBeNull();
    expect(none.asked).toHaveLength(1);
  });

  it('asks in French when a film comes under another title', async () => {
    const { asked, facts } = await ask([FOG], 'Le Phare Gris');
    expect(facts).toEqual(FOG_FACTS);
    expect(asked.map((one) => one.slice(-5))).toEqual(['en-US', 'fr-FR']);
  });

  it('nothing when one film has the title in English, and another in French', async () => {
    const other: Invented = {
      id: 2_000_000_003,
      original: 'The Other Shore',
      titles: { 'fr-FR': 'Fog over Brumeval' },
      date: '2021-11-20',
    };
    expect((await ask([FOG, other], 'Fog over Brumeval')).facts).toBeNull();
  });
});

describe('with the provider’s number', () => {
  const { id: tmdbId } = FOG;

  it('gives the facts for one request, its translations in it', async () => {
    const { asked, facts } = await ask([FOG], 'Fog over Brumeval', { year: 2021, tmdbId });
    expect(facts).toEqual(FOG_FACTS);
    expect(asked).toEqual([`/3/movie/${tmdbId}?append_to_response=translations`]);
  });

  it.each(['Le Phare Gris', 'منارة الضباب'])(
    'knows it as %s, whatever its list says',
    async (title) => {
      expect((await ask([FOG], title, { year: 2021, tmdbId }, ['en'])).facts).toEqual(FOG_FACTS);
    },
  );

  it('believes the title alone when the provider gives no year', async () => {
    expect((await ask([FOG], 'Le Phare Gris', { tmdbId })).facts).toEqual(FOG_FACTS);
    // Not even TMDB has a date yet.
    const soon = await ask([{ ...FOG, date: '' }], 'Le Phare Gris', { tmdbId });
    expect(soon.facts).toEqual({ ...FOG_FACTS, year: 0 });
  });

  it('nothing for a wrong number, though its film is of the same year', async () => {
    const other: Invented = { id: 77, original: 'The Other Shore', date: '2021-08-01' };
    const { asked, facts } = await ask([FOG, other], 'Fog over Brumeval', {
      year: 2021,
      tmdbId: 77,
    });
    expect(facts).toBeNull();
    // Nor is the title searched for.
    expect(asked).toHaveLength(1);
  });

  it('nothing when the year is another one', async () => {
    const { facts } = await ask([FOG], 'Fog over Brumeval', { year: 2020, tmdbId });
    expect(facts).toBeNull();
  });

  it('nothing for a series’ number on a film, whether a film has it or not', async () => {
    const show: Invented = { ...FOG, path: 'tv', id: 88 };
    const film: Invented = { id: 88, original: 'The Other Shore', date: '2021-08-01' };
    const extra = { year: 2021, tmdbId: 88 };
    expect((await ask([show], 'Fog over Brumeval', extra)).facts).toBeNull();
    expect((await ask([show, film], 'Fog over Brumeval', extra)).facts).toBeNull();
    const asShow = await ask([show, film], 'Fog over Brumeval', { ...extra, kind: 'series' });
    expect(asShow.facts).toEqual(FOG_FACTS);
    expect(asShow.asked).toEqual(['/3/tv/88?append_to_response=translations']);
  });
});

describe('an answer that isn’t what the documentation says', () => {
  const question = questionOf({ kind: 'movie', name: 'Fog', title: 'Fog', year: 2021 }, []);
  const numbered = questionOf({ kind: 'movie', name: 'Fog', title: 'Fog', tmdbId: 7 }, []);

  it.each([null, [], 'text', 7, {}, { results: [] }, { results: {}, total_pages: 1 }])(
    'is a failure, never “nothing sure”: %j',
    async (value) => {
      const client = { get: () => Promise.resolve({ ok: true, value } as const) };
      for (const one of [question, numbered]) {
        expect(one && (await lookUp(client, one, never))).toEqual({
          ok: false,
          error: { code: 'bad-answer' },
        });
      }
    },
  );

  it.each([
    { id: 7, title: 'Fog' },
    { id: 7, title: 'Fog', release_date: null, genres: 'x', vote_average: '9', translations: [] },
    {
      id: 7,
      title: 9,
      original_title: 'Fog',
      genres: [null, {}],
      translations: { translations: [3] },
    },
  ])('has fields missing or wrong, and the others count: %j', async (value) => {
    const client = { get: () => Promise.resolve({ ok: true, value } as const) };
    expect(numbered && (await lookUp(client, numbered, never))).toEqual({
      ok: true,
      value: { genres: 0, year: 0, rating: 0, votes: 0 },
    });
  });

  it('passes a failure of the client on, but for a number that isn’t there', async () => {
    const failing = (code: 'refused' | 'not-found') => ({
      get: () => Promise.resolve({ ok: false, error: { code } } as const),
    });
    const refused = { ok: false, error: { code: 'refused' } };
    expect(question && (await lookUp(failing('refused'), question, never))).toEqual(refused);
    expect(numbered && (await lookUp(failing('refused'), numbered, never))).toEqual(refused);
    // The search itself is gone: that says nothing of a film.
    expect(question && (await lookUp(failing('not-found'), question, never))).toMatchObject({
      ok: false,
    });
    expect(numbered && (await lookUp(failing('not-found'), numbered, never))).toEqual({
      ok: true,
      value: null,
    });
  });
});

describe('the votes', () => {
  const votesOf = async (votes: number) => {
    const { facts } = await ask([{ ...FOG, votes }], 'Fog over Brumeval');
    if (facts === null || facts === undefined || 'code' in facts) throw new Error('no facts');
    return facts;
  };

  it('are kept as a class', async () => {
    for (const [votes, step] of [
      [0, 0],
      [1, 1],
      [9, 1],
      [49, 3],
      [50, 4],
      [90_000, 9],
    ] as const) {
      expect((await votesOf(votes)).votes, String(votes)).toBe(step);
    }
  });

  it('make a rating count from 50 on', async () => {
    expect(VOTE_STEPS).toContain(VOTES_THAT_COUNT);
    expect(countedRating(await votesOf(49))).toBe(0);
    expect(countedRating(await votesOf(50))).toBe(72);
    expect(countedRating({ rating: 72, votes: 255 })).toBe(0);
  });
});
