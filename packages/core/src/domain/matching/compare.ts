// How sure a candidate is (ADR-0020 §2.3; CORE-19b): `exact`, `likely`, `differs`, or no candidate
// at all. Automatic switching takes `exact` only (ADR-0020 §3.3); the manual list shows all three,
// labelled. Never guessed: a level only reads the two items' facts, and every candidate says it.
import type { LangTag } from '../catalogue.ts';
import {
  MATCH_LEVELS,
  type EpisodeMatchFacts,
  type ItemMatchFacts,
  type MatchLevel,
  type RankedCandidate,
} from './types.ts';

/** Both sides know a language and none is shared: another language version. */
function inConflict(a: readonly string[], b: readonly string[]): boolean {
  return a.length > 0 && b.length > 0 && !a.some((tag) => b.includes(tag));
}

/** The tags that name one language: not `sub` (in which one?), nor `other` (any but three). */
const NAMED: readonly LangTag[] = ['fr', 'ar', 'en', 'dub-ar'];

/** The languages that a copy says, once each: `dub-ar` is Arabic, and `sub` says none. */
function languagesOf({ langFacts }: ItemMatchFacts): string {
  const said = langFacts.map((tag) => (tag === 'dub-ar' ? 'ar' : tag));
  return [...new Set(said)]
    .filter((tag) => tag !== 'sub')
    .sort()
    .join();
}

/**
 * Both say a language, and the same ones. Two copies with Arabic and French subtitles share only `sub`;
 * one of a list of English films with Arabic subtitles (`EN-AR`) says Arabic too, and a second language
 * that an Arabic film doesn't (CORE-21b).
 */
export const sayTheSame = (a: ItemMatchFacts, b: ItemMatchFacts): boolean =>
  NAMED.some((tag) => a.langFacts.includes(tag) && b.langFacts.includes(tag)) &&
  languagesOf(a) === languagesOf(b);

/**
 * The level of a candidate against an origin (ADR-0020 §2.3). Symmetric.
 * - null: another kind or key, or two known years that differ (a remake is another film);
 * - `differs`: same key, language facts in conflict (`VOSTFR` against a copy in a category tagged
 *   `fr`, `FR:` against `DE:`), whatever the years;
 * - `likely`: same key, no conflict, but one year unknown or one side's language facts empty;
 * - `exact`: same key, the years equal or both unknown, and the facts share a tag or are both empty.
 */
export function compareItems(origin: ItemMatchFacts, candidate: ItemMatchFacts): MatchLevel | null {
  if (origin.kind !== candidate.kind || origin.key !== candidate.key) return null;
  const known = (origin.year === undefined ? 0 : 1) + (candidate.year === undefined ? 0 : 1);
  if (known === 2 && origin.year !== candidate.year) return null;
  if (inConflict(origin.langFacts, candidate.langFacts)) return 'differs';
  const empty =
    (origin.langFacts.length === 0 ? 1 : 0) + (candidate.langFacts.length === 0 ? 1 : 0);
  return known === 1 || empty === 1 ? 'likely' : 'exact';
}

/**
 * An episode against another account's (ADR-0020 §2.3, §2.4): its series compared as a film is
 * (key, year, language facts), at the same season and number. Another place is no candidate; the
 * episodes' own titles are never read.
 */
export function compareEpisodeCopies(
  origin: EpisodeMatchFacts,
  candidate: EpisodeMatchFacts,
): MatchLevel | null {
  if (origin.season !== candidate.season || origin.number !== candidate.number) return null;
  return compareItems(origin.series, candidate.series);
}

/**
 * The candidates that match an origin, best level first, then in the order they came (the
 * provider's). Ties stay: two `exact` copies in one account are both kept, in their order.
 * Candidates with no facts or no level are left out.
 */
export function rankCandidates<T>(
  origin: ItemMatchFacts,
  candidates: readonly T[],
  factsOf: (candidate: T) => ItemMatchFacts | null,
): RankedCandidate<T>[] {
  const byLevel = MATCH_LEVELS.map((): RankedCandidate<T>[] => []);
  for (const candidate of candidates) {
    const facts = factsOf(candidate);
    const level = facts === null ? null : compareItems(origin, facts);
    if (level !== null) byLevel[MATCH_LEVELS.indexOf(level)]?.push({ candidate, level });
  }
  return ([] as RankedCandidate<T>[]).concat(...byLevel);
}
