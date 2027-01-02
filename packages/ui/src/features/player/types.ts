// What the player feature takes and gives (US-42). In their own file so the feature's entry
// (index.ts, in the first download) and its lazy screen share them without an import cycle.
import type {
  AccountView,
  BusyRefusal,
  CardEpisodes,
  GroupedLive,
  lineOf,
  listWith,
  OtherSources,
} from '@salon/core/app';
import type { PlayContext, ReadableStore, UiMode } from '@salon/core/ports';
import type { Navigation, PageAccount } from '../../shell/types.ts';
import type { LoadChannelCopies } from '../live/elsewhere.ts';
import type { LiveAccounts } from '../live/types.ts';
import type { GroupedZapLists } from '../live/zap-rows.ts';
import type { LinkWarning } from '../stream-link/link-warning.ts';

/** What `playerFeature` takes from the composition root. */
export interface PlayerDeps {
  /**
   * The account in use (US-69; ADR-0020 §12.2): a play of another saved account's item names that
   * account in the route, and the screen reads its catalogue. Absent (a test's shell): one account.
   */
  readonly session?: { readonly active: ReadableStore<PageAccount | null> };
  /** The prompt after a muted start names the device's gesture; the touch layout (05 §4.11.4). */
  readonly uiMode: UiMode;
  /**
   * The device has a file picker (PLY-07a; capability data, `subtitleFilesFor`, never the UI
   * mode): a film's or an episode's Subtitles menu offers "Load a subtitle file…". Absent: no.
   */
  readonly subtitleFiles?: boolean;
  /**
   * The first-use link warning before Copy stream link (US-45a; SEC-04), shared with the film page
   * so "Don't show this again" holds for both. Absent: the feature's own, for the page.
   */
  readonly links?: LinkWarning;
  /**
   * The starts the failure classifier found refused (US-51b; `watchBusyRetry`, core/app/errors):
   * while the controller waits its 3 s and tries once more, the player says so. Absent: "Starting…".
   */
  readonly busyRetry?: ReadableStore<BusyRefusal | null>;
  /**
   * Other sources (US-65; ADR-0020 §3): the policy the root made, once it is loaded (a lazy chunk,
   * made with two or more saved accounts). The route's load waits for it, so each screen has it
   * from its start; null (or absent) with one saved account, and the player is as before.
   */
  readonly sources?: () => Promise<PlayerSources | null>;
  /**
   * Settings → Playback → Autoplay next episode (US-35 AC2), followed while an episode plays.
   * Absent: on, its default.
   */
  readonly autoplay?: ReadableStore<boolean>;
  /**
   * Two or more accounts are saved: a player loaded without other sources (one account then, or a
   * chunk that didn't load) loads again at its next opening, so it has them.
   */
  readonly several?: () => boolean;
  /**
   * Grouped Live TV (US-67b): a channel chosen from one of its entries shows that entry's rows in
   * the list over the video, and grouped Live TV's entries beside them. Absent: one account's.
   */
  readonly grouped?: PlayerGrouped;
}

/** What the list over the video reads of grouped Live TV's lists: its entries, rows, stars, now/next. */
export type GuideGroupedLists = Pick<
  GroupedLive,
  'rail' | 'channels' | 'favourites' | 'starred' | 'setFavourite' | 'nowNext'
>;

/** What the list over the video reads of grouped Live TV (US-67b; ADR-0020 §4.8). */
export interface PlayerGrouped {
  /** Where Live TV keeps each grouped zap list's rows (the root's, shared with other sources). */
  readonly zap: Pick<GroupedZapLists, 'keep' | 'rowsOf'>;
  /** The lists across the accounts once Live TV has loaded them; null before. */
  readonly lists: () => GuideGroupedLists | null;
  /** Which other accounts have a favourite channel: asked when its sheet opens (US-72). */
  readonly copies?: LoadChannelCopies;
  /** Live TV's own lists, for a channel that was resumed without its list (./find-list.ts). */
  readonly accounts?: LiveAccounts | undefined;
}

/**
 * Where a channel that starts without its list was watched from (US-16): the player finds the list
 * while it plays (./find-list.ts).
 */
export interface WatchedFrom {
  /** The list it was watched from, by its ID (`LastChannel.listId`). Absent: none was kept. */
  readonly listId?: string | undefined;
  /** The favourites, when it is one of two or more: its list when that one is gone. */
  readonly favourites?: PlayContext['zapList'];
}

/**
 * What the player reads of the other-sources policy (PLY-28, core/app/playback/other-sources.ts)
 * and the saved accounts, for the nicknames (US-10: masked as every screen shows them).
 */
export interface PlayerSources extends Pick<
  OtherSources,
  'state' | 'notice' | 'list' | 'choose' | 'retryOrigin' | 'leave'
> {
  /** SessionService.accounts: the saved order, each nickname; two or more show the source line. */
  readonly accounts: ReadableStore<readonly AccountView[]>;
  /**
   * The policy's `lineOf`, handed over with it: the player's chunk then needs nothing of the
   * policy's module, which loads only with two saved accounts or more (04 B7).
   */
  readonly lineOf: typeof lineOf;
  /** The policy's `listWith`, for the same reason: a film's list with the copy chosen in it (CORE-20). */
  readonly listWith: typeof listWith;
  /**
   * What only another account has after `episode`, the last one of the series that plays (CORE-20;
   * OD-25 item 5): the end screen offers it, and nothing starts it by itself. Null without a card, and
   * nothing is read then. Never rejects.
   */
  nextElsewhere(episode: PlayContext, signal: AbortSignal): ReturnType<CardEpisodes['next']>;
}

/** What a list, a detail page or Home calls to play an item. */
export interface PlayerLauncher {
  /**
   * Hands `ctx` to the player and opens it on top (`/play/:kind/:id`). The route holds IDs only
   * (03 §3.6), so the item itself comes this way, in memory. False when the route didn't open.
   * `from`: for a channel handed over without a list.
   */
  play(navigation: Navigation, ctx: PlayContext, from?: WatchedFrom): boolean;
}

/** What a film's page takes: the launcher, and the film Next or Previous film left (US-70 AC10). */
export interface FilmLauncher extends PlayerLauncher {
  /**
   * The film the player was on when it closed, with its list, when Previous film or Next film had
   * moved it from the one handed over; null otherwise. Read once.
   */
  lastFilm?(): PlayContext | null;
}

/** What Live TV takes: the launcher, and where the player left a channel it zapped from (US-20). */
export interface LiveLauncher extends PlayerLauncher {
  /**
   * The live channel the player was last on, a zap or the list over the video having moved it
   * from the one handed over (US-20, US-21): Live TV lands on it, and on its category, after Back
   * (05 §4.11.3). Read once; null when the last item wasn't live, or after it was read.
   */
  lastChannel(): PlayContext | null;
}

/**
 * The launcher's hand-over: the last item asked for, read by the screen when it opens; the live
 * channel the screen was last on, which it writes as zaps move it; and the film it closed on.
 */
export interface Handoff {
  ctx: PlayContext | null;
  from?: WatchedFrom | undefined;
  channel?: PlayContext | null;
  /** The film the closed player was on, when it isn't the one handed over (US-70 AC10). */
  film?: PlayContext | null;
  /** The player was opened from a film's page: Back comes back to it (US-70 AC10). */
  onPage?: boolean;
}
