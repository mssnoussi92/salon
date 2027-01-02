// What a stretch asks, and in which order (CMP-08; US-73 AC5; docs/briefs/CMP-08.md §2, §3.1, K7): films
// and series of 2020 and later, which have a category a year; then those whose number isn't confirmed,
// by their names; then all others; then what found nothing when the match was stricter; then the titles
// that have only a name. The newest added first in each, and in the last two those of Arabic lists
// before them. At the end, and only at night, what was asked long ago.
//
// A few of those that have only a name go before all others, so that the measure can say what they are
// worth a day before their turn comes.
import type { FileTitle } from '../search-index/fill-file.ts';
import { yearByte } from '../search-index/facts.ts';
import type { NextQuestion } from './answer.ts';
import { isNameAlone, type TmdbQuestion } from './question.ts';

export const RANKS = [
  ...(['sample', 'recent', 'unconfirmed', 'others', 'widened', 'nameAlone', 'again'] as const),
] as const;
type Rank = (typeof RANKS)[number];
/** For the log: the answers of each of them, and those of these that say something of the title. */
export type RankCounts = Record<`${Rank}Asked` | `${Rank}Found`, number>;

export interface PlannedQuestion {
  readonly key: string;
  readonly question: TmdbQuestion;
  /** When `question` finds nothing: by the name, after a number that isn't confirmed. */
  readonly otherwise?: TmdbQuestion;
  readonly why: NextQuestion['why'];
  readonly rank: Rank;
  /** The lowest first, in a rank. */
  readonly order: number;
}

/** One category a year from then on (ADR-0024 §1.2). */
const RECENT_FROM = yearByte(2020);

/**
 * One in 64, whichever they are: a key is a hash, in letters of base 64 (cache.ts). The newest ones, or
 * any others of a kind, would say nothing of the rest.
 */
const isSample = (key: string): boolean => key.startsWith('A');

/** More than any `addedAt`: those without a region are who this is for (OD-34). */
const ARABIC_FIRST = 1e14;

/** `questions`: all that can be asked about the title, `next` being one of them. */
export function plannedOf(
  { item, own, listed }: FileTitle,
  questions: readonly TmdbQuestion[],
  { question, why, askedDaysAgo = 0 }: NextQuestion,
  key: string,
): PlannedQuestion {
  // A name alone has its own turn.
  const [otherwise] = questions
    .slice(questions.indexOf(question) + 1)
    .filter((one) => !isNameAlone(one));
  const planned = { key, question, why, ...(otherwise && { otherwise }) };
  if (why === 'again') return { ...planned, rank: 'again', order: -askedDaysAgo };
  const order = -(item.addedAt ?? 0);
  const arabicFirst = listed.said.groups.includes('ar') ? order - ARABIC_FIRST : order;
  if (isNameAlone(question)) {
    return { ...planned, rank: isSample(key) ? 'sample' : 'nameAlone', order: arabicFirst };
  }
  if (own.years >= RECENT_FROM) return { ...planned, rank: 'recent', order };
  if (why === 'widened') return { ...planned, rank: why, order: arabicFirst };
  return { ...planned, rank: why === 'unconfirmed' ? why : 'others', order };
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
