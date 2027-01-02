// One question of the rail by language and by year put to each account once (US-74; ADR-0024 §6.1): who
// is asked, who shares another's answer, and who joins by the names of its lists. Main thread.
//
// - A few questions at once over all the rounds (`Turns`), each once its account's lists are known.
// - After one silence nobody else is asked in the round: all the indexes are on one server.
import type { AccountId } from '../../../domain/index.ts';
import type { RailWhere } from './places.ts';
import type { Drawn, Said } from './rows.ts';
import type { ShelfQuestions } from './shelf-questions.ts';
import type { OriginFilters } from './types.ts';

/**
 * `wait`: its lists aren't known yet. `soon`: what its library shows is being read. `names`: it has no
 * list. `nobody`: they can't be known.
 */
export type Standing = 'wait' | 'soon' | 'ask' | 'names' | 'nobody';

/** How many questions are on their way, over all the rounds of a kind. */
export interface Turns {
  isFree(): boolean;
  take(): void;
  /** Gives it back, and the rounds that wait for one go on. */
  give(): void;
  /** Called when one is free. */
  wait(goOn: () => void): () => void;
}

export function createTurns(atOnce: number): Turns {
  let taken = 0;
  const waiting = new Set<() => void>();
  return {
    isFree: () => taken < atOnce,
    take: () => void (taken += 1),
    give() {
      taken -= 1;
      for (const goOn of [...waiting]) goOn();
    },
    wait(goOn) {
      waiting.add(goOn);
      return () => void waiting.delete(goOn);
    },
  };
}

export interface RoundDeps {
  readonly questions: Pick<ShelfQuestions, 'known' | 'basisOf' | 'askedFor' | 'ask'>;
  /** In the accounts' order. */
  readonly ids: readonly AccountId[];
  readonly filters: OriginFilters;
  readonly where: RailWhere;
  readonly standingOf: (id: AccountId) => Standing;
  readonly turns: Turns;
  /** What was said before stands in for an answer. */
  readonly usesKept: boolean;
  /** Somebody has said something. */
  readonly changed: () => void;
}

export interface Round extends Drawn {
  /** Goes on with those that can be asked now. */
  goOn(): void;
  /** All have said what they have. */
  isDone(): boolean;
  /** Nobody is being asked, nor can be: the others' lists aren't known yet. */
  isIdle(): boolean;
  /** Somebody was asked in vain, and nobody has answered. */
  isAway(): boolean;
  /** Somebody has answered a question of this round. */
  hasHeard(): boolean;
  /** Those whose answer is one from before. */
  readonly fromBefore: ReadonlySet<AccountId>;
  /** What an answer depends on has changed since: what its library shows. */
  isOutdated(): boolean;
  stop(): void;
}

export const isHeld = (said: Said | undefined): said is Exclude<Said, string> =>
  typeof said === 'object';

export function createRound(deps: RoundDeps): Round {
  const { questions, ids, where, standingOf, turns } = deps;
  const controller = new AbortController();
  const { signal } = controller;
  const answers = new Map<AccountId, Said>();
  /** In the accounts' order; made again after an answer. */
  let inOrder: ReadonlyMap<AccountId, Said> | undefined;
  const left = new Set(ids);
  const asking = new Set<AccountId>();
  const bases = new Map<AccountId, string | undefined>();
  const fromBefore = new Set<AccountId>();
  let wasSilent = false;
  let hasFailed = false;
  let hasHeard = false;

  function say(id: AccountId, said: Said): void {
    left.delete(id);
    answers.set(id, said);
    inOrder = undefined;
  }

  const canBeAsked = (id: AccountId): boolean =>
    !wasSilent && standingOf(id) === 'ask' && questions.basisOf(id) !== undefined;
  const isOnItsWay = (id: AccountId): boolean => asking.has(id) || (left.has(id) && canBeAsked(id));

  /** What needs no question; undefined: it has to be asked, or waited for. */
  function saidNow(id: AccountId): Said | undefined {
    const basis = questions.basisOf(id);
    const kept = deps.usesKept ? questions.known(id, where) : undefined;
    if (kept !== undefined) {
      fromBefore.add(id);
      bases.set(id, basis);
      return kept;
    }
    const standing = standingOf(id);
    if (standing === 'wait' || standing === 'soon') return undefined;
    if (standing !== 'ask') return standing;
    if (!canBeAsked(id)) return 'names';
    const another = questions.askedFor(id, ids);
    const theirs = another === id ? undefined : answers.get(another);
    if (!isHeld(theirs)) return undefined;
    bases.set(id, basis);
    return theirs;
  }

  async function ask(id: AccountId): Promise<void> {
    turns.take();
    asking.add(id);
    bases.set(id, questions.basisOf(id));
    const answer = await questions.ask(id, where, signal);
    asking.delete(id);
    if (!signal.aborted) {
      wasSilent ||= answer === 'away';
      hasFailed ||= answer === 'failed';
      hasHeard ||= answer !== 'away' && answer !== 'failed';
      say(id, typeof answer === 'string' ? 'names' : answer);
    }
    turns.give();
    if (!signal.aborted) deps.changed();
  }

  function goOn(): void {
    if (signal.aborted) return;
    // One that answers may answer for another that was passed over.
    for (let before = -1; before !== left.size;) {
      before = left.size;
      for (const id of left) {
        const said = asking.has(id) ? undefined : saidNow(id);
        if (said !== undefined) say(id, said);
      }
    }
    for (const id of left) {
      if (!turns.isFree()) return;
      if (asking.has(id) || !canBeAsked(id)) continue;
      const another = questions.askedFor(id, ids);
      if (another === id || !isOnItsWay(another)) void ask(id);
    }
  }
  const stopWaiting = turns.wait(goOn);

  return {
    filters: deps.filters,
    where,
    get said() {
      inOrder ??= new Map(
        ids.flatMap((id): [AccountId, Said][] => {
          const said = answers.get(id);
          return said === undefined ? [] : [[id, said]];
        }),
      );
      return inOrder;
    },
    fromBefore,
    goOn,
    isDone: () => left.size === 0,
    isIdle: () => [...left].every((id) => !asking.has(id) && standingOf(id) === 'wait'),
    isAway: () => (wasSilent || hasFailed) && ![...answers.values()].some(isHeld),
    hasHeard: () => hasHeard,
    isOutdated: () => [...bases].some(([id, basis]) => questions.basisOf(id) !== basis),
    stop() {
      stopWaiting();
      controller.abort();
    },
  };
}
