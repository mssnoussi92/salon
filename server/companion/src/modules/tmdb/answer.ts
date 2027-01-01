// What is known of a title, over the questions that can be asked about it, and which one is next
// (CMP-08; US-73 AC1; docs/briefs/CMP-08.md §2): for a stretch, and for the measure.
//
// The provider's number goes first. When TMDB doesn't confirm it, the title is looked for by its name.
// An answer that was found by either settles the title.
import type { TmdbCache } from './cache.ts';
import type { TmdbFacts } from './look-up.ts';
import type { TmdbQuestion } from './question.ts';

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
    if (ageDays >= AGAIN_DAYS) {
      if (ageDays < SERVES_DAYS) facts ??= cached.facts ?? undefined;
      next ??= { question, why: 'again', askedDaysAgo: ageDays };
      continue;
    }
    if (isWhole && cached.facts !== null) return { facts: cached.facts };
    facts ??= cached.facts ?? undefined;
    if (!isWhole) next ??= { question, why: cached.facts === null ? 'unconfirmed' : 'incomplete' };
  }
  return { ...(facts && { facts }), ...(next && { next }) };
}
