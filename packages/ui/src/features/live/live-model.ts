// The Live TV screen's state (S10; US-19; 05 §4.6, §4.14, §4.15, §5.4, §5.5; 03 §3.5):
// framework-free, so its rules are tested without a view. Everything goes through the
// CatalogueService one call at a time: the live categories, then the selected category's channels,
// never a full catalogue (AGENTS.md rule 5, US-19 AC2). In order:
// - The rail: the provider's categories in its order, minus those the visibility rule hides
//   (CORE-18b: US-63's choices and US-49's adult switch), filtered again when they change (AC1).
//   Cached ones show at once; a revalidation that changed them swaps them in place.
// - The selection: what Back brings back (the snapshot), else the route's category
//   (`/live/c/:catId`), else where Live was left in the session (a tab switch drops the screen,
//   05 §5.5), else the first category. A category the rule hides gives way to the first. The rail
//   selects on focus after 350 ms (UX-7); OK, a click or a tap selects at once.
// - The channels: loading ("Loading Sports…", after 8 s "The provider is slow to answer." with
//   Cancel, 05 §4.15.1), ready, failed or cancelled. Each category is its own list, entered on the
//   channel last focused in it, else the first (05 §5.4). A channel the panel marks adult hides
//   with the adult categories (US-49 AC1), again at once when the household's choices change; an
//   adult category's channels are marked adult (browse/visible-items.ts).
// - Now/next (EPG-01; US-19 AC2, US-23b): for the rows on screen only, once the list has stopped
//   moving; a row that scrolls away aborts its request; each answer kept 5 min, then asked again
//   while its row shows (./now-next.ts; the repository's limit of 2 requests at a time, US-23 AC4).
//   No answer, no line. The lines move on at each minute.
// - Play: the player (US-42) with the item, its key, the category's language tags as the hint
//   for tracks without a language (ADR-0019 §6), and the category's channels as the zap list
//   (US-20 AC1): Up/Down in the player walk the list the channel was chosen from. Back from the
//   player lands on the channel it was last on, a zap having moved it (05 §4.11.3).
// - Favourites (US-25; 05 §4.6, §4.15.2): the library's favourite channels (CORE-11b) head the
//   rail while there are some, in the order they were added (AC2), from their saved details: no
//   category request (AC3). The rail waits for the host's library the first time, so Live opens on
//   Favourites when there are some. The star adds or removes a channel (AC1); a star removed inside
//   Favourites keeps its row (☆) until the category is left, so a slip is undone with the same key.
//   Playing from Favourites zaps within Favourites (AC2): its zap list is the favourites.
// - Category options (US-48 through US-63b; 05 §4.16): Hide this category writes the override the
//   review list's untick writes; the category leaves the rail at once, the next one is selected
//   when it was the selected one, and a toast says where it comes back. Favourites has none.
import {
  adultCategoryRule,
  librarySnapshotOf,
  type BadgeIndex,
  type CatalogueService,
  type ContentLanguageService,
} from '@salon/core/app';
import {
  itemKeyOf,
  toAppError,
  type AccountId,
  type AppError,
  type Category,
  type Favourite,
  type ItemSummary,
  type LibraryKey,
  type LibrarySnapshot,
  type OperationId,
} from '@salon/core/domain';
import {
  derived,
  writable,
  type ReadableStore,
  type Unsubscribe,
  type ZapEntry,
} from '@salon/core/ports';
import type { MessageKey } from '../../i18n/types.ts';
import { SELECT_DELAY_MS } from '../../shell/header/header-model.ts';
import type { AppContext, RouteParams, ScreenModel } from '../../shell/types.ts';
import type { IndexRange } from '../../virtual/window.ts';
import { visibleItemsOf } from '../browse/visible-items.ts';
import { hideCategory, neighbourOf } from '../languages/hide-category.ts';
import { summaryOf, zapEntriesOf } from '../home/rows.ts';
import {
  categoryEntriesOf,
  categoryOfList,
  FAVOURITES,
  FAVOURITES_LIST,
  isFavourites,
  zapListIdOf,
} from './lists.ts';
import { createRowProgrammes, type Programmes } from './now-next.ts';
import type { LiveShared } from './types.ts';

/**
 * "The provider is slow to answer." and Cancel show after this (05 §4.15.1). "Loading Sports…"
 * needs no timer: the kit's LoadingLine shows itself 500 ms after it is drawn.
 */
export const SLOW_MS = 8_000;

/** The clock of the programme lines: they move on at each minute. */
const MINUTE_MS = 60_000;

/** The star's focus ID beside a list's (UI-04 DESIGN.md §8: "Right on a row focuses its star"). */
export const starIdOf = (listId: string): string => `${listId}-star`;

/** The default adult rule until the household's keyword list exists (US-49): adult tags the record. */
const isAdult = adultCategoryRule();

type RailState =
  | { readonly s: 'loading' }
  /** `shown`: the categories the visibility rule keeps, in the provider's order; `total`: all. */
  | { readonly s: 'ready'; readonly shown: readonly Category[]; readonly total: number }
  | { readonly s: 'failed'; readonly error: AppError };

export type ListState =
  /** No category is selected (the rail is loading, empty or failed). */
  | { readonly s: 'none' }
  /** `slow`: 8 s have passed (05 §4.15.1). */
  | { readonly s: 'loading'; readonly slow: boolean }
  | { readonly s: 'ready'; readonly channels: readonly ItemSummary[] }
  | { readonly s: 'failed'; readonly error: AppError }
  /** Cancel stopped a slow load. */
  | { readonly s: 'cancelled' };

export interface LiveModel extends ScreenModel {
  readonly rail: ReadableStore<RailState>;
  readonly selected: ReadableStore<Category | null>;
  readonly list: ReadableStore<ListState>;
  /** The selected category's channels in the provider's order; empty until they are ready. */
  readonly channels: ReadableStore<readonly ItemSummary[]>;
  /** The list's focus ID: one per category, so each keeps its own place (05 §5.5). */
  readonly listId: ReadableStore<string>;
  readonly programmes: ReadableStore<Programmes>;
  /** The wall clock for the programme lines, moved on each minute. */
  readonly now: ReadableStore<number>;
  /**
   * Whether the channel is a favourite (its star, US-25): a new function only when a star changed
   * (CORE-11b's badge index, one lookup per row).
   */
  readonly starred: ReadableStore<(channel: ItemSummary) => boolean>;
  /** The rows have a star: the app has a library (CORE-11b). */
  readonly stars: boolean;
  /**
   * The star (US-25 AC1): adds the channel to Favourites or removes it, at once; a toast says
   * which, or that it couldn't be saved (the star then goes back).
   */
  toggleFavourite(channel: ItemSummary): void;
  /** Selects a category at once (OK, a click, a tap, the phone's sheet) and loads its channels. */
  select(categoryId: string): void;
  /** The rail's focus: the category is selected 350 ms later unless the focus moves on; null cancels. */
  focusCategory(categoryId: string | null): void;
  /** Loads again what failed or was cancelled. */
  retry(): void;
  /** Stops a slow load (05 §4.15.1). */
  cancel(): void;
  /** OK on a row: the player (US-42), for the active account. */
  play(channel: ItemSummary): void;
  /** The list's focus moved to `channel` (or left it): where the list is entered next time. */
  remember(channel: ItemSummary | null): void;
  /** Where the list is entered: the channel remembered for the category, else the first. */
  entryIndex(): number;
  /**
   * Back from the player on another channel of this category than the one chosen (a zap moved
   * it, US-20): its index, once, for the list's focus to land on (05 §4.11.3). Null otherwise.
   */
  landing(): number | null;
  /** The rows on screen changed: their now/next, once they stay (05 §4.6). */
  visible(range: IndexRange): void;
  /** Content languages (05 §4.15.2): Settings' page when it exists, else Settings. */
  openLanguages(): void;
  /**
   * Whether a category has options (US-48; 05 §4.16): a provider category, with the household's
   * choices to write to. Favourites (the library's) has none.
   */
  canHide(category: Category | null): category is Category;
  /** Hide this category (US-48 AC1, AC2): gone from the rail at once; the next one is selected. */
  hide(category: Category): void;
  /** Back from the screen's own action (the byte guard's panel without a rail): the shell's Back. */
  back(): void;
}

/** What Back gives back (05 §5.5): the category, and the channel remembered in each. */
interface Saved {
  readonly categoryId: string | null;
  readonly positions: readonly (readonly [string, string])[];
}

const isSaved = (value: unknown): value is Saved =>
  typeof value === 'object' &&
  value !== null &&
  'positions' in value &&
  Array.isArray((value as Saved).positions);

/** A list's key: the provider's ID is unique within one category. */
export const channelKey = (channel: ItemSummary): string => channel.id;

const NONE: readonly ItemSummary[] = [];

/** A channel the provider gives an EPG ID: the others have no programme to ask for. */
const hasEpg = (channel: ItemSummary): boolean =>
  channel.epgChannelId !== undefined && channel.epgChannelId !== '';

/**
 * A favourite's saved details hold no EPG ID (the frozen `ItemSnapshot`), so Favourites asks for
 * each of its channels on screen: `get_short_epg` needs only the stream ID.
 */
const anyChannel = (): boolean => true;

const NO_FAVOURITES: readonly Favourite[] = [];
const NO_BADGES = writable<BadgeIndex | null>(null);

/** Whether two arrays hold the same values in the same order. */
const sameItems = <T>(a: readonly T[], b: readonly T[]): boolean =>
  a.length === b.length && a.every((value, i) => value === b[i]);

/** What the library stores of a record: its key and its saved details, nothing of the record's own. */
const snapshotOfRecord = (record: Favourite): LibrarySnapshot => ({
  itemKey: record.itemKey,
  libraryKey: record.libraryKey,
  kind: record.kind,
  snapshot: record.snapshot,
});

function catalogueOf(ctx: AppContext): CatalogueService {
  const { catalogue } = ctx.services;
  if (catalogue === undefined) throw new Error('the composition root gave no CatalogueService');
  return catalogue;
}

/** The visible categories: all of them without the rule (a test's shell). */
function visibleOf(
  languages: ContentLanguageService | undefined,
  all: readonly Category[],
): readonly Category[] {
  return languages === undefined ? all : languages.visibleCategories('live', all);
}

/** The path of Settings → Content languages (UI-08's `PAGE_PATHS.languages`, US-63b's page). */
const LANGUAGES_PATH = '/settings/languages';
const SETTINGS_PATH = '/settings';

export function createLiveModel(
  ctx: AppContext,
  shared: LiveShared,
  params: RouteParams,
): LiveModel {
  const catalogue = catalogueOf(ctx);
  const { languages, library } = ctx.services;
  const { clock } = ctx;
  const account = shared.session.active.get();
  /** The library's favourite channels, in the order they were added (US-25 AC2). */
  const favourites = library?.favourites.live ?? writable(NO_FAVOURITES);

  // Where Live was left in the session, for the same account only.
  const { visit } = shared;
  const visited = visit !== null && account !== null && visit.accountId === account.id;
  if (!visited) shared.visit = null;
  /** The category to select once the rail is known; a restore replaces it. */
  let wanted: string | undefined = params['catId'] ?? (visited ? visit.categoryId : undefined);
  /** Per category: the ID of the channel the list's focus was last on. */
  let positions = new Map<string, string>();
  if (visited && visit.channelId !== null) positions.set(visit.categoryId, visit.channelId);

  const rail = writable<RailState>({ s: 'loading' });
  const selected = writable<Category | null>(null);
  const list = writable<ListState>({ s: 'none' });
  const rowProgrammes = createRowProgrammes({ catalogue, clock });
  const now = writable(clock.now());
  /** Every live category, in the provider's order, as last loaded. */
  let all: readonly Category[] = [];
  /** `all` is loaded: the rail can show once the host's library is read too. */
  let categoriesLoaded = false;
  /** The categories the visibility rule keeps, in the provider's order. */
  let visible: readonly Category[] = [];
  /** The selected provider category's channels as loaded, before the rule (null: none yet). */
  let loaded: readonly ItemSummary[] | null = null;
  const visibleChannels = visibleItemsOf(languages, 'live');
  /** Favourites' rows while it is selected (see `keepRows`); empty otherwise. */
  let rows: readonly Favourite[] = [];
  /** Each favourite's channel (null: a damaged key, left out). */
  const summaries = new WeakMap<Favourite, ItemSummary | null>();
  /** The zap list of the favourites, built once per list (the controller keeps the array). */
  let zapFor: readonly Favourite[] | undefined;
  let zapEntries: readonly ZapEntry[] = [];
  /** A category's zap list, built once per category, list of channels and account (US-20 AC1). */
  let categoryZap: {
    readonly category: Category;
    readonly channels: readonly ItemSummary[];
    readonly libraryKey: LibraryKey;
    readonly entries: readonly ZapEntry[];
  } | null = null;
  /** The channel the player was last on, after Back (US-20): the list's focus lands on it once. */
  let landOn: { readonly categoryId: string; readonly channelId: string } | null = null;

  let railLoad: AbortController | undefined;
  let channelsLoad: AbortController | undefined;
  let slowTimer: Unsubscribe | undefined;
  let minuteTimer: Unsubscribe | undefined;
  let pendingSelect: { readonly id: string; readonly cancel: Unsubscribe } | undefined;
  let onScreen: IndexRange | null = null;
  const stops: Unsubscribe[] = [];
  let disposed = false;

  const stopSlow = (): void => {
    slowTimer?.();
    slowTimer = undefined;
  };
  const cancelPending = (): void => {
    pendingSelect?.cancel();
    pendingSelect = undefined;
  };

  /** Runs one catalogue call; only the last of its kind writes. */
  function run<T>(
    previous: AbortController | undefined,
    op: OperationId,
    call: (signal: AbortSignal) => Promise<{ readonly data: T }>,
    done: (
      result: { readonly ok: true; readonly data: T } | { ok: false; error: AppError },
    ) => void,
  ): AbortController {
    previous?.abort();
    const current = new AbortController();
    call(current.signal).then(
      (cached) => {
        if (!current.signal.aborted && !disposed) done({ ok: true, data: cached.data });
      },
      (caught: unknown) => {
        if (!current.signal.aborted && !disposed)
          done({ ok: false, error: toAppError(caught, op) });
      },
    );
    return current;
  }

  const channels = derived([list], ([state]) => (state.s === 'ready' ? state.channels : NONE));
  const listId = derived([selected], ([category]) =>
    category === null ? 'channels' : `channels-${encodeURIComponent(category.id)}`,
  );
  const badges: ReadableStore<BadgeIndex | null> = library?.badges ?? NO_BADGES;
  const starred = derived(
    [badges, shared.session.active],
    ([index, active]) =>
      (channel: ItemSummary): boolean =>
        index !== null &&
        active !== null &&
        index.get(itemKeyOf(active.libraryKey, channel.kind, channel.id)).fav,
  );

  const libraryLoaded = (): boolean => library === undefined || library.state.get().loaded;
  const toast = (key: MessageKey & `live.favourite.${string}`): void => {
    ctx.overlays.showToast({ text: ctx.i18n.translator.get().t(key) });
  };

  function summary(record: Favourite): ItemSummary | null {
    let item = summaries.get(record);
    if (item === undefined) {
      item = summaryOf(record);
      summaries.set(record, item);
    }
    return item;
  }

  /** The favourite shown on Favourites' row for `channel`, if it is one. */
  const rowOf = (channel: ItemSummary): Favourite | undefined =>
    rows.find((record) => summary(record)?.id === channel.id);

  /**
   * Favourites' rows after the library's list changed: each row kept in its place (a favourite
   * added again takes its new record there), a row whose star was just removed kept too (☆), and
   * a new favourite at the end (US-25 AC2). A row the visibility rule now hides, another host's
   * (the account changed), or one whose key is damaged goes.
   */
  function keepRows(before: readonly Favourite[], latest: readonly Favourite[]): Favourite[] {
    const current = new Map(latest.map((record) => [record.itemKey, record]));
    const host = shared.session.active.get()?.libraryKey;
    const kept = before
      .filter(
        (record) =>
          current.has(record.itemKey) ||
          (record.libraryKey === host && library?.isFavourite(record.itemKey) === false),
      )
      .map((record) => current.get(record.itemKey) ?? record);
    const known = new Set(kept.map((record) => record.itemKey));
    return [...kept, ...latest.filter((record) => !known.has(record.itemKey))].filter(
      (record) => summary(record) !== null,
    );
  }

  /** Favourites' list: its rows' channels, ready at once (US-25 AC3). */
  function setRows(next: readonly Favourite[]): void {
    rows = next;
    const items: ItemSummary[] = [];
    for (const record of next) {
      const item = summary(record);
      if (item !== null) items.push(item);
    }
    list.set({ s: 'ready', channels: items });
  }

  /** Favourites is in the rail: it has channels, or it is selected with its rows still shown. */
  const withFavourites = (): boolean =>
    favourites.get().length > 0 || (isFavourites(selected.get()) && rows.length > 0);

  /** The rail's categories now: Favourites first while it is in (05 §4.6), then the visible ones. */
  function publish(): void {
    const shown = withFavourites() ? [FAVOURITES, ...visible] : visible;
    const before = rail.get();
    if (before.s !== 'ready' || !sameItems(before.shown, shown)) {
      rail.set({ s: 'ready', shown, total: all.length });
    }
  }

  /** What the library stores for `channel`: Favourites' own record, else the list's channel. */
  function snapshotFor(libraryKey: LibraryKey, channel: ItemSummary): LibrarySnapshot {
    const category = selected.get();
    const record = isFavourites(category) ? rowOf(channel) : undefined;
    if (record !== undefined) return snapshotOfRecord(record);
    // The category's tags (ADR-0019 §5) and adult flag (PAR-02 lite): the rows and the rule read them.
    const tags = category?.langTags ?? [];
    return librarySnapshotOf(libraryKey, channel, {
      ...(tags.length === 0 ? {} : { langTags: tags }),
      ...(category !== null && isAdult(category) ? { adult: true } : {}),
    });
  }

  /** Plays a channel of Favourites: its zap list is the favourites (US-25 AC2), its hint its own. */
  function playFavourite(accountId: AccountId, channel: ItemSummary): void {
    const record = rowOf(channel);
    if (record === undefined) return;
    const latest = favourites.get();
    if (latest !== zapFor) {
      zapFor = latest;
      zapEntries = zapEntriesOf(latest);
    }
    const entries = zapEntries;
    const index = entries.findIndex((entry) => entry.itemKey === record.itemKey);
    const tags = record.snapshot.langTags ?? [];
    shared.player.play(ctx.navigation, {
      accountId,
      item: channel,
      itemKey: record.itemKey,
      ...(tags.length === 0 ? {} : { langHint: tags }),
      ...(index === -1 ? {} : { zapList: { listId: FAVOURITES_LIST, entries, index } }),
    });
  }

  /**
   * A category's channels as the zap list (US-20 AC1), each with the category's tags as its hint.
   * The same array while the list and the account stay, so the controller walks the list it has.
   */
  function categoryEntries(
    libraryKey: LibraryKey,
    category: Category,
    shown: readonly ItemSummary[],
  ): readonly ZapEntry[] {
    const memo = categoryZap;
    if (memo?.category === category && memo.channels === shown && memo.libraryKey === libraryKey) {
      return memo.entries;
    }
    const entries = categoryEntriesOf(libraryKey, category, shown);
    categoryZap = { category, channels: shown, libraryKey, entries };
    return entries;
  }

  /**
   * Now/next for the rows on screen (05 §4.6): the channels that can have a programme, once the
   * list is there; none while it loads or when no range is known (a new list reports its own).
   */
  function showRows(): void {
    const range = onScreen;
    const shown = channels.get();
    if (range === null || disposed || shown.length === 0) {
      rowProgrammes.show(NONE);
      return;
    }
    const askable = isFavourites(selected.get()) ? anyChannel : hasEpg;
    rowProgrammes.show(shown.slice(range.start, range.end).filter(askable));
  }

  /**
   * The programme lines move on at each minute, while the screen is open; the rows on screen whose
   * answer is 5 min old are asked again.
   */
  function tick(): void {
    const at = clock.now();
    now.set(at);
    rowProgrammes.refresh();
    minuteTimer = clock.after(MINUTE_MS - (at % MINUTE_MS), tick);
  }

  function loadChannels(category: Category, quiet: boolean): void {
    stopSlow();
    if (!quiet) {
      loaded = null;
      list.set({ s: 'loading', slow: false });
      slowTimer = clock.after(SLOW_MS, () => {
        if (list.get().s === 'loading') list.set({ s: 'loading', slow: true });
      });
    }
    channelsLoad = run(
      channelsLoad,
      'load-category',
      (signal) => catalogue.items('live', category.id, { priority: 'user', signal }),
      (result) => {
        stopSlow();
        if (result.ok) {
          loaded = result.data;
          list.set({ s: 'ready', channels: visibleChannels(result.data, category) });
        }
        // A failed revalidation keeps the list on screen.
        else if (!quiet) list.set({ s: 'failed', error: result.error });
      },
    );
  }

  /** Favourites' channels, from the library's saved details: no request (US-25 AC3). */
  function openFavourites(): void {
    loaded = null;
    channelsLoad?.abort();
    channelsLoad = undefined;
    stopSlow();
    setRows(keepRows([], favourites.get()));
  }

  function choose(category: Category): void {
    cancelPending();
    onScreen = null;
    selected.set(category);
    if (isFavourites(category)) {
      openFavourites();
    } else {
      rows = [];
      loadChannels(category, false);
    }
    // Leaving an emptied Favourites takes it out of the rail.
    if (rail.get().s === 'ready') publish();
  }

  /**
   * The rail's categories changed (a load, a revalidation, the household's choices, the
   * favourites). The first time, it waits for the host's library too: Live opens on Favourites
   * when there are some.
   */
  function show(): void {
    if (!categoriesLoaded || !libraryLoaded()) return;
    visible = visibleOf(languages, all);
    publish();
    const state = rail.get();
    const shown = state.s === 'ready' ? state.shown : visible;
    const current = selected.get();
    const pick = wanted ?? current?.id;
    wanted = undefined;
    const keep = shown.find((category) => category.id === pick) ?? shown[0];
    if (keep === undefined) {
      channelsLoad?.abort();
      stopSlow();
      selected.set(null);
      list.set({ s: 'none' });
    } else if (keep.id !== current?.id) {
      choose(keep);
    } else if (keep !== current) {
      selected.set(keep); // the same category, renamed or re-tagged: no reload
    }
  }

  /**
   * The household's choices changed while a provider category stays selected: its channels again
   * through the rule (US-49: "Show adult categories" turned off hides an adult channel at once).
   */
  function refilter(): void {
    const state = list.get();
    const category = selected.get();
    if (loaded === null || state.s !== 'ready' || category === null || isFavourites(category)) {
      return;
    }
    const next = visibleChannels(loaded, category);
    if (!sameItems(state.channels, next)) list.set({ s: 'ready', channels: next });
  }

  /** The library's favourites changed: Favourites' rows, then the rail. */
  function favouritesChanged(latest: readonly Favourite[]): void {
    if (isFavourites(selected.get())) {
      const next = keepRows(rows, latest);
      if (!sameItems(rows, next)) setRows(next);
    }
    if (rail.get().s === 'ready') show();
  }

  function select(categoryId: string): void {
    cancelPending();
    const state = rail.get();
    if (state.s !== 'ready') {
      wanted = categoryId;
      return;
    }
    const category = state.shown.find((c) => c.id === categoryId);
    if (category === undefined) return;
    const was = list.get().s;
    if (selected.get()?.id === categoryId && was !== 'failed' && was !== 'cancelled') return;
    choose(category);
  }

  function loadCategories(quiet: boolean): void {
    if (!quiet) {
      categoriesLoaded = false;
      rail.set({ s: 'loading' });
    }
    railLoad = run(
      railLoad,
      'load-categories',
      (signal) => catalogue.categories('live', { priority: 'user', signal }),
      (result) => {
        if (result.ok) {
          all = result.data;
          categoriesLoaded = true;
          show();
        } else if (!quiet) {
          rail.set({ s: 'failed', error: result.error });
        }
      },
    );
  }

  stops.push(
    catalogue.onRevalidated(({ ref, changed }) => {
      if (!changed) return;
      if (ref.store === 'categories' && ref.kind === 'live') loadCategories(true);
      const current = selected.get();
      if (
        ref.store === 'items' &&
        ref.kind === 'live' &&
        current !== null &&
        ref.categoryId === current.id
      ) {
        loadChannels(current, true);
      }
    }),
  );
  if (languages !== undefined) {
    stops.push(
      languages.state.subscribe(() => {
        if (rail.get().s === 'ready') show();
        refilter();
      }),
    );
  }
  stops.push(favourites.subscribe(favouritesChanged));
  if (library !== undefined) {
    stops.push(
      library.state.subscribe((state) => {
        if (state.loaded) show();
      }),
    );
  }
  // The rows on screen change with the list too: a new category, a revalidation, the rule.
  stops.push(channels.subscribe(showRows));
  loadCategories(false);
  tick();

  return {
    rail,
    selected,
    list,
    channels,
    listId,
    programmes: rowProgrammes.programmes,
    now,
    starred,
    stars: library !== undefined,

    select,

    focusCategory(categoryId) {
      if (pendingSelect?.id === categoryId) return;
      cancelPending();
      if (categoryId === null || selected.get()?.id === categoryId) return;
      pendingSelect = {
        id: categoryId,
        cancel: clock.after(SELECT_DELAY_MS, () => {
          pendingSelect = undefined;
          select(categoryId);
        }),
      };
    },

    retry() {
      if (rail.get().s === 'failed') {
        loadCategories(false);
        return;
      }
      const current = selected.get();
      if (isFavourites(current)) openFavourites();
      else if (current !== null) loadChannels(current, false);
    },

    cancel() {
      if (list.get().s !== 'loading') return;
      channelsLoad?.abort();
      stopSlow();
      list.set({ s: 'cancelled' });
    },

    play(channel) {
      const active = shared.session.active.get();
      if (active === null) return;
      const category = selected.get();
      if (category !== null) positions.set(category.id, channelKey(channel));
      if (isFavourites(category)) {
        playFavourite(active.id, channel);
        return;
      }
      const hint = category?.langTags ?? [];
      const shown = channels.get();
      const index = shown.findIndex((each) => channelKey(each) === channelKey(channel));
      const entries =
        index === -1 || category === null
          ? []
          : categoryEntries(active.libraryKey, category, shown);
      const entry = entries[index];
      shared.player.play(ctx.navigation, {
        accountId: active.id,
        item: channel,
        itemKey: entry?.itemKey ?? itemKeyOf(active.libraryKey, channel.kind, channel.id),
        ...(hint.length === 0 ? {} : { langHint: hint }),
        ...(category === null || entry === undefined
          ? {}
          : { zapList: { listId: zapListIdOf(category.id), entries, index } }),
      });
    },

    toggleFavourite(channel) {
      const active = shared.session.active.get();
      if (library === undefined || active === null) return;
      library.toggleFavourite(snapshotFor(active.libraryKey, channel)).then(
        (on) => toast(on ? 'live.favourite.added' : 'live.favourite.removed'),
        // The library has put the star back; nothing else changed.
        () => toast('live.favourite.unsaved'),
      );
    },

    remember(channel) {
      const current = selected.get();
      if (current === null) return;
      if (channel === null) positions.delete(current.id);
      else positions.set(current.id, channelKey(channel));
    },

    entryIndex() {
      const current = selected.get();
      const key = current === null ? undefined : positions.get(current.id);
      if (key === undefined) return 0;
      const index = channels.get().findIndex((channel) => channelKey(channel) === key);
      return index < 0 ? 0 : index;
    },

    landing() {
      const target = landOn;
      const current = selected.get();
      if (target === null || current === null || list.get().s !== 'ready') return null;
      landOn = null;
      if (target.categoryId !== current.id) return null;
      const index = channels.get().findIndex((channel) => channelKey(channel) === target.channelId);
      return index < 0 ? null : index;
    },

    visible(range) {
      onScreen = range;
      showRows();
    },

    openLanguages() {
      if (!ctx.navigation.navigate(LANGUAGES_PATH)) ctx.navigation.navigate(SETTINGS_PATH);
    },

    canHide(category): category is Category {
      return languages !== undefined && category !== null && !isFavourites(category);
    },

    hide(category) {
      if (languages === undefined || isFavourites(category)) return;
      const state = rail.get();
      const next =
        state.s === 'ready' && selected.get()?.id === category.id
          ? neighbourOf(state.shown, category)
          : undefined;
      // The rail re-filters when the service applies the change: `show` then selects it.
      if (next !== undefined) wanted = next.id;
      void hideCategory(ctx, languages, 'live', category).then((hidden) => {
        if (!hidden && next !== undefined && wanted === next.id) wanted = undefined;
      });
    },

    back() {
      ctx.navigation.back();
    },

    snapshot(): Saved {
      return { categoryId: selected.get()?.id ?? wanted ?? null, positions: [...positions] };
    },

    restore(saved) {
      if (!isSaved(saved)) return;
      positions = new Map(saved.positions);
      if (saved.categoryId !== null) wanted = saved.categoryId;
      // Back from the player: the channel it was last on, if a zap moved it within one of our
      // lists (05 §4.11.3: "land on the channel in Live TV"), or the list over the video chose it
      // in another category (US-21): Live TV opens on that category.
      const last = shared.player.lastChannel();
      const categoryId = last?.zapList === undefined ? null : categoryOfList(last.zapList.listId);
      if (last === null || categoryId === null || last.accountId !== account?.id) return;
      wanted = categoryId;
      const channelId = channelKey(last.item);
      if (positions.get(categoryId) === channelId) return;
      positions.set(categoryId, channelId);
      landOn = { categoryId, channelId };
    },

    dispose() {
      disposed = true;
      cancelPending();
      stopSlow();
      rowProgrammes.dispose();
      minuteTimer?.();
      railLoad?.abort();
      channelsLoad?.abort();
      for (const stop of stops.splice(0)) stop();
      // Under the account the screen opened with: its categories are that account's, even if
      // another one became active since (the next visit restores for the same account only).
      const current = selected.get();
      if (current !== null && account !== null) {
        shared.visit = {
          accountId: account.id,
          categoryId: current.id,
          channelId: positions.get(current.id) ?? null,
        };
      }
    },
  };
}
