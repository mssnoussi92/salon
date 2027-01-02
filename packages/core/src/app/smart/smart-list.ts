// The smart category that is open (US-64; DESIGN.md §5, §6), and what the indexes give for an entry of
// Salon's own list (US-72; ../salon/entry-titles.ts) and for an actor (US-75; ../people/actor.ts): each
// account's pages, asked for as far as the grid needs, as one list of cards that keeps still, and kept
// for a Back. ./merge.ts has the order,
// ./account-titles.ts asks one account, the search's AccountIndexes asks for builds. Main thread.
//
// - One request at a time for an account. What the person leaves is aborted, and an answer that comes
//   all the same is dropped: its signal has aborted.
// - An account that gives nothing keeps what it gave, is named in the line, and stops nobody.
// - One that joins is asked beside the others, who keep what they gave and aren't asked again.
// - Logs carry counts, codes and times: no filter, no entry, no title, no account (rule 12).
import {
  toAppError,
  type Account,
  type AccountId,
  type AppError,
  type ItemKey,
} from '../../domain/index.ts';
import { writable, type ReadableStore, type Unsubscribe } from '../../ports/index.ts';
import { onlyWith } from '../search/cards.ts';
import { coverageOf, scopeLineOf } from '../search/coverage.ts';
import { SEARCH_LIMITS } from '../search/limits.ts';
import type { IndexRef, ScopeLine } from '../search/types.ts';
import { keyCopies, type KeyedCopy } from '../sources/cards/join.ts';
import type { TitleCard } from '../sources/cards/types.ts';
import type { AccountItem } from '../sources/types.ts';
import {
  isSameIndex,
  type AccountPage,
  type AccountTitles,
  type AskedAccount,
} from './account-titles.ts';
import { addedAt, mergeSteps, type MergedCards, type MergeOptions } from './merge.ts';
import type { AccountCount, SmartCards, SmartPages, SmartTitlesDeps, SmartVisit } from './types.ts';

export interface SmartListDeps {
  readonly deps: Pick<
    SmartTitlesDeps,
    'view' | 'accounts' | 'account' | 'languages' | 'indexes' | 'clock' | 'log'
  >;
  readonly pages: SmartPages;
  readonly titles: Pick<AccountTitles, 'isThere' | 'refOf' | 'lacksFilters'>;
  /** Whose titles, in the accounts' order. */
  readonly asked: ReadableStore<readonly AccountId[]>;
  /** One of them, asked what the list is about. */
  readonly of: (account: Account) => AskedAccount;
  /** What `of` would ask it now, when that can change by itself: who is asked something else begins anew. */
  readonly questionOf?: (id: AccountId) => string;
  /** The totals of the first pages, for who draws the rail. */
  readonly answered?: (totals: readonly AccountCount[]) => void;
  readonly serverOf?: MergeOptions['serverOf'];
  /**
   * The first cards that keep their places even while nobody is among them, so that an account that
   * comes late moves none on the first screen (US-72). Absent: none.
   */
  readonly keep?: number;
  /**
   * An actor's page (US-75): no card that was shown moves, and what comes late goes after them all
   * (`MergeOptions.lateLast`). An account is late `togetherMs` after the first answer, not after the
   * question: they all wait for what the film database says of the actor, once. One that fails hasn't
   * answered.
   */
  readonly lateLast?: boolean;
  /**
   * Once there are cards, the accounts that answer within this are put in together: to join the pages of
   * 22 accounts takes 20 ms and more, at each answer. Absent: each at once.
   */
  readonly drawEveryMs?: number;
  /** After each drawing, also one that changes no card: who lacks may be another (`SmartList.lacking`). */
  readonly onDrawn?: () => void;
}

export interface SmartList {
  /** Opens it, or opens it again as it was left. The visit before does nothing any more. */
  open(): SmartVisit;
  /** What the accounts are asked has changed: each is asked again, as when what a library shows does. */
  askAgain(): void;
  /** The accounts that haven't given all that the list needs: they failed, or have no index. */
  lacking(): readonly AccountId[];
  /** Those of them that are on their way no more. */
  failed(): readonly AccountId[];
  /** The films that wait (`MergedCards.above`). */
  above(): readonly TitleCard[];
  /** An account that hasn't answered yet would still be shown with the others. */
  waits(): boolean;
  /** Lets everything go. */
  drop(): void;
}

/** What one account gives. */
interface Part {
  readonly account: Account;
  readonly asked: AskedAccount;
  /** `SmartListDeps.questionOf`, when it was made. */
  readonly question: string | undefined;
  /** Newest first; after a change those of before, until its new first page is there. */
  copies: readonly KeyedCopy[];
  /** Those it had before its first page was asked again: one that didn't change stays the same object. */
  before: ReadonlyMap<ItemKey, KeyedCopy>;
  /** Where its next page starts: the titles it gave, the hidden ones too. */
  at: number;
  /** For the filter; undefined until its first page is there. */
  total: number | undefined;
  /** The index that gave the first page; null: it has none that answers. */
  ref: IndexRef | null;
  isAsking: boolean;
  /** It was being asked when the list was closed. */
  isCut: boolean;
  /** It hasn't answered for `SmartPages.answerMs`. */
  isSlow: boolean;
  error: AppError | undefined;
}

/** The pages being put together, a slice at a time: what they were when it began. */
interface Join {
  readonly steps: ReturnType<typeof mergeSteps>;
  readonly giving: readonly Part[];
  /** Their pages were on their way: what comes after is another join's. */
  readonly wereAsked: ReadonlySet<Part>;
  readonly wanted: number;
  readonly held: number;
  /** It puts every card in its place (`SmartVisit.settle`). */
  readonly settles: boolean;
  /** Something has come or changed since: they are put together again after it. */
  again: boolean;
  stopNext: Unsubscribe;
}

type Ready = Extract<SmartCards, { s: 'ready' }>;

const LOADING: SmartCards = { s: 'loading' };
const PREPARING: SmartCards = { s: 'preparing' };
/** The page draws and takes keys at least this often while the pages are put together. */
const JOIN_SLICE_MS = 25;
const noop = (): void => undefined;

const sameList = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length === b.length && a.every((one, at) => one === b[at]);
const sameLine = (a: ScopeLine | null, b: ScopeLine | null): boolean =>
  JSON.stringify(a) === JSON.stringify(b);
function sameState(a: SmartCards, b: SmartCards): boolean {
  if (a.s === 'ready' && b.s === 'ready') {
    return a.waiting === b.waiting && a.end === b.end && sameList(a.cards, b.cards);
  }
  return a.s === 'failed' && b.s === 'failed' ? a.error === b.error : a.s === b.s;
}

/** Its first page is on its way. */
const isBeginning = ({ isAsking, at }: Part): boolean => isAsking && at === 0;
/** Its index has others for the filter, and it can be asked. */
const hasLeft = ({ error, ref, at, total = 0 }: Part): boolean =>
  error === undefined && ref !== null && at < total;

export function createSmartList({
  deps,
  pages,
  titles,
  asked: inOrder,
  of,
  questionOf,
  answered,
  serverOf,
  lateLast = false,
  keep = lateLast ? Infinity : 0,
  drawEveryMs,
  onDrawn,
}: SmartListDeps): SmartList {
  const { view, accounts, indexes, clock, log } = deps;
  const state = writable(LOADING, sameState);
  const line = writable<ScopeLine | null>(null, sameLine);

  let parts: readonly Part[] = [];
  /** Which accounts they are, and whether their copies are one card. */
  let partsKey = '';
  let together = false;
  /** What a library shows has changed since they were asked. */
  let isOld = true;

  let shown: readonly TitleCard[] = [];
  let waiting = 0;
  let above: readonly TitleCard[] = [];
  let end: Ready['end'] = 'more';
  let held = 0;
  /** The most cards that the grid has shown: scrolling back takes none away. */
  let needed = 0;

  /** The visit that is open. */
  let current: object | null = null;
  let stops: readonly Unsubscribe[] = [];
  let stopLine: Unsubscribe = noop;
  /** It has stayed on screen: builds are asked for, and the line can say when. */
  let hasStayed = false;
  /** The questions that are open. */
  let round = new AbortController();
  /** Answers wait to be put in (`drawEveryMs`). */
  let stopPutting: Unsubscribe | undefined;
  /** The join that is on its way, over more than one slice. */
  let joining: Join | undefined;
  /** One was stopped, so what has come isn't among the cards. */
  let isBehind = false;
  /** Every card is to take its place, and none has yet: what they need is on its way. */
  let isToSettle = false;
  /** `togetherMs` is over since the accounts were asked together, or the first of them answered. */
  let isLate = true;
  /** It is running. */
  let isCounting = false;
  /** When a first page was asked; undefined once the log has said how long they took. */
  let askedAt: number | undefined;
  /** What puts a copy in order, when it isn't its day (`AccountPage.values`). */
  const values = new WeakMap<AccountItem, number>();
  const orderBy = (copy: AccountItem): number => values.get(copy) ?? addedAt(copy.item);
  /** The accounts that didn't answer, logged once until they do. */
  const leftOut = new Set<AccountId>();

  // --- What the grid draws ----------------------------------------------------------------------

  function show(): void {
    const now = clock.now();
    const plan = indexes.plan.get();
    const covered = parts.map(({ account: { id: accountId }, error, isSlow }) => {
      const planned = plan.find((one) => one.accountId === accountId);
      const facts = {
        available: titles.isThere(),
        unanswered: error !== undefined || isSlow,
        ref: titles.refOf(accountId),
        phase: planned?.phase,
        restsUntil: planned?.restsUntil,
      };
      return { accountId, coverage: coverageOf(facts, now, SEARCH_LIMITS) };
    });
    const said = hasStayed ? scopeLineOf(covered) : null;
    line.set(said);
    stopLine();
    // "In about a minute" is the one that time alone makes untrue.
    stopLine = said?.say === 'soon' ? clock.after(SEARCH_LIMITS.pollMs, show) : noop;

    const isAsking = joining !== undefined || parts.some((one) => one.isAsking);
    const error = parts.find((one) => one.error !== undefined)?.error;
    const hasAnswer = parts.some(({ total }) => total !== undefined);
    // Before the list has stayed, nobody has asked for the index of an account that has none.
    const isUnsaid = !hasStayed && parts.some((one) => one.ref === null && one.error === undefined);
    if (shown.length > 0 || (hasAnswer && !isAsking)) {
      state.set({ s: 'ready', cards: shown, waiting, end });
    } else if (parts.length === 0 || isAsking || isUnsaid) {
      state.set(LOADING);
    } else if (covered.some(({ coverage }) => coverage.at === 'soon')) {
      state.set(PREPARING);
    } else {
      state.set({ s: 'failed', ...(error === undefined ? {} : { error }) });
    }
    onDrawn?.();
  }

  /** Cards that may be shown: `ahead` at a time, so a grid that scrolls isn't merged at every row. */
  const wantedNow = (): number =>
    Math.min(pages.maxCards, pages.ahead * (1 + Math.ceil(needed / pages.ahead)));

  /** A card that has the same copies as before is the same object: the grid draws nothing again. */
  function sameCards(cards: readonly TitleCard[]): readonly TitleCard[] {
    const before = new Map(shown.map((card) => [card.key, card]));
    return cards.map((card) => {
      const was = before.get(card.key);
      return was !== undefined && sameList(was.sources, card.sources) ? was : card;
    });
  }

  /** Cards that may not move: those up to the last one on screen, and the first `kept`. */
  const stillNow = (kept: number): number => Math.min(shown.length, Math.max(held, kept));
  /** Its cards weren't put in: who settled a list with `lateLast` is still owed that. */
  const owe = ({ settles }: Join): void => {
    isToSettle ||= settles && lateLast;
  };

  /**
   * The accounts' pages as one list, and the pages it still needs asked for: at once when that is
   * short, else in slices. Until it is whole, the cards of before show.
   */
  function update(): void {
    // At first the accounts are shown together (DESIGN.md §6).
    if (!isLate && parts.some(isBeginning)) {
      // Without `lateLast` the first cards stay where they are, whenever the accounts answer (US-72).
      if (!lateLast) isToSettle = false;
      show();
      return;
    }
    if (joining !== undefined) {
      joining.again = true;
      return;
    }
    isBehind = false;
    const settles = isToSettle;
    isToSettle = false;
    const giving = parts.filter(({ copies, total }) => copies.length > 0 || total !== undefined);
    const wanted = wantedNow();
    // One card more than is shown says whether there are others. Not at the end: it isn't worth a page.
    const isEnd = wanted === pages.maxCards && giving.some(hasLeft);
    const still = stillNow(settles ? 0 : keep);
    const steps = mergeSteps(
      giving.map((part) => ({
        accountId: part.account.id,
        copies: part.copies,
        hasMore: part.isAsking || (hasLeft(part) && part.at < pages.maxTitles),
      })),
      {
        together,
        wanted: isEnd ? wanted : wanted + 1,
        maxCards: pages.maxCards,
        held: shown.slice(0, still),
        serverOf,
        orderBy,
        lateLast,
      },
    );
    const wereAsked = new Set(giving.filter(({ isAsking }) => isAsking));
    const how = { held: still, settles, again: false, stopNext: noop };
    joining = { steps, giving, wereAsked, wanted, ...how };
    goOnJoining(joining);
  }

  function goOnJoining(join: Join): void {
    const until = clock.monotonic() + JOIN_SLICE_MS;
    do {
      const step = join.steps.next();
      if (step.done === true) {
        joining = undefined;
        joined(join, step.value);
        return;
      }
    } while (clock.monotonic() < until);
    join.stopNext = clock.after(0, () => goOnJoining(join));
    show();
  }

  function stopJoining(): void {
    if (joining === undefined) return;
    joining.stopNext();
    owe(joining);
    joining = undefined;
    isBehind = true;
  }

  /** The cards that the person has gone down to since it began would stay as they are. */
  function keepsStill({ held: before }: Join, { cards }: MergedCards, now: number): boolean {
    return shown.slice(before, now).every(({ key, sources: [first] }, at) => {
      const card = cards[before + at];
      return card?.key === key && card.sources[0] === first;
    });
  }

  function joined(join: Join, merged: MergedCards): void {
    const { giving, wanted, again } = join;
    if (!keepsStill(join, merged, stillNow(0))) {
      owe(join);
      update();
      return;
    }
    const { awaited } = merged;
    for (const part of giving) {
      if (awaited.includes(part.account.id) && !join.wereAsked.has(part)) ask(part);
    }
    const isComing = awaited.length > 0 || again || parts.some(isBeginning);
    const cards = merged.cards.slice(0, wanted);
    // A shorter list would take cards away, and give them back with the page that is awaited.
    if (awaited.length === 0 || cards.length >= shown.length) {
      shown = sameCards(cards);
      waiting = merged.waiting;
      above = merged.above;
    } else owe(join);
    if (isComing) end = 'more';
    else if (merged.cards.length > wanted) end = wanted < pages.maxCards ? 'more' : 'cut';
    else end = giving.some(hasLeft) ? 'cut' : 'whole';
    if (again) update();
    else sayAnswered();
    show();
  }

  // --- Asking -----------------------------------------------------------------------------------

  function took(part: Part, { copies, given, total, values: inOrderBy }: AccountPage): void {
    const isFirst = part.at === 0;
    if (isFirst) part.before = new Map(part.copies.map((one) => [one.copy.itemKey, one]));
    const keyed = copies.map((copy): KeyedCopy => {
      const was = part.before.get(copy.itemKey);
      const isSame = was !== undefined && JSON.stringify(was.copy) === JSON.stringify(copy);
      return isSame ? was : (keyCopies([copy])[0] as KeyedCopy);
    });
    for (const [at, { copy }] of keyed.entries()) {
      const value = inOrderBy?.[at];
      if (value !== undefined) values.set(copy, value);
    }
    part.copies = isFirst ? keyed : [...part.copies, ...keyed];
    part.at += given;
    // An empty page is the last one, whatever the total says.
    part.total = given === 0 ? part.at : total;
    leftOut.delete(part.account.id);
    if (!isFirst) return;
    const totals = parts.flatMap(({ account: { id: accountId }, ref, total }) =>
      // The rails keep what they hear under the index of now: one built again since hasn't answered.
      total === undefined || !isSameIndex(ref, titles.refOf(accountId))
        ? []
        : [{ accountId, total }],
    );
    answered?.(totals);
  }

  /** Its next page, or its first one again. */
  function ask(part: Part): void {
    if (part.isAsking) return;
    const { signal } = round;
    const { id } = part.account;
    if (part.at === 0) {
      part.ref = titles.refOf(id);
      askedAt ??= clock.monotonic();
    }
    part.isAsking = true;
    part.isCut = false;
    part.error = undefined;
    const stopWaiting = clock.after(pages.answerMs, () => {
      part.isSlow = true;
      show();
    });
    const ended = (): void => {
      stopWaiting();
      signal.removeEventListener('abort', ended);
      part.isAsking = false;
      part.isSlow = false;
    };
    signal.addEventListener('abort', ended);
    part.asked.page(part.at, pages.titles, signal).then(
      (page) => {
        if (signal.aborted) return;
        ended();
        if (page === null) lost(part);
        else took(part, page);
        endOfAsking();
      },
      (caught: unknown) => {
        if (signal.aborted) return;
        ended();
        part.error = toAppError(caught, 'search');
        const { code, httpStatus: status } = part.error;
        if (!leftOut.has(id)) log.warn('smart: an account was left out', { code, status });
        leftOut.add(id);
        endOfAsking();
      },
    );
  }

  /** The accounts that answer within `togetherMs` from now are shown together. */
  function countTogether(): void {
    isCounting = true;
    const stop = clock.after(pages.togetherMs, () => {
      isLate = true;
      if (parts.some(isBeginning)) update();
    });
    round.signal.addEventListener('abort', stop);
  }

  function endOfAsking(): void {
    // Who fails or can't tell says nothing of when the others will have answered.
    if (!isCounting && parts.some(({ total }) => total !== undefined)) countTogether();
    const isLast = !parts.some(({ isAsking }) => isAsking);
    if (drawEveryMs === undefined || shown.length === 0 || isLast) putIn();
    else stopPutting ??= clock.after(drawEveryMs, putIn);
  }

  function putIn(): void {
    stopPutting?.();
    stopPutting = undefined;
    update();
  }

  /** Said once their titles are put together, which can take several slices. */
  function sayAnswered(): void {
    if (askedAt === undefined || parts.some(isBeginning)) return;
    log.info('smart: the accounts have answered', {
      ms: Math.round(clock.monotonic() - askedAt),
      accounts: parts.length,
      failed: parts.filter(({ error }) => error !== undefined).length,
      cards: shown.length,
    });
    askedAt = undefined;
  }

  /** It has no index that answers a filter, or not any more: it is read from the start once it has. */
  function lost(part: Part): void {
    part.ref = null;
    part.at = 0;
    if (hasStayed) followBuilds();
    askIndexed();
  }

  /** The accounts that had no index and have one now. */
  function askIndexed(): void {
    for (const part of parts) {
      const isWanting = part.ref === null && part.error === undefined;
      if (isWanting && titles.refOf(part.account.id) !== null) ask(part);
    }
  }

  function endRound(): void {
    for (const part of parts) part.isCut ||= part.isAsking;
    stopPutting?.();
    stopPutting = undefined;
    stopJoining();
    round.abort();
    round = new AbortController();
  }

  // --- Whose titles, and what their libraries show ----------------------------------------------

  function accountsNow(): readonly Account[] {
    return inOrder.get().flatMap((id) => deps.account(id) ?? []);
  }
  const keyOf = (list: readonly Account[]): string =>
    JSON.stringify([
      view.together.get(),
      list.map(({ id, sourceKey, libraryKey }) => [id, sourceKey, libraryKey]),
    ]);

  const partOf = (
    account: Account,
    asked: AskedAccount,
    copies: readonly KeyedCopy[] = [],
  ): Part => ({
    ...{ account, asked, copies, question: questionOf?.(account.id) },
    ...{ before: new Map(), at: 0, total: undefined, ref: null },
    ...{ isAsking: false, isCut: false, isSlow: false, error: undefined },
  });

  /** Asks every account from its first page. The cards stay, without what no library shows any more. */
  function startOver(): void {
    endRound();
    const now = accountsNow();
    partsKey = keyOf(now);
    together = view.together.get();
    isOld = false;
    const known = [
      ...[...shown, ...above].flatMap(({ sources }) => sources),
      ...parts.flatMap(({ copies }) => copies.map(({ copy }) => copy)),
    ];
    const left = new Set<AccountItem>();
    const before = new Map(parts.map((part) => [part.account.id, part.copies]));
    parts = now.map((account) => {
      const { id, libraryKey } = account;
      const asked = of(account);
      const own = known.filter((one) => one.accountId === id && one.libraryKey === libraryKey);
      for (const copy of asked.stillShown(own)) left.add(copy);
      const copies = (before.get(id) ?? []).filter(({ copy }) => left.has(copy));
      return partOf(account, asked, copies);
    });
    const isLeft = (copy: AccountItem): boolean => left.has(copy);
    held = onlyWith(shown.slice(0, held), isLeft).length;
    shown = onlyWith(shown, isLeft);
    above = onlyWith(above, isLeft);

    // Nobody has said yet that these are all.
    if (parts.length > 0) end = 'more';
    askedAt = undefined;
    isLate = false;
    isCounting = false;
    if (!lateLast) countTogether();
    askIndexed();
    if (isBehind) update();
    else show();
  }

  /** Others have come, and nothing else has changed: they alone are asked. False: it isn't so. */
  function takeIn(now: readonly Account[]): boolean {
    if (isOld || parts.length === 0 || together !== view.together.get()) return false;
    const isAsBefore = ({ account, question }: Part): boolean =>
      now.some(
        ({ id, sourceKey, libraryKey }) =>
          id === account.id &&
          sourceKey === account.sourceKey &&
          libraryKey === account.libraryKey &&
          questionOf?.(id) === question,
      );
    if (!parts.every(isAsBefore)) return false;
    const before = new Map(parts.map((part) => [part.account.id, part]));
    parts = now.map((account) => before.get(account.id) ?? partOf(account, of(account)));
    partsKey = keyOf(now);
    // Nobody has said yet that these are all.
    end = 'more';
    askIndexed();
    if (isBehind || !parts.some(isBeginning)) update();
    else show();
    return true;
  }

  /** As it was left: only what was on its way, or had failed, is asked again. */
  function goOn(): void {
    isLate = true;
    for (const part of parts) if (part.isCut || part.error !== undefined) ask(part);
    askIndexed();
    if (isBehind) update();
    else show();
  }

  function followAccounts(): void {
    const now = accountsNow();
    // A switch leaves nobody in use for a moment: the next one is on its way.
    if ((now.length === 0 && parts.length > 0) || keyOf(now) === partsKey) return;
    if (!takeIn(now)) startOver();
    if (hasStayed) followBuilds();
  }

  function askAgain(): void {
    isOld = true;
    if (current !== null) startOver();
  }
  const unfollow = deps.languages.onChanged(askAgain);

  // --- The builds -------------------------------------------------------------------------------

  function followBuilds(): void {
    if (!titles.isThere()) return;
    const ids = parts.map(({ account }) => account.id);
    indexes.follow(ids, {
      by: 'smart',
      without: new Set(ids.filter((id) => titles.lacksFilters(id))),
    });
  }

  // --- The visit --------------------------------------------------------------------------------

  function begin(): void {
    const stopStay = clock.after(pages.stayMs, () => {
      hasStayed = true;
      followBuilds();
      show();
    });
    stops = [
      stopStay,
      accounts.subscribe(followAccounts),
      inOrder.subscribe(followAccounts),
      view.together.subscribe(followAccounts),
      indexes.plan.subscribe(() => {
        askIndexed();
        show();
      }),
    ];
    const isRebuilt = ({ account, ref }: Part): boolean => {
      const now = titles.refOf(account.id);
      return ref !== null && now !== null && !isSameIndex(ref, now);
    };
    if (isOld || keyOf(accountsNow()) !== partsKey || parts.some(isRebuilt)) startOver();
    else goOn();
  }

  function close(): void {
    // What has come is in the list when it is opened again.
    if (stopPutting !== undefined) putIn();
    current = null;
    held = 0;
    for (const stop of [...stops, stopLine]) stop();
    stops = [];
    endRound();
    isToSettle = false;
    if (hasStayed) indexes.leave('smart');
    hasStayed = false;
  }

  const isLacking = ({ error, ref, total }: Part): boolean =>
    error !== undefined || ref === null || total === undefined;
  const idsOf = (some: readonly Part[]): readonly AccountId[] =>
    some.map(({ account }) => account.id);

  return {
    open() {
      const visit = {};
      const isClosed = current === null;
      current = visit;
      if (isClosed) begin();
      /** Does nothing once it was opened again, or let go. */
      const whileOpen =
        <A extends readonly unknown[]>(act: (...args: A) => void) =>
        (...args: A): void => {
          if (current === visit) act(...args);
        };
      const need = (count: number): void => {
        const before = wantedNow();
        needed = Math.max(needed, count);
        if (wantedNow() > before) update();
      };
      return {
        state: { get: () => state.get(), subscribe: (listener) => state.subscribe(listener) },
        line: { get: () => line.get(), subscribe: (listener) => line.subscribe(listener) },
        need: whileOpen(need),
        hold: whileOpen((count: number) => {
          held = Math.min(count, shown.length);
          need(held);
        }),
        settle: whileOpen(() => {
          held = 0;
          isToSettle = true;
          update();
        }),
        retry: whileOpen(() => {
          for (const part of parts) if (part.error !== undefined) ask(part);
          show();
        }),
        close: whileOpen(close),
      };
    },

    askAgain,
    lacking: () => idsOf(parts.filter(isLacking)),
    failed: () => idsOf(parts.filter((part) => isLacking(part) && !part.isAsking)),
    above: () => above,
    waits: () => !isLate && parts.some(isBeginning),

    drop() {
      if (current !== null) close();
      unfollow();
      parts = [];
      isBehind = false;
      shown = [];
      above = [];
      state.set(LOADING);
      line.set(null);
    },
  };
}
