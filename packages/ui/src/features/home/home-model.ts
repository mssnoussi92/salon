// Home's model (US-16, US-69; 05 §4.5; ADR-0014 §4; ADR-0020 §10): the rows from the library, the
// browse tiles, and what a card or a tile does. Framework-free; the view reads the stores.
// - Whose rows (sources.ts): the account in use's library, or under All accounts every taking-part
//   account's. The model follows the view, and who takes part, in place: the cards that stay keep
//   their node and the focus, and while a library is being read the rows on screen stay as they are.
// - A card opens and plays from its account, which its record names under All accounts: the route
//   says `?acc=` when it isn't the one in use, and its resume point and its removal are its own
//   library's.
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
import type { BadgeIndex, GroupedChannel } from '@salon/core/app';
import type { AccountId, Favourite, LibrarySnapshot, Progress } from '@salon/core/domain';
import {
  writable,
  type PlayContext,
  type ReadableStore,
  type Unsubscribe,
  type ZapEntry,
} from '@salon/core/ports';
import { accountPath } from '../../shell/account-routes.ts';
import { sectionDef } from '../../shell/header/sections.ts';
import type { AppContext, ScreenModel, TopSection } from '../../shell/types.ts';
import { FAVOURITES_ID, FAVOURITES_LIST, zapEntriesOf } from '../live/lists.ts';
import { groupListIdOf, zapEntriesWith } from '../live/zap-rows.ts';
import { removeFromContinue } from '../movie-detail/resume.ts';
import { isGrouped, sameRows, summaryOf } from './rows.ts';
import { listsShown, sourceFor, type HomeSource } from './sources.ts';
import type {
  HomeChannel,
  HomeDeps,
  HomeRecord,
  HomeRow,
  UpNextCard,
  UpNextMemory,
} from './types.ts';

/** The browse tiles, in 05 §4.5's order. Accounts joins before Settings with US-06 (S07). */
export const HOME_TILES: readonly TopSection[] = ['live', 'movies', 'series', 'settings'];

/** After this long still reading the library, the rows' skeleton shows (05 §4.15.1). */
export const HOME_SLOW_MS = 500;

/**
 * Once the library is read, Home waits this long at most for Up next's series details (from the
 * repository's cache, as a rule) before it draws its rows; a late Up next row then joins.
 */
export const UP_NEXT_WAIT_MS = 300;

export interface HomeModel extends ScreenModel {
  /** The rows with something in them, in order (US-16 AC2); a new value only when one changed. */
  readonly rows: ReadableStore<readonly HomeRow[]>;
  /** The library's badges (CORE-11b): the favourite films' watched tick and bar (US-31); null without one. */
  readonly badges: ReadableStore<BadgeIndex | null>;
  /** The library, every one shown, has been read: the rows (or the first-run Home) can show. */
  readonly loaded: ReadableStore<boolean>;
  /** Still reading after {@link HOME_SLOW_MS}: a skeleton row shows meanwhile. */
  readonly slow: ReadableStore<boolean>;
  readonly tiles: readonly TopSection[];
  /** OK on a Continue watching card: plays it from where it stopped. */
  resume(record: HomeRecord<Progress>): void;
  /** OK on an Up next card (US-34 AC2): the series page's main button, with one OK. */
  playNext(card: UpNextCard): void;
  /** The card's ⋯ menu, ↺ Start over (US-40 AC2): plays it from its start. */
  startOver(record: HomeRecord<Progress>): void;
  /**
   * The card's ⋯ menu, "Remove from Continue watching" (US-40 AC4): the record goes, and the row
   * with it when it was the last; a toast says so. Resolves with whether it went. It leaves its
   * own server's library only.
   */
  remove(record: HomeRecord<Progress>): Promise<boolean>;
  /** OK on a favourite: a channel plays (its first source), a film or a series opens its page. */
  open(favourite: HomeChannel): void;
  /** A browse tile: opens the section, as its tab does. */
  openSection(section: TopSection): void;
}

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
  const rows = writable<readonly HomeRow[]>([], sameRows);
  const badges = writable<BadgeIndex | null>(null);
  const loaded = writable(false);

  // The rows show once the library is read and Up next's details are known, or waited for long
  // enough; then they stay (a series joining Up next later never takes Home back to loading).
  let waited = false;
  let stopWait: Unsubscribe | undefined;
  const check = (): void => {
    const read = source.read.get();
    seen ||= read;
    // Until it is read, a source draws nothing over what is on screen; nor while it reads a
    // library again, unless it can't keep its cards (`keepsRows`).
    if (read || (seen && !source.keepsRows)) {
      rows.set(source.rows.get());
      badges.set(source.badges.get());
    }
    if (loaded.get() || !read) return;
    if (source.settled.get() || waited) {
      stopWait?.();
      stopWait = undefined;
      loaded.set(true);
      return;
    }
    stopWait ??= ctx.clock.after(UP_NEXT_WAIT_MS, () => {
      waited = true;
      check();
    });
  };

  const from = { ctx, deps, memory, drawn: loaded, warmed: new Set<AccountId>() };
  let lists = listsShown(ctx, deps);
  let source: HomeSource = sourceFor(from, lists);
  let stopSource: readonly Unsubscribe[] = [];
  /** The source has been read since Home follows it. */
  let seen = false;
  const follow = (): void => {
    seen = false;
    const stores: readonly ReadableStore<unknown>[] = [
      source.rows,
      source.badges,
      source.read,
      source.settled,
    ];
    stopSource = stores.map((store) => store.subscribe(check));
    check();
  };
  const leave = (): void => {
    for (const stop of stopSource) stop();
    source.dispose();
  };
  follow();
  // Another view, or accounts that leave or come back so that two take part or don't any more: the
  // rows change in place, and the cards that stay keep the focus.
  const stopTogether = ctx.accounts?.together.subscribe(() => {
    const now = listsShown(ctx, deps);
    if (now === lists) return;
    lists = now;
    leave();
    source = sourceFor(from, lists);
    follow();
  });

  // The skeleton only if the read is slow: a quick one (the usual case) shows the rows at once.
  const slow = writable(false);
  let stopSlow = loaded.get() ? undefined : ctx.clock.after(HOME_SLOW_MS, () => slow.set(true));
  const stopLoaded = loaded.subscribe((done) => {
    if (!done) return;
    stopSlow?.();
    stopSlow = undefined;
    slow.set(false);
  });

  // The zap list of the favourite channels, built once per list (the controller keeps the array).
  let zapFor: readonly HomeChannel[] | undefined;
  let zapEntries: readonly ZapEntry[] = [];
  const zapList = (channels: readonly HomeChannel[]): readonly ZapEntry[] => {
    if (channels === zapFor) return zapEntries;
    zapFor = channels;
    // One list or the other: a source gives records, or channels with their sources.
    const grouped = channels.filter(isGrouped);
    if (grouped.length === 0) {
      zapEntries = zapEntriesOf(channels.flatMap((each) => (isGrouped(each) ? [] : [each])));
    } else {
      zapEntries = zapEntriesWith(grouped);
      deps.accounts?.zap.keep(zapEntries, grouped);
    }
    return zapEntries;
  };
  const channelsShown = (): readonly HomeChannel[] => {
    const row = rows.get().find(({ id }) => id === 'channels');
    return row?.id === 'channels' ? row.items : [];
  };

  /** The account a record's card opens or plays from: its own, or the one in use. */
  const accountOf = (record: { readonly accountId?: AccountId }): AccountId | undefined =>
    record.accountId ?? deps.account.get()?.id;

  /** Hands `ctx` to the player for the record's account; false with no account or item. */
  const play = (
    record: HomeRecord<Progress | Favourite>,
    extra: Partial<PlayContext> = {},
  ): boolean => {
    const accountId = accountOf(record);
    const item = summaryOf(record);
    if (accountId === undefined || item === null) return false;
    const tags = record.snapshot.langTags;
    return deps.player.play(ctx.navigation, {
      accountId,
      item,
      itemKey: record.itemKey,
      ...(tags === undefined ? {} : { langHint: tags }),
      ...extra,
    });
  };

  /** A channel several accounts may have: its first source plays, the row's others behind it. */
  const playGrouped = (row: GroupedChannel): void => {
    const { accountId, item, itemKey, langHint } = row.sources[0];
    const entries = zapList(channelsShown());
    const index = entries.findIndex((entry) => entry.itemKey === itemKey);
    deps.player.play(ctx.navigation, {
      accountId,
      item,
      itemKey,
      ...(langHint.length === 0 ? {} : { langHint }),
      ...(index === -1
        ? {}
        : { zapList: { listId: groupListIdOf(FAVOURITES_ID), entries, index } }),
    });
  };

  const libraryOf = (record: LibrarySnapshot) => source.libraryOf(record.libraryKey);

  return {
    rows,
    badges,
    loaded,
    slow,
    tiles: HOME_TILES,
    resume(record) {
      const at = libraryOf(record)?.resumeAt(record.itemKey);
      play(record, {
        ...(at === undefined ? {} : { startAtSec: at }),
        ...seriesOf(record),
      });
    },
    playNext(card) {
      const { action, last } = card;
      const accountId = accountOf(last);
      if (accountId === undefined) return;
      const tags = last.snapshot.langTags;
      deps.player.play(ctx.navigation, {
        accountId,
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
      const library = libraryOf(record);
      if (library === undefined) return Promise.resolve(false);
      const services = { ...ctx.services, library };
      return removeFromContinue({ ...ctx, services }, [record.itemKey]);
    },
    open(favourite) {
      if (isGrouped(favourite)) {
        playGrouped(favourite);
        return;
      }
      const item = summaryOf(favourite);
      if (item === null) return;
      if (favourite.kind === 'live') {
        const entries = zapList(channelsShown());
        const index = entries.findIndex((entry) => entry.itemKey === favourite.itemKey);
        play(
          favourite,
          index === -1 ? {} : { zapList: { listId: FAVOURITES_LIST, entries, index } },
        );
        return;
      }
      if (favourite.kind !== 'movie' && favourite.kind !== 'series') return;
      const path = detailPath(favourite.kind, item.id);
      const inUse = deps.account.get()?.id;
      if (ctx.navigation.navigate(accountPath(path, favourite.accountId, inUse))) return;
      // No detail page yet (US-27, US-33): a film plays, a series opens its section.
      if (favourite.kind === 'movie') play(favourite);
      else ctx.navigation.navigate(sectionDef('series').path);
    },
    openSection(section) {
      ctx.navigation.navigate(sectionDef(section).path);
    },
    dispose() {
      stopSlow?.();
      stopLoaded();
      stopWait?.();
      stopTogether?.();
      leave();
    },
  };
}
