// What is known of a title and what is asked next (CMP-08, K3, K5; docs/briefs/CMP-08.md §2). Every
// title is invented.
import { describe, expect, it } from 'vitest';
import { AGAIN_DAYS, answerTo } from './answer.ts';
import type { TmdbCache } from './cache.ts';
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

describe(`an answer of ${String(AGAIN_DAYS)} days`, () => {
  it('serves no more, and is asked again at night', () => {
    const again = { question: byNumber, why: 'again', askedDaysAgo: AGAIN_DAYS };
    expect(answer(found(7, AGAIN_DAYS), undefined)).toEqual({ next: again });
    expect(answer(found(7, AGAIN_DAYS - 1), undefined)).toEqual({ facts: facts(7) });
    expect(answer(nothing(AGAIN_DAYS), nothing(AGAIN_DAYS))).toEqual({ next: again });
  });

  it('a younger one by the name serves meanwhile', () => {
    expect(answer(nothing(AGAIN_DAYS), found(8))).toEqual({ facts: facts(8) });
  });
});

it('a title that can’t be asked about has nothing', () => {
  expect(answerTo([], { get: () => undefined })).toEqual({});
});
