// What a stretch asks, and in which order (CMP-06; US-73 AC5; docs/briefs/CMP-06.md §5): films of this
// year and the two before without a genre, for "Films 2026, comedy"; the same for series; then every
// title that lacks something, newest added first; last, and only at night, what was asked long ago.
import type { LackingTitle } from '../search-index/fill-file.ts';
import { yearByte } from '../search-index/facts.ts';
import type { TmdbQuestion } from './question.ts';

const RANKS = ['newFilms', 'newSeries', 'others', 'again'] as const;
type Rank = (typeof RANKS)[number];

export interface PlannedQuestion {
  readonly key: string;
  readonly question: TmdbQuestion;
  readonly rank: Rank;
  /** The lowest first, in a rank. */
  readonly order: number;
}

const YEARS_BEFORE = 2;

/** `askedDaysAgo`: there when it was asked, too long ago. */
export function plannedOf(
  { item, own }: LackingTitle,
  question: TmdbQuestion,
  key: string,
  year: number,
  askedDaysAgo: number | undefined,
): PlannedQuestion {
  if (askedDaysAgo !== undefined) return { key, question, rank: 'again', order: -askedDaysAgo };
  const isNew = own.years >= yearByte(year - YEARS_BEFORE) && own.years <= yearByte(year);
  const isFirst = isNew && own.genres === 0;
  const rank = !isFirst ? 'others' : question.kind === 'movie' ? 'newFilms' : 'newSeries';
  return { key, question, rank, order: -(item.addedAt ?? 0) };
}

const inOrder = (a: PlannedQuestion, b: PlannedQuestion): number =>
  RANKS.indexOf(a.rank) - RANKS.indexOf(b.rank) || a.order - b.order;

/**
 * Keeps the first `most` questions, each once: several accounts have the same titles, and a hundred
 * thousand of them would be memory for hours of work, when a stretch is one.
 */
export function createPlan(most: number) {
  let planned: PlannedQuestion[] = [];
  let isCut = false;
  const trim = (): void => {
    const keys = new Set<string>();
    planned = planned.sort(inOrder).filter(({ key }) => {
      if (keys.has(key)) return false;
      keys.add(key);
      return true;
    });
    if (planned.length > most) isCut = true;
    planned.length = Math.min(planned.length, most);
  };
  return {
    add(one: PlannedQuestion): void {
      planned.push(one);
      if (planned.length >= most * 2) trim();
    },
    /** `isCut`: there were more. */
    done(): { readonly questions: readonly PlannedQuestion[]; readonly isCut: boolean } {
      trim();
      return { questions: planned, isCut };
    },
  };
}
export type Plan = ReturnType<typeof createPlan>;
