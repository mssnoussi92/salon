// The PlaybackController, its connection lease and the route selector (03 §3.4.5, §4.5, §6.3;
// ADR-0005 §1, §3–§7; US-47; AGENTS.md rule 4). Contract file (CORE-01): a change needs an ADR.
// Implemented in core/app/playback (PLT; PLY-01a starts with a design PR that may refine the
// internals, not these signatures). The read side the UI needs (tracks, "Still watching?", the
// external outcome, the muted start) is part of this freeze, so M2 needs no port change.
import type {
  AccountId,
  AppError,
  ItemKey,
  ItemKind,
  ItemSummary,
  LangTag,
  MovieDetail,
  Programme,
  TrackLang,
} from '../domain/index.ts';
import type { BadgeCode, CapabilityProfile, PlaybackRoute } from './capabilities.ts';
import type { ServerCapabilities } from './companion.ts';
import type { ExternalKind, ExternalOpenResult } from './external.ts';
import type { EngineId, Track } from './player.ts';
import type { PlaybackSource } from './source.ts';
import type { ReadableStore } from './store.ts';

/** `external`: the stream went to another app (PLY-13). `handoff`: the phone-to-TV handoff (v0.2). */
export const RELEASE_REASONS = [
  'zap',
  'back',
  'hidden',
  'idle-timeout',
  'account-switch',
  'ended',
  'error',
  'external',
  'handoff',
] as const;
export type ReleaseReason = (typeof RELEASE_REASONS)[number];

/**
 * The item the person chose, when another saved account's copy of it plays instead (ADR-0020 §3).
 */
export interface PlayOrigin {
  readonly accountId: AccountId;
  readonly itemKey: ItemKey;
  readonly item: ItemSummary;
  /**
   * An episode's series, in the origin's account: the progress record's `seriesId` and snapshot,
   * and the next episode. Never the copy's (`PlayContext.seriesId` is the copy's own).
   */
  readonly seriesId?: string;
  /**
   * The origin's category tags: the progress record's snapshot. The copy's own are
   * `PlayContext.langHint`.
   */
  readonly langHint?: readonly LangTag[];
}

/** One channel of a zap list: what the banner shows and the next PlayContext needs, at once. */
export interface ZapEntry {
  readonly itemKey: ItemKey;
  readonly item: ItemSummary;
  /** Its category's tags; per entry, because Favourites mix categories (ADR-0019 §6). */
  readonly langHint?: readonly LangTag[];
  /**
   * The account this entry plays from (grouped Live TV, ADR-0020 §4). Absent: the list's account,
   * `ctx.origin?.accountId ?? ctx.accountId` of the context that holds the list.
   */
  readonly accountId?: AccountId;
}

export interface PlayContext {
  readonly accountId: AccountId;
  readonly item: ItemSummary;
  readonly itemKey: ItemKey;
  /**
   * A category or Favourites: what CH± and up/down walk through (US-20, US-22). The screen's own
   * array, passed by reference: the controller fills the banner within 100 ms and builds the next
   * PlayContext from it, with no lookup; `previousChannel()` keeps the previous context whole.
   */
  readonly zapList?: {
    readonly listId: string;
    readonly entries: readonly ZapEntry[];
    readonly index: number;
  };
  readonly seriesId?: string;
  readonly startAtSec?: number;
  /** The item's category tags: the hint when tracks carry no language (ADR-0019 §6). */
  readonly langHint?: readonly LangTag[];
  /**
   * Present when this context plays another saved account's copy of what the person chose
   * (ADR-0020 §3). `accountId`, `item`, `itemKey`, `seriesId` and `langHint` are the copy's
   * (resolve, lease, classifier, PlayInfo, banner, track hints); `zapList` stays the origin's;
   * `origin` is the chosen item. The library writes under `origin.itemKey` with the origin's
   * snapshot (`origin.item`, `origin.seriesId`, `origin.langHint`: resume points, the player's
   * favourite), and the next episode comes from `origin.seriesId` in the origin's account. A start
   * with an origin gets no busy retry: the next source is the retry. A zap builds its context from
   * the zap list as before, with no origin, from the entry's account (`ZapEntry.accountId`, else
   * the list's). Previous channel keeps the previous context whole, a copy's with its origin, so it
   * plays that copy again from the copy's account (ADR-0020 §3.9).
   */
  readonly origin?: PlayOrigin;
}

/** The US-47 state machine. */
export type PlaybackState =
  | { readonly s: 'idle' }
  | {
      readonly s: 'starting';
      readonly ctx: PlayContext;
      readonly route: PlaybackRoute;
      readonly since: number;
    }
  | {
      readonly s: 'playing';
      readonly ctx: PlayContext;
      readonly route: PlaybackRoute;
      /** Mirrors the engine's `pause` and `playing` events, so a pause by the platform counts. */
      readonly paused: boolean;
      /** Started without sound: "Press OK for sound" until `unmute()` (US-20b). */
      readonly muted: boolean;
    }
  | { readonly s: 'recovering'; readonly ctx: PlayContext; readonly attempt: 1 | 2 | 3 }
  | { readonly s: 'releasing'; readonly reason: ReleaseReason }
  | {
      readonly s: 'failed';
      readonly ctx: PlayContext;
      readonly error: AppError;
      /**
       * The external kinds left in the route list, offered after the in-app routes failed
       * (US-43 AC3: desktop live, hls.js then `copy-link`). `[]` when there are none.
       */
      readonly external: readonly ExternalKind[];
    };

/** Shown within 100 ms of a zap, before the settle delay ends (US-20). */
export interface ChannelBanner {
  readonly itemKey: ItemKey;
  readonly num?: number;
  readonly title: string;
  readonly image?: string;
  readonly nowNext?: readonly Programme[];
}

/** For DomainEvents (`playbackStarted`, `playbackEnded`) and the perf log: kind and ID, never a URL. */
export interface PlayInfo {
  readonly accountId: AccountId;
  readonly itemKey: ItemKey;
  readonly kind: ItemKind;
}

/** A track as the menus list it (US-44 AC1–AC3). */
export interface PlaybackTrack extends Track {
  /** `lang` or `label` normalised by the ADR-0019 §6 table; absent when it names none of the three. */
  readonly trackLang?: TrackLang;
}

/**
 * Who chose the current track (UX §4.18 "automatic"): `auto` = TrackPreferences or the category
 * hint (PLY-01f); `user` = picked during this playback or remembered for this item (US-44 AC1, AC2,
 * AC7); `engine` = the engine's default, because nothing matched.
 */
export type TrackChooser = 'auto' | 'user' | 'engine';

/** The read side of the track menus. Both lists are empty while nothing plays. */
export interface PlaybackTracks {
  /** Empty: the menu is hidden, never shown empty (US-44 AC3). */
  readonly audio: readonly PlaybackTrack[];
  readonly text: readonly PlaybackTrack[];
  readonly audioId: string | null;
  /** `null` = subtitles off. */
  readonly textId: string | null;
  readonly audioBy: TrackChooser;
  readonly textBy: TrackChooser;
}

/** "Still watching?" is open (US-47 AC2). */
export interface StillWatching {
  /** `Clock.monotonic()` at which playback stops unless confirmed: 60 s after the dialog opened. */
  readonly deadline: number;
}

export type ExternalOption = ExternalKind;

/**
 * What `openExternally` gives back (US-45). `show-link` answers `copy-link` (desktop, US-45 AC3):
 * the link to show in a selectable field, as a PlaybackSource so `salon/no-raw-stream-url-log`
 * still guards it. The UI holds it only while the field is open and never stores or logs it (no
 * Clipboard API, AGENTS.md rule 6). `unknown`: show the "install VLC" hint after 2 s (US-45 AC1).
 */
export type ExternalOutcome =
  | { readonly result: ExternalOpenResult }
  | { readonly result: 'show-link'; readonly source: PlaybackSource };

/** One per app, on the main thread (ADR-0005 §1). */
export interface PlaybackController {
  readonly state: ReadableStore<PlaybackState>;
  /** Updated at most 4 times a second. */
  readonly position: ReadableStore<{ readonly current: number; readonly duration?: number }>;
  /** Updates within 100 ms of a zap. */
  readonly banner: ReadableStore<ChannelBanner | null>;
  /** The track menus' read side, languages already normalised (US-44 AC1–AC3, AC7). */
  readonly tracks: ReadableStore<PlaybackTracks>;
  /**
   * The controller owns the idle timeouts (ADR-0005 §1): after 4 h of live playback with no input
   * it opens "Still watching?", and at `deadline` it stops with `idle-timeout`. The player feature
   * only shows the dialog.
   */
  readonly stillWatching: ReadableStore<StillWatching | null>;
  /**
   * Tries the in-app routes only (`direct`, `relay`): another app is offered, never opened by
   * itself (`externalOptions`, `failed.external`). Settles when the state leaves `starting`, or
   * when a newer play, zap or stop replaces it. Never rejects: a failure is the `failed` state.
   */
  play(ctx: PlayContext): Promise<void>;
  /** Banner now; tune after the settle delay (default 400 ms, A1). */
  zap(step: 1 | -1): void;
  /** LIVE-05. */
  previousChannel(): void;
  togglePause(): void;
  /** Sound on after a muted start (US-20b). */
  unmute(): void;
  seekBy(deltaSec: number): void;
  seekTo(sec: number): void;
  selectAudio(id: string): void;
  selectText(id: string | null): void;
  /** "Yes, still watching": the 4-hour count starts again. */
  confirmStillWatching(): void;
  /**
   * The external kinds this device offers for the item, from `ExternalPlayerPort.options` (empty
   * on the LG). Needs no URL, so a detail page can draw its buttons (US-45, UX §4.8).
   */
  externalOptions(ctx: PlayContext): readonly ExternalKind[];
  /**
   * PLY-13. Releases the lease first (reason `external`), resolves the original URL for `ctx` (the
   * item shown on a detail page, where nothing plays; absent = the item playing now), then hands
   * it to the other app, or to the UI for `copy-link`.
   */
  openExternally(option: ExternalOption, ctx?: PlayContext): Promise<ExternalOutcome>;
  /** Resolves only after the source is detached. */
  stop(reason: ReleaseReason): Promise<void>;
}

/** Who holds the account's single stream connection. */
export interface LeaseHolder {
  readonly itemKey: ItemKey;
  readonly via: PlaybackRoute['via'];
  readonly engine?: EngineId;
}

export interface LeaseGrant {
  readonly holder: LeaseHolder;
  /** Runs the holder's `detach` once (later calls wait for the same run), then frees the lease. */
  release(reason: ReleaseReason): Promise<void>;
}

/**
 * The connection lease (ADR-0005 §1; AGENTS.md rule 4): exactly one per app, owned by the
 * PlaybackController. No preview, prefetch, probe or second `<video>` ever opens a stream.
 * `acquire` first releases the current holder (its `detach`, normally the engine's `release()`)
 * and resolves only after that has resolved, so two stream requests never overlap (US-20 AC4).
 */
export interface StreamLease {
  readonly holder: ReadableStore<LeaseHolder | null>;
  /**
   * `detach` stops this holder: it resolves when no further stream request can happen. An external
   * holder (VLC) releases at once: the other app's connection is outside the app's control.
   * Rejects if `signal` aborts first (a newer zap); the lease is then not granted.
   */
  acquire(
    holder: LeaseHolder,
    detach: () => Promise<void>,
    signal: AbortSignal,
  ): Promise<LeaseGrant>;
}

/** Orders the routes for a source on this device (03 §3.7), refined by `canPlayType` and learned failures. */
export interface RouteSelector {
  /** Ordered: try the first; on a format or CORS error, try the next one once (US-43 AC3). */
  routes(
    source: PlaybackSource,
    device: CapabilityProfile,
    server: ServerCapabilities | null,
  ): PlaybackRoute[];
  /** MOV-04, never blocking. */
  badge(item: ItemSummary, detail?: MovieDetail): BadgeCode | null;
  /** US-28 AC3: stores the container and codecs (a CapabilityMemo), never the URL. */
  rememberFailure(source: PlaybackSource, engine: EngineId): Promise<void>;
}
