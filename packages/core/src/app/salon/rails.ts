// Salon's rail of one kind while the accounts answer (US-72; ADR-0024 §2, §7): who is asked and when,
// what is kept, and when the rail settles. Which entries there are is ./entries.ts's. Main thread.
//
// - What it reads: the category list of each account that takes part (one, when the household chose one
//   account), in the accounts' turns, under a `lookup` hold; never a list's items (AGENTS.md rule 5).
// - Names that the device kept come first. Each account is asked once with a short limit
//   (`LoadOpts.answerWithinMs`): a kept list answers at once whatever its age, and an account that is
//   down gives its turn back, so the four turns never wait for the dead while others have their names
//   here. Only then are the old lists read again behind, and the silent accounts with the usual retries.
// - So a second start has its order at once, all accounts together. A very first one has the entries of
//   whoever answers, each in its place of the table, for `railSettlesAfterMs` from the first drawing.
//   What comes later joins the entries there are; an entry that it alone brings waits for the next
//   opening, and `waiting` names its account.
// - Settled is the visit's own: the section and the player's list have one each, over the same lists.
// - By whose choices: each account's library (../sources/account-categories.ts). While these are being
//   read, the account stays as it was, or isn't there: nothing shows by the defaults.
// - Logs carry codes and kinds: never an AccountId, a nickname, a host or a name.
import {
  DEFAULT_CONTENT_LANGUAGES,
  type AccountId,
  type AppError,
  type CatalogueKind,
  type Category,
  type ErrorCode,
  type FilmYear,
  type LibraryKey,
  type SalonCategoryId,
  type SourceKey,
} from '../../domain/index.ts';
import type { Cached, LoadOpts } from '../../data/index.ts';
import { writable, type ReadableStore, type Unsubscribe } from '../../ports/index.ts';
import { failAs } from '../accounts/rules.ts';
import { askedAccounts } from '../smart/household.ts';
import { createAccountCategoryLists } from '../sources/account-categories.ts';
import type { AccountCategories } from '../sources/grouping.ts';
import type { AccountsView, GroupedListsDeps } from '../sources/types.ts';
import type { SalonChoicesSetting } from './choices.ts';
import { arrangeRail, entriesOf, type SalonAccount } from './entries.ts';
import { SALON_READING } from './limits.ts';
import type {
  ReadingLimits,
  SalonRail,
  SalonRails,
  SalonRailState,
  SalonRailVisit,
} from './types.ts';

export interface SalonRailsDeps extends Pick<
  GroupedListsDeps,
  'pool' | 'data' | 'accounts' | 'languages' | 'turns' | 'account' | 'clock' | 'log' | 'rules'
> {
  /** Who takes part, and whether the household chose one account alone (US-69). */
  readonly view: Pick<AccountsView, 'together' | 'takingPart'>;
  readonly choices: Pick<SalonChoicesSetting, 'value'>;
  /** This year: the home server's clock when it is known, because a TV's can be years off. */
  readonly year: () => FilmYear;
  readonly limits?: Partial<ReadingLimits>;
}

/** What an account that was only given a short time is asked again after. */
const MAY_ANSWER_LATER: readonly ErrorCode[] = ['PROVIDER_UNREACHABLE', 'PROVIDER_DOWN'];

const NO_CATEGORIES: readonly Category[] = [];

/** A visit, and what it does when something changes behind it. */
interface Visit extends SalonRailVisit {
  /** Who is asked has changed: its entries are decided again. */
  restart(): void;
  redraw(): void;
}

/** Nothing to draw again. */
const isSameRail = (a: SalonRail, b: SalonRail): boolean => {
  const [one, other] = [entriesOf(a), entriesOf(b)];
  return (
    a.settled === b.settled &&
    one.length === other.length &&
    one.every((entry, at) => entry === other[at]) &&
    a.waiting.join() === b.waiting.join() &&
    a.notes.length === b.notes.length &&
    a.notes.every(({ error }, at) => error === b.notes[at]?.error)
  );
};

export function createSalonRails(kind: CatalogueKind, deps: SalonRailsDeps): SalonRails {
  const { data, view, languages, turns, choices, clock, log } = deps;
  const limits = { ...SALON_READING, ...deps.limits };
  const lists = createAccountCategoryLists(kind, deps);
  /** The server that each account's list was read from: a replaced account's is another one's. */
  const readFrom = new Map<AccountId, SourceKey>();
  const asked: ReadableStore<readonly AccountId[]> = askedAccounts(deps);
  const visits = new Set<Visit>();
  /** The last code logged for an account that was left out: once until it answers. */
  const logged = new Map<AccountId, ErrorCode>();

  const serverOf = (id: AccountId): SourceKey | undefined => deps.account(id)?.sourceKey;
  const tellAll = (what: 'restart' | 'redraw'): void => {
    // One that an earlier listener of this change closed isn't called (ports/store.ts).
    for (const visit of [...visits]) if (visits.has(visit)) visit[what]();
  };

  // --- What the accounts have said --------------------------------------------------------------
  const madeOf = new WeakMap<AccountCategories, SalonAccount>();
  /** The account as it was last judged, for as long as its library's choices are read again. */
  const seen = new Map<AccountId, SalonAccount>();
  const awaited = new Set<LibraryKey>();

  /** Draws again once the library's choices are read: a first read is no change to `onChanged`. */
  function redrawOnceRead(libraryKey: LibraryKey): void {
    if (awaited.has(libraryKey)) return;
    awaited.add(libraryKey);
    void languages
      .of(libraryKey)
      .ready()
      .then(() => {
        awaited.delete(libraryKey);
        tellAll('redraw');
      });
  }

  /** The account's lists by what its library shows now; undefined: nothing is known of it. */
  function known(id: AccountId): SalonAccount | undefined {
    const libraryKey = deps.account(id)?.libraryKey;
    if (libraryKey === undefined || readFrom.get(id) !== serverOf(id)) return undefined;
    const { loaded, selection } = languages.of(libraryKey).state.get();
    if (!loaded) {
      redrawOnceRead(libraryKey);
      const before = seen.get(id);
      return before?.libraryKey === libraryKey ? before : undefined;
    }
    const said = lists.judged(id);
    if (said === undefined) return undefined;
    let account = madeOf.get(said);
    if (account === undefined) {
      account = { ...said, shows: selection ?? DEFAULT_CONTENT_LANGUAGES };
      madeOf.set(said, account);
    }
    seen.set(id, account);
    return account;
  }

  /** Reads an account in its turn. Undefined: aborted. */
  async function read(
    id: AccountId,
    load: LoadOpts & { readonly signal: AbortSignal },
  ): Promise<Cached<Category[]> | AppError | undefined> {
    const from = serverOf(id);
    let answer: Cached<Category[]> | AppError | undefined;
    await turns.run(id, load.signal, async () => {
      try {
        const list = await lists.read(id, load);
        if (load.signal.aborted) return;
        if (from !== undefined) readFrom.set(id, from);
        logged.delete(id);
        answer = list;
      } catch (caught) {
        if (!load.signal.aborted) answer = failAs(caught, 'load-categories').error;
      }
    });
    return answer;
  }

  function logFailure(id: AccountId, { code, op }: AppError): void {
    if (logged.get(id) === code) return;
    logged.set(id, code);
    log.warn('Salon’s rail: an account was left out', { code, op, kind });
  }

  // --- Changes, while a rail is open ------------------------------------------------------------
  const following = new Map<AccountId, Unsubscribe>();
  let stops: readonly Unsubscribe[] = [];
  let behind = new AbortController();

  /** A newer list has taken the place of the one that was read: it is in the device's cache. */
  async function readAgain(id: AccountId): Promise<void> {
    const answer = await read(id, { signal: behind.signal });
    if (answer !== undefined && 'data' in answer) tellAll('redraw');
  }

  function follow(): void {
    const ids = visits.size === 0 ? [] : asked.get();
    for (const [id, stop] of following) {
      if (ids.includes(id)) continue;
      stop();
      following.delete(id);
    }
    for (const id of ids) {
      if (following.has(id)) continue;
      const stop = data.catalogue(id).onRevalidated(({ ref, changed }) => {
        if (changed && ref.store === 'categories' && ref.kind === kind) void readAgain(id);
      });
      following.set(id, stop);
    }
  }

  /** Who is asked, each on its server, in order. */
  const whoIsAsked = (): readonly string[] =>
    asked.get().map((id) => `${id} ${serverOf(id) ?? ''}`);
  let askedBefore: readonly string[] = [];

  /** Forgets the lists of the accounts that left. All that take part are kept beside one alone. */
  function keep(): void {
    lists.keep([...view.takingPart.get(), ...asked.get()]);
    for (const id of [...seen.keys()]) if (lists.last(id) === undefined) seen.delete(id);
    askedBefore = whoIsAsked();
  }

  function accountsChanged(): void {
    const before = askedBefore;
    const now = whoIsAsked();
    if (now.join() === before.join()) return;
    keep();
    follow();
    // The same ones in another order: another is in use, and its lists come first in each entry.
    const isSameSet = now.length === before.length && now.every((one) => before.includes(one));
    tellAll(isSameSet ? 'redraw' : 'restart');
  }

  function enter(visit: Visit): void {
    visits.add(visit);
    if (visits.size > 1) return;
    keep();
    behind = new AbortController();
    const redraw = (): void => tellAll('redraw');
    stops = [
      asked.subscribe(accountsChanged),
      // A replaced account keeps its ID.
      deps.accounts.subscribe(accountsChanged),
      languages.onChanged(redraw),
      choices.value.subscribe(redraw),
    ];
    follow();
  }

  function leave(visit: Visit): void {
    if (!visits.delete(visit) || visits.size > 0) return;
    behind.abort();
    for (const stop of stops) stop();
    stops = [];
    follow();
  }

  // --- One visit --------------------------------------------------------------------------------
  function visitOf(opened: SalonCategoryId | null): Visit {
    const state = writable<SalonRailState>({ s: 'loading' });
    const year = deps.year();
    let open = opened;
    let controller = new AbortController();
    /** Asked for the last time in vain, and nothing of it was kept. */
    const failed = new Map<AccountId, AppError>();
    let rail: SalonRail | undefined;
    let isSettled = false;
    let stopSettling: Unsubscribe | undefined;
    let stopDrawing: Unsubscribe | undefined;

    /** Nobody is waited for: all have answered, their names were read, or they have failed. */
    const isAllIn = (ids: readonly AccountId[]): boolean =>
      ids.every((id) => {
        const account = known(id);
        if (account === undefined) return failed.has(id);
        return account.categories.every(({ category }) => category.about !== undefined);
      });

    function draw(): void {
      stopDrawing?.();
      stopDrawing = undefined;
      const ids = asked.get();
      const accounts = ids.flatMap((id) => known(id) ?? []);
      const [first] = ids;
      if (accounts.length === 0 && first !== undefined) {
        rail = undefined;
        const error = ids.every((id) => failed.has(id)) ? failed.get(first) : undefined;
        if (error !== undefined) state.set({ s: 'failed', accountId: first, error });
        else if (state.get().s !== 'loading') state.set({ s: 'loading' });
        return;
      }
      const { late, ...entries } = arrangeRail(accounts, {
        kind,
        choices: choices.value.get(),
        year,
        open,
        before: rail,
        isSettled,
      });
      if (!isSettled) {
        if (isAllIn(ids)) settle();
        else stopSettling ??= clock.after(limits.railSettlesAfterMs, settleNow);
      }
      const isKnown = (id: AccountId): boolean =>
        accounts.some(({ accountId }) => accountId === id);
      const next: SalonRail = {
        ...entries,
        settled: isSettled,
        notes: ids.flatMap((accountId) => {
          const error = isKnown(accountId) ? undefined : failed.get(accountId);
          return error === undefined ? [] : [{ accountId, error }];
        }),
        waiting: ids.filter((id) => late.includes(id) || (!isKnown(id) && !failed.has(id))),
      };
      if (rail !== undefined && isSameRail(rail, next)) return;
      rail = next;
      state.set({ s: 'ready', rail });
    }

    function settle(): void {
      isSettled = true;
      stopSettling?.();
      stopSettling = undefined;
    }

    function settleNow(): void {
      // What has answered since the last drawing is in it.
      draw();
      settle();
      draw();
    }

    /** Several answers at once are one drawing: 22 accounts can have their names on the device. */
    function drawSoon(): void {
      if (!isSettled && isAllIn(asked.get())) draw();
      else stopDrawing ??= clock.after(limits.drawEveryMs, draw);
    }

    async function ask(id: AccountId, load: LoadOpts, isLast: boolean): Promise<boolean> {
      const { signal } = controller;
      const answer = await read(id, { ...load, signal });
      if (answer === undefined || signal.aborted) return false;
      if ('data' in answer) {
        failed.delete(id);
        drawSoon();
        return !isLast && answer.stale;
      }
      if (!isLast && MAY_ANSWER_LATER.includes(answer.code)) return true;
      logFailure(id, answer);
      failed.set(id, answer);
      drawSoon();
      return false;
    }

    async function askAll(): Promise<void> {
      // Those of whom something is on the rail already can wait.
      const ids = [...asked.get()].sort(
        (a, b) => Number(known(a) !== undefined) - Number(known(b) !== undefined),
      );
      const { signal } = controller;
      const short = { answerWithinMs: limits.firstAnswerMs };
      const again = await Promise.all(ids.map((id) => ask(id, short, false)));
      if (signal.aborted) return;
      await Promise.all(ids.filter((_, at) => again[at]).map((id) => ask(id, {}, true)));
    }

    function start(): void {
      controller.abort();
      controller = new AbortController();
      failed.clear();
      stopSettling?.();
      stopSettling = undefined;
      isSettled = false;
      draw();
      void askAll();
    }

    const visit: Visit = {
      state,
      restart: start,
      redraw: draw,
      hold(id) {
        if (id === open || !visits.has(visit)) return;
        open = id;
        draw();
      },
      retry() {
        if (!visits.has(visit)) return;
        const ids = [...failed.keys()];
        failed.clear();
        draw();
        for (const id of ids) void ask(id, {}, true);
      },
      close() {
        leave(visit);
        controller.abort();
        stopSettling?.();
        stopDrawing?.();
      },
    };
    enter(visit);
    start();
    return visit;
  }

  return {
    kind,
    open: (open = null) => visitOf(open),
    categories: (id) =>
      readFrom.get(id) === serverOf(id) ? (lists.last(id)?.data ?? NO_CATEGORIES) : NO_CATEGORIES,
    dispose() {
      for (const visit of [...visits]) visit.close();
    },
  };
}
