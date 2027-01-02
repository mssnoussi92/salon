// An actor's page (US-75; 05 §4.9.1; UI-23 B5, B6): who they are, and the accounts' films and series with
// them, each row as one list that keeps still. Main thread.
//
// - **The name first:** a row had it, else the home server is asked, and no account before it has said who
//   that is.
// - **The rows:** two lists of ../smart/smart-list.ts, over ./actor-answers.ts. The accounts that answer
//   within `togetherMs` of the first one are shown together; a later one's cards go after them all.
// - **What nobody can tell isn't "none"** (`ActorTitles`).
// - It stays in memory after `close`, as it was left: ./last-seen.ts says for how long.
import type { Person } from '../../ports/index.ts';
import { writable, type Unsubscribe } from '../../ports/index.ts';
import { toAppError, type PersonId } from '../../domain/index.ts';
import { SALON_READING } from '../salon/limits.ts';
import { askedAccounts } from '../smart/household.ts';
import { SMART_PAGES } from '../smart/limits.ts';
import { createSmartList, type SmartList } from '../smart/smart-list.ts';
import type { SmartVisit } from '../smart/types.ts';
import type { TitleKind } from '../sources/types.ts';
import { createActorAnswers, type Standing } from './actor-answers.ts';
import { offerOf, refusalOf, type Asking } from './asking.ts';
import type {
  ActorRow,
  ActorState,
  ActorTitles,
  ActorVisit,
  PeopleDeps,
  PeopleLimits,
} from './types.ts';

export interface Actor {
  readonly person: PersonId;
  /** `known`: what a title's row says of them. */
  open(known: Person | null): ActorVisit;
  isOpen(): boolean;
  /** What a row says of them, when nobody is known yet. */
  who(): Person | null;
  /** Copies on their cards. */
  size(): number;
  drop(): void;
}

export interface ActorDeps extends PeopleDeps {
  readonly limits: PeopleLimits;
  readonly asking: Asking;
  /** Their cards may be others, or more. */
  readonly onDrawn: () => void;
}

type Rows = Readonly<Record<TitleKind, ActorRow>>;

const KINDS: readonly TitleKind[] = ['movie', 'series'];
const LOADING: ActorTitles = { s: 'loading' };
const NO_ROW: ActorRow = { cards: [], number: null, isComing: false };
/** One card a title, with one account too. */
const ALWAYS = writable(true);
const noop = (): void => undefined;

function sameTitles(a: ActorTitles, b: ActorTitles): boolean {
  if (a.s === 'ready' && b.s === 'ready')
    return KINDS.every((kind) => a.rows[kind] === b.rows[kind]);
  return a.s !== 'ready' && JSON.stringify(a) === JSON.stringify(b);
}
const sameState = (a: ActorState, b: ActorState): boolean =>
  a.who === b.who && sameTitles(a.titles, b.titles);

export function createActor(person: PersonId, deps: ActorDeps): Actor {
  const { account, accounts, view, languages, indexes, capabilities } = deps;
  const { asking, clock, log, limits } = deps;
  const asked = askedAccounts(deps);
  const state = writable<ActorState>({ who: null, titles: LOADING }, sameState);

  let who: Person | null = null;
  /** Why nobody can say anything, or anything more. */
  let problem: ActorTitles | null = null;
  const answers = createActorAnswers(person, deps, (why) => {
    problem = why === 'unknown' ? { s: why } : { s: 'failed', why };
    draw();
  });
  const lists: Readonly<Record<TitleKind, SmartList>> = {
    movie: createList('movie'),
    series: createList('series'),
  };
  /** Of this opening, or of the last one: what they say stays. Null: no account was asked. */
  let visits: Readonly<Record<TitleKind, SmartVisit>> | null = null;
  let rows: Rows = { movie: NO_ROW, series: NO_ROW };
  /** The rows have been shown. */
  let isDrawn = false;
  /** The first answer was `togetherMs` ago: a row that has cards waits for the other no longer. */
  let isOver = false;
  let stopTogether: Unsubscribe | undefined;
  let current: object | null = null;
  let round = new AbortController();

  function createList(kind: TitleKind): SmartList {
    return createSmartList({
      deps: {
        ...{ accounts, account, languages, clock, log },
        view: { ...view, together: ALWAYS },
        // An index that is made meanwhile is asked. Nothing here asks for one.
        indexes: {
          plan: indexes.plan,
          refOf: (id) => answers.refOf(id),
          follow: noop,
          leave: noop,
        },
      },
      pages: {
        ...SMART_PAGES,
        maxCards: SALON_READING.maxCards,
        togetherMs: limits.togetherMs,
      },
      titles: { isThere: () => true, refOf: (id) => answers.refOf(id), lacksFilters: () => false },
      asked,
      of: (one) => answers.of(kind, one),
      serverOf: ({ accountId }) => account(accountId)?.sourceKey,
      lateLast: true,
      drawEveryMs: SALON_READING.drawEveryMs,
      onDrawn: () => {
        draw();
      },
    });
  }

  // --- What the page draws ------------------------------------------------------------------------

  const standingsOf = (kind: TitleKind): readonly Standing[] =>
    asked.get().map((id) => answers.standingOf(kind, id));

  function rowOf(kind: TitleKind, standings: readonly Standing[]): ActorRow {
    const drawn = visits?.[kind].state.get();
    const cards = drawn?.s === 'ready' ? drawn.cards : NO_ROW.cards;
    const isWhole = drawn?.s === 'ready' && drawn.end === 'whole';
    const isAll = isWhole && standings.every((one) => one === 'told');
    const number = isAll ? cards.length : standings.includes('sorting') ? 'sorting' : null;
    const isComing = standings.includes('asking');
    const was = rows[kind];
    const isSame = was.cards === cards && was.number === number && was.isComing === isComing;
    return isSame ? was : { cards, number, isComing };
  }

  /** No row has a card. */
  function whyEmpty(standings: readonly Standing[]): ActorTitles {
    const isTold = standings.includes('told');
    const failure = (['home-server-silent', 'accounts'] as const).find((why) =>
      standings.includes(why),
    );
    if (!isTold && failure !== undefined) return { s: 'failed', why: failure };
    if (standings.every((one) => one === 'told')) return { s: 'empty', why: 'none' };
    return { s: 'empty', why: standings.includes('sorting') ? 'sorting' : 'untold' };
  }

  function titlesNow(): ActorTitles {
    const standings = { movie: standingsOf('movie'), series: standingsOf('series') };
    rows = { movie: rowOf('movie', standings.movie), series: rowOf('series', standings.series) };
    const all = [...standings.movie, ...standings.series];
    if (!isDrawn && all.includes('told')) {
      stopTogether ??= clock.after(limits.togetherMs, () => {
        isOver = true;
        draw();
      });
    }
    const hasCards = KINDS.some((kind) => rows[kind].cards.length > 0);
    isDrawn = hasCards && (isDrawn || isOver || !KINDS.some((kind) => lists[kind].waits()));
    if (isDrawn) return { s: 'ready', rows };
    if (problem !== null) return problem;
    // What an account has told isn't among the cards yet: both rows' answers may come at one moment.
    const isJoining = KINDS.some(
      (kind) => standings[kind].includes('told') && visits?.[kind].state.get().s !== 'ready',
    );
    const isWaiting = all.length === 0 || all.includes('asking');
    return hasCards || isJoining || isWaiting ? LOADING : whyEmpty(all);
  }

  function draw(): void {
    state.set({ who, titles: visits === null ? (problem ?? LOADING) : titlesNow() });
    deps.onDrawn();
  }

  // --- The visit ----------------------------------------------------------------------------------

  function openLists(): void {
    answers.begin();
    const isTold = KINDS.every((kind) => standingsOf(kind).every((one) => one === 'told'));
    // Nothing was shown: the accounts are asked together again, so that the films are in order.
    if (!isDrawn && !isTold) for (const kind of KINDS) lists[kind].askAgain();
    visits = { movie: lists.movie.open(), series: lists.series.open() };
    draw();
  }

  /** At once, when the home server and the person are known. */
  async function begin(signal: AbortSignal): Promise<void> {
    if (capabilities.get() === null) await deps.askCapabilities().then(noop, noop);
    if (signal.aborted) return;
    const offer = offerOf(deps);
    if (offer === 'people' && who === null) {
      try {
        const said = await asking.now(() => deps.people.person(person, signal), signal);
        if (signal.aborted) return;
        who = said;
      } catch (caught) {
        if (signal.aborted) return;
        const refusal = refusalOf(caught);
        log.info('people: nobody says who that is', { code: toAppError(caught, 'search').code });
        problem =
          refusal === 'gone' || refusal === 'unknown'
            ? { s: 'unknown' }
            : { s: 'failed', why: refusal };
      }
    } else if (offer !== 'people') {
      problem = offer === 'off' ? { s: offer } : { s: 'failed', why: offer };
    }
    if (problem === null) openLists();
    else draw();
  }

  function start(): void {
    problem = null;
    isOver = false;
    round = new AbortController();
    if (!isDrawn) {
      visits = null;
      draw();
    }
    void begin(round.signal);
  }

  function stop(): void {
    round.abort();
    stopTogether?.();
    stopTogether = undefined;
    if (visits !== null) for (const kind of KINDS) visits[kind].close();
  }

  function close(): void {
    stop();
    current = null;
  }

  return {
    person,
    isOpen: () => current !== null,
    who: () => who,
    size: () =>
      KINDS.flatMap((kind) => rows[kind].cards).reduce(
        (sum, { sources }) => sum + sources.length,
        0,
      ),
    open(known) {
      const visit = {};
      if (current !== null) close();
      current = visit;
      who ??= known;
      start();
      /** Does nothing once it was opened again, or let go. */
      const whileOpen =
        <A extends readonly unknown[]>(act: (...args: A) => void) =>
        (...args: A): void => {
          if (current === visit) act(...args);
        };
      return {
        state: { get: () => state.get(), subscribe: (listener) => state.subscribe(listener) },
        need: whileOpen((kind: TitleKind, count: number) => {
          visits?.[kind].need(count);
        }),
        hold: whileOpen((kind: TitleKind, count: number) => {
          visits?.[kind].hold(count);
        }),
        settle: whileOpen(() => {
          for (const kind of KINDS) visits?.[kind].settle();
        }),
        retry: whileOpen(() => {
          stop();
          start();
        }),
        close: whileOpen(close),
      };
    },
    drop() {
      if (current !== null) close();
      for (const kind of KINDS) lists[kind].drop();
    },
  };
}
