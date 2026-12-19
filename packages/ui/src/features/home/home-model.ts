// Home's model (US-16; 05 §4.5; ADR-0014 §4): the rows from the LibraryService (CORE-11b), the
// browse tiles, and what a card or a tile does. Framework-free; the view reads the stores.
// - The rows draw only from the library's saved details, so they need no category request (US-16
//   AC4); the one catalogue call Home makes is the live categories, in the background, so Live TV
//   opens on cached data (AC1: "At start-up it loads only the live categories", PERF-01).
// - OK on a Continue watching card plays it from where it stopped (05 §4.5, US-40 AC3); on the
//   phone its ⋯ menu also starts it over or takes it out of the row (US-40 AC4). OK on an Up next
//   card plays the episode its series page's main button names (US-34 AC2; up-next.ts), whose
//   details Home reads in the background; Home draws its rows once they are known, or after
//   UP_NEXT_WAIT_MS, so Up next doesn't push the rows down under the focus. OK on a favourite
//   channel plays it, with the favourites as its zap list. OK on a favourite film or series opens
//   its detail page (US-27, US-33): until that page's route exists, a film plays and a series opens
//   the Series section, never a dead end (05 P6).
import type { BadgeIndex } from '@salon/core/app';
import { type Favourite, type Progress } from '@salon/core/domain';
import {
  derived,
  writable,
  type PlayContext,
  type ReadableStore,
  type Unsubscribe,
  type ZapEntry,
} from '@salon/core/ports';
import { sectionDef } from '../../shell/header/sections.ts';
import type { AppContext, ScreenModel, TopSection } from '../../shell/types.ts';
import { removeFromContinue } from '../movie-detail/resume.ts';
import { homeRows, sameRows, summaryOf, zapEntriesOf } from './rows.ts';
import type { HomeDeps, HomeRow, UpNextCard, UpNextMemory } from './types.ts';
import { createUpNext, type UpNext } from './up-next.ts';

/** The browse tiles, in 05 §4.5's order. Accounts joins before Settings with US-06 (S07). */
export const HOME_TILES: readonly TopSection[] = ['live', 'movies', 'series', 'settings'];

/** After this long still reading the library, the rows' skeleton shows (05 §4.15.1). */
export const HOME_SLOW_MS = 500;

/**
 * Once the library is read, Home waits this long at most for Up next's series details (from the
 * repository's cache, as a rule) before it draws its rows; a late Up next row then joins.
 */
export const UP_NEXT_WAIT_MS = 300;

/** The zap list's ID for the favourite channels (ports `PlayContext.zapList`). */
const FAVOURITES_LIST = 'favourites';

export interface HomeModel extends ScreenModel {
  /** The rows with something in them, in order (US-16 AC2); a new value only when one changed. */
  readonly rows: ReadableStore<readonly HomeRow[]>;
  /** The library's badges (CORE-11b): the favourite films' watched tick and bar (US-31); null without one. */
  readonly badges: ReadableStore<BadgeIndex | null>;
  /** The active host's library has been read: the rows (or the first-run Home) can show. */
  readonly loaded: ReadableStore<boolean>;
  /** Still reading after {@link HOME_SLOW_MS}: a skeleton row shows meanwhile. */
  readonly slow: ReadableStore<boolean>;
  readonly tiles: readonly TopSection[];
  /** OK on a Continue watching card: plays it from where it stopped. */
  resume(record: Progress): void;
  /** OK on an Up next card (US-34 AC2): the series page's main button, with one OK. */
  playNext(card: UpNextCard): void;
  /** The card's ⋯ menu, ↺ Start over (US-40 AC2): plays it from its start. */
  startOver(record: Progress): void;
  /**
   * The card's ⋯ menu, "Remove from Continue watching" (US-40 AC4): the record goes, and the row
   * with it when it was the last; a toast says so. Resolves with whether it went.
   */
  remove(record: Progress): Promise<boolean>;
  /** OK on a favourite: a channel plays, a film or a series opens its detail page. */
  open(record: Favourite): void;
  /** A browse tile: opens the section, as its tab does. */
  openSection(section: TopSection): void;
}

const NO_ROWS: readonly HomeRow[] = [];
const NO_BADGES: ReadableStore<BadgeIndex | null> = writable(null);
const always = <T>(value: T): ReadableStore<T> => writable(value);

/** An episode's series, for the player's next episode (PlayContext `seriesId`); none for a film. */
function seriesOf(record: Progress): { readonly seriesId?: string } {
  const seriesId = record.seriesId ?? record.snapshot.seriesId;
  return seriesId === undefined ? {} : { seriesId };
}

/** The detail page of a favourite film or series (03 §3.6: `#/movie/:id`, `#/show/:id`). */
function detailPath(kind: 'movie' | 'series', id: string): string {
  return `/${kind === 'movie' ? 'movie' : 'show'}/${encodeURIComponent(id)}`;
}

export function createHomeModel(
  ctx: AppContext,
  deps: HomeDeps,
  memory: UpNextMemory = { details: new Map() },
): HomeModel {
  const { library, catalogue } = ctx.services;
  const upNext: UpNext | undefined =
    library === undefined
      ? undefined
      : createUpNext({ library, catalogue, clock: ctx.clock, memory });
  const rows =
    library === undefined || upNext === undefined
      ? always(NO_ROWS)
      : derived(
          [
            library.continueWatching,
            upNext.cards,
            library.favourites.live,
            library.favourites.movie,
            library.favourites.series,
          ],
          ([continueWatching, next, channels, movies, series]) =>
            homeRows(continueWatching, next, channels, movies, series),
          sameRows,
        );

  // The rows show once the library is read and Up next's details are known, or waited for long
  // enough; then they stay (a series joining Up next later never takes Home back to loading).
  const read = library === undefined ? always(true) : derived([library.state], ([s]) => s.loaded);
  const settled = upNext?.settled ?? always(true);
  const loaded = writable(false);
  const waited = writable(false);
  let stopWait: Unsubscribe | undefined;
  const check = (): void => {
    if (loaded.get() || !read.get()) return;
    if (settled.get() || waited.get()) {
      stopWait?.();
      stopWait = undefined;
      loaded.set(true);
      return;
    }
    stopWait ??= ctx.clock.after(UP_NEXT_WAIT_MS, () => waited.set(true));
  };
  const stopChecks = [read, settled, waited].map((store) => store.subscribe(check));
  check();

  // The skeleton only if the read is slow: a quick one (the usual case) shows the rows at once.
  const slow = writable(false);
  let stopSlow = loaded.get() ? undefined : ctx.clock.after(HOME_SLOW_MS, () => slow.set(true));
  const stopLoaded = loaded.subscribe((done) => {
    if (!done) return;
    stopSlow?.();
    stopSlow = undefined;
    slow.set(false);
  });

  // The live categories, so Live TV opens on cached data. Background: it never delays a screen,
  // and its failure is Live TV's to show.
  catalogue?.categories('live', { priority: 'background' }).catch(() => undefined);

  // The zap list of the favourite channels, built once per list (the controller keeps the array).
  let zapFor: readonly Favourite[] | undefined;
  let zapEntries: readonly ZapEntry[] = [];
  const zapList = (channels: readonly Favourite[]): readonly ZapEntry[] => {
    if (channels !== zapFor) {
      zapFor = channels;
      zapEntries = zapEntriesOf(channels);
    }
    return zapEntries;
  };

  /** Hands `ctx` to the player for the active account; false with no account or item. */
  const play = (record: Progress | Favourite, extra: Partial<PlayContext> = {}): boolean => {
    const account = deps.account.get();
    const item = summaryOf(record);
    if (account === null || item === null) return false;
    const tags = record.snapshot.langTags;
    return deps.player.play(ctx.navigation, {
      accountId: account.id,
      item,
      itemKey: record.itemKey,
      ...(tags === undefined ? {} : { langHint: tags }),
      ...extra,
    });
  };

  return {
    rows,
    badges: library?.badges ?? NO_BADGES,
    loaded,
    slow,
    tiles: HOME_TILES,
    resume(record) {
      const at = library?.resumeAt(record.itemKey);
      play(record, {
        ...(at === undefined ? {} : { startAtSec: at }),
        ...seriesOf(record),
      });
    },
    playNext(card) {
      const account = deps.account.get();
      if (account === null) return;
      const { action, last } = card;
      const tags = last.snapshot.langTags;
      deps.player.play(ctx.navigation, {
        accountId: account.id,
        item: card.item,
        itemKey: card.episodeKey,
        seriesId: card.seriesId,
        ...(tags === undefined ? {} : { langHint: tags }),
        ...(action.kind === 'resume' && action.atSec > 0 ? { startAtSec: action.atSec } : {}),
      });
    },
    startOver(record) {
      play(record, seriesOf(record));
    },
    remove(record) {
      return removeFromContinue(ctx, [record.itemKey]);
    },
    open(record) {
      const item = summaryOf(record);
      if (item === null) return;
      if (record.kind === 'live') {
        const channels = library?.favourites.live.get() ?? [];
        const entries = zapList(channels);
        const index = entries.findIndex((entry) => entry.itemKey === record.itemKey);
        play(record, index === -1 ? {} : { zapList: { listId: FAVOURITES_LIST, entries, index } });
        return;
      }
      if (record.kind !== 'movie' && record.kind !== 'series') return;
      if (ctx.navigation.navigate(detailPath(record.kind, item.id))) return;
      // No detail page yet (US-27, US-33): a film plays, a series opens its section.
      if (record.kind === 'movie') play(record);
      else ctx.navigation.navigate(sectionDef('series').path);
    },
    openSection(section) {
      ctx.navigation.navigate(sectionDef(section).path);
    },
    dispose() {
      stopSlow?.();
      stopLoaded();
      stopWait?.();
      for (const stop of stopChecks) stop();
      upNext?.dispose();
    },
  };
}
