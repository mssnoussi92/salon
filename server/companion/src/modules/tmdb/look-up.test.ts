// The match (CMP-06, CMP-08; US-73 AC1; docs/briefs/CMP-08.md §2, §3, §3.1) against a stand-in for TMDB. Every film
// and series here is invented, and so is every number.
import type { ItemSummary, LangTag } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { yearByte } from '../search-index/facts.ts';
import { countedRating, lookUp, MOST_VOTES, type TmdbFacts } from './look-up.ts';
import { questionsOf } from './question.ts';
import type { Listed } from '../search-index/fill-file.ts';
import { clientOf, type Invented } from './tmdb.test-support.ts';

const never = new AbortController().signal;
/** The first one: by the number, when there is one. */
const questionOf = (...title: Parameters<typeof questionsOf>) => questionsOf(...title)[0];

async function ask(
  all: readonly Invented[],
  title: string,
  extra: Partial<ItemSummary> = { year: 2021 },
  tags: readonly LangTag[] = [],
  listed?: Listed,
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
  const question = questionOf(film, tags, listed);
  if (question === undefined) return { asked, facts: undefined };
  const answer = await lookUp(client, question, never);
  return { asked, facts: answer.ok ? answer.value : answer.error };
}

const FOG: Invented = {
  id: 2_000_000_001,
  original: 'Fog over Brumeval',
  titles: { 'en-US': 'Fog over Brumeval', 'fr-FR': 'Le Phare Gris', 'ar-SA': 'منارة الضباب' },
  date: '2021-03-05',
  genres: [28, 35],
  average: 7.238,
  votes: 312,
  countries: ['FR', 'TN'],
  imdb: 'tt9000001',
};
/** Action and comedy; 2021; what a search says of a film. */
const FOG_FACTS: TmdbFacts = {
  ...{ genres: 0b101, year: 122, rating: 7238, votes: 312 },
  ...{ language: 'en', countries: [], tmdbId: 2_000_000_001, imdbId: 0 },
};
/** What its own answer says besides. */
const WHOLE_FOG: TmdbFacts = { ...FOG_FACTS, countries: ['TN', 'FR'], imdbId: 9_000_001 };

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
    // And it has the countries at once.
    const genres = (1 << 7) | (1 << 12);
    expect(facts).toEqual({ ...FOG_FACTS, genres, countries: ['TN', 'FR'] });
    expect(asked).toEqual(['/3/search/tv?query=Fog+over+Brumeval&year=2021&language=en-US']);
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
    const { facts } = await ask([FOG, other], 'Fog over Brumeval', { year: 2021 }, ['en']);
    expect(facts).toBe('several');
  });

  it('nothing for two that have no number to tell them apart', async () => {
    const one = { title: 'Fog', original_title: 'Fog', release_date: '2021-03-05' };
    const value = { results: [one, { ...one }], total_pages: 1 };
    const client = { get: () => Promise.resolve({ ok: true, value } as const) };
    const question = questionOf({ kind: 'movie', name: 'Fog', title: 'Fog', year: 2021 }, ['en']);
    const answer = question && (await lookUp(client, question, never));
    expect(answer).toEqual({ ok: true, value: 'several' });
  });

  it('reads three pages: the other film may be on the last one', async () => {
    const more = Array.from({ length: 19 }, (_, at) => ({
      id: at + 1,
      original: `Fog over Brumeval ${at + 2}`,
    }));
    const other = { ...FOG, id: 2_000_000_003 };
    const of = (...all: Invented[]) => ask(all, 'Fog over Brumeval', { year: 2021 }, ['en']);
    const two = await of(FOG, ...more, other);
    expect(two.facts).toBe('several');
    expect(two.asked).toHaveLength(2);
    expect(two.asked[1]).toBe(`${String(two.asked[0])}&page=2`);
    // Without it the film is sure, on one page or on three.
    for (const pages of [1, 3]) {
      const others = Array.from({ length: pages }, () => more).flat();
      const { asked, facts } = await of(FOG, ...others);
      expect(facts).toEqual(FOG_FACTS);
      expect(asked).toHaveLength(pages);
    }
    // A fourth page is no answer, and nothing is read for it.
    const many = await of(FOG, ...more, ...more, ...more, ...more);
    expect(many.facts).toBe('several');
    expect(many.asked).toHaveLength(1);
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
      expect(facts, film.original).toEqual({ ...FOG_FACTS, tmdbId: film.id });
    }
    // Both are there: which of the two it is, nobody can say.
    const both = await ask([other, plain], 'It: Larkhollow', { year: 2021 }, ['en']);
    expect(both.facts).toBe('several');
  });

  it('a year that TMDB writes in the title itself is none of its words', async () => {
    const film: Invented = { ...FOG, original: 'Larkhollow 2021', titles: {} };
    expect((await ask([film], 'Larkhollow', { year: 2021 }, ['en'])).facts).toEqual(FOG_FACTS);
    // Another number is: a second part.
    const part: Invented = { ...FOG, original: 'Larkhollow 2', titles: {} };
    expect((await ask([part], 'Larkhollow', { year: 2021 }, ['en'])).facts).toBeNull();
  });

  it('isn’t asked at all without a year, when its lists say nothing', async () => {
    expect(await ask([FOG], 'Fog over Brumeval', {})).toEqual({ asked: [], facts: undefined });
  });
});

describe('by its name alone (K15)', () => {
  const listed: Listed = { said: { groups: ['en'], places: [], notIn: [] }, years: 0 };
  const alone = (all: readonly Invented[], title: string, extra: Partial<ItemSummary> = {}) =>
    ask(all, title, extra, ['en'], listed);

  it('one film of that name in all of TMDB is found, and its year is TMDB’s', async () => {
    const other: Invented = { id: 5, original: 'Fog over Brumeval Again' };
    const { asked, facts } = await alone([FOG, other], 'Fog over Brumeval');
    expect(facts).toEqual(FOG_FACTS);
    expect(asked).toEqual(['/3/search/movie?query=Fog+over+Brumeval&language=en-US']);
  });

  it('two of them are none, whatever their years', async () => {
    const other: Invented = { ...FOG, id: 5, date: '1961-01-01' };
    expect((await alone([FOG, other], 'Fog over Brumeval')).facts).toBe('several');
    expect((await alone([], 'Fog over Brumeval')).facts).toBeNull();
  });

  it('one whose title has a year or a number more is another film', async () => {
    for (const original of ['Fog over Brumeval 2021', 'Fog over Brumeval 2']) {
      const { facts } = await alone([{ ...FOG, original, titles: {} }], 'Fog over Brumeval');
      expect(facts, original).toBeNull();
    }
  });

  it('a show of each year has the year in one of its titles: without it, it may be any of them', async () => {
    const gala: Invented = {
      ...{ ...FOG, original: 'Gala Night 2021' },
      titles: { 'en-US': 'Gala Night' },
    };
    expect((await alone([gala], 'Gala Night')).facts).toBeNull();
    expect((await alone([{ ...gala, original: 'Gala Nacht' }], 'Gala Night')).facts).toEqual(
      FOG_FACTS,
    );
  });

  const arabic = (original: string, more: Partial<Invented> = {}): Invented => ({
    ...{ id: 7, original, language: 'ar', countries: ['EG'], date: '1961-01-01' },
    ...more,
  });

  it('two Arabic ones that are written in two ways are two, whichever way the list has', async () => {
    const both = [
      arabic('أسرار الميناء'),
      arabic('اسرار الميناء', { id: 8, countries: ['TN'], date: '2015-01-01' }),
    ];
    for (const title of ['أسرار الميناء', 'اسرار الميناء', 'الأسرار الميناء']) {
      expect((await alone(both, title)).facts, title).toBe('several');
      const one = await alone(both.slice(0, 1), title);
      expect(one.facts, title).toMatchObject({ tmdbId: 7, countries: ['EG'] });
      // Its name, the words that have one spelling, and the film itself for its country.
      expect(one.asked, title).toHaveLength(3);
    }
    const [first, second] = [arabic('ليل فى القصر'), arabic('ليل في القصر', { id: 8 })];
    for (const title of ['ليل فى القصر', 'ليل في القصر']) {
      expect((await alone([first, second], title)).facts, title).toBe('several');
    }
    // With a year the one that is written as ours is ours, and is looked for once.
    const { asked, facts } = await ask(both, 'اسرار الميناء', { year: 2015 }, ['ar']);
    expect(facts).toMatchObject({ tmdbId: 8 });
    expect(asked).toHaveLength(2);
  });

  it('a name that everybody writes alike is looked for once', async () => {
    const { asked, facts } = await alone([arabic('زعتر الجبل')], 'زعتر الجبل');
    expect(facts).toMatchObject({ tmdbId: 7 });
    expect(asked).toHaveLength(2);
  });

  it('when nobody can look at all that may be of that name, it is several', async () => {
    const many = Array.from({ length: 61 }, (_, at) =>
      arabic(`الضباب ${String(at + 2)}`, { id: at }),
    );
    for (const all of [many, [...many, arabic('منارة الضباب', { id: 99 })]]) {
      const { asked, facts } = await alone(all, 'منارة الضباب');
      expect(facts).toBe('several');
      expect(asked).toHaveLength(2);
    }
    // No start of these words says enough to look for.
    const { asked, facts } = await alone([arabic('ابن الأصول')], 'ابن الأصول');
    expect(facts).toBe('several');
    expect(asked).toHaveLength(1);
    // With a year it is still the one.
    expect(
      (await ask([arabic('ابن الأصول')], 'ابن الأصول', { year: 1961 }, ['ar'])).facts,
    ).toMatchObject({ tmdbId: 7 });
  });

  it('one in another spelling counts beside the one in ours: two are two', async () => {
    const ours: Invented = { ...FOG, original: 'ليل الضباب', titles: {}, language: 'fr' };
    const other: Invented = { ...ours, id: 5, original: 'ليل الضباب كامل' };
    expect((await alone([ours], 'ليل الضباب')).facts).toMatchObject({ tmdbId: FOG.id });
    expect((await alone([other], 'ليل الضباب')).facts).toMatchObject({ tmdbId: 5 });
    expect((await alone([ours, other], 'ليل الضباب')).facts).toBe('several');
  });
});

describe('an Arabic name, however it is written (K16)', () => {
  const film = (original: string, more: Partial<Invented> = {}): Invented => ({
    ...{ id: 2_000_000_002, original, date: '2019-10-01', language: 'fr' },
    ...more,
  });
  const found = async (original: string, title: string, more: Partial<ItemSummary> = {}) => {
    const path = more.kind === 'series' ? ('tv' as const) : ('movie' as const);
    return ask([film(original, { path })], title, { year: 2019, ...more }, ['ar']);
  };

  it.each([
    ['أسرار الميناء', 'اسرار الميناء'],
    ['عبد الله في الجبل', 'عبدالله في الجبل'],
    ['مؤامرة الربيع', 'موامرة الربيع'],
    ['ليلة في القلعه', 'ليله في القلعة'],
    ['الليلة والقصيد', 'ليلة والقصيد'],
    ['زعتر الجبل', 'فيلم زعتر الجبل كامل'],
    ['زعتر الجبل 2', 'زعتر الجبل الجزء الثاني'],
    ['زعتر الجبل الجزء الثاني', 'زعتر الجبل 2'],
  ])('TMDB’s “%s” is the list’s “%s”', async (original, title) => {
    const { facts, asked } = await found(original, title);
    expect(facts).toMatchObject({ year: 120, tmdbId: 2_000_000_002 });
    expect(asked.length).toBeLessThanOrEqual(2);
  });

  it.each([
    ['زعتر الجبل', 'زعتر الجبل 2'],
    ['زعتر الجبل الجزء الثالث', 'زعتر الجبل الجزء الثاني'],
    ['زعتر الجبل الكبير', 'زعتر الجبل'],
  ])('“%s” isn’t “%s”', async (original, title) => {
    expect((await found(original, title)).facts).toBeNull();
  });

  it('the one that is written as ours goes before another that is close', async () => {
    const ours = film('ليلة القلعة');
    const other = film('ليلة قلعة', { id: 5 });
    const of = (...all: Invented[]) => ask(all, 'ليلة القلعة', { year: 2019 }, ['ar']);
    expect((await of(other, ours)).facts).toMatchObject({ tmdbId: ours.id });
    const [third, fourth] = [film('ليله القلعه كامل'), film('ليلة القلعة كامل', { id: 6 })];
    expect((await of(third)).facts).toMatchObject({ tmdbId: third.id });
    expect((await of(ours, third, fourth)).facts).toMatchObject({ tmdbId: ours.id });
  });

  it('with the provider’s number, too', async () => {
    const { facts } = await found('مؤامرة الربيع', 'موامرة ربيع', { tmdbId: 2_000_000_002 });
    expect(facts).toMatchObject({ year: 120 });
  });
});

describe('a series, in a list that writes the season (K17)', () => {
  const show: Invented = {
    ...{ ...FOG, path: 'tv', original: 'The Brumeval Files', titles: {} },
    ...{ date: '2015-09-01', episodes: [2016, 2019] },
  };
  const of = (all: readonly Invented[], title: string, year: number) =>
    ask(all, title, { kind: 'series', year }, ['en']);

  it('is found by the year of one of its episodes, and keeps the year it began in', async () => {
    const { asked, facts } = await of([show], 'The Brumeval Files', 2019);
    expect(facts).toMatchObject({ year: yearByte(2015), tmdbId: show.id });
    expect(asked).toHaveLength(1);
    for (const year of [2014, 2017]) {
      expect((await of([show], 'The Brumeval Files', year)).facts, String(year)).toBeNull();
    }
  });

  it('one that began in that year goes before one that only went on', async () => {
    const later = { ...show, id: 5, date: '2019-02-02', episodes: [] };
    expect((await of([show, later], 'The Brumeval Files', 2019)).facts).toMatchObject({
      tmdbId: 5,
    });
    const third = { ...show, id: 6 };
    expect((await of([show, third], 'The Brumeval Files', 2019)).facts).toBe('several');
  });

  it('its season is no part of its name', async () => {
    for (const title of ['The Brumeval Files S02', 'The Brumeval Files Season 2']) {
      expect((await of([show], title, 2016)).facts, title).toMatchObject({ tmdbId: show.id });
    }
    const arabic = { ...show, original: 'منارة الضباب' };
    for (const title of [
      ...['مسلسل منارة الضباب الموسم الثاني', 'منارة الضباب ج2', 'منارة الضباب 2'],
      ...['منارة الضباب الموسم الحادي عشر', 'منارة الضباب الجزء الأخير'],
    ]) {
      expect((await of([arabic], title, 2016)).facts, title).toMatchObject({ tmdbId: show.id });
    }
  });

  it('when too many have an episode in that year, those that began in it are looked at', async () => {
    const many = Array.from({ length: 61 }, (_, at) => ({
      ...{ ...show, id: at + 1, original: `The Brumeval Files ${String(at + 2)}` },
    }));
    const later = { ...show, id: 99, date: '2019-02-02', episodes: [] };
    const { asked, facts } = await of([...many, later], 'The Brumeval Files', 2019);
    expect(facts).toMatchObject({ tmdbId: 99 });
    expect(asked.map((one) => one.split('&')[1])).toEqual([
      ...['year=2019', 'first_air_date_year=2019'],
    ]);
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
    expect((await ask([FOG, other], 'Fog over Brumeval')).facts).toBe('several');
  });
});

describe('with the provider’s number', () => {
  const { id: tmdbId } = FOG;

  it('gives the facts for one request, its translations in it', async () => {
    const { asked, facts } = await ask([FOG], 'Fog over Brumeval', { year: 2021, tmdbId });
    expect(facts).toEqual(WHOLE_FOG);
    expect(asked).toEqual([`/3/movie/${tmdbId}?append_to_response=translations`]);
  });

  it.each(['Le Phare Gris', 'منارة الضباب'])(
    'knows it as %s, whatever its list says',
    async (title) => {
      expect((await ask([FOG], title, { year: 2021, tmdbId }, ['en'])).facts).toEqual(WHOLE_FOG);
    },
  );

  it('believes the title alone when the provider gives no year', async () => {
    expect((await ask([FOG], 'Le Phare Gris', { tmdbId })).facts).toEqual(WHOLE_FOG);
    // Not even TMDB has a date yet.
    const soon = await ask([{ ...FOG, date: '' }], 'Le Phare Gris', { tmdbId });
    expect(soon.facts).toEqual({ ...WHOLE_FOG, year: 0 });
  });

  it('nothing for a wrong number, though its film is of the same year', async () => {
    const other: Invented = { id: 77, original: 'The Other Shore', date: '2021-08-01' };
    const { asked, facts } = await ask([FOG, other], 'Fog over Brumeval', {
      year: 2021,
      tmdbId: 77,
    });
    expect(facts).toBeNull();
    // Its name is another question (answer.ts).
    expect(asked).toHaveLength(1);
  });

  it('believes a year beside ours, and none further (K6)', async () => {
    for (const year of [2020, 2022]) {
      const { facts } = await ask([FOG], 'Fog over Brumeval', { year, tmdbId });
      expect(facts, String(year)).toEqual(WHOLE_FOG);
    }
    for (const year of [2019, 2023]) {
      expect((await ask([FOG], 'Fog over Brumeval', { year, tmdbId })).facts).toBeNull();
    }
    // Nor one that TMDB doesn't have.
    const soon = { ...FOG, date: '' };
    expect((await ask([soon], 'Fog over Brumeval', { year: 2021, tmdbId })).facts).toBeNull();
  });

  it('a show of each year has the year in its title: the one beside is another show (K6)', async () => {
    const gala = (year: number): Invented => ({
      ...{ id: 90, original: `Gala Night ${String(year)}`, date: `${String(year)}-12-31` },
    });
    const ours = { year: 2023, tmdbId: 90 };
    expect((await ask([gala(2024)], 'Gala Night 2023', ours)).facts).toBeNull();
    expect((await ask([gala(2023)], 'Gala Night 2023', ours)).facts).toMatchObject({ year: 124 });
    // Its title in another language may leave the year out: that one is of no year at all.
    const french = { ...gala(2024), titles: { 'en-US': 'Gala Night 2024', 'fr-FR': 'Gala Night' } };
    expect((await ask([french], 'Gala Night 2023', ours)).facts).toBeNull();
    expect((await ask([french], 'Gala Night', ours)).facts).toBeNull();
    expect((await ask([french], 'Gala Night', { year: 2024, tmdbId: 90 })).facts).not.toBeNull();
    // A list that writes the show's year, and another one as the film's, means that show.
    const late = { name: 'Gala Night 2024 (2025)', year: 2025, tmdbId: 90 };
    expect((await ask([french], 'Gala Night 2024', late)).facts).toMatchObject({ year: 125 });
    // Without a year in any title of TMDB's nothing says that it isn't ours.
    const plain = { ...gala(2024), original: 'Gala Night' };
    expect((await ask([plain], 'Gala Night 2023', ours)).facts).toMatchObject({ year: 125 });
  });

  it('nothing for a series’ number on a film, whether a film has it or not', async () => {
    const show: Invented = { ...FOG, path: 'tv', id: 88 };
    const film: Invented = { id: 88, original: 'The Other Shore', date: '2021-08-01' };
    const extra = { year: 2021, tmdbId: 88 };
    expect((await ask([show], 'Fog over Brumeval', extra)).facts).toBeNull();
    expect((await ask([show, film], 'Fog over Brumeval', extra)).facts).toBeNull();
    const asShow = await ask([show, film], 'Fog over Brumeval', { ...extra, kind: 'series' });
    expect(asShow.facts).toEqual({ ...WHOLE_FOG, tmdbId: 88 });
    expect(asShow.asked).toEqual(['/3/tv/88?append_to_response=translations%2Cexternal_ids']);
  });
});

describe('where it was made (CMP-08)', () => {
  const { id: tmdbId } = FOG;
  const ofFilm = async (more: Partial<Invented>) =>
    (await ask([{ ...FOG, ...more }], 'Fog over Brumeval', { tmdbId })).facts;

  it('the Arab countries come first, a Gulf one after the others, two in all (K1)', async () => {
    for (const [countries, kept] of [
      [
        ['FR', 'AE', 'EG'],
        ['EG', 'AE'],
      ],
      [
        ['US', 'GB', 'FR'],
        ['US', 'GB'],
      ],
      [
        ['SA', 'SY', 'LB'],
        ['SY', 'LB'],
      ],
      [['FR', 'FR'], ['FR']],
    ] as const) {
      expect(await ofFilm({ countries }), countries.join()).toMatchObject({ countries: kept });
    }
  });

  it('those who made it count when the title itself has no country', async () => {
    expect(await ofFilm({ countries: [], makers: ['FR', 'TN'] })).toMatchObject({
      countries: ['TN', 'FR'],
    });
    expect(await ofFilm({ countries: ['EG'], makers: ['FR', 'TN'] })).toMatchObject({
      countries: ['EG'],
    });
    expect(await ofFilm({ countries: [], makers: [] })).toMatchObject({ countries: [] });
  });

  const arabic: Invented = {
    ...{ ...FOG, language: 'ar', countries: ['EG'], titles: {}, original: 'منارة الضباب' },
  };
  const byName = (film: Invented) => ask([film], film.original, { year: 2021 }, ['ar']);

  it('an Arabic film found by its name is asked about once more, for its region (K2)', async () => {
    const { asked, facts } = await byName(arabic);
    expect(facts).toMatchObject({ language: 'ar', countries: ['EG'], imdbId: 9_000_001 });
    expect(asked).toHaveLength(2);
    expect(asked[1]).toBe(`/3/movie/${tmdbId}?`);
    // So is one without a language, whose country is all there is to go by.
    const silent = await byName({ ...arabic, language: 'xx', countries: ['IN'] });
    expect(silent.facts).toMatchObject({ language: 'xx', countries: ['IN'] });
    expect(silent.asked).toHaveLength(2);
    // And nothing else is.
    expect((await byName({ ...arabic, language: 'fr' })).asked).toHaveLength(1);
  });

  it('a series has its countries in the search already (K2)', async () => {
    const show = { ...arabic, path: 'tv' as const };
    const extra = { kind: 'series' as const, year: 2021 };
    const { asked, facts } = await ask([show], show.original, extra, ['ar']);
    expect(facts).toMatchObject({ language: 'ar', countries: ['EG'] });
    expect(asked).toHaveLength(1);
  });

  it('a failure of that second request is one of the whole question; a film that is gone isn’t', async () => {
    const question = questionOf(
      { kind: 'movie', name: arabic.original, title: arabic.original, year: 2021 },
      [],
    );
    const { client } = clientOf([arabic]);
    const then = (code: 'timeout' | 'not-found') => ({
      get: (...[path, ...rest]: Parameters<typeof client.get>) =>
        path.startsWith('search/')
          ? client.get(path, ...rest)
          : Promise.resolve({ ok: false, error: { code } } as const),
    });
    expect(question && (await lookUp(then('timeout'), question, never))).toMatchObject({
      ok: false,
    });
    expect(question && (await lookUp(then('not-found'), question, never))).toMatchObject({
      ok: true,
      value: { language: 'ar', countries: [] },
    });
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
      origin_country: [7, 'France', 'fr'],
      production_countries: [null, 'FR', { iso_3166_1: '' }],
      original_language: 'English',
      imdb_id: 'nm9000001',
      vote_average: -1,
      vote_count: -5,
    },
  ])('has fields missing or wrong, and the others count: %j', async (value) => {
    const client = { get: () => Promise.resolve({ ok: true, value } as const) };
    expect(numbered && (await lookUp(client, numbered, never))).toEqual({
      ok: true,
      value: {
        ...{ genres: 0, year: 0, rating: 0, votes: 0 },
        ...{ language: '', countries: [], tmdbId: 7, imdbId: 0 },
      },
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
  const votesOf = async (votes: number, average = 7.238) => {
    const { facts } = await ask([{ ...FOG, votes, average }], 'Fog over Brumeval');
    if (typeof facts !== 'object' || facts === null || 'code' in facts) throw new Error('no facts');
    return facts;
  };

  it('are kept as they are, up to what two bytes hold', async () => {
    for (const [votes, kept] of [
      [0, 0],
      [49, 49],
      [65_535, 65_535],
      [90_000, MOST_VOTES],
    ] as const) {
      expect((await votesOf(votes)).votes, String(votes)).toBe(kept);
    }
  });

  it('make a rating count from 50 on, in tenths, and one over 9.5 isn’t believed', async () => {
    expect(countedRating(await votesOf(49))).toBe(0);
    expect(countedRating(await votesOf(50))).toBe(72);
    expect(countedRating(await votesOf(50, 9.9))).toBe(0);
    expect(countedRating(await votesOf(50, 0))).toBe(0);
  });
});
