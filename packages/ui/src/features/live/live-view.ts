// What Live TV's screen draws (S10; US-19, US-67; 05 §4.6), whichever model is behind it: the
// account in use's Live TV over CatalogueService (./live-model.ts), or every taking-part account's
// over GroupedLive (./grouped-model.ts; ADR-0020 §4). The view (./live-screen.tsx) reads this shape
// only: a rail of entries, the entry selected, its rows. `E` is the model's entry (a provider's
// category, or a grouped one), `R` its row (a channel, or a channel with its sources). Then the
// machinery both models run: one load at a time, the rail's select on focus, the programme lines'
// clock, and what Back gives back.
import type { ChannelSource, GroupNote, ReadingState } from '@salon/core/app';
import {
  toAppError,
  type AccountId,
  type AppError,
  type ItemSummary,
  type OperationId,
  type SalonCategory,
  type SalonGroup,
} from '@salon/core/domain';
import { writable, type Clock, type ReadableStore, type Unsubscribe } from '@salon/core/ports';
import { SELECT_DELAY_MS } from '../../shell/header/header-model.ts';
import type { AppContext, ScreenModel } from '../../shell/types.ts';
import type { IndexRange } from '../../virtual/window.ts';
import type { Elsewhere } from './elsewhere.ts';
import type { Programmes } from './now-next.ts';
import type { Translator } from '../../i18n/types.ts';
import type { IconName } from '../../icons/index.ts';

/**
 * "The provider is slow to answer." and Cancel show after this (05 §4.15.1). "Loading Sports…"
 * needs no timer: the kit's LoadingLine shows itself 500 ms after it is drawn.
 */
export const SLOW_MS = 8_000;

/** The clock of the programme lines: they move on at each minute. */
const MINUTE_MS = 60_000;

/** A language of Salon's list, or what stands for one: not "all together". */
export type SalonLanguage = Exclude<SalonGroup, 'all'>;

/** A line of the rail: a provider's category, Favourites, or a category across the accounts. */
export interface LiveEntry {
  /** Unique in the rail; the entry's list and focus memory go by it. */
  readonly id: string;
  /** As the provider writes it; Favourites' and Salon's own are the view's, in the interface language. */
  readonly name: string;
  /** One of Salon's own categories, or the row to the other list (US-72): what the view names it by. */
  readonly salon?: {
    /** Its name in the interface's language, by itself: its words are in the chunk of its rows. */
    readonly name: (t: Translator['t'], inRail: boolean) => string;
    /** A country's row, set in under its entry. */
    readonly isUnder?: true;
    /** The way to the other list: OK or a tap opens it, never the focus nor an arrow. */
    readonly isWay?: true;
    /** With `isWay`: it opens the rest of the rows under an entry, in its own place. */
    readonly isMore?: true;
    /** The category that the row is, or is under: its language and its theme. Absent: the way. */
    readonly of?: SalonCategory;
    /** Its name in a list that says each language once, over the first row of it ("Sport"). */
    readonly short?: (t: Translator['t']) => string;
    /** What stands where the others have their dot, lit while it is on: the row of the filters (UI-22). */
    readonly sign?: { readonly icon: IconName; readonly isOn: boolean };
    /** What it says more while it is the open one: the filters that are on, under its name or beside the
        language's, which is then as short as it can be (UI-22). */
    readonly whileOpen?: (
      t: Translator['t'],
    ) => { readonly line: string; readonly head?: string } | undefined;
    /** The first row of a language, whose name stands over it; null: of none, so a line alone. */
    readonly head?: SalonLanguage | ((t: Translator['t']) => string) | null;
  };
}

export type RailState<E> =
  | { readonly s: 'loading' }
  /** `shown`: the entries the visibility rule keeps, in rail order; `total`: 0 when there is none. */
  | { readonly s: 'ready'; readonly shown: readonly E[]; readonly total: number }
  | { readonly s: 'failed'; readonly error: AppError };

export type ListState<R> =
  /** No entry is selected (the rail is loading, empty or failed). */
  | { readonly s: 'none' }
  /** `slow`: 8 s have passed (05 §4.15.1). */
  | { readonly s: 'loading'; readonly slow: boolean }
  | { readonly s: 'ready'; readonly channels: readonly R[] }
  | { readonly s: 'failed'; readonly error: AppError }
  /** Cancel stopped a slow load. */
  | { readonly s: 'cancelled' };

/** What a grouped Live TV says of its accounts (US-67; 05 §4.6). */
export interface AcrossAccounts<R> {
  /** How many accounts the entry's channels come from: "· 2 accounts" when more than one. */
  readonly spans: ReadableStore<number>;
  /** The accounts left out, one each: the quiet lines at the list's foot. */
  readonly notes: ReadableStore<readonly GroupNote[]>;
  /** What is on screen isn't all: other accounts are still being read. */
  readonly awaiting: ReadableStore<boolean>;
  /** The account a failure on screen is about (its login, its expiry); null when none shows. */
  readonly failing: ReadableStore<AccountId | null>;
  /** The row's sources, in the order they play. */
  sourcesOf(row: R): readonly ChannelSource[];
  /**
   * The row's source chooser (its menu, US-67b): plays `source`, one of the row's or one that `more`
   * found, instead of its first, with the entry as its list, as OK on the row does.
   */
  playFrom(row: R, source: ChannelSource): void;
  /**
   * The accounts that have the channel and that the row doesn't say, looked for from now until `signal`
   * aborts; null where a row has them all: every list but the favourites (./elsewhere.ts).
   */
  more?(row: R, signal: AbortSignal): ReadableStore<Elsewhere> | null;
  /** Salon's own categories alone (US-72): an entry can gather over a hundred lists. */
  readonly salon?: {
    /**
     * How much of the open entry is read; null: it isn't a reading (Favourites), or nothing is here.
     * `over`: its own words when the device holds no more.
     */
    readonly reading: ReadableStore<
      (ReadingState & { readonly over?: (() => string) | undefined }) | null
    >;
    /** The accounts whose lists aren't all on the rail. */
    readonly waiting: ReadableStore<readonly AccountId[]>;
  };
}

/** The other list, for the panels in the rail's place: nobody may be stuck in one that failed or is silent. */
export interface OtherList {
  readonly name: NonNullable<LiveEntry['salon']>['name'];
  readonly open: () => void;
  /** This rail has been loading for `SLOW_MS`. */
  readonly late: ReadableStore<boolean>;
  /** Everybody is asked anew. */
  readonly again: () => void;
}

export interface LiveTv<E extends LiveEntry, R> extends ScreenModel {
  readonly rail: ReadableStore<RailState<E>>;
  readonly selected: ReadableStore<E | null>;
  readonly list: ReadableStore<ListState<R>>;
  /** The selected entry's rows, in the provider's order; empty until they are ready. */
  readonly channels: ReadableStore<readonly R[]>;
  /** The list's focus ID: one per entry, so each keeps its own place (05 §5.5). */
  readonly listId: ReadableStore<string>;
  /** The programmes of the rows on screen, by `epgKeyOf`. */
  readonly programmes: ReadableStore<Programmes>;
  /** The wall clock for the programme lines, moved on each minute. */
  readonly now: ReadableStore<number>;
  /** Whether the row is a favourite (its star, US-25): a new function only when a star changed. */
  readonly starred: ReadableStore<(row: R) => boolean>;
  /** The rows have a star: the app has a library (CORE-11b). */
  readonly stars: boolean;
  /** With two lists to choose from, Salon's and the providers' (US-72): the way on from a rail without rows. */
  readonly other?: OtherList;
  /**
   * How many channels an entry has, when that is known without asking anybody: it was read whole on this
   * device, or it is Favourites. A new function when a number changed.
   */
  readonly countOf?: ReadableStore<(entry: LiveEntry) => number | undefined>;
  /** A finger or the mouse is on the rail, or has left it: entries that only add rows wait meanwhile. */
  holdRail?(isOn: boolean): void;
  /** Under All accounts, grouped (US-67); absent: one account's Live TV. */
  readonly across?: AcrossAccounts<R>;
  /** The channel a row shows (its first source's) and plays. */
  itemOf(row: R): ItemSummary;
  /** The row's key in its list: focus memory and anchoring follow it. */
  keyOf(row: R): string;
  /** The row's key in `programmes`. */
  epgKeyOf(row: R): string;
  /**
   * The star (US-25 AC1): adds the channel to Favourites or removes it, at once; a toast says
   * which, or that it couldn't be saved (the star then goes back).
   */
  toggleFavourite(row: R): void;
  /** Selects an entry at once (OK, a click, a tap, the phone's sheet) and loads its channels. */
  select(entryId: string): void;
  /**
   * The rail's focus: the entry is selected 350 ms later, or `waitMs`, unless the focus moves on; null
   * cancels.
   */
  focusCategory(entryId: string | null, waitMs?: number): void;
  /** Loads again what failed or was cancelled. */
  retry(): void;
  /** Stops a slow load (05 §4.15.1). */
  cancel(): void;
  /** OK on a row: the player (US-42), for the row's (first source's) account. */
  play(row: R): void;
  /** The list's focus moved to `row` (or left it): where the list is entered next time. */
  remember(row: R | null): void;
  /** Where the list is entered: the row remembered for the entry, else the first. */
  entryIndex(): number;
  /**
   * Back from the player on another channel of this entry than the one chosen (a zap moved it,
   * US-20): its index, once, for the list's focus to land on (05 §4.11.3). Null otherwise.
   */
  landing(): number | null;
  /** The rows on screen changed: their now/next, once they stay (05 §4.6). */
  visible(range: IndexRange): void;
  /** Content languages (05 §4.15.2): Settings' page when it exists, else Settings. */
  openLanguages(): void;
  /**
   * Whether an entry has options (US-48; 05 §4.16): a provider's, with the household's choices to
   * write to. Favourites (the library's) has none.
   */
  canHide(entry: E | null): entry is E;
  /** Hide this category (US-48 AC1, AC2): gone from the rail at once; the next one is selected. */
  hide(entry: E): void;
  /** Back from the screen's own action (the byte guard's panel without a rail): the shell's Back. */
  back(): void;
}

/**
 * One call at a time of its kind: aborts `previous`, runs `call`, and answers `done` unless a newer
 * one (or the model's dispose) aborted it meanwhile.
 */
export function runLatest<T>(
  previous: AbortController | undefined,
  op: OperationId,
  call: (signal: AbortSignal) => Promise<T>,
  done: (
    result:
      { readonly ok: true; readonly data: T } | { readonly ok: false; readonly error: AppError },
  ) => void,
): AbortController {
  previous?.abort();
  const current = new AbortController();
  call(current.signal).then(
    (data) => {
      if (!current.signal.aborted) done({ ok: true, data });
    },
    (caught: unknown) => {
      if (!current.signal.aborted) done({ ok: false, error: toAppError(caught, op) });
    },
  );
  return current;
}

/** The rail selects on focus after a pause (UX-7; 05 §4.6), one entry at a time. */
export interface SelectOnFocus {
  /**
   * The focus is on `id`: `select(id)` after 350 ms, or `waitMs`, unless it is the selected one; null
   * cancels. Said again with another wait, that one counts, from now.
   */
  readonly focus: (id: string | null, waitMs?: number) => void;
  cancel(): void;
}

export function createSelectOnFocus(
  clock: Clock,
  selectedId: () => string | undefined,
  select: (id: string) => void,
): SelectOnFocus {
  let pending:
    { readonly id: string; readonly waitMs: number; readonly cancel: Unsubscribe } | undefined;
  const cancel = (): void => {
    pending?.cancel();
    pending = undefined;
  };
  return {
    cancel,
    focus(id, waitMs = SELECT_DELAY_MS) {
      if (pending?.id === id && pending.waitMs === waitMs) return;
      cancel();
      if (id === null || selectedId() === id) return;
      pending = {
        id,
        waitMs,
        cancel: clock.after(waitMs, () => {
          pending = undefined;
          select(id);
        }),
      };
    },
  };
}

/** The wall clock for the programme lines, moved on at each minute, when `each` runs too. */
export function createMinutes(
  clock: Clock,
  each: () => void,
): { readonly now: ReadableStore<number>; stop(): void } {
  const now = writable(clock.now());
  let timer: Unsubscribe | undefined;
  const wait = (): void => {
    timer = clock.after(MINUTE_MS - (clock.now() % MINUTE_MS), () => {
      now.set(clock.now());
      each();
      wait();
    });
  };
  wait();
  return { now, stop: () => timer?.() };
}

/** What Back gives back (05 §5.5): the entry, and the row remembered in each. */
export interface LivePlace {
  readonly categoryId: string | null;
  readonly positions: readonly (readonly [string, string])[];
}

export const isLivePlace = (value: unknown): value is LivePlace =>
  typeof value === 'object' &&
  value !== null &&
  'positions' in value &&
  Array.isArray((value as LivePlace).positions);

/** The path of Settings → Content languages (UI-08's `PAGE_PATHS.languages`, US-63b's page). */
const LANGUAGES_PATH = '/settings/languages';
const SETTINGS_PATH = '/settings';

/** Content languages (05 §4.15.2): Settings' page when it exists, else Settings. */
export function openLanguages({ navigation: nav }: Pick<AppContext, 'navigation'>): void {
  if (!nav.navigate(LANGUAGES_PATH)) nav.navigate(SETTINGS_PATH);
}
