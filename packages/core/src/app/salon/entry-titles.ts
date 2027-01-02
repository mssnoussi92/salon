// The films and the series of an entry of Salon's own list, by the home server's indexes and by the
// lists (US-72 PR 6; ADR-0024 §5.1, §6). ./questions.ts says what an index is asked, the smart
// categories' list (../smart/smart-list.ts) puts the accounts' answers together, newest first, and
// ./title-reading.ts reads the lists. This says which of the two shows, and when. Main thread.
//
// - **The indexes first,** when the companion answers Salon's questions (`features.salonTitles`) and an
//   account has one. An account without an index, or whose index fails or is silent for 3 s, gives its
//   lists after the others' titles.
// - **The lists alone** without a companion, and while no index has given a card for `indexAloneMs`: they
//   are read then too, and whoever has something to show first has the entry until it is opened anew.
//   So it never waits for a companion that is slow or away.
// - **Nothing moves by itself.** The first `aheadCards` cards, and those up to the last one on screen, stay
//   where they are whatever comes. A newer film of an account that is late waits for `settle`, for the
//   end of the indexes' titles, or for the next opening, whichever is first.
//
//   | What shows | Until | Then |
//   |---|---|---|
//   | `asking`: nothing | an index gives cards, or has none; a list gives cards | `index`, `after`; `lists` |
//   | `index`: its cards | the indexes have no more | `after` |
//   | `after`: those cards, then the lists of the other accounts | what a library shows changes | `index` |
//   | `lists`: the lists alone | the entry is left while nobody is among the cards | `asking` |
//
// - **The genres under a year** (`narrowBy` of the state) are those that the indexes count with their first
//   pages, once each that is asked has counted or failed: no row comes between two others. They come with
//   the first cards or later in the same visit, also when the lists were first, and then the indexes that
//   nobody could ask at the opening are asked too. None when no index answers within its limit. A genre
//   chosen is a question of its own, which no list answers.
// - **An entry of the rail by where films were made** (US-74; ./origins): the indexes alone say it, so no
//   list is read in their place while they may answer, and an account that fails is a note. Only the
//   lists that the entry names come after the titles. An index that joins later is asked, and one that
//   failed is asked again at will: **the cards that are there stay meanwhile** (`inPlace`), and what comes
//   goes after them until `settle`.
// - **Best rated and the Top 500** end at 500 cards and are in the order of the scores once all have
//   answered: a late one takes its place at once, or at `settle` while the person is among the cards. A title
//   is there once, with one account too.
// - **One index for accounts with the same lists** (./entry-answers.ts): the others' copies stand behind the
//   first one's on its card.
// - **An index file of before** answers less, and is asked all the same: titles without a genre, a year
//   or a language of their own are then only where their list's name puts them (`alsoIn`), and in no
//   year. One of the first format answers 404, and its account gives its lists.
// - Logs carry counts, codes and times: no entry, no title, no account (rule 12).
import {
  appError,
  GENRES_OF,
  itemKeyOf,
  THEMES_OF,
  type AccountId,
  type LibraryKey,
  type SmartKind,
  type ThemeId,
} from '../../domain/index.ts';
import { derived, writable, type Unsubscribe } from '../../ports/index.ts';
import { SMART_PAGES } from '../smart/limits.ts';
import { askedAccounts } from '../smart/household.ts';
import { createSmartList, type SmartList } from '../smart/smart-list.ts';
import type { SmartCards, SmartPages, SmartVisit } from '../smart/types.ts';
import type { TitleCard } from '../sources/cards/types.ts';
import { categoriesShown } from '../sources/shown.ts';
import { joinsCopies } from '../sources/taking-part.ts';
import type {
  AccountItem,
  CategoryGroup,
  CategoryGroupMember,
  GroupNote,
  TitleKind,
} from '../sources/types.ts';
import {
  createEntryAnswers,
  type AskedTogether,
  type AsksWhat,
  type CountedGenres,
  type EntryAnswersDeps,
} from './entry-answers.ts';
import { createAsksInTime } from './asked-often.ts';
import { SALON_READING } from './limits.ts';
import { TOP_CARDS } from './origins/cards-of.ts';
import { createSameLists, type SameLists } from './same-lists.ts';
import { createSalonTitles, type SalonTitlesDeps } from './title-reading.ts';
import type {
  SalonEntry,
  SalonEntryTitles,
  SalonEntryVisit,
  SalonRow,
  SalonTitlesState,
  SalonTitlesVisit,
} from './types.ts';

export interface SalonEntryTitlesDeps
  extends
    Omit<SalonTitlesDeps, 'rails' | 'view' | 'sameListsOf'>,
    Omit<EntryAnswersDeps, keyof SalonTitlesDeps>,
    Pick<EntryAnswersDeps, 'rails' | 'view'> {
  readonly pages?: Partial<SmartPages>;
}

type Phase = 'asking' | 'index' | 'after' | 'lists';

const NOBODY: readonly AskedTogether[] = [];
const NO_LISTS: CategoryGroup = { key: '', name: '', members: [] };
const LOADING: SalonTitlesState = { s: 'loading' };
const NOTHING = { read: 0, lists: 0, rest: 'none' } as const;
const AWAY = appError('COMPANION_UNAVAILABLE', 'search');
const ALWAYS = writable(true);

const sameList = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length === b.length && a.every((one, at) => one === b[at]);

/**
 * What a row leaves of an entry: its own lists, and no title but by them; or under a year, one theme's
 * genres.
 */
function askedBy({ category, where, lists, from }: SalonEntry, row: SalonRow | null): AsksWhat {
  if (from !== undefined) return { category, where, lists, from };
  if (row === null) {
    const isYear = typeof category.about === 'number';
    return { category, where, lists, ...(isYear ? { countGenres: true } : {}) };
  }
  if (row.by.by !== 'theme') return { category, where: null, lists: row.lists };
  const genres = GENRES_OF[category.kind as SmartKind][row.by.id] ?? [];
  // Without a genre it would be the whole year.
  return { category, where: genres.length === 0 ? null : { ...where, genres }, lists: null };
}

function keyOf({ category: { id }, from, where }: SalonEntry, row: SalonRow | null): string {
  // With the filters that are on, which its ID doesn't say.
  if (from !== undefined) return JSON.stringify([from.id, where]);
  return row === null ? id : JSON.stringify([id, row.by]);
}

export function createSalonEntryTitles(deps: SalonEntryTitlesDeps): SalonEntryTitles {
  const { account, accounts, languages, rails, view, clock, log, replacedSince } = deps;
  const limits = { ...SALON_READING, ...deps.limits };
  const pages: SmartPages = {
    ...SMART_PAGES,
    ahead: limits.aheadCards,
    maxCards: limits.maxCards,
    // Nobody asks for a build here yet, so there is no wait for one to speak of.
    stayMs: 0,
    ...deps.pages,
  };
  const listsOf = (kind: TitleKind): SameLists =>
    createSameLists({
      categories: rails[kind].categories,
      server: (id) => account(id)?.sourceKey,
      replacedSince,
      clock,
      keptForMs: limits.keptForMs,
    });
  const both = (): Readonly<Record<TitleKind, SameLists>> => ({
    movie: listsOf('movie'),
    series: listsOf('series'),
  });
  const same = { lists: both(), answers: both() };
  const answers = createEntryAnswers(deps, same, pages.answerMs);
  const inTime = createAsksInTime(deps);
  const joins = joinsCopies(view);
  const byLists = createSalonTitles({
    ...deps,
    view: { together: joins },
    sameListsOf: same.lists,
  });
  const serverOf = ({ accountId }: AccountItem): string | undefined =>
    account(accountId)?.sourceKey;
  const takePart = askedAccounts(deps);

  function createEntry({ category, from }: SalonEntry) {
    const kind = category.kind as SmartKind;
    const isAdult = category.about === 'adult';
    const isTop = from?.order === 'top';
    const maxCards = isTop ? Math.min(TOP_CARDS, limits.maxCards) : limits.maxCards;
    const startedAt = clock.monotonic();
    const state = writable<SalonTitlesState>(LOADING);
    let what: AsksWhat;
    /** Its lists aren't known yet: nothing is asked. */
    let awaits: SalonEntry['awaits'];
    let phase: Phase = 'asking';
    /** The person is among the first so many. */
    let held = 0;
    /** They were when the entry was left. */
    let wasHeld = false;
    let current: object | null = null;
    let stops: readonly Unsubscribe[] = [];
    let stopWaiting: Unsubscribe | undefined;

    // --- By the indexes -------------------------------------------------------------------------
    const together = writable(NOBODY);
    const togetherOf = (first: AccountId): AskedTogether =>
      together.get().find((one) => one.first === first) ?? { first, all: [first], request: null };
    let list: SmartList | undefined;
    let index: SmartVisit | undefined;
    let stopIndex: Unsubscribe | undefined;
    /** Each card with the copies of the accounts that weren't asked. */
    let withOthers = new WeakMap<TitleCard, TitleCard>();

    /** What each index that was asked has counted; null: it didn't. */
    const counts = new Map<AccountId, CountedGenres | null>();
    let rowsUnder: readonly SalonRow[] = [];

    /** Libraries whose choices are being read, for `mayShow`. */
    const awaited = new Set<LibraryKey>();

    // --- By the lists ---------------------------------------------------------------------------
    let tail: SalonTitlesVisit | undefined;
    let stopTail: Unsubscribe | undefined;
    /** What they come after. */
    let first: readonly TitleCard[] = [];
    /**
     * Somebody was asked again while cards were there: they stay, whatever is read anew. `still`: in their
     * places too, until `settle`. `read`: until all is read and nobody is among them.
     */
    let stays: 'still' | 'read' | null = null;
    /** Whose index had given nothing at the last drawing, and who of them had failed. */
    let lacked = '';
    /** The lists that showed when it was left with the person among the cards. */
    let leftLists: readonly string[] = [];

    function createList(): SmartList {
      return createSmartList({
        deps: {
          ...{ accounts, account, languages, clock, log },
          view: { ...view, together: isTop ? ALWAYS : joins },
          indexes: {
            plan: writable([]),
            refOf: () => null,
            follow: () => undefined,
            leave: () => undefined,
          },
        },
        pages: { ...pages, maxCards: isTop ? Math.min(TOP_CARDS, pages.maxCards) : pages.maxCards },
        titles: {
          isThere: () => answers.isThere(),
          refOf: (one) => answers.refOf(togetherOf(one)),
          lacksFilters: () => false,
        },
        asked: derived([together], ([all]) => all.map((one) => one.first), sameList),
        of: (one) => {
          const asks = answers.of(togetherOf(one.id), what, (genres) => {
            counts.set(one.id, genres);
            countRows();
          });
          return {
            ...asks,
            page: (offset, limit, signal) => inTime(() => asks.page(offset, limit, signal), signal),
          };
        },
        questionOf: (id) => JSON.stringify(togetherOf(id)),
        serverOf,
        // By rank, the first cards are right only once all have answered.
        keep: isTop ? 0 : limits.aheadCards,
        drawEveryMs: limits.drawEveryMs,
        onDrawn,
      });
    }

    /** The genres under a year, from two on: a filter that leaves everything isn't one. */
    function countRows(): void {
      const all = together.get().map(({ first: id }) => counts.get(id));
      if (all.includes(undefined)) return;
      const has = (theme: ThemeId): boolean =>
        (GENRES_OF[kind][theme] ?? []).some((genre) => all.some((one) => one?.has(genre)));
      const themes = THEMES_OF[kind].filter(has);
      const before = rowsUnder.map(({ by }) => by.by === 'theme' && by.id);
      const now = themes.length < 2 ? [] : themes;
      if (sameList(before, now)) return;
      rowsUnder = now.map((theme) => ({ by: { by: 'theme', id: theme }, lists: null }));
      draw();
    }

    /** The accounts with the same lists give the same streams, each under its own login. */
    function cardOf(card: TitleCard): TitleCard {
      const known = withOthers.get(card);
      if (known !== undefined) return known;
      const [head, ...others] = card.sources.map(
        (copy): readonly [AccountItem, ...AccountItem[]] => [
          copy,
          ...togetherOf(copy.accountId).all.flatMap((accountId): AccountItem[] => {
            const libraryKey = account(accountId)?.libraryKey;
            if (accountId === copy.accountId || libraryKey === undefined) return [];
            const itemKey = itemKeyOf(libraryKey, copy.item.kind, copy.item.id);
            return [{ ...copy, accountId, libraryKey, itemKey }];
          }),
        ],
      );
      const more = [...(head?.slice(1) ?? []), ...others.flat()];
      const isAlone = more.length + 1 === card.sources.length;
      const now = isAlone ? card : { key: card.key, sources: [card.sources[0], ...more] as const };
      withOthers.set(card, now);
      return now;
    }

    /** Null: its choices are being read, and nobody knows. */
    function showsAdult(libraryKey: LibraryKey): boolean | null {
      const { loaded, showAdult } = languages.of(libraryKey).state.get();
      return loaded ? showAdult : null;
    }

    /** By the choices of now: the rail says it anew a moment after they change. */
    function isListShown({
      visible,
      accountId,
      libraryKey,
      category,
    }: CategoryGroupMember): boolean {
      const choices = languages.of(libraryKey).state.get();
      if (!visible) return false;
      if (!choices.loaded) return !isAdult;
      const all = rails[kind].categories(accountId);
      return all.length === 0 || categoriesShown(choices, kind, all)(category);
    }

    /** The entry's lists of the accounts for which no index has answered, or all of them. */
    function listsLeft(all = false): CategoryGroup | null {
      const { lists } = what;
      if (lists === null) return null;
      const lacking = list?.lacking() ?? [];
      const given = new Set(
        all ? [] : together.get().flatMap((one) => (lacking.includes(one.first) ? [] : one.all)),
      );
      const members = lists.members.filter((one) => !given.has(one.accountId) && isListShown(one));
      return members.length === 0 ? null : { ...lists, members };
    }

    // --- What the screen draws ------------------------------------------------------------------
    /**
     * Titles marked adult show while each library that gives them shows them, and nobody guesses. The
     * lists have this rule themselves (`mayShow`, ./reading.ts), once they are asked.
     */
    function mayShow(): boolean {
      if (!isAdult) return true;
      const libraryOf = (id: AccountId): readonly LibraryKey[] => {
        const known = account(id)?.libraryKey;
        return known === undefined ? [] : [known];
      };
      const giving =
        phase === 'lists' ? [] : together.get().flatMap(({ all }) => all.flatMap(libraryOf));
      const listed = (what.lists?.members ?? []).map(({ libraryKey }) => libraryKey);
      const unread = [...giving, ...listed].filter((one) => showsAdult(one) === null);
      for (const libraryKey of unread) {
        if (awaited.has(libraryKey)) continue;
        awaited.add(libraryKey);
        void languages
          .of(libraryKey)
          .ready()
          .then(() => {
            // A task later: a switch may have moved the library meanwhile, and it is then asked again.
            clock.after(0, () => {
              awaited.delete(libraryKey);
              if (current !== null) changed();
            });
          });
      }
      return unread.length === 0 && giving.every((one) => showsAdult(one) === true);
    }

    /** The first `count` cards shown, counted among the index's: those left out stand between them. */
    function heldOf(count: number): number {
      const now = index?.state.get();
      if (count === 0 || now?.s !== 'ready') return count;
      let left = count;
      const last = now.cards.findIndex(
        (card) => !byLists.isLeftOut(cardOf(card)) && (left -= 1) === 0,
      );
      return last < 0 ? now.cards.length + left : last + 1;
    }

    /** Those that only an index can say, and whose index has failed. */
    function notesNow(): readonly GroupNote[] {
      if (from === undefined) return [];
      const listed = (what.lists?.members ?? []).map(({ accountId }) => accountId);
      return (list?.failed() ?? [])
        .flatMap((one) => togetherOf(one).all)
        .filter((accountId) => !listed.includes(accountId))
        .map((accountId) => ({ accountId, error: AWAY }));
    }

    function indexState(now: SmartCards): SalonTitlesState {
      if (now.s !== 'ready') return LOADING;
      const rows = now.cards.map(cardOf).filter((card) => !byLists.isLeftOut(card));
      const lists = listsLeft()?.members.length ?? 0;
      const isNear = rows.length < held + limits.aheadCards;
      const rest =
        now.end === 'more'
          ? isNear
            ? 'coming'
            : 'below'
          : now.end === 'cut' || rows.length >= maxCards
            ? isTop && rows.length >= maxCards
              ? 'none'
              : 'over'
            : 'none';
      return {
        s: 'ready',
        rows: phase === 'after' ? first.filter((card) => !byLists.isLeftOut(card)) : rows,
        reading: { read: 0, lists, rest },
        notes: notesNow(),
        ...(now.waiting > 0 && phase === 'index' ? { waiting: now.waiting } : {}),
      };
    }

    /** An index was read to a bound, and has more: the lists behind it don't make the entry whole. */
    function orOver(now: SalonTitlesState): SalonTitlesState {
      const given = phase === 'after' ? index?.state.get() : undefined;
      const isCut = given?.s === 'ready' && given.end === 'cut';
      if (!isCut || now.s !== 'ready' || now.reading.rest !== 'none') return now;
      return { ...now, reading: { ...now.reading, rest: 'over' } };
    }

    function withNotes(now: SalonTitlesState): SalonTitlesState {
      const notes = notesNow();
      if (now.s !== 'ready' || notes.length === 0) return now;
      return { ...now, notes: [...now.notes, ...notes] };
    }

    /** The card that is there, with the copies of now: it keeps its key and the copy that it shows. */
    function renewed(card: TitleCard, now: TitleCard): TitleCard {
      const [head] = card.sources;
      const isHead = (one: AccountItem): boolean =>
        one.accountId === head.accountId && one.itemKey === head.itemKey;
      const copies = [...now.sources.filter(isHead), ...now.sources.filter((one) => !isHead(one))];
      const [lead = now.sources[0], ...others] = copies;
      return sameList(card.sources, copies) ? card : { key: card.key, sources: [lead, ...others] };
    }

    /** What is there while it `stays`: no card less until all is read again, and the new ones after it. */
    function inPlace(next: SalonTitlesState): SalonTitlesState {
      const was = state.get();
      if (stays === null || was.s !== 'ready' || next.s === 'failed') return next;
      const isRead = next.s === 'ready' && ['none', 'over'].includes(next.reading.rest);
      const found = next.s === 'ready' ? next.rows : [];
      const byKey = new Map(found.map((card) => [card.key, card]));
      const idOf = ({ accountId, itemKey }: AccountItem): string => `${accountId} ${itemKey}`;
      /** Made for the first card that has another key now: nearly none has. */
      let byCopy: ReadonlyMap<string, TitleCard> | undefined;
      const nowOf = ({ key, sources }: TitleCard): TitleCard | undefined => {
        const now = byKey.get(key);
        if (now !== undefined) return now;
        byCopy ??= new Map(
          found.flatMap((card) => card.sources.map((copy) => [idOf(copy), card] as const)),
        );
        return byCopy.get(idOf(sources[0]));
      };
      const isHere = ({ accountId, libraryKey }: AccountItem): boolean =>
        takePart.get().includes(accountId) && account(accountId)?.libraryKey === libraryKey;
      const isUnread = (card: TitleCard): boolean => !isRead && card.sources.every(isHere);
      let rows: readonly TitleCard[];
      if (stays === 'read' && held === 0) {
        // Nobody is among them: what was read has its order, and the others go as they are read.
        const unread = was.rows.filter((card) => nowOf(card) === undefined && isUnread(card));
        if (unread.length === 0) {
          stays = null;
          return next;
        }
        rows = [...found, ...unread];
      } else {
        const left = new Set(found);
        const kept = was.rows.flatMap((card): readonly TitleCard[] => {
          const now = nowOf(card);
          if (now !== undefined) return left.delete(now) ? [renewed(card, now)] : [];
          return isUnread(card) ? [card] : [];
        });
        rows = [...kept, ...left];
      }
      if (next.s === 'ready') return { ...next, rows };
      const reading = { read: 0, lists: listsLeft()?.members.length ?? 0, rest: 'coming' } as const;
      return { s: 'ready', rows, reading, notes: notesNow() };
    }

    /** An index that gave nothing is asked again beside the cards: nobody can say that they are all. */
    function orComing(next: SalonTitlesState): SalonTitlesState {
      if (from === undefined || next.s !== 'ready' || next.reading.rest !== 'none') return next;
      const isAsked = (list?.lacking().length ?? 0) > (list?.failed().length ?? 0);
      return isAsked ? { ...next, reading: { ...next.reading, rest: 'coming' } } : next;
    }

    /** One that fails again changes no card, and its note is back all the same. */
    function onDrawn(): void {
      if (from === undefined) return;
      const now = JSON.stringify([list?.lacking(), list?.failed()]);
      if (now === lacked) return;
      lacked = now;
      draw();
    }

    /** What is there stays while somebody is asked again. By rank, the list itself sees to it. */
    function stay(): void {
      const now = state.get();
      if (from !== undefined && !isTop && now.s === 'ready' && now.rows.length > 0) stays = 'still';
    }

    function draw(): void {
      if (current === null) return;
      let next: SalonTitlesState;
      if (awaits !== undefined) next = awaits === 'lists' ? LOADING : { s: 'failed', ...awaits };
      else if (phase === 'asking' || !mayShow()) next = LOADING;
      else if (tail !== undefined) next = withNotes(orOver(tail.state.get()));
      else if (phase === 'lists') {
        // No index answers, and no name says it. The rail may know that nobody has a title of it.
        const [one] = accounts.get();
        const those = whoIsAsked();
        const isEmpty = those.length > 0 && those.every((all) => answers.haveNothing(all, what));
        if (isEmpty) next = { s: 'ready', rows: [], reading: NOTHING, notes: notesNow() };
        else next = one === undefined ? LOADING : { s: 'failed', accountId: one.id, error: AWAY };
      } else next = index === undefined ? LOADING : indexState(index.state.get());
      next = inPlace(orComing(next));
      if (next.s === 'ready' && rowsUnder.length > 0) next = { ...next, narrowBy: rowsUnder };
      if (next.s === 'loading' && state.get().s === 'loading') return;
      state.set(next);
    }

    function closeTail(): void {
      stopTail?.();
      stopTail = undefined;
      tail?.close();
      tail = undefined;
    }

    function closeIndex(): void {
      stopIndex?.();
      stopIndex = undefined;
      index?.close();
      index = undefined;
    }

    function openTail(lists: CategoryGroup, after: readonly TitleCard[]): void {
      closeTail();
      if (!sameList(first, after)) first = after;
      tail = byLists.open(kind, lists, first);
      tail.hold(held);
      stopTail = tail.state.subscribe(onTail);
      onTail();
    }

    function onTail(): void {
      const now = tail?.state.get();
      if (phase !== 'asking') draw();
      else if (now?.s === 'ready' && now.rows.length > 0) settleOn('lists');
    }

    function settleOn(next: Phase): void {
      phase = next;
      stopWaiting?.();
      stopWaiting = undefined;
      draw();
    }

    /** The indexes have no more to give, or none answers: the other accounts' lists. */
    function goAfter(cards: readonly TitleCard[]): void {
      const lists = listsLeft();
      phase = cards.length === 0 && lists !== null ? 'lists' : 'after';
      if (lists === null) {
        closeTail();
        if (!sameList(first, cards)) first = cards;
      } else openTail(lists, cards);
      settleOn(phase);
    }

    function onIndex(now: SmartCards): void {
      if (current === null || phase === 'lists') return;
      if (now.s === 'loading') {
        // Nothing that it gave shows any more, and it is asked again.
        if (phase === 'asking') return;
        closeTail();
        settleOn('index');
      } else if (now.s !== 'ready') {
        if (listsLeft(true) === null) settleOn('lists');
        else goAfter([]);
      } else if (now.end === 'more') {
        if (now.cards.length === 0) return;
        closeTail();
        settleOn('index');
      } else if (isTop || now.cards.length >= maxCards) {
        closeTail();
        settleOn('index');
      } else {
        goAfter([...now.cards, ...(list?.above() ?? [])].map(cardOf));
      }
    }

    // --- The visit ------------------------------------------------------------------------------
    /** One that was asked stays, whatever the rail has learnt since: nothing is asked twice for it. */
    const whoIsAsked = (): readonly AskedTogether[] => answers.whoIsAsked(what, together.get());

    /** Who is asked now. True: it isn't as before. */
    function gather(): boolean {
      const now = whoIsAsked();
      if (JSON.stringify(now) === JSON.stringify(together.get())) return false;
      withOthers = new WeakMap();
      together.set(now);
      return true;
    }

    /** The indexes are asked, and the lists read beside them when they are slow. */
    function ask(): void {
      phase = 'asking';
      gather();
      if (together.get().length === 0) {
        closeIndex();
        list?.drop();
        list = undefined;
        const lists = listsLeft(true);
        phase = 'lists';
        if (lists !== null) openTail(lists, []);
        draw();
        return;
      }
      list ??= createList();
      const visit = list.open();
      index = visit;
      stopIndex?.();
      stopIndex = visit.state.subscribe(onIndex);
      // It is in order again, unless the person comes back among the cards.
      if (!wasHeld) visit.settle();
      onIndex(visit.state.get());
      if (phase !== 'asking' || from !== undefined) return;
      stopWaiting = clock.after(limits.indexAloneMs, () => {
        const lists = listsLeft(true);
        if (phase === 'asking' && lists !== null) openTail(lists, []);
      });
    }

    /**
     * The lists were first, and the genres under the year aren't there: the indexes that can be asked by
     * now are asked for them. The lists' cards stay as they are, and genres that have come do too.
     */
    function askGenres(): void {
      const isLacking = what.countGenres === true && rowsUnder.length === 0;
      if (current === null || phase !== 'lists' || tail === undefined || !isLacking) return;
      if (whoIsAsked().length === 0) return;
      if (gather()) {
        // Each is asked again, for what it was asked before may not be the same.
        counts.clear();
        list?.askAgain();
      }
      if (index !== undefined) return;
      list ??= createList();
      index = list.open();
      stopIndex = index.state.subscribe(onIndex);
    }

    function goOnByLists(): boolean {
      const canGoOn = phase === 'lists' && wasHeld && from === undefined;
      const lists = canGoOn ? listsLeft(true) : null;
      if (lists === null) return false;
      openTail(lists, first);
      askGenres();
      draw();
      return true;
    }

    const listsNow = (): readonly string[] =>
      (listsLeft(true)?.members ?? []).map(
        ({ accountId, category: { id } }) => `${accountId} ${id}`,
      );

    /** Who was asked is asked the same: nobody has left, and nothing is hidden that wasn't. */
    const goesOn = (now: readonly AskedTogether[]): boolean =>
      together
        .get()
        .every((one) =>
          now.some(
            ({ first: id, request, all }) =>
              id === one.first &&
              request === one.request &&
              one.all.every((member) => all.includes(member)),
          ),
        );
    const hasJoined = (now: readonly AskedTogether[]): boolean =>
      goesOn(now) && now.some(({ first: id }) => !together.get().some((one) => one.first === id));

    /** Opened again, with the person about to be among the cards: what was hidden meanwhile is gone. */
    function comeBack(): void {
      const now = whoIsAsked();
      const lists = new Set(listsNow());
      if (!goesOn(now) || !leftLists.every((one) => lists.has(one))) stays = null;
      else if (hasJoined(now)) stay();
    }

    /** The rail has the entry anew, or what a library shows has changed. */
    function changed(): void {
      if (from !== undefined && phase !== 'asking' && phase !== 'index') {
        const isJoin = hasJoined(whoIsAsked());
        if (isJoin) stay();
        if (isJoin && phase === 'lists') {
          // By where films were made only an index says it all: one that joins is asked.
          closeTail();
          ask();
          draw();
          return;
        }
      }
      if (phase === 'lists') {
        const lists = listsLeft(true);
        if (lists === null) closeTail();
        else if (tail === undefined) openTail(lists, []);
        else tail.update(lists);
        askGenres();
        draw();
        return;
      }
      if (index === undefined) return;
      const before = together.get();
      const now = whoIsAsked();
      const isKept = before.every((one) =>
        now.some((next) => JSON.stringify(next) === JSON.stringify(one)),
      );
      // Those that come after the indexes had ended give their lists, so that nothing moves. By where films
      // were made there is none for them: they are asked, and the first cards keep their places all the same.
      if (phase === 'after' && isKept && (from === undefined || now.length === before.length)) {
        const lists = listsLeft();
        if (lists === null) closeTail();
        else if (tail === undefined) openTail(lists, first);
        else tail.update(lists);
        draw();
        return;
      }
      if (now.length === 0) {
        closeTail();
        ask();
        return;
      }
      const wereAsked = together.get().map((one) => one.first);
      const isOther = gather();
      if (tail !== undefined) tail.update(listsLeft(phase === 'asking') ?? NO_LISTS);
      // Other accounts are asked by themselves.
      if (
        isOther &&
        sameList(
          wereAsked,
          together.get().map((one) => one.first),
        )
      )
        list?.askAgain();
      else draw();
    }

    function close(): void {
      wasHeld = held > 0;
      if (stays !== null) stays = wasHeld ? 'still' : null;
      leftLists = wasHeld && from !== undefined ? listsNow() : [];
      held = 0;
      current = null;
      for (const stop of stops) stop();
      stops = [];
      stopWaiting?.();
      stopWaiting = undefined;
      closeTail();
      closeIndex();
    }

    return {
      startedAt,
      open(entry: SalonEntry, row: SalonRow | null): SalonEntryVisit {
        const visit = {};
        if (current !== null) close();
        current = visit;
        awaits = entry.awaits;
        what = askedBy(entry, row);
        if (wasHeld && from !== undefined) comeBack();
        const chosenAnew = (): void => {
          stays = null;
          changed();
        };
        stops = [languages.onChanged(chosenAnew), deps.capabilities.subscribe(askGenres)];
        if (awaits !== undefined) {
          phase = 'asking';
          draw();
        } else if (!goOnByLists()) ask();
        const whileOpen =
          <A extends readonly unknown[]>(act: (...args: A) => void) =>
          (...args: A): void => {
            if (current === visit) act(...args);
          };
        return {
          state: { get: () => state.get(), subscribe: (listener) => state.subscribe(listener) },
          update: whileOpen((next: SalonEntry, nextRow: SalonRow | null = null) => {
            const isKnownNow = awaits !== undefined && next.awaits === undefined;
            awaits = next.awaits;
            what = askedBy(next, nextRow);
            if (awaits === undefined && !isKnownNow) changed();
            else draw();
            if (isKnownNow) ask();
          }),
          hold: whileOpen((count: number) => {
            held = count;
            if (tail !== undefined) tail.hold(count);
            else if (phase === 'index') {
              index?.hold(heldOf(count));
              // More than there are, as a grid that finds its place again.
              index?.need(heldOf(count));
              draw();
            }
          }),
          settle: whileOpen(() => {
            if (stays !== null) {
              stays = 'read';
              held = 0;
              draw();
            }
            if (phase !== 'index') return;
            held = 0;
            index?.settle();
          }),
          retry: whileOpen(() => {
            if (awaits !== undefined) return;
            if (from !== undefined && index !== undefined) {
              // The home server is asked again, whatever lists are there beside it.
              stay();
              if (phase === 'lists') {
                closeTail();
                phase = 'asking';
              } else tail?.retry();
              index.retry();
              onIndex(index.state.get());
              draw();
            } else if (tail !== undefined) tail.retry();
            else if (index === undefined) ask();
            else {
              if (phase === 'lists') phase = 'asking';
              index.retry();
              onIndex(index.state.get());
              draw();
            }
          }),
          close: whileOpen(close),
        };
      },
      drop() {
        if (current !== null) close();
        list?.drop();
        list = undefined;
      },
    };
  }

  let kept: { readonly key: string; readonly entry: ReturnType<typeof createEntry> } | undefined;

  function forget(): void {
    kept?.entry.drop();
    kept = undefined;
    byLists.forget();
  }

  /** It isn't too old, and its accounts are those of then. */
  const isGood = (startedAt: number, { lists }: SalonEntry): boolean =>
    clock.monotonic() - startedAt < limits.keptForMs &&
    !(lists?.members ?? []).some(({ accountId }) => replacedSince(accountId, startedAt));

  return {
    open(entry, row = null) {
      const key = keyOf(entry, row);
      if (kept?.key !== key || !isGood(kept.entry.startedAt, entry)) {
        forget();
        kept = { key, entry: createEntry(entry) };
      }
      return kept.entry.open(entry, row);
    },
    forget,
  };
}
