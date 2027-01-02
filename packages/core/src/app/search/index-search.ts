// The searches the companion answers (CORE-16; DESIGN.md §2, steps 6 to 8; US-37 AC2, AC5): whether an
// account can be asked for, and what a refusal or a silence means for it and for the others. One for
// the service's life: a companion that is away is away for the next visit too.
//
// Logs carry a code and a status: never the query, whose index it was, or its ID (rule 12).
import { toAppError, type AccountId, type AppError, type IndexId } from '../../domain/index.ts';
import { writable, type ReadableStore } from '../../ports/index.ts';
import type { SearchRequest, SearchResults } from '../../ports/index.ts';
import { createTurns } from '../sources/turns.ts';
import type { AccountIndexes, SearchLimits, SearchServiceDeps } from './types.ts';

/** What the companion's silence leaves (`CoverageFacts.unanswered`). */
interface Silence {
  /** It didn't answer a moment ago: nobody asks it for `companionAwayMs`. */
  readonly isAway: boolean;
  /** Whose last search it didn't answer, or refused. */
  readonly accounts: ReadonlySet<AccountId>;
}

export interface IndexSearch {
  /** The account has an index, and the companion may be asked. */
  has(id: AccountId): boolean;
  /**
   * `no-index` and `unanswered`: the account's opened categories have to answer. Never rejects; what
   * it says once `signal` has aborted means nothing.
   */
  search(
    id: AccountId,
    request: SearchRequest,
    signal: AbortSignal,
  ): Promise<SearchResults | 'no-index' | 'unanswered'>;
  /** Has the companion open the account's index, for the searches to come. Rejects when it is away. */
  open(id: AccountId, signal: AbortSignal): Promise<void>;
  isUnanswered(id: AccountId): boolean;
  /** Changes when `isUnanswered` or `has` may have, on the companion's side. */
  readonly silence: ReadableStore<Silence>;
  dispose(): void;
}

/** Finds nothing, and the index is open then. */
const NO_TEXT: SearchRequest = {
  q: '',
  kinds: [],
  excludeCategoryIds: {},
  includeAdultItems: false,
  limitPerKind: 1,
};

/** Nothing that searches is there: no answer, or Caddy's in its place. Any other is the account's. */
const isGoneAway = ({ httpStatus }: AppError): boolean =>
  httpStatus === undefined || httpStatus === 502 || httpStatus === 504;

/** Search's (`AccountIndexes`), or the finder's (title-index.ts). */
interface IndexSearchDeps extends Pick<SearchServiceDeps, 'index' | 'clock' | 'log'> {
  readonly indexes: Pick<AccountIndexes, 'refOf' | 'gone'> & {
    readonly available: Pick<AccountIndexes['available'], 'get'>;
  };
}

export function createIndexSearch(
  { indexes, index, clock, log }: IndexSearchDeps,
  limits: SearchLimits,
): IndexSearch {
  const turns = createTurns(limits.accountsAtOnce, () => false);
  // Of their own: a text aborts them, and the turns they still have then are not its accounts'.
  const openings = createTurns(limits.accountsAtOnce, () => false);
  const silence = writable<Silence>({ isAway: false, accounts: new Set() });
  let stopWaiting = (): void => undefined;

  function note(id: AccountId, isAnswered: boolean): void {
    const { isAway, accounts } = silence.get();
    if (accounts.has(id) !== isAnswered) return;
    const others = [...accounts].filter((one) => one !== id);
    silence.set({ isAway, accounts: new Set(isAnswered ? others : [...others, id]) });
  }

  function goAway(): void {
    if (silence.get().isAway) return;
    silence.update(({ accounts }) => ({ isAway: true, accounts }));
    stopWaiting = clock.after(limits.companionAwayMs, () => {
      silence.update(({ accounts }) => ({ isAway: false, accounts }));
    });
  }

  function failed(id: AccountId, indexId: IndexId, error: AppError): 'no-index' | 'unanswered' {
    const { code, httpStatus: status } = error;
    if (status === 404) {
      note(id, true);
      indexes.gone(id, indexId);
      return 'no-index';
    }
    // Once, until it answers this account again.
    if (!silence.get().accounts.has(id))
      log.warn('search: no answer from an index', { code, status });
    note(id, false);
    if (isGoneAway(error)) goAway();
    return 'unanswered';
  }

  return {
    has: (id) => indexes.available.get() && !silence.get().isAway && indexes.refOf(id) !== null,

    async search(id, request, signal) {
      const ref = indexes.available.get() ? indexes.refOf(id) : null;
      if (ref === null) return 'no-index';
      let answer: SearchResults | 'no-index' | 'unanswered' = 'unanswered';
      await turns.run(id, signal, async () => {
        // The one before may just have waited for nothing.
        if (silence.get().isAway) {
          note(id, false);
          return;
        }
        try {
          answer = await index.search(ref.indexId, request, signal);
          note(id, true);
        } catch (caught) {
          if (!signal.aborted) answer = failed(id, ref.indexId, toAppError(caught, 'search'));
        }
      });
      return answer;
    },

    async open(id, signal) {
      const ref = indexes.refOf(id);
      if (ref === null) return;
      await openings.run(id, signal, async () => {
        try {
          await index.search(ref.indexId, NO_TEXT, signal);
        } catch (caught) {
          // A refusal is about this account, and a text finds it out.
          if (isGoneAway(toAppError(caught, 'search'))) throw caught;
        }
      });
    },

    isUnanswered(id) {
      const { isAway, accounts } = silence.get();
      return isAway || (accounts.has(id) && indexes.refOf(id) !== null);
    },

    silence,
    dispose: () => stopWaiting(),
  };
}
