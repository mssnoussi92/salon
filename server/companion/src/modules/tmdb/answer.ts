// What is known of a title, over the questions that can be asked about it, and which one is next
// (CMP-08; US-73 AC1; docs/briefs/CMP-08.md §2, §3.1): for a stretch, and for the measure.
//
// The provider's number goes first. When TMDB doesn't confirm it, the title is looked for by its name.
// An answer that was found by either settles the title; one by the name alone, or a series that began in
// another year, only when it agrees with the title's lists. That is asked here, each time, and not kept:
// another copy has other lists.
import { mayHold, originOf } from '@salon/core/domain';
import { yearByte } from '../search-index/facts.ts';
import type { TmdbCache } from './cache.ts';
import type { TmdbFacts } from './look-up.ts';
import { isNameAlone, type TmdbQuestion } from './question.ts';

/** Facts that old are asked again. */
export const AGAIN_DAYS = 150;
/**
 * And serve until this day, while the nights ask: the first pass took some of them, and a title whose
 * turn comes last mustn't lose its place. Then none goes into a file any more: 180 days is the end of
 * all, and a file may keep them for ten (fill-file.ts).
 */
export const SERVES_DAYS = 170;

export interface NextQuestion {
  readonly question: TmdbQuestion;
  readonly why:
    | 'new'
    /** The number isn't this title's, or wasn't by the rule of before. */
    | 'unconfirmed'
    /** Nothing by its name and its year, when the match was stricter. */
    | 'widened'
    /**
     * Found, by a release that kept neither the language nor the countries, or that let too many films
     * of the year beside through (cache.ts).
     */
    | 'incomplete'
    /** Asked long ago: for the night. */
    | 'again';
  /** With `again`. */
  readonly askedDaysAgo?: number;
}

export interface KnownAnswer {
  /** Of less than `SERVES_DAYS`. */
  readonly facts?: TmdbFacts;
  /** Undefined: nothing is to be asked. */
  readonly next?: NextQuestion;
}

/**
 * What the answer says of this copy. A film found by its name alone must be one that the copy's lists
 * may hold, and of the year that they say, or the one beside. So must a series that began in another year
 * than the title's: all it has is the name, and an episode in that year (look-up.ts).
 */
export function agreed(question: TmdbQuestion, facts: TmdbFacts | null): TmdbFacts | null {
  const { by, year, listed } = question;
  if (facts === null || listed === undefined) return facts;
  const isAlone = isNameAlone(question);
  if (!isAlone && ('number' in by || facts.year === yearByte(year))) return facts;
  const isItsYear = !isAlone || listed.years === 0 || Math.abs(listed.years - facts.year) <= 1;
  return isItsYear && mayHold(listed.said, originOf(facts.language, facts.countries))
    ? facts
    : null;
}

/** `questions`: of `questionsOf`. */
export function answerTo(
  questions: readonly TmdbQuestion[],
  cache: Pick<TmdbCache, 'get'>,
): KnownAnswer {
  let facts: TmdbFacts | undefined;
  let next: NextQuestion | undefined;
  for (const [at, question] of questions.entries()) {
    const cached = cache.get(question);
    if (cached === undefined) {
      next ??= { question, why: at === 0 ? 'new' : 'unconfirmed' };
      continue;
    }
    const { ageDays, isWhole } = cached;
    const its = agreed(question, cached.facts);
    if (ageDays >= AGAIN_DAYS) {
      if (ageDays < SERVES_DAYS) facts ??= its ?? undefined;
      next ??= { question, why: 'again', askedDaysAgo: ageDays };
      continue;
    }
    if (isWhole && its !== null) return { facts: its };
    facts ??= its ?? undefined;
    const nothing = 'number' in question.by ? 'unconfirmed' : 'widened';
    if (!isWhole) next ??= { question, why: cached.facts === null ? nothing : 'incomplete' };
  }
  return { ...(facts && { facts }), ...(next && { next }) };
}
