// Smart categories on the device (DESIGN.md; PRD US-64): the shapes. L3's own (core/app, not
// contracts). Everything is beside this file, with its tests; smart.spec.test.ts says what the screens
// still have to do. Nothing makes the service before PR 5 of DESIGN.md §12.
//
// Privacy: nothing here holds a host, a nickname or a login. A filter says what a household watches:
// logs carry counts, codes and times only, never a filter, a name or an index ID.
import type {
  Account,
  AccountId,
  AppError,
  PresetHousehold,
  SmartCategories,
  SmartFilter,
  SmartKind,
} from '../../domain/index.ts';
import type { Clock, CompanionClient, Logger, ReadableStore } from '../../ports/index.ts';
import type { AccountView } from '../accounts/types.ts';
import type { AccountIndexes, ScopeLine } from '../search/types.ts';
import type { TitleCard } from '../sources/cards/types.ts';
import type { AccountCatalogues, AccountsView, LibraryLanguages, Turns } from '../sources/types.ts';

/** An entry of the rail, and a row of Home. */
export interface SmartEntry {
  /** A preset's (`PresetId`), or one of the household's own. */
  readonly id: string;
  /** Null for a preset: the screens name it, in the interface's language. */
  readonly name: string | null;
  readonly filter: SmartFilter;
}

/** What the grid draws of the smart category that is open. */
export type SmartCards =
  | { readonly s: 'loading' }
  /** No account can answer yet, and one will: `SmartVisit.line` says when. */
  | { readonly s: 'preparing' }
  /** None can answer: the first one's failure, or none when their providers refuse an index. */
  | { readonly s: 'failed'; readonly error?: AppError }
  | {
      readonly s: 'ready';
      /** Newest added first. A card that didn't change is the same object. */
      readonly cards: readonly TitleCard[];
      /**
       * Films found that aren't in `cards`, to be placed above what the person looks at:
       * `SmartVisit.settle`. 500 at most. No screen says it as "N new films": it counts those too that
       * another account hasn't given yet and that will stand below the screen (`MergedCards.waiting`).
       */
      readonly waiting: number;
      /**
       * - `more`: others come when the grid nears its last card (`SmartVisit.need`);
       * - `whole`: these are all, of the accounts that answer;
       * - `cut`: there are more, and they don't come. `SmartPages.maxCards` are there, an account gave
       *   `maxTitles`, or one that came late has more newer ones than are read: those wait
       *   (DESIGN.md §6).
       */
      readonly end: 'more' | 'whole' | 'cut';
    };

/** The smart category that is open. As `TitleCardsVisit`: one grid draws both. */
export interface SmartVisit {
  readonly state: ReadableStore<SmartCards>;
  /**
   * The accounts that aren't in it, in the search's one sentence (`scopeLineOf`); null when each is,
   * and until the list has stayed for `SmartPages.stayMs`: before that nobody knows when a missing one
   * comes. The foot of the grid, and what `preparing` says.
   */
  readonly line: ReadableStore<ScopeLine | null>;
  /** The grid shows this many cards, or is about to: `SmartPages.ahead` more are made ready. */
  need(count: number): void;
  /**
   * The first `count` cards keep their places and their pictures, whatever arrives
   * (`TitleCardsVisit.hold`): those up to the last one on screen.
   */
  hold(count: number): void;
  /** Nothing is held any more: every card takes its place, a shown one with a newer copy too. */
  settle(): void;
  /** Asks the accounts that didn't answer again. */
  retry(): void;
  /** Nothing is asked for any more. The cards stay for a Back until another one opens. */
  close(): void;
}

/** How many titles an account has for a filter: while the household makes its own. */
export interface AccountCount {
  readonly accountId: AccountId;
  readonly total: number;
}

export interface SmartTitles {
  /**
   * Each rail's, presets first: those of the household's languages, without the hidden ones, then its
   * own. Empty while there is no companion that answers (`features.titles`). A preset for which every
   * account that takes part answered 0 isn't in it from the next opening of the section on, until an
   * account, an index or what a library shows changes (DESIGN.md §6).
   */
  readonly entries: Readonly<Record<SmartKind, ReadableStore<readonly SmartEntry[]>>>;
  /**
   * The section opens: its rail is decided now, and doesn't change by itself until the next time.
   * What the household hides, makes, changes or deletes meanwhile shows at once.
   */
  opened(kind: SmartKind): void;
  /**
   * One at a time: another entry closes the one before. The one that was open last is there at once,
   * as it was left. The screen says again what is held. When what it was drawn from has changed (an
   * account, what a library shows, an index built again), the accounts are asked again behind it.
   *
   * It asks for the indexes that are missing or old, by the rules of the search, once it has stayed
   * open for `SmartPages.stayMs` (OD-27).
   */
  open(entry: SmartEntry): SmartVisit;
  /**
   * A row of Home: the first cards of the accounts that have an index, asked once. Null: no row,
   * because nobody answered or there is nothing. It never asks for a build.
   */
  row(entry: SmartEntry, signal: AbortSignal): Promise<readonly TitleCard[] | null>;
  /**
   * By account, never added up: two accounts may have the same films. Those that answered in time.
   * Rejects with UNKNOWN once `signal` has aborted: an older question's answer goes nowhere.
   */
  count(filter: SmartFilter, signal: AbortSignal): Promise<readonly AccountCount[]>;
  dispose(): void;
}

/** The setting `smart.categories` of this device, which the backup carries (`PortableSetting`). */
export interface SmartSetting {
  readonly value: ReadableStore<SmartCategories>;
  /**
   * Applies at once, then stores it. Rejects, op `save-settings`, when it couldn't be stored, and the
   * value is as before; also when it holds a smart category that couldn't be read back
   * (`SMART_LIMITS`), and then nothing has changed. Once a `load` has failed it reads first: when
   * something else is stored than the change was made from, it rejects, nothing is written, and the
   * value is what is stored. The household sees it then, and can make its change again.
   */
  save(value: SmartCategories): Promise<void>;
  /**
   * Reads what is stored: before the first rail, and after an import (US-41). A `save` made meanwhile
   * wins. Never rejects: a failed read logs its code and keeps the value.
   */
  load(): Promise<void>;
}

/** The numbers (./limits.ts). */
export interface SmartPages {
  /** Titles asked of an account at a time: under 50 KB (ADR-0011 §2). */
  readonly titles: number;
  /** Cards kept ready below the last one on screen. */
  readonly ahead: number;
  /**
   * A smart category holds no more: rule 5, and nobody walks further. Titles read of an account that
   * comes late, too.
   */
  readonly maxCards: number;
  /** Titles read of one account, however few cards they make: many copies of each film. */
  readonly maxTitles: number;
  /** Cards of a row of Home. */
  readonly homeCards: number;
  /** The accounts that answer within it are shown together; a later one joins (the search's own). */
  readonly togetherMs: number;
  /** An account that hasn't answered by then is named; a row of Home goes without it. */
  readonly answerMs: number;
  /**
   * How long a smart category's list stays on screen before it asks for builds: a passage over it on
   * the rail asks for none (OD-27).
   */
  readonly stayMs: number;
}

export interface SmartTitlesDeps {
  readonly setting: Pick<SmartSetting, 'value'>;
  /** What the presets depend on: the audio order, and the languages that an account shows. */
  readonly household: ReadableStore<PresetHousehold>;
  /** SessionService.accounts: the account in use, the saved order. */
  readonly accounts: ReadableStore<readonly AccountView[]>;
  readonly account: (id: AccountId) => Account | undefined;
  /** All the accounts that take part, or the one in use (US-69). */
  readonly view: Pick<AccountsView, 'together' | 'takingPart'>;
  /** Each library's visibility rule (ADR-0019 §2): what a request leaves out, checked again after. */
  readonly languages: Pick<LibraryLanguages, 'of' | 'onChanged'>;
  /** Each account's category lists: the names left out become its IDs. */
  readonly catalogues: Pick<AccountCatalogues, 'of'>;
  /** The turns that the rails and the search share to read those lists: one pool, one limit. */
  readonly turns: Turns;
  /**
   * The search's own: one object asks for builds, whichever screen wants them (DESIGN.md §6). Never
   * `gone`: an index without filters still answers the search.
   */
  readonly indexes: Pick<AccountIndexes, 'plan' | 'refOf' | 'follow' | 'leave'>;
  /**
   * Whether the companion has the route (`features.titles`), and the year: the home server's clock
   * says it (`serverTime`), because a TV's can be years off.
   */
  readonly capabilities: CompanionClient['capabilities'];
  readonly titles: CompanionClient['index']['titles'];
  readonly clock: Clock;
  readonly log: Logger;
  readonly pages?: Partial<SmartPages>;
}
