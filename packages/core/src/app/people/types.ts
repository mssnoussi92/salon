// The actors on the device (US-75, UI-23; 05 §4.9.1; ADR-0024 §9.2): the shapes that the screens share
// with the service. L3's own, no contract; what the home server says is core/ports' (`CompanionClient`).
//
// Privacy: everything here is in the app's memory alone, and goes when the app is closed. Nobody's name,
// role, number or photo is written to IndexedDB, localStorage, a favourite, an export or a log.
import type { Account, AccountId, ItemSummary, PersonId, SmartKind } from '../../domain/index.ts';
import type {
  CastMember,
  Clock,
  CompanionClient,
  Logger,
  Person,
  ReadableStore,
} from '../../ports/index.ts';
import type { AccountView } from '../accounts/types.ts';
import type { AccountIndexes } from '../search/types.ts';
import type { TitleCard } from '../sources/cards/types.ts';
import type {
  AccountCatalogues,
  AccountItem,
  AccountsView,
  LibraryLanguages,
  TitleKind,
  Turns,
} from '../sources/types.ts';

// ---------------------------------------------------------------------------------------------
// Who plays in a title
// ---------------------------------------------------------------------------------------------

/** One copy of a film or of a series. Those of a card are `TitleCard.sources`. */
export type CopyOfTitle = Pick<AccountItem, 'accountId' | 'itemKey'> & {
  readonly item: Pick<ItemSummary, 'id'>;
};

/** Why nobody can tell who plays in a title. Every one of them is no row and no word (05 §4.9.1). */
export type Untold =
  /** The home server has no actors: one from before, or one without a key. */
  | 'off'
  /** None of the title's accounts has an index, or the home server has it no more. */
  | 'no-index'
  /** The film database hasn't been through the index yet. */
  | 'unsorted'
  | 'film-database-silent'
  | 'home-server-silent';

export type CastState =
  /** Not asked yet, or the answer is on its way. */
  | { readonly s: 'waiting' }
  /** Twenty at most, in the order of the credits. */
  | { readonly s: 'ready'; readonly people: readonly CastMember[] }
  /** The film database has nobody for it, or isn't sure which title it is. */
  | { readonly s: 'none' }
  /** That isn't "none": the next opening asks again. */
  | { readonly s: 'untold'; readonly why: Untold };

/** A title's page that is open. */
export interface CastVisit {
  readonly state: ReadableStore<CastState>;
  /** The page goes: what wasn't asked yet isn't. */
  close(): void;
}

// ---------------------------------------------------------------------------------------------
// An actor's page
// ---------------------------------------------------------------------------------------------

/** The films with an actor, or the series. */
export interface ActorRow {
  /**
   * One card a title, with one account too, the newest first and those without a year last. A card that is
   * there keeps its place: what comes late goes after them all. One that didn't change is the same object.
   */
  readonly cards: readonly TitleCard[];
  /**
   * How many cards: once every account has answered and been read to the end, so never a sum and never
   * "so far". `sorting`: "still sorting" stands in its place. Null: no number and no word.
   */
  readonly number: number | 'sorting' | null;
  /** An account hasn't answered yet: cards may still come, also when there is none so far. */
  readonly isComing: boolean;
}

export type ActorTitles =
  | { readonly s: 'loading' }
  /** One of the rows has a card. */
  | { readonly s: 'ready'; readonly rows: Readonly<Record<TitleKind, ActorRow>> }
  /**
   * Nobody has anything.
   * - `none`: every account says so, "None of your accounts has a film or a series with ‹name›.";
   * - `sorting`: one can't tell yet, "Nothing with ‹name› for now. Your home server is still sorting.";
   * - `untold`: one can't tell, and nothing is being sorted: "Nothing with ‹name› for now." alone.
   */
  | { readonly s: 'empty'; readonly why: 'none' | 'sorting' | 'untold' }
  /** Nobody is known by that address, or the film database has them no more: no account says anything. */
  | { readonly s: 'unknown' }
  /** Nobody could say anything: `ActorVisit.retry`. `accounts`: what they hide couldn't be read. */
  | {
      readonly s: 'failed';
      readonly why: 'film-database-silent' | 'home-server-silent' | 'accounts';
    }
  /** The home server has no actors: one from before, or one without a key. */
  | { readonly s: 'off' };

export interface ActorState {
  /** Null while nobody has said it: "this person". It stays when the film database falls silent. */
  readonly who: Person | null;
  readonly titles: ActorTitles;
}

/** An actor's page that is open. */
export interface ActorVisit {
  readonly state: ReadableStore<ActorState>;
  /** The row shows this many cards, or is about to: others are made ready. */
  need(kind: TitleKind, count: number): void;
  /**
   * The remote goes along a row that was settled: its first `count` cards, those up to the last one on
   * screen, keep their places from now on.
   */
  hold(kind: TitleKind, count: number): void;
  /**
   * Every card takes its place by its year, also one that came late. For a page that is opened anew; after
   * a Back the cards are as they were left.
   * - When the accounts are all asked anew, since an index was made again, it is done with what they answer:
   *   until then the cards stay where they are. That can be as late as the film database answers, so the
   *   page says `hold` as soon as somebody may press a card.
   * - Else it is done at once. It doesn't wait for an account that is asked again by itself, as one that had
   *   failed: its films go last, and take their places at the next `settle`.
   */
  settle(): void;
  /** Asks again whoever didn't answer. */
  retry(): void;
  /** Nothing is asked for any more. What is there stays for a Back. */
  close(): void;
}

// ---------------------------------------------------------------------------------------------
// The service
// ---------------------------------------------------------------------------------------------

/**
 * The people of the titles opened in this session, and what the accounts have with them. One for the app.
 * The 30 titles and actors seen last stay in its memory (`PEOPLE.kept`): an opening has them at once, so
 * that Back finds the person and the card, though the page was thrown away.
 */
export interface People {
  /**
   * The page of a film or a series opens. The people are there at once when they are in memory; else they
   * are asked for once the page has stood for half a second. `copies`: the title's, the one that the page
   * shows first; the first whose account can tell says it.
   */
  castOf(kind: SmartKind, copies: readonly CopyOfTitle[]): CastVisit;
  /** An actor's page opens. Their name is there at once when a row had it. */
  actor(person: PersonId): ActorVisit;
  dispose(): void;
}

export interface PeopleLimits {
  /** How long a title's page stands before its people are asked for. */
  readonly standsMs: number;
  /** Titles and actors in memory, together. */
  readonly kept: number;
  /** Copies on the cards of the actors in memory, together: the device's guard (`maxCopiesOf`). */
  readonly maxCopies: number;
  /** Questions about actors on their way, over all the accounts. */
  readonly atOnce: number;
  /** After the first answer, the others have this long to be shown with it. */
  readonly togetherMs: number;
}

export interface PeopleDeps {
  /** SessionService.accounts: the account in use, the saved order. */
  readonly accounts: ReadableStore<readonly AccountView[]>;
  readonly account: (id: AccountId) => Account | undefined;
  /** All the accounts that take part, or the one in use (US-69). */
  readonly view: Pick<AccountsView, 'together' | 'takingPart'>;
  /** What each library hides. */
  readonly languages: Pick<LibraryLanguages, 'of' | 'onChanged'>;
  /** Each account's category lists, read in its turn: without them nobody can say what it hides. */
  readonly catalogues: Pick<AccountCatalogues, 'of'>;
  readonly turns: Turns;
  /** The search's own. No build is asked for here. */
  readonly indexes: Pick<AccountIndexes, 'plan' | 'refOf' | 'canBeMade'>;
  readonly capabilities: CompanionClient['capabilities'];
  /** Asks what the home server offers, when nobody knows: the answer is in `capabilities`. */
  readonly askCapabilities: () => Promise<unknown>;
  readonly index: Pick<CompanionClient['index'], 'titles'>;
  readonly people: Pick<CompanionClient['people'], 'cast' | 'person'>;
  readonly clock: Clock;
  readonly log: Logger;
  readonly limits: Pick<PeopleLimits, 'maxCopies'> & Partial<PeopleLimits>;
}
