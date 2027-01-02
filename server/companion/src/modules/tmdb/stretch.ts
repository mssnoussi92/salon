// A stretch of a pass (CMP-06; US-73 AC1 to AC5; docs/briefs/CMP-06.md §5, "When"): an hour at most.
// It opens the cache, puts what it knows into the index files, asks TMDB about what is left, saves the
// cache, and puts the new answers into the files. passes.ts says when one starts, and what follows.
//
// Since CMP-08 every film and series is asked about, also one whose provider says all: where it was made
// is in no provider's list.
//
// Without a key nothing is asked, and the rest is the same: that is how the oldest facts go.
import { originOf, type IndexId, type SmartKind } from '@salon/core/domain';
import type { Clock } from '@salon/core/ports';
import { SOURCE_HOST } from '@salon/core/search';
import {
  fillIndexFile,
  type FillEnd,
  type Filling,
  type LackCounts,
  type FileTitle,
  noLackCounts,
} from '../search-index/fill-file.ts';
import type { FileProblem } from '../search-index/types.ts';
import type { Unbroken } from '../search-index/worker-end.ts';
import { agreed, answerTo } from './answer.ts';
import { keyOf, openTmdbCache } from './cache.ts';
import { GAP_MS, pause, type TmdbClient, type TmdbFailure } from './client.ts';
import { checkGenres } from './genres.ts';
import { countedRating, lookUp, type TmdbFacts } from './look-up.ts';
import { isNight } from './night.ts';
import {
  createPlan,
  plannedOf,
  RANKS,
  type Plan,
  type PlannedQuestion,
  type RankCounts,
} from './plan.ts';
import { questionsOf, type TmdbQuestion } from './question.ts';
import { scoreOf } from './score.ts';

const STRETCH_MS = 60 * 60_000;
/** What a stretch can ask at the most. */
const MOST_QUESTIONS = STRETCH_MS / GAP_MS;

/** In a row, whatever they are: then TMDB, or the way to it, has something. */
const MOST_FAILURES = 5;
/** Between a failure and the next request, so that a router that starts again isn't five failures. */
export const AFTER_FAILURE_MS = 10_000;
/** A longer wait than this is none for a worker: its memory goes, and the pass starts again after. */
const LONGEST_PAUSE_MS = 60_000;

export interface StretchOrder {
  /** The folder of the index files. */
  readonly dir: string;
  /** In this order: the one just built first. */
  readonly indexes: readonly IndexId[];
  readonly cacheFile: string;
  /** Once a night at most. */
  readonly checkGenres: boolean;
  /** Of this pass so far: the keys (cache.ts) of what failed, never asked again in it. */
  readonly failed: readonly string[];
  readonly failuresInRow: number;
  /** The last of them, when TMDB said to wait each time. */
  readonly waitsInRow: number;
}

type StretchWhy =
  /** Nothing is left to ask, now. */
  | 'done'
  /** The hour is over, or all that a stretch can hold was asked. */
  | 'hour'
  /** TMDB asked for a long wait. */
  | 'wait'
  /** Five in a row: the way to TMDB may be cut. */
  | 'failures'
  /** Five in a row, and each of them was TMDB's word to wait. */
  | 'limited'
  | 'refused'
  /** The cache can't be saved: whatever is asked is lost. */
  | 'disk'
  | 'stopped';

/** For the log: numbers, never a title. `asked` and `matched` are also there by rank (plan.ts). */
export interface StretchCounts extends LackCounts, RankCounts {
  readonly files: number;
  readonly written: number;
  /** Made before the numbers were in the files: left for their next build. */
  withoutNumbers: number;
  requests: number;
  /** Of the answers, as they came. */
  kb: number;
  asked: number;
  byNumber: number;
  /** Of these, the number was the title's own. */
  ownNumber: number;
  byTitle: number;
  matched: number;
  /** By title: nothing sure, because TMDB has more than one that it may be. */
  several: number;
  /** By title: those that took more than one search: in French, another page, in another spelling. */
  secondLanguage: number;
  /** By title: films asked about once more, for their countries. */
  forCountry: number;
  /** By title, because TMDB doesn't confirm the provider's number; then those of them that were found. */
  afterNumber: number;
  foundAfterNumber: number;
  failed: number;
  left: number;
  genresUnknown?: number;
  genresChanged?: number;
}

export interface StretchEnd {
  readonly why: StretchWhy;
  /** What is left of the wait that TMDB asked for, whatever ended the stretch. */
  readonly waitMs?: number;
  readonly failed: readonly string[];
  readonly failuresInRow: number;
  readonly waitsInRow: number;
  readonly counts: StretchCounts;
}

export interface FilledFile {
  readonly indexId: IndexId;
  readonly builtAt: number;
  readonly filledAt: number | undefined;
}

export interface StretchDeps {
  /** Absent: there is no key, or it isn't the time to ask. */
  readonly client?: TmdbClient | undefined;
  readonly clock: Clock;
  readonly unbroken: Unbroken;
  readonly signal: AbortSignal;
  /** The file written again stands beside the index's. Resolves once it has its place. */
  readonly onFilled: (file: FilledFile) => Promise<void>;
  readonly onProblem: (indexId: IndexId, problem: FileProblem) => void;
}

const noRankCounts = (): RankCounts =>
  Object.fromEntries(
    RANKS.flatMap((rank) => [`${rank}Asked`, `${rank}Found`].map((name) => [name, 0])),
  ) as RankCounts;

const fillingOf = (kind: SmartKind, facts: TmdbFacts): Filling => ({
  genres: facts.genres,
  years: facts.year,
  ratings: countedRating(facts),
  origin: originOf(facts.language, facts.countries),
  score: scoreOf(kind, facts),
  film: facts.tmdbId,
});

/** The host in a name was the provider's own (`hostHider`): such a name says nothing of a film. */
const isAskable = ({ item, isAdult }: FileTitle): boolean =>
  !isAdult && !item.name.includes(SOURCE_HOST) && !item.title.includes(SOURCE_HOST);

export async function runStretch(order: StretchOrder, deps: StretchDeps): Promise<StretchEnd> {
  const { clock, client, signal, unbroken } = deps;
  const from = clock.monotonic();
  const failed = new Set(order.failed);
  let { failuresInRow, waitsInRow } = order;
  /** TMDB's own word, on the clock that never goes back. */
  let notBefore = -Infinity;
  const written = new Set<IndexId>();
  const counts = {
    ...noLackCounts(),
    ...noRankCounts(),
    withoutNumbers: 0,
    requests: 0,
    kb: 0,
    asked: 0,
    byNumber: 0,
    ownNumber: 0,
    byTitle: 0,
    matched: 0,
    several: 0,
    secondLanguage: 0,
    forCountry: 0,
    afterNumber: 0,
    foundAfterNumber: 0,
    failed: 0,
    left: 0,
  } as Omit<StretchCounts, 'files' | 'written'>;

  const now = (): number => clock.now();
  const cache = await openTmdbCache(order.cacheFile, now);

  /** Each file, with what the cache knows; what it doesn't know goes into the plan. */
  async function look(plan?: Plan): Promise<void> {
    const isAgainTime = isNight(now());
    const known = (title: FileTitle): Filling | undefined => {
      if (!isAskable(title)) return undefined;
      const questions = questionsOf(title.item, title.categoryTags, title.listed);
      const { facts, next } = answerTo(questions, cache);
      if (plan !== undefined && next !== undefined && (next.why !== 'again' || isAgainTime)) {
        const key = keyOf(next.question);
        if (!failed.has(key)) plan.add(plannedOf(title, questions, next, key));
      }
      return facts && fillingOf(title.item.kind as SmartKind, facts);
    };
    const ofAll = noLackCounts();
    counts.withoutNumbers = 0;
    for (const indexId of order.indexes) {
      const { dir } = order;
      const end = await fillIndexFile({ dir, indexId, now, unbroken, signal, known });
      if (end === 'stopped') return;
      if (end.ok) await onLooked(indexId, end.value, ofAll);
      else deps.onProblem(indexId, end.error);
    }
    Object.assign(counts, ofAll);
  }

  async function onLooked(indexId: IndexId, end: FillEnd, ofAll: LackCounts): Promise<void> {
    if (!end.hasNumbers) counts.withoutNumbers += 1;
    for (const name of Object.keys(ofAll) as (keyof LackCounts)[]) ofAll[name] += end.counts[name];
    if (end.written === undefined) return;
    written.add(indexId);
    const { filledAt } = end.written;
    await deps.onFilled({ indexId, builtAt: end.builtAt, filledAt });
  }

  /** Why nothing more is asked after this one, or undefined. */
  async function onFailure(failure: TmdbFailure): Promise<StretchWhy | undefined> {
    if (failure.code === 'stopped') return 'stopped';
    if (failure.code === 'refused') return 'refused';
    counts.failed += 1;
    failuresInRow += 1;
    waitsInRow = failure.code === 'limited' ? waitsInRow + 1 : 0;
    const wait = failure.code === 'limited' ? failure.waitMs : 0;
    // Before anything ends the stretch: the next one has another client, which knows of no wait.
    if (wait > 0) notBefore = clock.monotonic() + wait;
    if (failuresInRow >= MOST_FAILURES) {
      return waitsInRow >= MOST_FAILURES ? 'limited' : 'failures';
    }
    if (wait > LONGEST_PAUSE_MS) return 'wait';
    await pause(clock, Math.max(AFTER_FAILURE_MS, wait), signal);
    return undefined;
  }

  /** One answer, kept; the failure that there was in its place, or why nothing more is asked. */
  async function askAbout(
    client: TmdbClient,
    question: TmdbQuestion,
    rank: PlannedQuestion['rank'],
  ): Promise<{ readonly facts: TmdbFacts | null } | { readonly why: StretchWhy | undefined }> {
    let searches = 0;
    let others = 0;
    const counting: Pick<TmdbClient, 'get'> = {
      get(path, params, until) {
        if (path.startsWith('search/')) searches += 1;
        else others += 1;
        return client.get(path, params, until);
      },
    };
    const answer = await lookUp(counting, question, signal);
    if (!answer.ok) {
      const why = await onFailure(answer.error);
      if (why !== 'stopped' && why !== 'refused') failed.add(keyOf(question));
      return { why };
    }
    failuresInRow = 0;
    waitsInRow = 0;
    const said = answer.value;
    cache.set(question, said);
    const facts = said === 'several' ? null : agreed(question, said);
    if (said === 'several') counts.several += 1;
    const isByNumber = 'number' in question.by;
    counts.asked += 1;
    counts[`${rank}Asked`] += 1;
    counts[isByNumber ? 'byNumber' : 'byTitle'] += 1;
    if (facts !== null) {
      counts.matched += 1;
      counts[`${rank}Found`] += 1;
      if (isByNumber) counts.ownNumber += 1;
    }
    if (searches > 1) counts.secondLanguage += 1;
    if (!isByNumber && others > 0) counts.forCountry += 1;
    return { facts };
  }

  /** A copy of the title without a number, or with a wrong one, may have asked it in this stretch. */
  const isToAsk = (question: TmdbQuestion): boolean =>
    answerTo([question], cache).next !== undefined && !failed.has(keyOf(question));

  /** By the number, then at once by the name when that finds nothing: else a stretch more would. */
  async function askOne(
    client: TmdbClient,
    { question, otherwise, why, rank }: PlannedQuestion,
  ): Promise<StretchWhy | undefined> {
    if (!isToAsk(question)) return undefined;
    let isAfterNumber = why === 'unconfirmed' && !('number' in question.by);
    let answer = await askAbout(client, question, rank);
    if ('why' in answer) return answer.why;
    if (answer.facts === null && otherwise !== undefined && isToAsk(otherwise)) {
      if (signal.aborted) return 'stopped';
      isAfterNumber = true;
      answer = await askAbout(client, otherwise, rank);
      if ('why' in answer) return answer.why;
    }
    if (isAfterNumber) counts.afterNumber += 1;
    if (isAfterNumber && answer.facts !== null) counts.foundAfterNumber += 1;
    return undefined;
  }

  async function askAll(client: TmdbClient, plan: Plan): Promise<StretchWhy> {
    const { questions, isCut } = plan.done();
    counts.left = questions.length;
    if (order.checkGenres && questions.length > 0) {
      const check = await checkGenres(client, signal);
      if (check.ok) {
        counts.genresUnknown = check.value.unknown;
        counts.genresChanged = check.value.changed;
      } else {
        const why = await onFailure(check.error);
        if (why !== undefined) return why;
      }
    }
    for (const one of questions) {
      if (signal.aborted) return 'stopped';
      if (clock.monotonic() - from >= STRETCH_MS) return 'hour';
      // The morning is there: what was asked long ago waits for the next night.
      if (one.rank === 'again' && !isNight(now())) return 'done';
      const why = await askOne(client, one);
      counts.left -= 1;
      if (why !== undefined) return why;
    }
    return isCut ? 'hour' : 'done';
  }

  const plan = client && createPlan(MOST_QUESTIONS);
  await look(plan);
  let why: StretchWhy = 'done';
  if (signal.aborted) why = 'stopped';
  else if (client !== undefined && plan !== undefined) why = await askAll(client, plan);
  if (client !== undefined) {
    const { requests, bytes } = client.sent();
    Object.assign(counts, { requests, kb: Math.round(bytes / 1024) });
  }
  try {
    // Each time: that is what takes the oldest answers off the disk.
    await cache.save();
  } catch {
    why = 'disk';
  }
  // What a stop leaves out, the next stretch puts in first of all.
  if (counts.matched > 0 && !signal.aborted) await look();
  const waitMs = Math.ceil(notBefore - clock.monotonic());
  return {
    why,
    ...(waitMs > 0 ? { waitMs } : {}),
    failed: [...failed],
    ...{ failuresInRow, waitsInRow },
    counts: { ...counts, files: order.indexes.length, written: written.size },
  };
}
