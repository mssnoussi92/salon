// How the PlaybackController is built, and the seams later items fill (PLY-01a design PR;
// DESIGN.md §3). The controller's public interface is the frozen `PlaybackController` in
// core/ports/playback.ts (CORE-01): nothing here changes it. `createPlaybackController` and
// `createStreamLease` arrive with the implementation PR.
import type { DataClient } from '../../data/index.ts';
import type { AccountId, AppError, ItemSummary, Programme, TrackLang } from '../../domain/index.ts';
import type {
  CapabilityProfile,
  Clock,
  DeviceInfo,
  EngineError,
  EngineId,
  EngineTracks,
  ExternalPlayerPort,
  InputSource,
  Lifecycle,
  Logger,
  PlaybackController,
  PlaybackPrefs,
  PlaybackRoute,
  PlaybackSource,
  PlaybackTrack,
  PlayContext,
  PlayerEngineFactory,
  PlayInfo,
  ReadableStore,
  ReleaseReason,
  RouteSelector,
  ServerCapabilities,
  StreamLease,
  Track,
  Unsubscribe,
  VideoHost,
} from '../../ports/index.ts';
import { MB } from '../../ports/index.ts';

/** The zap settle delay (US-20 AC3; 03 §0.2 A1). OD-08 default; G0-10 (try 250–300 ms) did not run. */
export const DEFAULT_SETTLE_MS = 400;
/** `starting` with no first frame this long fails (US-47 state diagram; 03 §6.3). */
export const START_TIMEOUT_MS = 15_000;
/** Live playback with no input this long opens "Still watching?" (US-47 AC2). */
export const LIVE_IDLE_MS = 4 * 60 * 60 * 1000;
/** "Still watching?" stops playback this long after it opened (US-47 AC2; UX §4.11.2). */
export const STILL_WATCHING_MS = 60_000;
/** `position` changes at most 4 times a second (ports/playback.ts). */
export const POSITION_INTERVAL_MS = 250;
/**
 * A detach still running after this long logs a warning, so a stuck engine shows in Diagnostics
 * (US-47 AC1's 2 s budget). The lease is never freed on a timer (DESIGN.md §5.1, L5).
 */
export const RELEASE_WARN_MS = 2_000;
/**
 * GA-4's fallback (03 §1.4): a `playing` stream the user didn't pause, with no `timeupdate` and
 * no input this long, is released as if the page were hidden (DESIGN.md §9.1; PLY-01e).
 */
export const WATCHDOG_MS = 30_000;
/** A live stream stalled this long goes to `recovering` (US-24 AC1; DESIGN.md §7.1). */
export const STALL_LIVE_MS = 8_000;
/** A film or an episode stalled this long goes to `recovering` (US-46 AC1). */
export const STALL_VOD_MS = 10_000;
/**
 * The waits before recovery's tries 1, 2 and 3 (US-24 AC1, US-46 AC1). The lease is free during
 * each, so the provider has it to let the slot go (03 §4.5; U5, G0-5 not run).
 */
export const RECOVERY_WAITS_MS: readonly number[] = [1_000, 2_000, 4_000];
/** Play after a pause this long reloads from the original URL at the paused position (US-46 AC2). */
export const LONG_PAUSE_MS = 5 * 60 * 1000;
/** A film's or an episode's position goes to the library this often while it plays (US-40 AC1). */
export const RESUME_SAVE_MS = 10_000;
/**
 * ACCOUNT_BUSY's one automatic retry comes this long after the release, unless the classifier gives
 * its own delay (`AppError.retryAfterMs`; 03 §6.1, "per provider, set after Gate 0").
 */
export const BUSY_RETRY_MS = 3_000;
/**
 * After a seek made in place, an error or a lasting stall this soon is the seek's (BUG-SEEK-1): the
 * stream couldn't serve the new place from what it held, so the controller opens it again there at
 * once instead of waiting for recovery.
 */
export const SEEK_WATCH_MS = 5_000;
/**
 * A stall that starts within SEEK_WATCH_MS of a seek and lasts this long opens the stream again at
 * its place (BUG-SEEK-1). Chromium waits a moment (`waiting`) on every seek, even inside what it
 * holds, so a shorter one is the seek's own wait.
 */
export const SEEK_STALL_MS = 3_000;

/** Every delay the controller owns, so a test or a G0-10 result can change one (DESIGN.md §3). */
export interface PlaybackTimings {
  readonly settleMs: number;
  readonly startTimeoutMs: number;
  readonly liveIdleMs: number;
  readonly stillWatchingMs: number;
  readonly positionIntervalMs: number;
  readonly releaseWarnMs: number;
  /** 0 turns the watchdog off (the spec harness: its fake engines send no `timeupdate`). */
  readonly watchdogMs: number;
  readonly stallLiveMs: number;
  readonly stallVodMs: number;
  /** One wait per try: three, as `recovering.attempt` counts them. */
  readonly recoveryWaitsMs: readonly number[];
  readonly longPauseMs: number;
  readonly resumeSaveMs: number;
  readonly busyRetryMs: number;
  readonly seekWatchMs: number;
  readonly seekStallMs: number;
}

export const DEFAULT_TIMINGS: PlaybackTimings = {
  settleMs: DEFAULT_SETTLE_MS,
  startTimeoutMs: START_TIMEOUT_MS,
  liveIdleMs: LIVE_IDLE_MS,
  stillWatchingMs: STILL_WATCHING_MS,
  positionIntervalMs: POSITION_INTERVAL_MS,
  releaseWarnMs: RELEASE_WARN_MS,
  watchdogMs: WATCHDOG_MS,
  stallLiveMs: STALL_LIVE_MS,
  stallVodMs: STALL_VOD_MS,
  recoveryWaitsMs: RECOVERY_WAITS_MS,
  longPauseMs: LONG_PAUSE_MS,
  resumeSaveMs: RESUME_SAVE_MS,
  busyRetryMs: BUSY_RETRY_MS,
  seekWatchMs: SEEK_WATCH_MS,
  seekStallMs: SEEK_STALL_MS,
};

/**
 * An engine that can tell whether a seek to `sec` plays from what it already holds, with no new
 * request to the provider (BUG-SEEK-1). Not part of the frozen `PlayerEngine` port: the controller
 * asks only an engine that has it, and one without it seeks in place, as before. The html5 engine
 * reads its `<video>`'s buffered ranges. Proposed as `PlayerEngine.canSeekInPlace?` (contract change,
 * TL; BUG-SEEK-1 brief §3).
 */
export interface SeekInPlace {
  canSeekInPlace(sec: number): boolean;
}

/**
 * What an engine rejects a start with when the stream gives its sound and no picture: `decode`, and
 * this, so that the words don't blame the file's format (CHORE-CARDS-18). Not part of the frozen
 * `EngineError`: the classifier looks for it. The html5 engine alone says it (CORE-20). Proposed as
 * `EngineError.soundAlone?` (contract change, TL).
 */
export interface SoundAlone extends EngineError {
  readonly kind: 'decode';
  readonly soundAlone: true;
}

/**
 * What an engine's tracks say beside the lists when the stream has a sound and this device plays none of
 * them (AND-04): the picture plays, in silence. Not part of the frozen `EngineTracks`, as
 * {@link SoundAlone}; the `media3` engine alone says it. The controller's `tracks` keep it for as long as
 * the engine says so, and the player puts it in words (AND-05b; features/player/sound-line.tsx).
 */
export interface SoundLost extends EngineTracks {
  readonly soundLost: true;
}

/**
 * One subtitle of text from outside the stream (PLY-07a): its times in seconds, and its words as
 * WebVTT cue text, lines joined by `\n`, escaped, with the tags `<i>`, `<b>` and `<u>` only.
 */
export interface SubtitleCue {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/**
 * Subtitles from outside the stream (PLY-07a, OD-09 §2): a `.srt` or `.vtt` file from the device
 * now; PLY-07b's online search through the companion gives the same shape. Held in memory for the
 * item only: never stored, never logged, never sent.
 */
export interface OutsideSubtitles {
  /** Where they came from: a file on the device now (PLY-07a), the online search later (PLY-07b). */
  readonly source: 'file' | 'online';
  /** What the menu lists them by: the file's name, less its `.srt` or `.vtt`. */
  readonly label: string;
  /**
   * The words as one WebVTT file, each cue moved by `offsetSec` (+ later, − earlier). They bring
   * what writes it with them (./subtitles.ts, by the reader's part), so the controller holds none of
   * it: it is in the first download, and most films have no subtitles from outside (CHORE-SIZE-17).
   */
  vtt(offsetSec: number): string;
}

/** The largest subtitle file read (PLY-07a: "refuse files over 2 MB"). */
export const SUBTITLE_FILE_MAX_BYTES = 2 * MB;

/** Why a file gave no subtitles: the words the player shows for each are its own. */
export type SubtitleFileProblem = 'too-large' | 'no-cues';

export type SubtitleFileResult =
  | { readonly ok: true; readonly subtitles: OutsideSubtitles }
  | { readonly ok: false; readonly problem: SubtitleFileProblem };

/** `readSubtitleFile` (./subtitle-file.ts), which `loadSubtitleReader` gives. */
export type ReadSubtitleFile = (name: string, bytes: Uint8Array) => SubtitleFileResult;

/**
 * The id the outside subtitles have in `PlaybackTracks.text` (last in the list, by their label):
 * the menus pick them with the frozen `selectText(OUTSIDE_TEXT_ID)`, and turn them off with
 * `selectText(null)` or another track.
 */
export const OUTSIDE_TEXT_ID = 'outside-subtitles';

/** The timing offset's bounds, in seconds either way (PLY-07a: a downloaded file's drift). */
export const OUTSIDE_OFFSET_MAX_SEC = 600;

/** The outside subtitles of the item playing, as the player shows them. */
export interface OutsideTextState {
  /** As `PlaybackTracks.text` lists it: `OUTSIDE_TEXT_ID`, the label, no language. */
  readonly track: PlaybackTrack;
  readonly source: OutsideSubtitles['source'];
  /** Seconds added to every cue: + shows them later, − earlier. 0 for each new file and item. */
  readonly offsetSec: number;
}

/** What an engine shows as the outside subtitles: WebVTT text, its cues already shifted. */
export interface OutsideTextTrack {
  readonly vtt: string;
  readonly label: string;
  /** Showing, or loaded and hidden (the user turned subtitles off or picked another track). */
  readonly showing: boolean;
}

/**
 * An engine that can show subtitles from outside the stream (PLY-07a). Not part of the frozen
 * `PlayerEngine` port: the controller feature-checks it, as it does `SeekInPlace` (BUG-SEEK-1). The
 * html5 engine puts the text on its `<video>` as one `<track>` from a `blob:` URL, never lists it
 * in `tracks()` and leaves it alone in `selectText()`; a `release()` takes it away. Proposed as
 * `PlayerEngine.setOutsideText?` (contract change, TL; PLY-07a brief §3).
 */
export interface OutsideTextEngine {
  /** Shows `track` in place of the last one; null takes it away. */
  setOutsideText(track: OutsideTextTrack | null): void;
}

/**
 * The controller's side of the outside subtitles (PLY-07a), for the player. Not part of the frozen
 * `PlaybackController`: `PlaybackControllerHandle` has it, and the player finds it at run time with
 * `outsideSubtitlesOf`. Proposed as `PlaybackController` members (contract change, TL).
 */
export interface OutsideSubtitlesControl {
  /** The outside subtitles of the film or episode playing (or last started); null when none. */
  readonly outsideText: ReadableStore<OutsideTextState | null>;
  /**
   * Shows `subtitles` over the film or episode playing, or last started (picked as the user's
   * subtitles, the offset at 0), in place of any earlier ones. They come back after each reload of
   * that item (a far seek, a recovery, the long pause, Try again) and go when another item starts.
   * False, changing nothing, for live, with nothing started, or on an engine that can't show them.
   */
  addSubtitles(subtitles: OutsideSubtitles): boolean;
  /** Moves every cue by `deltaSec` (the menu's −/+ 0.5 s), within ±OUTSIDE_OFFSET_MAX_SEC. */
  shiftSubtitles(deltaSec: number): void;
}

/**
 * A route selector that unlearns (US-43): once a source plays on an engine, the failure it learned
 * for that container and engine (US-28 AC3) is dropped, so one broken file doesn't mark its
 * container for good. Not part of the frozen `RouteSelector` port: the controller calls it at the
 * first frame only on a selector that has it (`createRouteSelector` does). Never rejects.
 */
export interface ForgetsFailures {
  forgetFailure(source: PlaybackSource, engine: EngineId): Promise<void>;
}

/**
 * The one data-runtime call the controller makes: the ORIGINAL url, built without any network call
 * (03 §4.5). The SourceProvider lives in the data worker (ADR-0008), so the main thread reaches its
 * `resolvePlayback` through the DataClient, keyed by `PlayContext.accountId`. It takes no
 * AbortSignal: a result that arrives for a superseded attempt is dropped (DESIGN.md §6).
 */
export type PlaybackResolver = Pick<DataClient, 'resolvePlayback'>;

/** What went wrong with an attempt, for the classifier (03 §6.3). Never holds the URL. */
export interface StartFailure {
  /**
   * `resolve`: no URL; `start`: before the first frame; `playing`: after it, once recovery's three
   * tries failed (DESIGN.md §7.1), a reopen's included (it goes on as recovery, §7.3).
   */
  readonly phase: 'resolve' | 'start' | 'playing';
  /** The engine's error; absent for a resolve failure and the start timeout. */
  readonly engine?: EngineError;
  /** The 15 s start timeout (START_TIMEOUT_MS) fired. */
  readonly timedOut?: boolean;
  /** A resolve failure's AppError, as `toAppError` copied it. */
  readonly error?: AppError;
}

/** What the classifier found: the AppError the `failed` state shows, and a hint for the start. */
export interface ClassifiedFailure extends AppError {
  /**
   * A start of an Active account that failed with no HTTP status the engine could see (BUG-PLY-13;
   * html5 never sees one, 03 §6.3): a slot the provider hasn't freed yet looks the same as a title
   * that doesn't play. The start gets the refusal's one automatic retry, and nothing says "busy".
   * The controller drops the hint: it is in no state.
   */
  readonly maybeRefused?: true;
}

/**
 * Turns a failure into the AppError the `failed` state shows. Called only after the lease is free
 * (03 §6.3: "never diagnose while a stream is open"), and never sends a request to a stream URL.
 * `createFailureClassifier` is 03 §6.3's flow as data (PLY-01b; DESIGN.md §6.5). `ACCOUNT_BUSY`
 * on a start gets one automatic retry, after its `retryAfterMs` or `busyRetryMs`, and so does a
 * start that may have been refused (`maybeRefused`).
 */
export type FailureClassifier = (
  failure: StartFailure,
  ctx: PlayContext,
  signal: AbortSignal,
) => Promise<ClassifiedFailure>;

/** `Clock.monotonic()` marks of one start, for DIAG-10 (app share and network share, A1). */
export interface StartMarks {
  /** play() was called, or the last zap or previous-channel press. */
  readonly input: number;
  /** A zap's settle delay ended; absent for a plain play(). Kept apart from the app share (A1). */
  readonly settled?: number;
  /** `PlayerEngine.load()` was called: the stream request goes out. */
  readonly request: number;
  readonly firstFrame: number;
}

/** The last position, read synchronously before the detach. `duration` is absent for live. */
export interface PositionSnapshot {
  readonly current: number;
  readonly duration?: number;
}

/**
 * Why a film's or an episode's position is handed over (US-40 AC1; DESIGN.md §7.2): `tick` every
 * `resumeSaveMs` of play, `pause`, `recovering` (an error or a stall, as recovery starts), and the
 * release reasons (Back, hidden, error, zap, ended, ...), as the state enters `releasing`.
 */
export type ResumeMoment = 'tick' | 'pause' | 'recovering' | ReleaseReason;

/**
 * Cross-cutting listeners the composition root wires (DomainEvents `playbackStarted` and
 * `playbackEnded`, the DIAG-10 perf log in CORE-14, resume saving: `createResumeSaver`, PLY-01b).
 * Every call is synchronous: they must not throw (the controller catches and logs) and must not
 * delay the release (US-47 AC1: within 2 s). PlayInfo carries kind and ID, never a URL.
 */
export interface PlaybackObserver {
  /**
   * The first frame of an attempt (not of a route fallback that failed, a recovery or a reopen).
   * `ctx` names the item, as `position`'s does.
   */
  started?(info: PlayInfo, route: PlaybackRoute, marks: StartMarks, ctx: PlayContext): void;
  /** Before the detach of an in-app holder, with the reason the state shows. */
  releasing?(info: PlayInfo, reason: ReleaseReason, at: PositionSnapshot): void;
  /**
   * A film's or an episode's position to keep (US-40 AC1), read synchronously from the engine:
   * only once the stream showed its first frame, never for live (US-40 AC5), never from an engine
   * already let go (DESIGN.md §7.2). `ctx` names the item; the position is never 0 by accident.
   */
  position?(ctx: PlayContext, at: PositionSnapshot, moment: ResumeMoment): void;
}

/** The two track lists as the tracks store shows them, and the audio track playing now. */
export interface TrackLists {
  readonly audio: readonly PlaybackTrack[];
  readonly text: readonly PlaybackTrack[];
  /**
   * The audio track selected now: the engine's default, or an earlier choice. The policy reads its
   * language when no track matches the audio order (ADR-0019 §6 step 3). Null with no audio track.
   */
  readonly audioId: string | null;
}

/**
 * The automatic choice. An absent id leaves the engine's choice; `textId: null` = subtitles off.
 * `audioBy` and `textBy` say who the tracks store credits (default `'auto'`): `'user'` for the
 * item's remembered choice (US-44 AC1, AC2; `TrackChooser`).
 */
export interface TrackChoice {
  readonly audioId?: string;
  readonly textId?: string | null;
  readonly audioBy?: 'auto' | 'user';
  readonly textBy?: 'auto' | 'user';
}

/**
 * The track rules of ADR-0019 §6 and US-44: `createTrackPolicy` (PLY-01f; the seam is PLY-01a's).
 * Without a policy the controller keeps the engine's choice (`'engine'`) and leaves `trackLang`
 * absent.
 */
export interface TrackPolicy {
  /** ADR-0019 §6 table: `fr`, `fre`, "Français" → `fr`, ...; undefined for any other language. */
  langOf(track: Track): TrackLang | undefined;
  /**
   * After the first frame and on every `tracks` event, until the user picks a track during this
   * playback (US-44 AC7). May read the item's remembered choice (US-44 AC1), hence a promise.
   */
  choose(tracks: TrackLists, ctx: PlayContext): TrackChoice | Promise<TrackChoice>;
  /**
   * The user picked a track: remember it for the item (US-44 AC1, AC2). Fire and forget. `index`
   * is the track's place in its list (a choice is matched again by language, label and position,
   * ADR-0019 §6); -1 for subtitles off (`track` null).
   */
  remember?(
    ctx: PlayContext,
    kind: 'audio' | 'text',
    track: PlaybackTrack | null,
    index: number,
  ): void;
}

/**
 * Now/next for the banner (US-23 AC2), e.g. `CatalogueService.nowNext` for one channel. The
 * controller always passes `accountId`, the account the banner's channel plays from (PLY-28;
 * ADR-0020 §4.8): a zap list's entry of another account (`ZapEntry.accountId`) or a copy's
 * (`PlayContext.origin`). The root answers each account through its own reader
 * (`AccountCatalogues.of`), never the account in use's catalogue with another provider's channel
 * ID. Absent (callers outside the controller): the account in use.
 */
export type NowNextLookup = (
  channel: ItemSummary,
  signal: AbortSignal,
  accountId?: AccountId,
) => Promise<readonly Programme[]>;

/**
 * What the controller asks before each start (PLY-28; ADR-0020 §3.3 item 8): `play()`, a settled
 * zap, previous channel; never a recovery try, a reopen or the busy retry. An error: the start
 * fails at once with it, as a resolve failure does (no resolve, no lease, no request, no busy
 * retry: T2, T17 or T19). The root binds it to `OtherSources.refuse` (other-sources.ts) once the
 * policy exists: the policy is made after the controller. L7's own type, not a contract.
 */
export type RefuseStart = (ctx: PlayContext) => AppError | null;

/**
 * Taps, clicks and mouse moves (US-47 AC2: "no input for 4 h"). The frozen `InputSource` sends key
 * presses only: a tap or a click goes to the page, and the source just notes the input mode. So a
 * phone's or a laptop's input reaches the controller through this seam, as a key press's does
 * through `InputSource`: it restarts the live idle count and the watchdog's (DESIGN.md §9, §9.1).
 * Not part of the frozen ports: the web adapter is platform-web's `createPointerActivity`.
 */
export interface ActivitySource {
  /** `listener` gets `Clock.monotonic()` of each tap, click or move; never consumes anything. */
  subscribe(listener: (at: number) => void): Unsubscribe;
}

/** What `createPlaybackController` takes. One controller per app, on the main thread (ADR-0005 §1). */
export interface PlaybackControllerDeps {
  readonly clock: Clock;
  readonly log: Logger;
  readonly resolver: PlaybackResolver;
  /**
   * US-43's `createRouteSelector`: the capability table refined by the engines' prerequisites,
   * `canPlayType` and the learned failures. Its `forgetFailure` (ForgetsFailures), when it has one,
   * is called at each start's first frame.
   */
  readonly routes: RouteSelector;
  /** This device's capability profile (`startsMuted`; the selector reads its rules). */
  readonly profile: CapabilityProfile;
  /** For `PlayerEngineFactory.isAvailable`. */
  readonly device: DeviceInfo;
  /** `Platform.engines`. Each is created lazily, once, and kept (DESIGN.md §6.2). */
  readonly engines: readonly PlayerEngineFactory[];
  /** The one reused `<video>` (D8; AGENTS.md rule 4). */
  readonly host: VideoHost;
  readonly external: ExternalPlayerPort;
  /**
   * `hidden` and `frozen` → `stop('hidden')` (US-47 AC1), and no stream starts until `visible`
   * (`resumed` after `frozen`; BUG-PLY-12, DESIGN.md §5.4); `online` for the classifier. The web
   * adapter is platform-web's `createWebLifecycle` (PLY-01e).
   */
  readonly lifecycle: Lifecycle;
  /**
   * Every input event restarts the live idle count and the watchdog's; the controller never
   * consumes one.
   */
  readonly input: InputSource;
  /** Taps, clicks and mouse moves: input as key presses are (US-47). Default: none. */
  readonly activity?: ActivitySource;
  /** The app's one lease; the root keeps it to show `holder` in Diagnostics. Default: a new one. */
  readonly lease?: StreamLease;
  /** `CompanionClient.capabilities` from v0.2. Default: always null (v0.1 is static). */
  readonly server?: ReadableStore<ServerCapabilities | null>;
  /** Default `{ liveFormat: 'm3u8' }` (SourceCapabilities.liveFormats; DESIGN.md §6.1). */
  readonly prefs?: () => PlaybackPrefs;
  readonly classify?: FailureClassifier;
  readonly observer?: PlaybackObserver;
  readonly tracks?: TrackPolicy;
  readonly nowNext?: NowNextLookup;
  /**
   * Asked before each start (PLY-28): an account the other-sources policy holds out answers its
   * failure, and the start requests nothing. Default: never refuses.
   */
  readonly refuse?: RefuseStart;
  /**
   * Asked when a start hung to its timeout (CORE-20; cards/DESIGN.md §7): another copy of the same
   * account comes next, so this one isn't tried a second time. Default: never.
   */
  readonly movesOn?: (ctx: PlayContext) => boolean;
  readonly timings?: Partial<PlaybackTimings>;
  /**
   * A state write that `canTransition` refuses is a bug (DESIGN.md §4.3). `true` (the test
   * harness): the write throws. Default `false` (production): it is logged as an error and the old
   * state stays.
   */
  readonly strict?: boolean;
}

/**
 * The controller plus `dispose`, which the root never calls (one per app) but tests do, and the
 * outside subtitles (PLY-07a), an L7 extension of the frozen port.
 */
export interface PlaybackControllerHandle extends PlaybackController, OutsideSubtitlesControl {
  /**
   * Counts the calls that move playback on (PLY-28; ADR-0020 §3.3 item 7): bumped synchronously at
   * each `play()`, `zap()`, `previousChannel()` and `stop()` (the controller's own stops included:
   * the page hidden, the idle timeout, the watchdog), before anything is resolved or requested. The
   * other-sources policy reads it to tell a zap press, Back, a newer play or a stop from its own try
   * at once: a zap press changes no state until its settle delay ends, and a newer play none until
   * its resolve. An L7 extension of the frozen port, as `outsideText` is.
   */
  readonly intents: ReadableStore<number>;
  /** Unsubscribes the lifecycle and input listeners and cancels every timer. Call `stop()` first. */
  dispose(): void;
}

export type CreatePlaybackController = (deps: PlaybackControllerDeps) => PlaybackControllerHandle;

export type CreateStreamLease = (deps: { readonly log: Logger }) => StreamLease;

/** What `StreamLease.acquire` rejects with when its signal aborts first (a newer zap or a stop). */
export class LeaseAborted extends Error {
  constructor() {
    super('lease request aborted');
    this.name = 'LeaseAborted';
  }
}
