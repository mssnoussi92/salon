// One account's index asked for its shelves (US-74; ADR-0024 §6.1), and what it said, kept in memory for
// the service's life: nothing of the film database is on the device's disk (ADR-0024 §9). Main thread.
//
// - A kept answer holds for that account on that server, that index, and what its library shows now. What
//   the film database has changed since isn't seen from here: each opening asks again, behind.
// - Accounts of one server whose shelves were equal have the same lists, and are asked as one from then on.
// - Logs carry codes and counts: no filter, no account, no index (rule 12).
import {
  fail,
  toAppError,
  type AccountId,
  type Category,
  type IndexId,
  type SmartKind,
} from '../../../domain/index.ts';
import type { CompanionClient, ShelvesRequest } from '../../../ports/index.ts';
import type { ContentLanguageState } from '../../languages/types.ts';
import type { AccountIndexes, IndexRef } from '../../search/types.ts';
import { isSameIndex } from '../../smart/account-titles.ts';
import { leftOutByOrigin } from '../questions.ts';
import { createSameLists } from '../same-lists.ts';
import type { SalonRailsDeps } from '../rails.ts';
import type { SalonRails } from '../types.ts';
import { heldByIndex, type Held } from './held.ts';
import type { RailWhere } from './places.ts';

export interface ShelfQuestionsDeps extends Pick<
  SalonRailsDeps,
  'account' | 'languages' | 'clock' | 'log'
> {
  readonly rail: Pick<SalonRails, 'categories'>;
  readonly indexes: Pick<AccountIndexes, 'refOf'>;
  readonly capabilities: CompanionClient['capabilities'];
  readonly index: Pick<CompanionClient['index'], 'shelves'>;
  /** Its host or its user name was replaced since (`AccountServices.replacedSince`). */
  readonly replacedSince: (id: AccountId, at: number) => boolean;
  /** Known otherwise to have the same lists (`IndexEntries.haveSameLists`). */
  readonly haveSameLists?: (a: AccountId, b: AccountId) => boolean;
  readonly answerMs: number;
  readonly keptForMs: number;
}

/**
 * `none`: this index has none to give. `away`: nobody answers, or not now: no use to ask for others.
 * `failed`: it answered with a fault of its own.
 */
type ShelfAnswer = Held | 'none' | 'away' | 'failed';

export interface ShelfQuestions {
  /** It has an index, the companion has the route, and it didn't say that it has no shelves. */
  hasIndex(id: AccountId): boolean;
  /** What it said to this question, while that still holds. */
  known(id: AccountId, where: RailWhere): Held | undefined;
  /** The same for who won't ask that index: not for long while the film database is going through it. */
  sure(id: AccountId, where: RailWhere): Held | undefined;
  /**
   * What its answers depend on: another text when it has to be asked again. Undefined: it can't be asked,
   * without an index or while its library's choices aren't known.
   */
  basisOf(id: AccountId): string | undefined;
  /** The one of `ids` that is asked for this account too: itself, or one with the same lists. */
  askedFor(id: AccountId, ids: readonly AccountId[]): AccountId;
  /** Two accounts whose shelves were equal have the same lists. */
  haveSameLists(a: AccountId, b: AccountId): boolean;
  /** The film database had been through its index, when it last answered. */
  isSorted(id: AccountId): boolean;
  /** Never rejects, but once `signal` has aborted what it gives means nothing. */
  ask(id: AccountId, where: RailWhere, signal: AbortSignal): Promise<ShelfAnswer>;
}

interface Kept {
  readonly basis: string;
  readonly held: Held;
  readonly at: number;
}

/** Questions whose answers are kept: those of a few filters that were tried. */
const QUESTIONS_KEPT = 8;
/** What an index that isn't sorted yet has nothing of may be there some minutes later. */
const SURE_FOR_MS = 10 * 60_000;

/** Nothing of ours is there: no answer, or the web server's in its place. */
const isNobody = (status: number | undefined): boolean =>
  status === undefined || status === 502 || status === 504;

export function createShelfQuestions(kind: SmartKind, deps: ShelfQuestionsDeps): ShelfQuestions {
  const { rail, account, languages, indexes, clock, log } = deps;
  /** By the question, the one asked last at the end; then by account. */
  const answers = new Map<string, Map<AccountId, Kept>>();
  /** The index of each account that answered 404. */
  const lacking = new Map<AccountId, IndexRef>();
  /** Who was sorted by the film database, when it last said. */
  const sorted = new Set<AccountId>();
  const same = createSameLists({
    categories: rail.categories,
    server: (id) => account(id)?.sourceKey,
    replacedSince: deps.replacedSince,
    clock,
    keptForMs: deps.keptForMs,
  });

  const choicesOf = (id: AccountId): ContentLanguageState | undefined => {
    const libraryKey = account(id)?.libraryKey;
    const state = libraryKey && languages.of(libraryKey).state.get();
    return state?.loaded === true ? state : undefined;
  };
  function refOf(id: AccountId): IndexRef | null {
    if (deps.capabilities.get()?.features.titleOrigins !== true) return null;
    const ref = indexes.refOf(id);
    return ref !== null && isSameIndex(lacking.get(id), ref) ? null : ref;
  }

  type Shown = Omit<ShelvesRequest, 'kind' | 'where'>;
  interface ShownBy {
    readonly of: readonly Category[];
    readonly by: ContentLanguageState;
    readonly shown: Shown;
    /** The same as a text, to compare. */
    readonly text: string;
  }
  const shownOf = new Map<AccountId, ShownBy>();
  /** What the household hides, and the adult lists, which have an entry of their own. */
  function shownBy(id: AccountId, by: ContentLanguageState): ShownBy {
    const of = rail.categories(id);
    const before = shownOf.get(id);
    if (before?.of === of && before.by === by) return before;
    const shown: Shown = {
      excludeCategoryIds: leftOutByOrigin(kind, by, of),
      includeAdultItems: false,
      ...(by.showAdult ? { countMarkedAdult: true } : {}),
    };
    const now: ShownBy = { of, by, shown, text: JSON.stringify(shown) };
    shownOf.set(id, now);
    return now;
  }

  /** Undefined: it can't be asked now. */
  function basis(id: AccountId): string | undefined {
    const ref = refOf(id);
    const choices = choicesOf(id);
    const one = account(id);
    if (ref === null || choices === undefined || one === undefined) return undefined;
    const from = [one.sourceKey, one.libraryKey, ref.indexId, String(ref.builtAt)];
    return [...from, shownBy(id, choices).text].join(' ');
  }

  function keptOf(id: AccountId, where: RailWhere): Kept | undefined {
    const kept = answers.get(JSON.stringify(where))?.get(id);
    return kept?.basis === basis(id) ? kept : undefined;
  }

  function keep(id: AccountId, where: RailWhere, kept: Kept): void {
    const key = JSON.stringify(where);
    const to = answers.get(key) ?? new Map<AccountId, Kept>();
    answers.delete(key);
    answers.set(key, to.set(id, kept));
    for (const oldest of answers.keys()) if (answers.size > QUESTIONS_KEPT) answers.delete(oldest);
  }

  async function asked(indexId: IndexId, request: ShelvesRequest, signal: AbortSignal) {
    const stop = new AbortController();
    const abort = (): void => {
      stop.abort();
    };
    signal.addEventListener('abort', abort);
    const stopWaiting = clock.after(deps.answerMs, abort);
    const silent = new Promise<never>((_, reject) => {
      stop.signal.addEventListener('abort', () => {
        reject(fail('COMPANION_UNAVAILABLE', 'search'));
      });
    });
    try {
      return await Promise.race([deps.index.shelves(indexId, request, stop.signal), silent]);
    } finally {
      stopWaiting();
      signal.removeEventListener('abort', abort);
    }
  }

  return {
    hasIndex: (id) => refOf(id) !== null,
    basisOf: basis,

    known: (id, where) => keptOf(id, where)?.held,
    sure(id, where) {
      const { held, at } = keptOf(id, where) ?? {};
      const isSure = held?.isSorted === true || clock.monotonic() - (at ?? 0) < SURE_FOR_MS;
      return isSure ? held : undefined;
    },

    askedFor(id, ids) {
      const choices = choicesOf(id);
      if (choices === undefined) return id;
      const { text } = shownBy(id, choices);
      const those = ids.filter((one) => {
        const theirs = one === id ? choices : choicesOf(one);
        const isSame =
          one === id ||
          same.compare(one, id) === 'same' ||
          (same.areCandidates(one, id) && deps.haveSameLists?.(one, id) === true);
        return (
          isSame &&
          theirs !== undefined &&
          refOf(one) !== null &&
          shownBy(one, theirs).text === text
        );
      });
      // One that the film database has been through answers better for all.
      return those.find((one) => sorted.has(one)) ?? those[0] ?? id;
    },

    haveSameLists: (a, b) => same.compare(a, b) === 'same',
    isSorted: (id) => sorted.has(id),

    async ask(id, where, signal) {
      const ref = refOf(id);
      const choices = choicesOf(id);
      const from = basis(id);
      if (ref === null || choices === undefined || from === undefined) return 'none';
      const request: ShelvesRequest = { kind, where, ...shownBy(id, choices).shown };
      try {
        const said = await asked(ref.indexId, request, signal);
        if (signal.aborted) return 'away';
        // Equal shelves of one question, with their numbers: the same lists. Nothing found says nothing.
        const text = JSON.stringify([said.isSorted, said.shelves, said.languages]);
        const proof = said.shelves.length === 0 ? [] : [{ id: '', name: text }];
        same.note(id, JSON.stringify(request), proof);
        if (said.isSorted) sorted.add(id);
        else sorted.delete(id);
        const held = heldByIndex(said);
        keep(id, where, { basis: from, held, at: clock.monotonic() });
        return held;
      } catch (caught) {
        if (signal.aborted) return 'away';
        const { code, httpStatus: status, retryAfterMs } = toAppError(caught, 'search');
        if (status === 404) lacking.set(id, ref);
        log.warn('Salon’s rail by language: an index gave no shelves', { code, status, kind });
        if (isNobody(status) || retryAfterMs !== undefined) return 'away';
        return status === 404 ? 'none' : 'failed';
      }
    },
  };
}
