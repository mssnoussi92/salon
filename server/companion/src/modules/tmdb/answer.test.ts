// What is known of a title and what is asked next (CMP-08, K3, K5; docs/briefs/CMP-08.md §2). Every
// title is invented.
import { describe, expect, it } from 'vitest';
import { AGAIN_DAYS, answerTo, SERVES_DAYS } from './answer.ts';
import type { TmdbCache } from './cache.ts';
import type { Listed } from '../search-index/fill-file.ts';
import type { TmdbFacts } from './look-up.ts';
import { questionsOf, type TmdbQuestion } from './question.ts';

const facts = (tmdbId: number): TmdbFacts => ({
  ...{ genres: 1, year: 122, rating: 7200, votes: 300 },
  ...{ language: 'ar', countries: ['TN'], tmdbId, imdbId: 0 },
});
const [byNumber, byName] = questionsOf(
  { kind: 'movie', name: 'Fog', title: 'Fog', year: 2021, tmdbId: 7 },
  ['en'],
) as [TmdbQuestion, TmdbQuestion];

type Cached = ReturnType<TmdbCache['get']>;
const found = (tmdbId: number, ageDays = 3): Cached => ({
  ...{ ageDays, facts: facts(tmdbId), isWhole: true },
});
const nothing = (ageDays = 3): Cached => ({ ageDays, facts: null, isWhole: true });
const ofBefore = (cached: Cached): Cached => cached && { ...cached, isWhole: false };

const answer = (number: Cached, name: Cached) =>
  answerTo([byNumber, byName], { get: (question) => (question === byNumber ? number : name) });

describe('a title with a number and a year', () => {
  it('is asked about by its number first, and settled by it', () => {
    expect(answer(undefined, undefined)).toEqual({ next: { question: byNumber, why: 'new' } });
    expect(answer(found(7), undefined)).toEqual({ facts: facts(7) });
    expect(answer(found(7), found(8))).toEqual({ facts: facts(7) });
  });

  it('is looked for by its name when the number isn’t confirmed (K5)', () => {
    expect(answer(nothing(), undefined)).toEqual({
      next: { question: byName, why: 'unconfirmed' },
    });
    expect(answer(nothing(), found(8))).toEqual({ facts: facts(8) });
    expect(answer(nothing(), nothing())).toEqual({});
  });

  it('needs no request when a copy without a number was found by the same name', () => {
    expect(answer(undefined, found(8))).toEqual({ facts: facts(8) });
    expect(answer(undefined, nothing())).toEqual({ next: { question: byNumber, why: 'new' } });
  });
});

describe('an answer of the release before (K3)', () => {
  it('serves, and is asked once more', () => {
    expect(answer(ofBefore(found(7)), undefined)).toEqual({
      facts: facts(7),
      next: { question: byNumber, why: 'incomplete' },
    });
    // Unless the other way has given all there is.
    expect(answer(ofBefore(found(7)), found(8))).toEqual({ facts: facts(8) });
  });

  it('“nothing” about a number is asked again, the rule being another', () => {
    expect(answer(ofBefore(nothing()), undefined)).toEqual({
      next: { question: byNumber, why: 'unconfirmed' },
    });
  });
});

describe('an old answer (K13)', () => {
  const again = (askedDaysAgo: number) => ({ question: byNumber, why: 'again', askedDaysAgo });

  it('is asked again at night from day 150 on, and serves until day 170', () => {
    expect([AGAIN_DAYS, SERVES_DAYS]).toEqual([150, 170]);
    expect(answer(found(7, 149), undefined)).toEqual({ facts: facts(7) });
    expect(answer(found(7, 150), undefined)).toEqual({ facts: facts(7), next: again(150) });
    expect(answer(found(7, 169), undefined)).toEqual({ facts: facts(7), next: again(169) });
    expect(answer(found(7, 170), undefined)).toEqual({ next: again(170) });
    expect(answer(nothing(150), nothing(150))).toEqual({ next: again(150) });
    expect(answer(nothing(150), found(8, 150))).toEqual({ facts: facts(8), next: again(150) });
  });

  it('of the release before, too', () => {
    expect(answer(ofBefore(found(7, 160)), undefined)).toEqual({
      facts: facts(7),
      next: again(160),
    });
  });

  it('a younger one by the name serves meanwhile', () => {
    expect(answer(nothing(AGAIN_DAYS), found(8))).toEqual({ facts: facts(8) });
  });
});

describe('a film found by its name alone (K15)', () => {
  const answerFor = (said: Partial<Listed['said']>, its: Partial<TmdbFacts> = {}, years = 0) => {
    const listed = { said: { groups: [], places: [], notIn: [], ...said }, years };
    const questions = questionsOf(
      { kind: 'movie', name: 'Fog Hill', title: 'Fog Hill' },
      [],
      listed,
    );
    const cached = { ageDays: 3, facts: { ...facts(7), ...its }, isWhole: true };
    return answerTo(questions, { get: () => cached }).facts !== undefined;
  };

  it('is the title’s when its lists may hold it, and else nobody’s', () => {
    expect(answerFor({ groups: ['ar'], places: ['tunisia'] })).toBe(true);
    expect(answerFor({ groups: ['ar'], places: ['egypt'] })).toBe(false);
    expect(answerFor({ groups: ['turkish'] })).toBe(false);
    expect(answerFor({ notIn: ['ar'] })).toBe(false);
    expect(answerFor({ notIn: ['ar'] }, { language: 'ko', countries: ['KR'] })).toBe(true);
    expect(answerFor({ groups: ['ar'] }, { language: '', countries: [] })).toBe(false);
  });

  it('is of the year that a list says, or of the one beside', () => {
    const on = (years: number, its = 122) => answerFor({ groups: ['ar'] }, { year: its }, years);
    expect([0, 121, 122, 123].map((years) => on(years))).toEqual([true, true, true, true]);
    expect([120, 124].map((years) => on(years))).toEqual([false, false]);
    // TMDB has no date yet: only a list without a year may hold it.
    expect([on(0, 0), on(122, 0)]).toEqual([true, false]);
  });
});

it('a series that began in another year is the title’s when its lists may hold it (K17)', () => {
  const answerFor = (groups: Listed['said']['groups'], its: Partial<TmdbFacts>) => {
    const listed = { said: { groups, places: [], notIn: [] }, years: 0 };
    const lantern = { kind: 'series', name: 'Lantern', title: 'Lantern', year: 2024 } as const;
    const questions = questionsOf({ ...lantern, tmdbId: 9 }, [], listed);
    const cached = { ageDays: 3, facts: { ...facts(7), ...its }, isWhole: true };
    return answerTo(questions, {
      get: ({ by }) => ('number' in by ? nothing() : cached),
    });
  };
  const english = { language: 'en', countries: ['US'] };
  // 1990, with an episode in 2024: nothing but its name says that it is an Arabic list's.
  expect(answerFor(['ar'], { ...english, year: 91 })).toEqual({});
  expect(answerFor([], { ...english, year: 91 })).toEqual({});
  expect(answerFor(['en'], { ...english, year: 91 }).facts).toMatchObject({ year: 91 });
  expect(answerFor(['ar'], { year: 91 }).facts).toMatchObject({ year: 91, language: 'ar' });
  // One that began in the title's year needs no list, as until now.
  for (const groups of [['ar'], []] as const) {
    expect(answerFor(groups, { ...english, year: 125 }).facts).toMatchObject({ year: 125 });
  }
  // Nor does the one that the provider's number leads to.
  const [byItsNumber] = questionsOf(
    { kind: 'series', name: 'Lantern', title: 'Lantern', year: 2024, tmdbId: 9 },
    [],
    { said: { groups: ['ar'], places: [], notIn: [] }, years: 0 },
  ) as [TmdbQuestion];
  const beside = { ageDays: 3, facts: { ...facts(9), ...english, year: 124 }, isWhole: true };
  expect(answerTo([byItsNumber], { get: () => beside }).facts).toMatchObject({ tmdbId: 9 });
});

it('“nothing” by the match of before is asked once more, and is no number’s fault (K16)', () => {
  const only = answerTo([byName], { get: () => ofBefore(nothing()) });
  expect(only).toEqual({ next: { question: byName, why: 'widened' } });
});

it('a title that can’t be asked about has nothing', () => {
  expect(answerTo([], { get: () => undefined })).toEqual({});
});
