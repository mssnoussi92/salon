// The rail of films and series by language and by year while the home server answers (US-74; ADR-0024
// §2, §6.1; 05 §4.7.1): which of the two rails a section has, who is asked and when, what is drawn.
// Which rows there are is ./rows.ts's, one question to each account ./round.ts's. Main thread.
//
// - **Which rail** is decided once an opening: this one as soon as one index that the film database has
//   been through has answered, today's when none has or after a short time. Coming back to the section is
//   an opening. What is found too late is kept for the next one.
// - The accounts' lists come from today's rail, open behind this one: without them nobody can say what an
//   account hides, nor what the names of its lists say.
// - **At the opening rows only come,** and none moves. When the question changes (the filters, what the
//   household hides), the rows stay until all have answered, then change once.
// - **Who takes part changes:** the rail stays on the screen while one that was there is, and the others
//   are asked. What the household switched off is gone at once, also from what is open.
// - On the device's disk: that it had this rail the last time, yes or no. Nothing of the film database's.
// - Logs carry codes, counts and times: no filter, no entry, no account (rule 12).
import type { AccountId, FilmYear, SmartKind } from '../../../domain/index.ts';
import { writable, type ReadableStore, type Unsubscribe } from '../../../ports/index.ts';
import { SEARCH_LIMITS } from '../../search/limits.ts';
import { askedAccounts } from '../../smart/household.ts';
import type { GroupNote } from '../../sources/types.ts';
import { SALON_READING } from '../limits.ts';
import type { SalonRailsDeps } from '../rails.ts';
import type { SalonRails, SalonRailVisit } from '../types.ts';
import type { NamedList } from './held.ts';
import { createListNames, type ListNamesDeps } from './list-names.ts';
import {
  atOf,
  filtersIn,
  hasFilter,
  hasInRow,
  isByLanguage,
  isSameFilters,
  NO_FILTERS,
  whereOfFilters,
  type OriginAt,
} from './places.ts';
import { createRound, createTurns, isHeld, type Round, type Standing } from './round.ts';
import { createRows, isTop, type Drawn } from './rows.ts';
import { createShelfQuestions, type ShelfQuestionsDeps } from './shelf-questions.ts';
import type {
  OriginFilters,
  OriginPlace,
  OriginRail,
  OriginRails,
  OriginRailState,
  OriginRailVisit,
} from './types.ts';

export interface OriginLimits {
  /** What an index has to answer a question. */
  readonly answerMs: number;
  /** How long the section waits before it has today's rail: on a device that had this one, and else. */
  readonly askingMs: number;
  readonly firstAskingMs: number;
  readonly drawEveryMs: number;
  /** Questions on their way, over all the accounts. */
  readonly atOnce: number;
  /** Lists' names are read for so long at a time. */
  readonly sliceMs: number;
  /** For how long two accounts are believed to have the same lists. */
  readonly keptForMs: number;
}

/** None of them is measured on the owner's TV. */
export const ORIGIN_LIMITS: OriginLimits = {
  answerMs: 3_000,
  askingMs: 3_000,
  firstAskingMs: 1_000,
  drawEveryMs: SALON_READING.drawEveryMs,
  atOnce: SEARCH_LIMITS.accountsAtOnce,
  sliceMs: 25,
  keptForMs: SALON_READING.keptForMs,
};

export interface OriginRailsDeps
  extends
    Pick<
      SalonRailsDeps,
      'accounts' | 'view' | 'account' | 'languages' | 'choices' | 'clock' | 'log'
    >,
    Pick<
      ShelfQuestionsDeps,
      'indexes' | 'capabilities' | 'index' | 'replacedSince' | 'haveSameLists'
    >,
    Pick<ListNamesDeps, 'readNames'> {
  /** Today's rail of this kind, the one that the screens have too. */
  readonly rail: Pick<SalonRails, 'open' | 'categories' | 'saying'>;
  readonly year: () => FilmYear;
  /** Asks what the home server offers, when nobody knows: the answer is in `capabilities`. */
  readonly askCapabilities: () => Promise<unknown>;
  /** Whether this device had this rail the last time, over a start. */
  readonly hadYears: {
    readonly value: ReadableStore<boolean>;
    readonly set: (had: boolean) => unknown;
  };
  readonly limits?: Partial<OriginLimits>;
}

/** A question of the rail: what is drawn of it, and the round that is under way or has ended. */
interface Asked {
  round: Round;
  drawn: Drawn | null;
  /** The rows stay until all have answered, or those that the rows are from. */
  staysFor: 'all' | 'those' | null;
  isCounted: boolean;
}

type AskedFor = 'main' | 'sub' | 'dub-ar';

interface Visit extends OriginRailVisit {
  readonly redraw: () => void;
}

const NO_LISTS: readonly NamedList[] = [];

const sameList = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length === b.length && a.every((one, at) => one === b[at]);
/** The same array as before, when it has the same things. */
const same = <T>(now: readonly T[], before: readonly T[] | undefined): readonly T[] =>
  before !== undefined && sameList(now, before) ? before : now;

const isSameRail = (a: OriginRail, b: OriginRail): boolean =>
  (Object.keys(a) as (keyof OriginRail)[]).every((part) => a[part] === b[part]);

export function createOriginRails(kind: SmartKind, deps: OriginRailsDeps): OriginRails {
  const { rail, account, languages, choices, capabilities, hadYears, clock, log } = deps;
  const limits = { ...ORIGIN_LIMITS, ...deps.limits };
  const asked = askedAccounts(deps);
  const questions = createShelfQuestions(kind, { ...deps, ...limits });
  const listNames = createListNames(kind, { ...deps, sliceMs: limits.sliceMs });
  const turns = createTurns(limits.atOnce);
  const rows = createRows(kind, {
    year: deps.year,
    choices: () => choices.value.get(),
    saying: (group, themes) => rail.saying(group, themes),
    named: (id) => listNames.of(id, namesRead) ?? NO_LISTS,
    asked: () => asked.get(),
    showsAdult(id) {
      const libraryKey = account(id)?.libraryKey;
      const state = libraryKey && languages.of(libraryKey).state.get();
      return state?.loaded === true && state.showAdult;
    },
  });
  const visits = new Set<Visit>();
  /** One set a kind, for as long as Salon runs. */
  let filters: OriginFilters = NO_FILTERS;
  /** How the last round ended, and who was asked. */
  let last: { readonly who: string; readonly was: 'sorted' | 'unsorted' | 'away' } | undefined;

  function namesRead(): void {
    for (const visit of [...visits]) visit.redraw();
  }

  /** On its server: a replaced account is another one. */
  const nameOf = (id: AccountId): string => `${id} ${account(id)?.sourceKey ?? ''}`;
  const whoIsAsked = (): string => asked.get().map(nameOf).sort().join();

  function remember(had: boolean): void {
    if (hadYears.value.get() === had) return;
    // A choice that can't be stored lasts for the page; the setting has logged it.
    void Promise.resolve(hadYears.set(had)).catch(() => undefined);
  }

  function visitOf(at: string | null): Visit {
    const state = writable<OriginRailState>({ s: 'asking' });
    let isOpen = true;
    let phase: OriginRailState['s'] = 'asking';
    let who = '';
    /** The same, one by one. */
    let members: ReadonlySet<string> = new Set();
    let had = false;
    let since = clock.monotonic();
    const all = new Map<AskedFor, Asked>();
    /** Answers from before that are asked again, for the next opening. */
    const again = new Set<Round>();
    /** What was answered in this visit: `<question> <account>`. */
    const fresh = new Set<string>();
    let behind: SalonRailVisit | undefined;
    let stopBehind: Unsubscribe | undefined;
    let stopWaiting: Unsubscribe | undefined;
    let stopDrawing: Unsubscribe | undefined;
    const awaited = new Set<AccountId>();
    /** Nobody answered the last question. */
    let isAway = false;
    /** The entry was only opened by the section: one that turns out to have no title gives way. */
    let isLanding = true;
    let open: OriginAt = atOf(kind, at ?? '') ?? {
      place: choices.value.get().languages[0] ?? 'all',
      row: { by: 'all' },
    };
    let place = open.place;

    // --- What is known of an account -------------------------------------------------------------
    function notesNow(): readonly GroupNote[] {
      const said = behind?.state.get();
      if (said?.s === 'ready') return said.rail.notes;
      return said?.s === 'failed' ? [{ accountId: said.accountId, error: said.error }] : [];
    }

    function standingOf(id: AccountId): Standing {
      const said = behind?.state.get();
      const of = rail.categories(id);
      if (of.length === 0) {
        if (said === undefined || said.s === 'failed') return 'nobody';
        if (said.s === 'loading' || said.rail.waiting.includes(id)) return 'wait';
        return said.rail.notes.some(({ accountId }) => accountId === id) ? 'nobody' : 'names';
      }
      const libraryKey = account(id)?.libraryKey;
      if (libraryKey === undefined) return 'nobody';
      const choicesOf = languages.of(libraryKey);
      if (!choicesOf.state.get().loaded) {
        if (!awaited.has(id)) {
          awaited.add(id);
          void choicesOf.ready().then(() => {
            awaited.delete(id);
            goOn();
          });
        }
        return 'soon';
      }
      // Which lists are adult ones is in their names too.
      const isSettled = said === undefined || (said.s === 'ready' && said.rail.settled);
      return isSettled || of.every((one) => one.about) ? 'ask' : 'wait';
    }

    // --- Rounds ----------------------------------------------------------------------------------
    /** What the open place is drawn from. */
    const shown = (): readonly Asked[] => {
      const own = isByLanguage(place) ? all.get(place) : undefined;
      return [all.get('main'), own].flatMap((one) => one ?? []);
    };

    function roundOf(by: AskedFor, ids: readonly AccountId[], usesKept: boolean): Round {
      const where = whereOfFilters(kind, filters, by === 'main' ? 'all' : by);
      const changed = (): void => progressed();
      return createRound({ questions, ids, filters, where, standingOf, turns, usesKept, changed });
    }

    function ask(by: AskedFor, o: { staysFor?: Asked['staysFor']; usesKept?: boolean } = {}): void {
      const { staysFor = null, usesKept = true } = o;
      const before = all.get(by);
      before?.round.stop();
      const round = roundOf(by, asked.get(), usesKept);
      const drawn = staysFor === null ? round : (before?.drawn ?? null);
      all.set(by, { round, drawn, staysFor, isCounted: false });
      round.goOn();
    }

    /** The question has changed, or who is asked: what is shown stays meanwhile, the rest is let go. */
    function askOther(
      those: readonly AskedFor[] = [...all.keys()],
      staysFor: 'all' | 'those' = 'all',
    ): void {
      for (const by of those) {
        if (by === 'main' || by === place)
          ask(by, { staysFor: phase === 'ready' ? staysFor : null });
        else {
          all.get(by)?.round.stop();
          all.delete(by);
        }
      }
      progressed(true);
    }

    function forgetAll(): void {
      for (const { round } of all.values()) round.stop();
      for (const round of again) round.stop();
      all.clear();
      again.clear();
    }

    /** The rows can change: they would lose nothing that is only on its way. */
    const canChange = ({ staysFor, round, drawn }: Asked): boolean =>
      staysFor === 'those'
        ? [...(drawn?.said.keys() ?? [])].every(
            (id) => round.said.has(id) || !asked.get().includes(id),
          )
        : round.isIdle();

    /** What was known before is asked again behind the rail: a new answer is for the next opening. */
    function askAgain(by: AskedFor, { said, fromBefore, where }: Round): void {
      const key = JSON.stringify(where);
      const ids = [...fromBefore].filter((id) => !fresh.has(`${key} ${id}`));
      for (const id of said.keys()) fresh.add(`${key} ${id}`);
      if (ids.length === 0) return;
      const round = roundOf(by, ids, false);
      again.add(round);
      round.goOn();
    }

    function count({ round }: Asked): void {
      const held = [...round.said.values()].filter(isHeld);
      const was = held.some(({ isSorted }) => isSorted)
        ? 'sorted'
        : held.length > 0
          ? 'unsorted'
          : round.isAway() && 'away';
      last = was === false ? undefined : { who, was };
      if (was === 'sorted' || was === 'unsorted') remember(was === 'sorted');
      log.info('Salon’s rail by language: the accounts have answered', {
        kind,
        accounts: round.said.size,
        sorted: held.filter(({ isSorted }) => isSorted).length,
        answered: held.length,
        kept: round.fromBefore.size,
        ms: Math.round(clock.monotonic() - since),
      });
    }

    /** Answers from before say nothing of whether the home server is there. */
    function hear(round: Round): void {
      if (round.isAway()) isAway = true;
      else if (round.hasHeard()) isAway = false;
    }

    /** Somebody has answered, or the lists of one more are known. */
    function progressed(isNow = false): void {
      const main = all.get('main');
      if (!isOpen || main === undefined) return;
      for (const round of again) {
        if (!round.isDone()) continue;
        again.delete(round);
        hear(round);
        if (round.isAway()) last = { who, was: 'away' };
      }
      for (const [by, one] of all) {
        if (one.isCounted || !one.round.isDone()) continue;
        one.isCounted = true;
        hear(one.round);
        if (by === 'main') count(one);
        askAgain(by, one.round);
      }
      if (phase === 'asking') decide(main);
      if (phase === 'today' && main.round.isDone()) closeBehind();
      if (phase !== 'ready') return;
      const now = shown();
      const isWaiting = now.some(({ staysFor }) => staysFor !== null);
      if (isWaiting && now.every(canChange)) {
        for (const one of now) {
          if (one.staysFor === null) continue;
          one.staysFor = null;
          // Nobody answers any more: the rail stays as it was (05 §4.7.1).
          const had = [...(one.drawn?.said.values() ?? [])].some(isHeld);
          if (!(had && one.round.isAway())) one.drawn = one.round;
        }
        draw();
      } else if (isNow || now.every(({ round }) => round.isDone())) draw();
      else if (!isWaiting) stopDrawing ??= clock.after(limits.drawEveryMs, draw);
    }

    function goOn(): void {
      if (!isOpen) return;
      for (const { round } of all.values()) round.goOn();
      for (const round of again) round.goOn();
      progressed();
    }

    // --- Which rail ------------------------------------------------------------------------------
    function giveUp(isServerAway: boolean): void {
      if (phase !== 'asking') return;
      phase = 'today';
      stopWaiting?.();
      state.set({ s: 'today', isAway: isServerAway });
    }

    const hasAnswered = (): boolean =>
      [...(all.get('main')?.round.said.values() ?? [])].some(isHeld);

    function decide({ round }: Asked): void {
      const isReady = [...round.said.values()].some(
        (said) => isHeld(said) && said.isSorted && (said.places.size > 0 || hasFilter(filters)),
      );
      if (isReady) {
        phase = 'ready';
        stopWaiting?.();
        remember(true);
        enterPlace();
        draw();
      } else if (round.isDone()) giveUp(had && !hasAnswered());
    }

    /** The place that is open has the answers of its own question. */
    function enterPlace(): void {
      if (isByLanguage(place) && !all.has(place)) ask(place);
    }

    function closeBehind(): void {
      stopBehind?.();
      behind?.close();
      behind = undefined;
    }

    /** Anew when other accounts are asked: of a newcomer, the one that is open knows nothing yet. */
    function openBehind(): void {
      closeBehind();
      behind = rail.open(null, { isBehind: true });
      stopBehind = behind.state.subscribe(goOn);
    }

    /** What the home server offers is known. */
    function begin(): void {
      const offered = capabilities.get();
      if (!isOpen || offered === null || all.size > 0) return;
      if (!offered.features.titleOrigins) {
        remember(false);
        giveUp(false);
        return;
      }
      if (!asked.get().some((id) => questions.hasIndex(id))) {
        if (asked.get().length > 0) giveUp(false);
        return;
      }
      openBehind();
      const was = last?.who === who ? last.was : undefined;
      if (was === 'unsorted') giveUp(false);
      ask('main', { usesKept: was !== 'away' });
      progressed();
    }

    const isAsking = (): boolean => phase === 'asking';

    function start(): void {
      forgetAll();
      closeBehind();
      fresh.clear();
      stopDrawing?.();
      stopDrawing = undefined;
      stopWaiting?.();
      who = whoIsAsked();
      members = new Set(asked.get().map(nameOf));
      had = hadYears.value.get();
      since = clock.monotonic();
      isAway = false;
      isLanding = true;
      phase = 'asking';
      const wasAway = last?.who === who && last.was === 'away';
      const waits = had && !wasAway ? limits.askingMs : limits.firstAskingMs;
      stopWaiting = clock.after(waits, () => giveUp(had && !hasAnswered()));
      if (capabilities.get() === null) {
        if (!had) giveUp(false);
        void deps.askCapabilities().then(() => {
          if (isOpen && capabilities.get() === null) giveUp(had);
        });
      }
      begin();
      // Not before: what is known may be enough for the rail, and the screen's goes on with it.
      if (isAsking() && state.get().s !== 'asking') state.set({ s: 'asking' });
    }

    /** Others take part, beside one whose years are on the screen: the rail stays. */
    function goOnWith(): void {
      who = whoIsAsked();
      members = new Set(asked.get().map(nameOf));
      openBehind();
      askOther([...all.keys()], 'those');
    }

    // --- What is drawn ---------------------------------------------------------------------------
    /** What a row by lists' names waits for; null: all the lists are known. */
    function listsNow(): 'lists' | GroupNote | null {
      const said = behind?.state.get();
      if (said?.s === 'ready' && said.rail.settled && said.rail.waiting.length === 0) {
        return said.rail.notes[0] ?? null;
      }
      return said?.s === 'failed' ? { accountId: said.accountId, error: said.error } : 'lists';
    }

    /** All have answered: an entry that the section opened and that has no title gives way. */
    function land(main: Drawn): void {
      const isThere = rows.hasRow(open, { main, own: ownNow() });
      // One whose lists can't be known has failed: nobody knows that it has none.
      if (!isThere && open.row.by === 'theme' && listsNow() !== null) return;
      isLanding = false;
      if (hasFilter(filters)) return;
      if (isTop(open) ? isThere : place === 'all' || rows.hasPlace(place, main)) {
        if (!isThere) open = { place, row: { by: 'all' } };
        return;
      }
      const { languages: ours } = choices.value.get();
      place = ours.find((one) => rows.hasPlace(one, main)) ?? 'all';
      open = { place, row: { by: 'all' } };
    }
    const ownNow = (): Drawn | null =>
      isByLanguage(place) ? (all.get(place)?.drawn ?? null) : null;

    function draw(): void {
      stopDrawing?.();
      stopDrawing = undefined;
      const drawn = all.get('main')?.drawn ?? null;
      if (phase !== 'ready' || drawn === null) return;
      if (rows.isOff(open, filters)) open = { place, row: { by: 'all' } };
      const awaits = open.row.by === 'theme' ? listsNow() : null;
      const said = [...drawn.said];
      const named = said.flatMap(([id, one]) => (one === 'names' ? [id] : []));
      const isReading = named.some((id) => listNames.of(id, namesRead) === undefined);
      const isWhole =
        !isReading && awaits !== 'lists' && shown().every(({ round }) => round.isDone());
      if (isWhole && isLanding) land(drawn);
      const before = state.get();
      const was = before.s === 'ready' ? before.rail : undefined;
      const now = rows.rowsNow({
        ...{ main: drawn, own: ownNow(), filters, place, open, isWhole },
        awaits: awaits ?? 'lists',
      });
      const next: OriginRail = {
        top: now.top,
        open: now.open,
        place,
        places: same(now.places, was?.places),
        entries: same(now.entries, was?.entries),
        availableIn: same(now.availableIn, was?.availableIn),
        filters,
        isAsking: !isWhole,
        isSorting: said.some(([, one]) => isHeld(one) && !one.isSorted),
        isAway,
        byNames: same(
          named.filter((id) => rail.categories(id).length > 0),
          was?.byNames,
        ),
        notes: same(notesNow(), was?.notes),
      };
      if (was === undefined || !isSameRail(was, next)) state.set({ s: 'ready', rail: next });
    }

    /** What a library shows has changed: whoever answered by what it showed before is asked again. */
    function choicesChanged(): void {
      askOther([...all].flatMap(([by, { round }]) => (round.isOutdated() ? [by] : [])));
    }

    function accountsChanged(): void {
      // Today's rail is the screen's own, and stays until the next opening.
      if (!isOpen || phase === 'today') return;
      if (whoIsAsked() === who) {
        progressed(true);
        return;
      }
      const isThere = (id: AccountId): boolean =>
        asked.get().includes(id) && members.has(nameOf(id));
      const isKept = [...(all.get('main')?.drawn?.said ?? [])].some(
        ([id, said]) => isHeld(said) && said.isSorted && isThere(id),
      );
      if (phase === 'ready' && isKept) goOnWith();
      else start();
    }

    const visit = {
      state,
      redraw: draw,
      hold(id: string) {
        const now = state.get();
        if (!isOpen || now.s !== 'ready' || now.rail.open.id === id) return;
        const { top, entries } = now.rail;
        const held = [...(top === null ? [] : [top]), ...entries].find((one) => one.id === id);
        if (held === undefined) return;
        isLanding = false;
        open = { place: held.place, row: held.row };
        draw();
      },
      enter(to: OriginPlace) {
        const now = state.get();
        if (!isOpen || now.s !== 'ready' || !now.rail.places.includes(to)) return;
        isLanding = false;
        place = to;
        enterPlace();
        const main = all.get('main')?.drawn;
        const isThere =
          main != null && rows.hasRow({ place: to, row: open.row }, { main, own: ownNow() });
        open = { place: to, row: isThere ? open.row : { by: 'all' } };
        progressed(true);
      },
      filter(next: OriginFilters) {
        if (!isOpen || phase !== 'ready' || isSameFilters(next, filters)) return;
        filters = next;
        isLanding = false;
        // What was answered before says nothing of whether the home server is there.
        if (isAway) fresh.clear();
        askOther();
      },
      retry() {
        if (!isOpen || phase !== 'ready') return;
        behind?.retry();
        listNames.again();
        if (isAway) {
          // What is known stays, and each is asked behind it, as at an opening.
          for (const round of again) round.stop();
          again.clear();
          fresh.clear();
        }
        askOther();
      },
      close() {
        isOpen = false;
        visits.delete(visit);
        for (const stop of stops) stop();
        forgetAll();
        closeBehind();
        stopWaiting?.();
        stopDrawing?.();
      },
    };
    const stops = [
      asked.subscribe(accountsChanged),
      // A replaced account keeps its ID.
      deps.accounts.subscribe(accountsChanged),
      capabilities.subscribe(begin),
      languages.onChanged(choicesChanged),
      choices.value.subscribe(() => progressed(true)),
    ];
    visits.add(visit);
    start();
    return visit;
  }

  return {
    kind,
    open: (at = null) => visitOf(at),
    haveSameLists: (a, b) => questions.haveSameLists(a, b),
    isSorted: (id) => questions.isSorted(id),
    hasTitles(id, entry, where) {
      const at = atOf(kind, entry);
      const held = questions.sure(id, filtersIn(where));
      if (at === undefined || held === undefined) return undefined;
      // What one reads or hears is a question of its own, for all that it was asked of.
      const here = held.places.get(isByLanguage(at.place) ? 'all' : at.place);
      return here === undefined ? false : hasInRow(here, at.row);
    },
    dispose() {
      for (const visit of [...visits]) visit.close();
      listNames.dispose();
    },
  };
}
