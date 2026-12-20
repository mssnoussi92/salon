// The controller's internal parts, as interfaces (DESIGN.md §2). Not exported from the module: one
// file per part (`state.ts`, `engines.ts`, `zapper.ts`, `idle.ts`, `tracks.ts`, `position.ts`) builds
// each shape, and `controller.ts` wires them with the attempts. The implementation PR moved a few
// names from the design PR (DESIGN.md §2): the zapper owns the banner store, the tracks model
// starts with each load, and the position model is told whether the content is live.
import type { ItemKey } from '../../domain/index.ts';
import type {
  ChannelBanner,
  EngineId,
  EngineTracks,
  PlaybackState,
  PlaybackTrack,
  PlaybackTracks,
  PlayContext,
  PlayerEngine,
  ReadableStore,
  StillWatching,
} from '../../ports/index.ts';
import type { OutsideSubtitles, OutsideTextState, PositionSnapshot, StartMarks } from './types.ts';

/**
 * state.ts: the one writer of `state`. Each write names the attempt generation that makes it; a
 * write from a superseded attempt is dropped, and a write that `canTransition` refuses is a bug:
 * it throws when `deps.strict` (the test harness), else it logs an error and keeps the old state.
 */
export interface StateCell {
  readonly store: ReadableStore<PlaybackState>;
  /**
   * The newest attempt's generation (DESIGN.md §4.3). Bumped by `play()`, a committed zap,
   * `stop()`, a zap press that aborts an unwatched attempt (DESIGN.md §8.2) and `openExternally`.
   */
  readonly gen: number;
  /** Starts a new generation: the previous attempt is superseded from now on. */
  next(): number;
  /** Writes `state` if `gen` is still the newest and the transition is allowed; else false. */
  write(state: PlaybackState, gen: number): boolean;
}

/**
 * controller.ts: one start of one PlayContext (DESIGN.md §6). Its AbortController is shared by its
 * lease wait and the classifier; each load has its own, which the start timeout aborts too. The
 * PlaybackSource is a local of the start: it is never stored on the attempt.
 */
export interface Attempt {
  readonly gen: number;
  /** The context being started; `adopt` replaces it. */
  readonly ctx: PlayContext;
  /** Aborted when the attempt is superseded. */
  readonly signal: AbortSignal;
  /** `input` and, for a zap, `settled`; `request` and `firstFrame` are added at the first frame. */
  readonly marks: Pick<StartMarks, 'input' | 'settled'>;
  /** Settles at the first frame, on `failed`, or when the attempt is superseded. Never rejects. */
  readonly done: Promise<void>;
  /** Idempotent. Aborts the lease wait and the load; a grant that arrives later is released at once. */
  abort(): void;
  /**
   * `play()` of the same live channel (same account and ItemKey) while this attempt starts: the
   * attempt goes on with `ctx` (its zap list, its langHint), with no new request (DESIGN.md §8.5).
   */
  adopt(ctx: PlayContext): void;
}

/**
 * engines.ts: one engine per EngineId, created on first use and kept. Creating one must not touch
 * the `<video>` element's source (engine contract, PLY-01c/01d): only `load()` attaches, under the
 * lease. Only the lease holder's engine ever has a source.
 */
export interface EngineSlot {
  /** A factory with this id exists and `isAvailable(device)`. */
  available(id: EngineId): boolean;
  /** The same promise for every call; a rejected creation is forgotten, so the next call retries. */
  get(id: EngineId): Promise<PlayerEngine>;
}

/**
 * zapper.ts: the banner, the settle delay, the pending target and the previous-channel history
 * (DESIGN.md §8). It moves the banner at once and calls `commit` when the delay ends.
 */
export interface Zapper {
  /** The controller's `banner` store (US-20 AC3, US-23). */
  readonly banner: ReadableStore<ChannelBanner | null>;
  /** The banner of a live context (a new object, then now/next if `deps.nowNext`); null otherwise. */
  show(ctx: PlayContext | null): void;
  /** US-20: from the pending target, else the current context. False when there is no list. */
  step(step: 1 | -1, at: number): boolean;
  /**
   * US-22: from the pending target, else the current context. If that base is the history's
   * current channel, the target is the history's previous context, whole; otherwise (a target is
   * pending elsewhere) it is the current channel, so a second quick press goes back and the settle
   * requests nothing (DESIGN.md §8.3). False when there is no previous channel, or for VOD.
   */
  previous(at: number): boolean;
  /**
   * A live context reached `starting`: it becomes current, kept whole; the old current becomes
   * previous unless both are the same chosen item (`sameChosen`: a copy from another account takes
   * its origin's place, ADR-0020 §3.9).
   */
  tuned(ctx: PlayContext): void;
  /** Drops the pending target and its timer (stop, play). */
  cancel(): void;
  /** Also aborts a now/next lookup. */
  dispose(): void;
}

/** What the zapper needs from the controller. */
export interface ZapperDeps {
  /** The context `zap()` steps from when nothing is pending: the current attempt's, else null. */
  current(): PlayContext | null;
  /** The context playing now (state `playing`), to skip a tune that returns to it. */
  playing(): PlayContext | null;
  /** A zap press aborts the newest attempt at once until its first frame (DESIGN.md §8.2). */
  abortUnwatched(): void;
  commit(ctx: PlayContext, marks: Pick<StartMarks, 'input' | 'settled'>): void;
}

/** idle.ts: the live no-input count and "Still watching?" (DESIGN.md §9). */
export interface IdleWatch {
  readonly stillWatching: ReadableStore<StillWatching | null>;
  /** Any input event or user-driven call. Does not close an open dialog. */
  noteInput(at: number): void;
  /** True while a live context is starting, playing or recovering. False closes the dialog. */
  setLive(live: boolean): void;
  /** "Yes, still watching": closes the dialog and restarts the count. */
  confirm(): void;
  dispose(): void;
}

/** watchdog.ts: the GA-4 fallback for a device that doesn't report `hidden` (DESIGN.md §9.1). */
export interface Watchdog {
  /** A sign of life: a `timeupdate`, an input event or a user-driven call (`Clock.monotonic()`). */
  note(at: number): void;
  /**
   * True while the stream should move: `playing`, unless the user paused it. True from false
   * starts a fresh count; false cancels the timer. Ignored when `watchdogMs` is 0.
   */
  setActive(active: boolean): void;
  dispose(): void;
}

/**
 * outside-text.ts: the subtitles from outside the stream (PLY-07a; DESIGN.md §10.2): the item they
 * belong to, their cues, the timing offset, whether they show, and the engine they are on.
 */
export interface OutsideTextPart {
  /** The controller's `outsideText` store: the label and the offset, null when there are none. */
  readonly store: ReadableStore<OutsideTextState | null>;
  /** Their entry in `PlaybackTracks.text`, or null when there are none. */
  track(): PlaybackTrack | null;
  /** They are the subtitles on now (the user picked them, or just loaded them). */
  showing(): boolean;
  /** `engine` has the L7 extension (`OutsideTextEngine`): it can show them. */
  canShow(engine: PlayerEngine): boolean;
  /** New subtitles for the item `itemKey`: on, the offset at 0; on the engine at once if attached. */
  set(itemKey: ItemKey, subtitles: OutsideSubtitles): void;
  /** On or off (a menu pick), on the engine at once; nothing without subtitles. */
  show(on: boolean): void;
  /** The offset moves by `deltaSec`, within the bounds; the engine gets the shifted cues. */
  shift(deltaSec: number): void;
  /** `ctx` starts: subtitles of another item go. */
  follow(ctx: PlayContext): void;
  /** The user left the player (stop `back`, `account-switch`): they go, whatever the item. */
  drop(): void;
  /** A load of `ctx` on `engine` showed its first frame: the item's subtitles go on it again. */
  attach(engine: PlayerEngine, ctx: PlayContext): void;
  /** `engine` lets its source go: its release takes the track away; nothing more is sent to it. */
  detach(engine: PlayerEngine): void;
}

/** tracks.ts: the tracks store (DESIGN.md §10). */
export interface TracksModel {
  readonly store: ReadableStore<PlaybackTracks>;
  /** A load starts on `engine`: empty lists, no pick, the policy asked again from now on. */
  begin(engine: PlayerEngine, ctx: PlayContext): void;
  /** The same live channel adopted a new context (its langHint). */
  adopt(ctx: PlayContext): void;
  /**
   * `engine.tracks()` after the first frame, or a `tracks` event: keeps a still-present choice,
   * then asks the policy unless the user picked.
   */
  update(tracks: EngineTracks): void;
  /**
   * The user's pick: `'user'`, remembered through the policy, never re-chosen in this playback. The
   * outside subtitles' id turns them on (the engine's own tracks off); any other pick turns them off.
   */
  select(kind: 'audio' | 'text', id: string | null): void;
  /**
   * Outside subtitles were added for the item playing (PLY-07a): listed last, and on as the user's
   * pick, the engine's own subtitles off. Nothing while no load is under way.
   */
  outsideAdded(): void;
  /** Nothing plays: both lists empty. */
  reset(): void;
}

/** position.ts: the position store, at most every `positionIntervalMs` (DESIGN.md §10). */
export interface PositionModel {
  readonly store: ReadableStore<PositionSnapshot>;
  /** A `timeupdate`; `force` after the first frame, a seek and a pause. Live: no duration. */
  sample(engine: PlayerEngine, live: boolean, force?: boolean): void;
  /** The last position known, while recovery or a reopen loads the item again (DESIGN.md §7). */
  show(at: PositionSnapshot): void;
  reset(): void;
}
