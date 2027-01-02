// The rail over Salon's own categories and what is open in it (US-72; ADR-0024 §2), framework-free, the same
// for Live TV (./salon-model.ts), Movies and Series (../browse/salon-model.ts): each says what an entry
// opens, this says which one, and when the rail may change.
// - It is drawn as soon as somebody has answered, and what comes later takes its place. The entry to open
//   waits a second at most for the account in use, and for the entry asked for: what Back brings back, else
//   the one of the route's category, else where the section was left, else the first. Then the open one
//   stays open.
// - "Every category is hidden" is said only when the rail is settled and nobody is missing: until then the
//   categories load, and when an account failed the panel says that.
// - Rows that would only be added wait while a finger, the mouse or the focus is on the rail.
// - The genres under a year come once the home server has counted them, a moment after the year opens:
//   under a finger or the mouse too within a second, since only the rows under the one pressed move.
//   Later they wait for these to leave. Never while the focus is on another row: the next one that opens
//   has its own.
// - The providers' categories are the last row: it opens on OK or a tap, never by the focus. So does the
//   row that shows the rest of the lists under "Others".
import type {
  GroupNote,
  SalonEntry,
  SalonPlace,
  SalonRail,
  SalonRails,
  SalonRailState,
  SalonRow,
} from '@salon/core/app';
import { salonCategoryOf, type AccountId, type SalonCategoryId } from '@salon/core/domain';
import { writable, type ReadableStore, type Unsubscribe } from '@salon/core/ports';
import type { MessageKey } from '../../i18n/types.ts';
import type { AppContext } from '../../shell/types.ts';
import type { RailEntry } from './grouped-rail.ts';
import { FAVOURITES_ID } from './lists.ts';
import { createSelectOnFocus, type RailState } from './live-view.ts';
import { PARTIAL_WAIT_MS } from './parts.ts';
import {
  entryIdOf,
  FAVOURITES_ROW,
  filtersOf,
  genreNamed,
  genresOf,
  isInRest,
  isMoreId,
  rowOf,
  salonEntriesOf,
  salonRows,
  TO_PROVIDER,
  type SalonRailEntry,
} from './salon-rail.ts';

const NO_NOTES: readonly GroupNote[] = [];
const NOBODY: readonly AccountId[] = [];
/** What Hide says: three sentences to read (05 §4.14.1). */
const HIDDEN_MS = 8_000;

/** What the screen opens on: a row, or the entry that has a provider's category. */
export type SalonAsked =
  { readonly id: string } | { readonly member: NonNullable<SalonPlace['member']> };

/** An entry of its own, not a row under one. */
const isEntry = (row: RailEntry | null): row is SalonRailEntry & { readonly entry: SalonEntry } =>
  row !== null && 'entry' in row && row.entry !== null && row.salon?.isUnder !== true;

const isSameRows = (a: readonly SalonRailEntry[], b: readonly SalonRailEntry[]): boolean =>
  a.length === b.length && a.every((row, at) => row === b[at]);

export interface SalonRailHost {
  readonly ctx: Pick<AppContext, 'clock' | 'i18n' | 'overlays'>;
  readonly salon: {
    readonly rails: Pick<SalonRails, 'open' | 'categories'>;
    readonly entryIn: (rail: SalonRail, place: SalonPlace) => SalonEntry | undefined;
    readonly hide: (id: SalonCategoryId) => Promise<void>;
  };
  readonly asked: SalonAsked | null;
  /**
   * The genres under a year, by its ID, for as long as the section is there: Back finds them. Absent: none
   * ever come (Live TV).
   */
  readonly genres?: Map<string, readonly SalonRow[]>;
  /** The last row. */
  readonly toProvider: () => void;
  /** The accounts whose lists it has: the one chosen, or those that take part, the first in use. */
  accounts(): readonly AccountId[];
  /** Null while nobody knows yet: the rail waits. */
  hasFavourites(): boolean | null;
  /**
   * The row is open from now, or none. It isn't on the rail yet when it has just opened. `isAnew`: the
   * filters have changed, so its list is seen from the first.
   */
  onOpen(row: SalonRailEntry | null, isAnew?: boolean): void;
  /** The open entry with other lists. */
  onUpdate(row: SalonRailEntry, before: SalonRailEntry): void;
  /** What the open entry has is on screen: the focus on the rail may hold what comes. */
  isThere(): boolean;
  /** OK on the open entry, which failed or was stopped, is a Try again. */
  onAgain(): void;
  /** The words of Hide. */
  readonly words: { readonly hidden: HiddenKey; readonly unsaved: HiddenKey };
}

/** Each takes the entry's name. */
type HiddenKey = MessageKey & `${'live' | 'browse'}.salon.hidden${string}`;

export interface SalonRailModel {
  readonly rail: ReadableStore<RailState<SalonRailEntry>>;
  readonly selected: ReadableStore<SalonRailEntry | null>;
  /** The accounts that failed, and those whose lists aren't all here. */
  readonly notes: ReadableStore<readonly GroupNote[]>;
  readonly waiting: ReadableStore<readonly AccountId[]>;
  /** Whose failure is in the rail's place. */
  readonly failing: ReadableStore<AccountId | null>;
  /** The first row that is asked for, from now; `show` follows it. */
  ask(asked: SalonAsked): void;
  /** What is asked for and isn't open yet. */
  askedId(): string | null;
  /** The genres counted under a year that is open, itself or one of them. */
  under(id: string, rows: readonly SalonRow[]): void;
  /** The favourites came, or changed. */
  show(): void;
  readonly select: (id: string) => void;
  readonly focus: (id: string | null, waitMs?: number) => void;
  readonly touch: (isOn: boolean) => void;
  /** Asks the accounts that failed again. True: the rail itself had failed. */
  retry(): boolean;
  readonly canHide: (entry: RailEntry | null) => boolean;
  readonly hide: (entry: RailEntry) => void;
  /** Follows the rail from now: once the host is made. */
  start(): void;
  dispose(): void;
}

export function createSalonRailModel(host: SalonRailHost): SalonRailModel {
  const { ctx, salon, toProvider, genres = new Map<string, readonly SalonRow[]>() } = host;
  const { clock } = ctx;
  const rail = writable<RailState<SalonRailEntry>>({ s: 'loading' });
  const selected = writable<SalonRailEntry | null>(null);
  const notes = writable(NO_NOTES);
  const waiting = writable(NOBODY);
  const failing = writable<AccountId | null>(null);

  /** The rail as the core said it last; null while it loads, or when nobody answered. */
  let said: SalonRail | null = null;
  let { asked } = host;
  /** The rail has shown with an entry open. */
  let isOpen = false;
  /** The entry whose lists all show (its "Show all"): until another one opens. */
  let allOf: string | null = null;
  /** The second for the account in use, and for the entry asked for, has gone by. */
  let isDue = false;
  let stopWaiting: Unsubscribe | undefined;
  /** When the row that is open was. */
  let openedAt = -PARTIAL_WAIT_MS;
  let stopRail: Unsubscribe | undefined;
  let disposed = false;

  const askedEntry =
    asked !== null && 'id' in asked ? salonCategoryOf(entryIdOf(asked.id)) : undefined;
  const railVisit = salon.rails.open(askedEntry?.id ?? null);
  const pause = createSelectOnFocus(clock, () => selected.get()?.id, select);

  function findAsked(now: SalonRail): SalonRailEntry | null {
    if (asked === null) return null;
    if ('member' in asked) {
      const entry = salon.entryIn(now, { member: asked.member });
      return entry === undefined ? null : rowOf(entry);
    }
    const { id } = asked;
    if (id === FAVOURITES_ID) return host.hasFavourites() === true ? FAVOURITES_ROW : null;
    const place = salonCategoryOf(entryIdOf(id));
    // It may stand in "Others" by now.
    const entry = place && salon.entryIn(now, { entry: place.id });
    if (entry === undefined) return null;
    const { category } = entry;
    const genre = genreNamed(id);
    // Only when it is this year's: another entry may stand for one that is gone.
    if (genre !== undefined && category.id === entryIdOf(id) && !genres.has(category.id)) {
      genres.set(category.id, [genre]);
    }
    return (
      [...filtersOf(entry), ...genresOf(entry, genres.get(category.id) ?? [])].find(
        (row) => row.id === id,
      ) ?? rowOf(entry)
    );
  }

  /** No answer to come can change what opens: nothing would jump under the eyes. */
  function isTime(now: SalonRail): boolean {
    if (isDue || now.settled) return true;
    const [first] = host.accounts();
    const isIn = first === undefined || !now.waiting.includes(first);
    return isIn && (asked === null || findAsked(now) !== null);
  }

  /** The row to have open: the one asked for, else the one open, else where that one was. */
  function pick(now: SalonRail): SalonRailEntry | null {
    const wanted = findAsked(now);
    asked = null;
    if (wanted !== null) return wanted;
    const current = selected.get();
    const entries = salonEntriesOf(now);
    const first = entries.map(rowOf).find((row) => row !== null) ?? null;
    if (current === null) return first ?? (host.hasFavourites() === true ? FAVOURITES_ROW : null);
    const shown = salonRows(now, current.id, host.hasFavourites() === true, genres, allOf);
    const same =
      shown.find(({ id }) => id === current.id) ??
      shown.find(({ id }) => id === entryIdOf(current.id));
    if (same !== undefined) return same;
    const before = rail.get();
    // Without the rows under it, which went with it: the next entry opens.
    const had = before.s === 'ready' ? before.shown.filter(({ salon: of }) => !of?.isUnder) : [];
    const at = had.findIndex(({ id }) => id === entryIdOf(current.id));
    const left = shown.filter((row) => row !== TO_PROVIDER);
    return left[Math.min(Math.max(0, at), left.length - 1)] ?? null;
  }

  /** Rows may come under the open entry: nobody is on what they push down, or it opened a moment ago. */
  const mayComeUnder = (): boolean =>
    clock.monotonic() - openedAt < PARTIAL_WAIT_MS ||
    (!isTouched && focused === selected.get()?.id);

  /** `isOpening`: another row is opened, whose countries come and go anyway. */
  function publish(now: SalonRail, isOpening = false): void {
    isBehind = false;
    isUnderBehind = false;
    const openId = selected.get()?.id ?? null;
    let shown = salonRows(now, openId, host.hasFavourites() === true, genres, allOf);
    const before = rail.get();
    if (before.s === 'ready') {
      if (!isOpening && isHeld()) {
        // The same rows with their lists of now, when it would only add some.
        const had = new Set(before.shown.map(({ id }) => id));
        const mayUnder = mayComeUnder();
        const kept = shown.filter(
          ({ id, salon: ours }) => had.has(id) || (mayUnder && ours?.isUnder === true),
        );
        const isOnlyMore = before.shown.every(({ id }) => kept.some((row) => row.id === id));
        if (isOnlyMore && kept.length < shown.length) {
          shown = kept;
          isBehind = true;
        }
      }
      if (isSameRows(before.shown, shown)) return;
    }
    rail.set({ s: 'ready', shown, total: Math.max(1, shown.length) });
  }

  /** Entries came that wait for the finger, the mouse or the focus to leave the rail. */
  let isBehind = false;
  let isTouched = false;
  /** The row that has the focus. */
  let focused: string | null = null;
  /** Genres came while the focus was on another row than the open one: they would push it down. */
  let isUnderBehind = false;
  /**
   * The focus holds them until the rail has settled, 20 s at most: a tap or a click leaves it here. And a
   * list that isn't there yet holds nothing: the others' entries are a way on.
   */
  const isHeld = (): boolean =>
    isTouched || (focused !== null && said?.settled === false && host.isThere());
  function letGo(): void {
    if (!isBehind || said === null || isHeld()) return;
    publish(said);
  }

  function showUnder(): void {
    if (!isUnderBehind || !isOpen || said === null) return;
    if (focused === null || focused === selected.get()?.id) publish(said);
  }

  /** Nothing is open: the rail says why. */
  function showNone(state: RailState<SalonRailEntry>): void {
    pause.cancel();
    selected.set(null);
    host.onOpen(null);
    if (state.s !== 'loading' || rail.get().s !== 'loading') rail.set(state);
  }

  /** All have answered, with no category at all: there is nothing that the household hides. */
  function hasNone(): boolean {
    return host.accounts().every((id) => salon.rails.categories(id).length === 0);
  }

  /** The rail of now, and what is open in it. */
  function show(): void {
    if (disposed || said === null || host.hasFavourites() === null) return;
    const now = said;
    if (salonRows(now, null, host.hasFavourites() === true).length === 0) {
      const [failed] = now.notes;
      if (!now.settled || now.waiting.length > 0) showNone({ s: 'loading' });
      else if (failed === undefined) showNone({ s: 'ready', shown: [], total: hasNone() ? 0 : 1 });
      else {
        showNone({ s: 'failed', error: failed.error });
        failing.set(failed.accountId);
      }
      return;
    }
    if (!isOpen && !isTime(now)) {
      stopWaiting ??= clock.after(PARTIAL_WAIT_MS, () => {
        isDue = true;
        show();
      });
      return;
    }
    isOpen = true;
    stopWaiting?.();
    const keep = pick(now);
    if (keep === null) return;
    const before = selected.get();
    if (keep.id !== before?.id) {
      choose(keep);
      return;
    }
    selected.set(keep);
    publish(now);
    // The same entry with other lists: what was read stays. One that was stopped stays stopped.
    if (keep.entry !== before.entry || keep.group !== before.group) {
      host.onUpdate(keep, before);
    }
  }

  function choose(row: SalonRailEntry): void {
    pause.cancel();
    openedAt = clock.monotonic();
    const entryId = entryIdOf(row.id);
    if (isInRest(row)) allOf = entryId;
    else if (allOf !== entryId) allOf = null;
    selected.set(row);
    if (said !== null) publish(said, true);
    host.onOpen(row);
    // Last: while the rail isn't settled, it may arrange itself anew at once.
    railVisit.hold(row.entry?.category.id ?? null);
  }

  function takeRail(state: SalonRailState): void {
    if (state.s === 'ready') {
      said = state.rail;
      notes.set(said.notes);
      waiting.set(said.waiting);
      if (rail.get().s === 'failed') failing.set(null);
      show();
      return;
    }
    said = null;
    notes.set(NO_NOTES);
    waiting.set(NOBODY);
    const current = selected.get();
    // Everybody is asked anew (another account): it opens again on the entry that was open.
    if (current !== null) {
      asked = { id: current.id };
      genres.clear();
    }
    isOpen = false;
    showNone(state.s === 'failed' ? { s: 'failed', error: state.error } : { s: 'loading' });
    failing.set(state.s === 'failed' ? state.accountId : null);
  }

  function select(id: string): void {
    pause.cancel();
    if (id === TO_PROVIDER.id) {
      toProvider();
      return;
    }
    const state = rail.get();
    if (state.s !== 'ready') {
      asked = { id };
      return;
    }
    if (isMoreId(id)) {
      allOf = entryIdOf(id);
      if (said !== null) publish(said, true);
      return;
    }
    const row = state.shown.find((each) => each.id === id);
    if (row === undefined) return;
    if (selected.get()?.id !== id) choose(row);
    // OK on the entry that failed, or was stopped, is a Try again.
    else host.onAgain();
  }

  return {
    rail,
    selected,
    notes,
    waiting,
    failing,

    ask(next) {
      asked = next;
      show();
    },
    under(id, rows) {
      if (genres.get(id) === rows) return;
      genres.set(id, rows);
      isUnderBehind = true;
      showUnder();
    },
    askedId: () => (asked !== null && 'id' in asked ? asked.id : null),
    show,
    select,

    focus(id, waitMs) {
      pause.focus(id === TO_PROVIDER.id || (id !== null && isMoreId(id)) ? null : id, waitMs);
      focused = id;
      letGo();
      showUnder();
    },
    touch(isOn) {
      isTouched = isOn;
      letGo();
    },

    retry() {
      const isFailed = rail.get().s === 'failed';
      if (isFailed) {
        showNone({ s: 'loading' });
        failing.set(null);
      }
      if (isFailed || notes.get().length > 0) railVisit.retry();
      return isFailed;
    },

    // Not a row under one nor Favourites; nor the last entry left, which would leave an empty rail.
    canHide: (entry) => isEntry(entry) && said !== null && salonEntriesOf(said).length > 1,
    hide(entry) {
      if (!isEntry(entry)) return;
      // The rail comes back without it, and opens the next one when it was open.
      const say = (key: HiddenKey): void => {
        const { t } = ctx.i18n.translator.get();
        ctx.overlays.showToast({
          text: t(key, entry.salon?.name(t, false) ?? ''),
          durationMs: HIDDEN_MS,
        });
      };
      salon.hide(entry.entry.category.id).then(
        () => say(host.words.hidden),
        () => say(host.words.unsaved),
      );
    },

    start() {
      stopRail = railVisit.state.subscribe(takeRail);
      takeRail(railVisit.state.get());
    },
    dispose() {
      disposed = true;
      stopRail?.();
      pause.cancel();
      stopWaiting?.();
      railVisit.close();
    },
  };
}
