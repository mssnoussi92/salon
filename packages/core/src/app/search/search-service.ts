// Search while its screen is open (CORE-16; DESIGN.md §2 to §6; US-37; US-69): the text and its pause,
// one question to each account, one list that keeps still, and the line that says how far it went.
// ./account-search.ts asks one account, ./index-search.ts the companion, ./account-indexes.ts builds;
// the rules are in ./cards.ts and ./coverage.ts. Main thread.
//
// - A search is an `Asked`. One whose signal has aborted is over: whatever still answers it is
//   dropped, so an older answer never shows over a newer one.
// - What the screen gets changes at most once for each account that answers, and each kind is merged
//   in a task of its own: a slow TV draws between two.
// - Logs carry counts, codes and times: no text, no title, no account (rule 12).
import {
  CATALOGUE_KINDS,
  foldWords,
  toAppError,
  type AccountId,
  type AppError,
  type CatalogueKind,
} from '../../domain/index.ts';
import { writable, type Unsubscribe } from '../../ports/index.ts';
import { createAccountSearch, type AccountAnswer, type Searched } from './account-search.ts';
import { joinsCopies } from '../sources/taking-part.ts';
import { cardsOf, onlyWith, placed } from './cards.ts';
import { coverageOf, scopeLineOf } from './coverage.ts';
import { createIndexSearch, type IndexSearch } from './index-search.ts';
import { SEARCH_LIMITS } from './limits.ts';
import type {
  ScopeLine,
  SearchCard,
  SearchLimits,
  SearchService,
  SearchServiceDeps,
  SearchView,
  SearchVisit,
} from './types.ts';

type OfKinds<T> = Record<CatalogueKind, T>;

const noop = (): void => undefined;
const NOTHING: SearchView = { query: '', cards: { live: [], movie: [], series: [] }, busy: false };
const NONE_HELD: Readonly<OfKinds<number>> = { live: 0, movie: 0, series: 0 };

const ofKinds = <T>(give: (kind: CatalogueKind) => T): OfKinds<T> => ({
  live: give('live'),
  movie: give('movie'),
  series: give('series'),
});

/** One search of all the accounts. */
interface Asked {
  readonly text: string;
  readonly stop: AbortController;
  /** `Clock.monotonic`. */
  readonly at: number;
  /** The accounts' answers. Those to the same text asked before stay until the new ones are there. */
  readonly answers: Map<AccountId, AccountAnswer>;
  readonly errors: Map<AccountId, AppError>;
  /** Who hasn't answered yet. */
  readonly waiting: Set<AccountId>;
  /** `togetherMs` is over since they were asked together: what is there shows. */
  isLate: boolean;
  /** Something has come that the cards don't have. */
  hasNews: boolean;
  isMerging: boolean;
}

const isRunning = (asked: Asked | undefined): asked is Asked =>
  asked !== undefined && !asked.stop.signal.aborted;

const sameLine = (a: ScopeLine | null, b: ScopeLine | null): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

function openVisit(
  deps: SearchServiceDeps,
  limits: SearchLimits,
  index: IndexSearch,
  again: SearchView | undefined,
): SearchVisit {
  const { view, live, indexes, clock, log } = deps;
  const shown = writable<SearchView>(NOTHING);
  const line = writable<ScopeLine | null>(null, sameLine);
  const over = new AbortController();
  const accounts = createAccountSearch(deps, limits, index, over.signal);

  const joins = joinsCopies(view);
  /** Who is searched, in the accounts' order, and what tells one such list from another. */
  let searched: readonly Searched[] = [];
  let searchedKey = '';
  /** The field's text as it is asked; '' without a word. */
  let field = '';
  let asked: Asked | undefined;
  /** The accounts that couldn't answer, logged once until they do. */
  const leftOut = new Set<AccountId>();
  let held = NONE_HELD;
  /** The opened categories being made ready, until a text is asked. */
  let preparing = new AbortController();
  /** The indexes being opened ahead, until a text is asked: each account's once in a visit. */
  const opening = new AbortController();
  const openedAhead = new Set<AccountId>();
  let stopPause: Unsubscribe = noop;
  let stopTogether: Unsubscribe = noop;
  let stopLine: Unsubscribe = noop;

  const textOf = (typed: string): string => {
    const text = typed.trim().slice(0, limits.maxQueryLength);
    return foldWords(text).length === 0 ? '' : text;
  };
  const setBusy = (): void => {
    shown.update((now) => ({ query: now.query, cards: now.cards, busy: true }));
  };
  const nextTask = (): Promise<void> => new Promise((resolve) => void clock.after(0, resolve));

  // --- Who is searched, and how far -------------------------------------------------------------

  /** Under All accounts those that take part, else the account in use, whatever its state. */
  function whoNow(): Searched[] {
    const inUse = deps.accounts.get().find((one) => one.isActive)?.id;
    const ids = view.together.get() ? view.takingPart.get() : inUse === undefined ? [] : [inUse];
    return ids.flatMap((id): Searched[] => {
      const account = deps.account(id);
      if (account === undefined) return [];
      // The others' channels only where Live TV shows them too (US-66 AC2).
      const hasLive = id === inUse || live.enabled.get();
      return [{ account, kinds: CATALOGUE_KINDS.filter((kind) => kind !== 'live' || hasLive) }];
    });
  }

  function updateLine(): void {
    stopLine();
    const plan = indexes.plan.get();
    const now = clock.now();
    const said = scopeLineOf(
      searched.map(({ account: { id: accountId } }) => {
        const planned = plan.find((one) => one.accountId === accountId);
        const facts = {
          available: indexes.available.get(),
          unanswered: index.isUnanswered(accountId),
          ref: indexes.refOf(accountId),
          phase: planned?.phase,
          restsUntil: planned?.restsUntil,
        };
        return { accountId, coverage: coverageOf(facts, now, limits) };
      }),
    );
    line.set(said);
    // "In about a minute" is the one that time alone makes untrue.
    stopLine = said?.say === 'soon' ? clock.after(limits.pollMs, updateLine) : noop;
  }

  // --- Asking -----------------------------------------------------------------------------------

  function askOne(mine: Asked, who: Searched): void {
    const { id } = who.account;
    mine.waiting.add(id);
    accounts.ask(who, mine.text, mine.stop.signal).then(
      (answer) => {
        if (!isRunning(mine)) return;
        mine.waiting.delete(id);
        leftOut.delete(id);
        mine.errors.delete(id);
        mine.answers.set(id, answer);
        mine.hasNews = true;
        askTheIndexed();
        settle(mine);
      },
      (caught: unknown) => {
        if (!isRunning(mine)) return;
        mine.waiting.delete(id);
        const error = toAppError(caught, 'search');
        mine.errors.set(id, error);
        if (!leftOut.has(id)) log.warn('search: an account was left out', { code: error.code });
        leftOut.add(id);
        settle(mine);
      },
    );
  }

  /** An account that had no index has one now: it is asked again, whole (DESIGN.md §2). */
  function askTheIndexed(): void {
    const mine = asked;
    if (!isRunning(mine)) return;
    const again = searched.filter(
      ({ account: { id } }) => !mine.waiting.has(id) && accounts.wantsIndex(id) && index.has(id),
    );
    if (again.length === 0) return;
    // After an answer that was whole, they are waited for together, as the first time.
    if (!shown.get().busy) waitTogether(mine);
    setBusy();
    for (const who of again) askOne(mine, who);
  }

  /** What is there shows once all have answered, or after `togetherMs` (DESIGN.md §5). */
  function waitTogether(mine: Asked): void {
    stopTogether();
    mine.isLate = false;
    stopTogether = clock.after(limits.togetherMs, () => {
      mine.isLate = true;
      settle(mine);
    });
  }

  /** Asks every account. `before`: the last search, whose answers stay if its text is the same. */
  function ask(text: string, before?: Asked): void {
    stopPause();
    preparing.abort();
    opening.abort();
    asked?.stop.abort();
    if (shown.get().query !== text) held = NONE_HELD;
    const mine: Asked = {
      text,
      stop: new AbortController(),
      at: clock.monotonic(),
      answers: new Map(before?.text === text ? before.answers : []),
      errors: new Map(),
      waiting: new Set(),
      isLate: false,
      hasNews: searched.length === 0,
      isMerging: false,
    };
    asked = mine;
    setBusy();
    for (const who of searched) askOne(mine, who);
    waitTogether(mine);
    settle(mine);
  }

  function prepare(): void {
    preparing.abort();
    preparing = new AbortController();
    // What fails here fails again, and is said, when a text is asked.
    for (const who of searched) accounts.prepare(who, preparing.signal).catch(noop);
    openAhead();
  }

  /** The indexes are in the companion's memory before the first letter: twenty take it half a second. */
  function openAhead(): void {
    for (const { account } of searched) {
      const { id } = account;
      if (opening.signal.aborted || openedAhead.has(id) || !index.has(id)) continue;
      openedAhead.add(id);
      // A companion that is away ends it, without a word: a search says so, and asks again.
      index.open(id, opening.signal).catch(() => {
        opening.abort();
      });
    }
  }

  /** The accounts or their choices have changed: nothing found before is kept. */
  function startOver(): void {
    held = NONE_HELD;
    if (isRunning(asked)) ask(asked.text);
    else prepare();
  }

  // --- Showing ----------------------------------------------------------------------------------

  /**
   * Cards found before, without the copies that aren't searched any more or that their library hides
   * now (US-37 AC6, US-69 AC5): those of `again` may be of other accounts and other choices.
   */
  function stillShown(kind: CatalogueKind, cards: readonly SearchCard[]): readonly SearchCard[] {
    const found = cards.flatMap(({ sources }) => sources);
    const left = new Set(searched.flatMap((who) => accounts.stillShown(who, kind, found)));
    return onlyWith(cards, (source) => left.has(source));
  }

  /** An account has answered or failed, or the others have waited long enough for it. */
  function settle(mine: Asked): void {
    const isDone = mine.waiting.size === 0;
    if (!isRunning(mine) || mine.isMerging || !(isDone || mine.isLate)) return;
    if (mine.hasNews) void merge(mine);
    else if (isDone) {
      const { query, cards } = shown.get();
      done(mine, { query, cards: ofKinds((kind) => stillShown(kind, cards[kind])) });
    }
  }

  /** Everybody has answered, or failed: the cards before stay when all have, and the view says so. */
  function done(mine: Asked, { query, cards }: Pick<SearchView, 'query' | 'cards'>): void {
    stopTogether();
    const failures = searched.flatMap(({ account }) => mine.errors.get(account.id) ?? []);
    const error = failures.length === searched.length ? failures[0] : undefined;
    shown.set({ query, cards, busy: false, ...(error === undefined ? {} : { error }) });
    log.info('search: answered', {
      ms: Math.round(clock.monotonic() - mine.at),
      accounts: searched.length,
      failed: failures.length,
      live: cards.live.length,
      movie: cards.movie.length,
      series: cards.series.length,
    });
  }

  async function merge(mine: Asked): Promise<void> {
    mine.isMerging = true;
    const best: OfKinds<readonly SearchCard[]> = { ...NOTHING.cards };
    while (mine.hasNews) {
      mine.hasNews = false;
      const answers = searched.flatMap(({ account }) => mine.answers.get(account.id) ?? []);
      for (const kind of CATALOGUE_KINDS) {
        await nextTask();
        if (!isRunning(mine)) return;
        // Channels as Live TV has them, films and series as the view has them (DESIGN.md §6).
        const together = kind === 'live' ? live.enabled.get() : joins.get();
        const found = answers.map((answer) => answer[kind]);
        best[kind] = cardsOf(kind, found, { together, limit: limits.perKind });
      }
    }
    mine.isMerging = false;
    const now = shown.get();
    if (now.query === mine.text) {
      const staying = ofKinds((kind) => stillShown(kind, now.cards[kind].slice(0, held[kind])));
      held = ofKinds((kind) => staying[kind].length);
      for (const kind of CATALOGUE_KINDS) {
        best[kind] = placed(staying[kind], best[kind], held[kind], limits.perKind);
      }
    }
    const next = { query: mine.text, cards: best };
    if (mine.waiting.size === 0) done(mine, next);
    else shown.set({ ...next, busy: true });
  }

  // --- What changes meanwhile -------------------------------------------------------------------

  /** Reads who is searched, and tells the builds. False when that is who was. */
  function readAccounts(): boolean {
    const next = whoNow();
    // A switch leaves nobody in use for a moment: the next one is on its way.
    if (next.length === 0 && searched.length > 0) return false;
    const facts = next.map(({ account: { id, sourceKey }, kinds }) => [id, sourceKey, kinds]);
    const key = JSON.stringify([view.together.get(), live.enabled.get(), facts]);
    if (key === searchedKey) return false;
    searchedKey = key;
    searched = next;
    accounts.forget();
    indexes.follow(searched.map(({ account }) => account.id));
    updateLine();
    return true;
  }
  function followAccounts(): void {
    if (readAccounts()) startOver();
  }
  function followIndexes(): void {
    updateLine();
    openAhead();
    askTheIndexed();
  }

  readAccounts();
  if (again === undefined || again.query === '') prepare();
  else {
    // The focus comes back on one of its cards: they are there at once, and all of them stay.
    const cards = ofKinds((kind) => stillShown(kind, again.cards[kind]));
    held = ofKinds((kind) => cards[kind].length);
    field = again.query;
    shown.set({ query: field, cards, busy: false });
    ask(field);
  }
  const stops = [
    deps.accounts.subscribe(followAccounts),
    view.together.subscribe(followAccounts),
    live.enabled.subscribe(followAccounts),
    deps.languages.onChanged(startOver),
    indexes.available.subscribe(followIndexes),
    indexes.plan.subscribe(followIndexes),
    index.silence.subscribe(followIndexes),
  ];

  return {
    view: { get: () => shown.get(), subscribe: (listener) => shown.subscribe(listener) },
    line: { get: () => line.get(), subscribe: (listener) => line.subscribe(listener) },

    type(typed) {
      if (over.signal.aborted) return;
      const text = textOf(typed);
      field = text;
      stopPause();
      // The same words ("quill " after "quill") are being asked, or answered, already.
      if (isRunning(asked) && asked.text === text) return;
      asked?.stop.abort();
      if (text === '') {
        held = NONE_HELD;
        shown.set(NOTHING);
        return;
      }
      stopPause = clock.after(limits.pauseMs, () => ask(text, asked));
    },

    submit() {
      if (over.signal.aborted || field === '') return;
      accounts.retry();
      ask(field, asked);
    },

    hold(kind, count) {
      held = { ...held, [kind]: count };
    },

    close() {
      if (over.signal.aborted) return;
      over.abort();
      for (const stop of [...stops, stopPause, stopTogether, stopLine]) stop();
      preparing.abort();
      opening.abort();
      asked?.stop.abort();
      indexes.leave();
    },
  };
}

export function createSearchService(deps: SearchServiceDeps): SearchService {
  const limits: SearchLimits = { ...SEARCH_LIMITS, ...deps.limits };
  const index = createIndexSearch(deps, limits);
  let visit: SearchVisit | undefined;
  return {
    open(again) {
      visit?.close();
      visit = openVisit(deps, limits, index, again);
      return visit;
    },
    dispose() {
      visit?.close();
      index.dispose();
    },
  };
}
