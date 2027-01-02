// The PlaybackController (DESIGN.md; ADR-0005 §1; 03 §3.4.5, §4.5; PRD US-20, US-22, US-23,
// US-24, US-40, US-43 AC3, US-45, US-46, US-47). One per app, on the main thread, and the only code
// that loads a stream. It owns the US-47 state machine, the connection lease, zapping, "Still
// watching?", muted start, pause, seek, tracks and position, handing a stream to another app, the
// GA-4 watchdog (PLY-01e), and (PLY-01b) recovery, the long-pause reload, the busy retry and the
// positions resume saving keeps, (BUG-SEEK-1) the far seek that opens the stream again at its
// place, (PLY-07a) subtitles from outside the stream, put back on each reload of their item, and
// (BUG-PLY-12) no stream started while the page is hidden, and a failure kept through the page
// hidden and through another app given its item, and (PLY-28, ADR-0020 §3) a start asked of the
// `refuse` hook first, no busy retry for a copy from another account (`PlayContext.origin`), and
// the `intents` count the other-sources policy reads. The web Lifecycle adapter is platform-web's
// (PLY-01e); track preferences are PLY-01f; the classifier's rules are `classify.ts`.
//
// How an attempt keeps to the rules:
// - G1 (one stream): `load()` is called only by the holder of a grant obtained after the previous
//   holder's detach resolved, and a superseded attempt never loads (generation and try checks).
// - G3 (nothing after a release): the detach removes the engine listeners first, timers are
//   cancelled, and every continuation checks that its attempt and its try are still the newest.
// - The PlaybackSource is a local of `execute` and `tryRoute`: never stored, logged or observed
//   (DESIGN.md §13). Every recovery try and reopen resolves the original URL again: no source is
//   kept for them. Logs carry the item kind and provider id, never the ItemKey (it names the
//   provider host) or a title.
// - Recovery and reopens re-acquire inside one attempt (DESIGN.md §4.3, §7): the old grant is
//   released before the next request, every wait and try checks its turn, and a zap or a stop
//   during them aborts the attempt like any other.
import type { AppError } from '../../domain/index.ts';
import { appError, toAppError } from '../../domain/index.ts';
import {
  EngineFailure,
  type EngineError,
  type EngineEvents,
  type EngineId,
  type ExternalKind,
  type ExternalOpenResult,
  type ExternalOutcome,
  type LeaseGrant,
  type LogFields,
  type PlaybackPrefs,
  type PlaybackRoute,
  type PlaybackSource,
  type PlaybackState,
  type PlayContext,
  type PlayerEngine,
  type PlayInfo,
  type PlayTarget,
  type ReleaseReason,
  type Unsubscribe,
  writable,
} from '../../ports/index.ts';
import { createFailureClassifier } from './classify.ts';
import { createEngineSlot } from './engines.ts';
import { createIdleWatch } from './idle.ts';
import type { Attempt } from './internal.ts';
import { createStreamLease } from './lease.ts';
import { createOutsideText } from './outside-text.ts';
import { createPositionModel, snapshotOf } from './position.ts';
import { IDLE, createStateCell } from './state.ts';
import { createTracksModel } from './tracks.ts';
import {
  DEFAULT_TIMINGS,
  type ClassifiedFailure,
  type ForgetsFailures,
  type PlaybackControllerDeps,
  type PlaybackControllerHandle,
  type PositionSnapshot,
  type ResumeMoment,
  type SeekInPlace,
  type StartFailure,
  type StartMarks,
} from './types.ts';
import { createWatchdog } from './watchdog.ts';
import { createZapper, sameChannel } from './zapper.ts';

type DirectRoute = Extract<PlaybackRoute, { readonly via: 'direct' }>;
type Playing = Extract<PlaybackState, { readonly s: 'playing' }>;
type InputMarks = Pick<StartMarks, 'input' | 'settled'>;
/** Recovery's try under way (DESIGN.md §7.1); 0 for a start, a busy retry or a reopen. */
type Recovery = 0 | 1 | 2 | 3;
/**
 * Why a reopen (DESIGN.md §7.3): Play after a long pause; a seek to a place the engine doesn't hold;
 * an error, or a stall that lasted, just after a seek made in place (BUG-SEEK-1).
 */
type ReopenWhy = 'long-pause' | 'seek' | 'seek-error' | 'seek-stall';

/** Every v0.1 live route plays HLS (DESIGN.md §6.1). */
const DEFAULT_PREFS: PlaybackPrefs = { liveFormat: 'm3u8' };
const FAILED: ExternalOutcome = { result: 'failed' };
const nothing = (): void => undefined;

/** A call whose synchronous throw becomes a rejection. */
const settled = <T>(fn: () => Promise<T>): Promise<T> =>
  new Promise<T>((resolve) => {
    resolve(fn());
  });

const isLive = (ctx: PlayContext): boolean => ctx.item.kind === 'live';

/** What a log line may say about an item (DESIGN.md §13). */
const about = (ctx: PlayContext): LogFields => ({ kind: ctx.item.kind, id: ctx.item.id });

const infoOf = (ctx: PlayContext): PlayInfo => ({
  accountId: ctx.accountId,
  itemKey: ctx.itemKey,
  kind: ctx.item.kind,
});

/**
 * Whether the engine plays `sec` from what it holds (BUG-SEEK-1). An engine that can't tell (it has
 * no `canSeekInPlace`, an L7 extension of the frozen port) seeks in place, as before.
 */
function seeksInPlace(engine: PlayerEngine, sec: number): boolean {
  const ask = (engine as Partial<SeekInPlace>).canSeekInPlace;
  return typeof ask !== 'function' || ask.call(engine, sec);
}

/** What to resolve for an item; null for a series, which only plays through its episodes. */
function targetOf(ctx: PlayContext): PlayTarget | null {
  const { kind, id, container } = ctx.item;
  if (kind === 'series') return null;
  return container === undefined ? { kind, id } : { kind, id, container };
}

/** One start of one context (DESIGN.md §6), with its recoveries and reopens (§7). */
interface Run extends Attempt {
  ctx: PlayContext;
  /** `running` until a first frame, again while recovery or a reopen loads it (§8.2). */
  phase: 'running' | 'playing' | 'failed';
  /** The failure path is under way: no second one, no adoption. */
  failing: boolean;
  aborted: boolean;
  /** Bumped by each route try and by the failure path: an older try's continuation stops. */
  tries: number;
  /** Every route the selector gave, for `failed.external`. */
  routes: readonly PlaybackRoute[];
  /** One route fallback (US-43 AC3) and one muted retry per attempt (DESIGN.md §6.3). */
  fellBack: boolean;
  mutedRetry: boolean;
  /** The pending load's own signal: the start timeout aborts it too. Null once it settled. */
  load: AbortController | null;
  /** Cancels the current try's start timeout, or the wait before a try. */
  stopTimer: Unsubscribe;
  settle(): void;
  /** `observer.started` was called: a recovery or a reopen doesn't call it again. */
  started: boolean;
  /** The next load starts muted: the profile's muted start, or the sound as it was (§7). */
  muted: boolean;
  /** Where the next load starts instead of `ctx.startAtSec`: a recovery try or a reopen (§7). */
  startAt: number | undefined;
  /**
   * A paused item reopened or recovered opens paused (§7.3), and whose pause it is: the watchdog
   * counts the platform's, also while the stream reconnects (§9.1). Null: it plays.
   */
  keepPaused: 'user' | 'platform' | null;
  /** Play took the platform's pause away while the stream reconnects: Pause gives it back (§7.1). */
  playAsked: boolean;
  /** The last position known before a recovery or a reopen: what the observer gets meanwhile. */
  lastAt: PositionSnapshot | null;
  /** The one automatic retry of a start refused, or maybe refused, is used (03 §6.1). */
  busyRetried: boolean;
  /**
   * Why a reopen is under way, a far seek's (BUG-SEEK-1) or the long pause's (US-46), until its
   * first frame: if it gives none, recovery's tries go on at its place (T21) rather than the
   * start's failure path. Null otherwise.
   */
  reopening: ReopenWhy | null;
}

/** A grant of the lease to one try of one attempt, and the engine it lets load. */
interface Hold {
  readonly run: Run;
  readonly engine: PlayerEngine;
  readonly route: DirectRoute;
  readonly listeners: Unsubscribe[];
  grant: LeaseGrant | null;
  /** `observer.releasing` was called for it (once, as the state entered `releasing`). */
  announced: boolean;
  /** For the slow-release warning. */
  reason: ReleaseReason;
  /** `togglePause()` paused it, until the engine plays again: the watchdog waits (§9.1). */
  userPaused: boolean;
  /** It showed its first frame: its position is the item's, to keep (§7.2). */
  played: boolean;
  /** Recovery or a reopen let it go: its engine's position is no longer the item's (§7.2). */
  letGo: boolean;
  /** `Clock.monotonic()` of the engine's pause; null while it plays: the long pause (§7.3). */
  pausedAt: number | null;
  /** The stall count under way (§7.1). */
  stall: Unsubscribe | null;
  /** `Clock.monotonic()` of the last position handed to the observer: the 10 s tick (§7.2). */
  savedAt: number;
  /**
   * The last seek made in place, until `Clock.monotonic()` passes `until`: an error or a lasting
   * stall meanwhile is the seek's, and opens the stream again at once (BUG-SEEK-1).
   */
  seekWatch: { readonly at: number; readonly until: number } | null;
}

function createRun(gen: number, ctx: PlayContext, marks: InputMarks, muted: boolean): Run {
  const ac = new AbortController();
  let resolveDone = nothing;
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });
  const run: Run = {
    gen,
    ctx,
    marks,
    done,
    signal: ac.signal,
    phase: 'running',
    failing: false,
    aborted: false,
    tries: 0,
    routes: [],
    fellBack: false,
    mutedRetry: false,
    load: null,
    stopTimer: nothing,
    started: false,
    muted,
    startAt: undefined,
    keepPaused: null,
    playAsked: false,
    lastAt: null,
    busyRetried: false,
    reopening: null,
    settle: () => {
      resolveDone();
    },
    abort() {
      if (run.aborted) return;
      run.aborted = true;
      ac.abort();
      run.load?.abort();
      run.stopTimer();
      resolveDone();
    },
    adopt(next) {
      run.ctx = next;
    },
  };
  return run;
}

export function createPlaybackController(deps: PlaybackControllerDeps): PlaybackControllerHandle {
  const { clock, log, observer } = deps;
  const timings = { ...DEFAULT_TIMINGS, ...deps.timings };
  const prefs = deps.prefs ?? ((): PlaybackPrefs => DEFAULT_PREFS);
  const classify = deps.classify ?? createFailureClassifier({ online: deps.lifecycle.online });
  const startsMuted = deps.profile.startsMuted === true;
  const lease = deps.lease ?? createStreamLease({ log });
  const cell = createStateCell({ log, strict: deps.strict === true });
  const slot = createEngineSlot(deps.engines, deps.device, deps.host);
  const position = createPositionModel(clock, timings.positionIntervalMs);
  // PLY-07a: subtitles from outside the stream, kept for one item across its reloads (§10.2).
  const subtitles = createOutsideText({ log });
  const tracks = createTracksModel(
    deps.tracks === undefined
      ? { log, outside: subtitles }
      : { log, policy: deps.tracks, outside: subtitles },
  );
  const idle = createIdleWatch({
    clock,
    liveIdleMs: timings.liveIdleMs,
    stillWatchingMs: timings.stillWatchingMs,
    onTimeout: () => {
      void stop('idle-timeout');
    },
  });
  const watchdog = createWatchdog({
    clock,
    ms: timings.watchdogMs,
    onTimeout: (quietMs) => {
      // GA-4: the picture stopped with nobody there, and no `hidden` came. Released as if hidden.
      // Between two tries nothing is held: the stream it is about is the one that reconnects.
      const run = held?.run ?? gap;
      if (run !== null) {
        log.info('playback: watchdog', {
          ...about(run.ctx),
          engine: held?.route.engine,
          quietMs: Math.round(quietMs),
        });
      }
      void stop('hidden');
    },
  });
  const zapper = createZapper({
    clock,
    log,
    settleMs: timings.settleMs,
    ...(deps.nowNext === undefined ? {} : { nowNext: deps.nowNext }),
    current: () => (attempt !== null && isCurrent(attempt) ? attempt.ctx : kept),
    playing: () => {
      const st = cell.store.get();
      return st.s === 'playing' ? st.ctx : null;
    },
    abortUnwatched,
    commit: (ctx, marks) => {
      void start(ctx, marks);
    },
  });

  /**
   * PLY-28: every `play()`, `zap()`, `previousChannel()` and `stop()` bumps it at once, before
   * anything is resolved (PlaybackControllerHandle.intents).
   */
  const intents = writable(0);
  const intended = (): void => {
    intents.update((n) => n + 1);
  };

  /** The newest attempt. Older ones are aborted when it starts. */
  let attempt: Run | null = null;
  /** The in-app hold that may have a stream open, or whose release is under way. */
  let held: Hold | null = null;
  /**
   * A recovery between its tries (DESIGN.md §7.1): the lease free for the wait, the state still
   * `recovering`. Whoever ends it (a stop, a newer start, its own failure) moves the state on.
   */
  let gap: Run | null = null;
  /**
   * The item a stop left on the player's screen (BUG-PLY-13; DESIGN.md §8.1): idle after another
   * app, the page hidden or "Still watching?", a zap and previous channel still step from its
   * channel. Null once the player is left (`back`, `account-switch`).
   */
  let kept: PlayContext | null = null;
  /** The external holder of the last `openExternally` (L6), shown in Diagnostics. */
  let external: LeaseGrant | null = null;
  /**
   * The page as the Lifecycle last told it (BUG-PLY-12, DESIGN.md §5.4): hidden from `hidden` to
   * `visible`, frozen from `frozen` to `resumed` or `visible`. While either holds, no stream starts.
   */
  let pageHidden = false;
  let pageFrozen = false;
  const releaseWarnings = new Set<Unsubscribe>();

  const isCurrent = (run: Run): boolean => run.gen === cell.gen;

  function setState(state: PlaybackState, gen: number): void {
    if (!cell.write(state, gen)) return;
    if (state.s === 'starting' || state.s === 'playing' || state.s === 'recovering') {
      idle.setLive(isLive(state.ctx));
    } else if (state.s !== 'releasing') {
      idle.setLive(false);
    }
    watch(state);
  }

  /**
   * §9.1: the watchdog is for a stream that should move. A pause the platform made counts, and goes on
   * counting while the stream reconnects; the user's doesn't.
   */
  function watch(state: PlaybackState): void {
    watchdog.setActive(
      state.s === 'playing'
        ? !(state.paused && held?.userPaused === true)
        : state.s === 'recovering' && attempt?.keepPaused === 'platform',
    );
  }

  /** An input event or a user-driven call: the live idle count (§9) and the watchdog (§9.1). */
  function sawInput(at: number): void {
    idle.noteInput(at);
    watchdog.note(at);
  }

  /** Observer hooks must not throw; if one does, the playback goes on (DESIGN.md §5.2). */
  function notify(hook: 'started' | 'releasing' | 'position', call: () => void): void {
    try {
      call();
    } catch {
      log.error('playback: observer failed', { hook });
    }
  }

  /**
   * Where the item is, for the observer: the engine's position while the hold is the item's own,
   * else the last position known before recovery or a reopen let it go (DESIGN.md §7.2).
   */
  function positionOf(hold: Hold): PositionSnapshot {
    const { run } = hold;
    if (run.lastAt !== null && (hold.letGo || !hold.played)) return run.lastAt;
    return snapshotOf(hold.engine, isLive(run.ctx));
  }

  /** A film's or an episode's position to the observer (DESIGN.md §7.2); never live (US-40 AC5). */
  function tell(ctx: PlayContext, at: PositionSnapshot, moment: ResumeMoment): void {
    if (observer?.position === undefined || isLive(ctx)) return;
    notify('position', () => {
      observer.position?.(ctx, at, moment);
    });
  }

  /**
   * Hands the hold's position to the observer (US-40 AC1). Without `at`, it reads the engine, only
   * once the hold showed its first frame and while it is still the item's: a starting engine, or
   * one let go, would say 0.
   */
  function save(hold: Hold, moment: ResumeMoment, at?: PositionSnapshot): void {
    if (observer?.position === undefined || isLive(hold.run.ctx)) return;
    if (at === undefined && (!hold.played || hold.letGo)) return;
    hold.savedAt = clock.monotonic();
    tell(hold.run.ctx, at ?? snapshotOf(hold.engine, false), moment);
  }

  /**
   * The state enters `releasing` (T6, T8, T13; with `override`, T14 for a newer stop reason) and
   * `observer.releasing` gets the position, read synchronously, once per hold (DESIGN.md §5.2), as
   * `observer.position` does for a film or an episode (§7.2).
   */
  function announce(hold: Hold, reason: ReleaseReason, gen: number, override: boolean): void {
    const st = cell.store.get();
    if (st.s === 'starting' || st.s === 'playing' || st.s === 'recovering') {
      setState({ s: 'releasing', reason }, gen);
    } else if (override && st.s === 'releasing' && st.reason !== reason && reason !== 'ended') {
      setState({ s: 'releasing', reason }, gen);
    }
    if (gap === hold.run) gap = null;
    if (hold.announced) return;
    hold.announced = true;
    stopStall(hold);
    const ctx = hold.run.ctx;
    const at = positionOf(hold);
    log.info('playback: release', { ...about(ctx), engine: hold.route.engine, reason });
    // A hold that never showed a frame keeps no position, unless recovery or a reopen knew one.
    if (hold.played || hold.run.lastAt !== null) save(hold, reason, at);
    notify('releasing', () => observer?.releasing?.(infoOf(ctx), reason, at));
  }

  /**
   * T13 for a recovery between its tries, with nothing held (DESIGN.md §7.1): `releasing`, and the
   * observer told what a hold's release would tell it (§5.2 G5, §7.2). The position store empties,
   * as a hold's detach empties it: the item's last position is not shown while idle, failed or
   * while the next item starts (CHORE-UI-9).
   */
  function closeGap(reason: ReleaseReason, gen: number): void {
    const run = gap;
    if (run === null) return;
    gap = null;
    if (cell.store.get().s === 'recovering') setState({ s: 'releasing', reason }, gen);
    log.info('playback: release', { ...about(run.ctx), reason });
    const at = run.lastAt ?? { current: 0 };
    if (run.lastAt !== null) tell(run.ctx, run.lastAt, reason);
    notify('releasing', () => observer?.releasing?.(infoOf(run.ctx), reason, at));
    position.reset();
  }

  function releaseHold(hold: Hold, reason: ReleaseReason): Promise<void> {
    hold.reason = reason;
    return hold.grant === null ? Promise.resolve() : hold.grant.release(reason);
  }

  function stopStall(hold: Hold): void {
    hold.stall?.();
    hold.stall = null;
  }

  /**
   * The lease's detach for one hold: listeners off first (G3), the stores emptied, then the
   * engine's release, which the lease waits for. Past `releaseWarnMs` it logs one warning; the
   * lease is never freed on a timer (L5).
   */
  function detachHold(hold: Hold): Promise<void> {
    for (const off of hold.listeners.splice(0)) off();
    stopStall(hold);
    tracks.reset();
    // The engine's release takes the outside subtitles' track away; the next first frame of the
    // same item puts them back (§10.2).
    subtitles.detach(hold.engine);
    // A hold recovery or a reopen let go: the head stays at the place the next load starts from.
    const { run } = hold;
    if (hold.letGo && !run.aborted && run.lastAt !== null) position.show(run.lastAt);
    else position.reset();
    const warning = clock.after(timings.releaseWarnMs, () => {
      releaseWarnings.delete(warning);
      log.warn('playback: release is slow', { engine: hold.route.engine, reason: hold.reason });
    });
    releaseWarnings.add(warning);
    return settled(() => hold.engine.release()).finally(() => {
      warning();
      releaseWarnings.delete(warning);
    });
  }

  function listen(hold: Hold): void {
    const { run, engine } = hold;
    const live = isLive(run.ctx);
    const on = <E extends keyof EngineEvents>(
      event: E,
      fn: (payload: EngineEvents[E]) => void,
    ): void => {
      hold.listeners.push(
        engine.on(event, (payload) => {
          if (held === hold && isCurrent(run)) fn(payload);
        }),
      );
    };
    const now = (): PlaybackState => cell.store.get();
    const watching = (): boolean => now().s === 'starting' || now().s === 'playing';
    on('pause', () => {
      stopStall(hold);
      const st = now();
      if (st.s !== 'playing') return;
      hold.pausedAt ??= clock.monotonic();
      if (!st.paused) setState({ ...st, paused: true }, run.gen);
      position.sample(engine, live, true);
      save(hold, 'pause');
    });
    on('playing', () => {
      hold.userPaused = false;
      hold.pausedAt = null;
      stopStall(hold);
      const st = now();
      if (st.s === 'playing' && st.paused) setState({ ...st, paused: false }, run.gen);
    });
    on('stall', () => {
      // §7.1: frames stopped for want of data. A seek's short wait ends with `playing`; one that
      // lasts 8 s live or 10 s VOD starts recovery. A stall already counted keeps its start. Just
      // after a seek made in place, one that lasts `seekStallMs` opens the stream again (§7.3).
      const st = now();
      if (st.s !== 'playing' || st.paused || hold.stall !== null) return;
      const seeking = live ? null : seekOf(hold);
      const vodMs = seeking === null ? timings.stallVodMs : timings.seekStallMs;
      log.debug('playback: stall', { ...about(run.ctx), engine: hold.route.engine });
      hold.stall = clock.after(live ? timings.stallLiveMs : vodMs, () => {
        hold.stall = null;
        if (seeking === null) recover(hold, 'stall');
        else reopen(hold, snapshotOf(engine, false).current, false, 'seek-stall');
      });
    });
    on('error', (error) => {
      // During `starting`, load() rejects and decides. Just after a seek made in place, the seek's
      // byte range was refused: the stream opens again at its place at once (§7.3).
      const st = now();
      if (st.s !== 'playing') return;
      const seeking = live ? null : seekOf(hold);
      if (seeking === null) {
        recover(hold, 'error', error);
        return;
      }
      log.warn('playback: seek failed', {
        ...about(run.ctx),
        engine: hold.route.engine,
        error: error.kind,
        httpStatus: error.httpStatus,
      });
      reopen(hold, seeking.at, st.paused, 'seek-error');
    });
    on('ended', () => {
      if (now().s !== 'playing') return;
      // A live stream that ends broke (recovery); a film or an episode is over.
      if (live) recover(hold, 'ended');
      else void stop('ended');
    });
    on('tracks', (list) => {
      if (watching()) tracks.update(list);
    });
    on('timeupdate', () => {
      const at = clock.monotonic();
      // Where a paused stream is, as the app says it too, is no sign of life.
      if (now().s === 'playing' && !engine.paused()) watchdog.note(at);
      if (watching()) position.sample(engine, live);
      // US-40 AC1: every 10 s of play, from the moving position (a stalled film has nothing new).
      if (now().s === 'playing' && at - hold.savedAt >= timings.resumeSaveMs) save(hold, 'tick');
    });
  }

  /**
   * T9 (DESIGN.md §7.1): the stream stalled too long, failed, or a live stream ended. The position
   * is read and kept first (US-40 AC1 "on an error"), then the hold is let go and try 1 waits 1 s.
   * The sound and a pause are kept for the tries; a film starts again where it was (US-46 AC1).
   */
  function recover(hold: Hold, cause: 'stall' | 'error' | 'ended', error?: EngineError): void {
    const { run } = hold;
    const st = cell.store.get();
    if (held !== hold || !isCurrent(run) || run.failing || st.s !== 'playing') return;
    const live = isLive(run.ctx);
    const at = snapshotOf(hold.engine, live);
    save(hold, 'recovering', at);
    run.phase = 'running';
    run.lastAt = at;
    run.startAt = live ? undefined : at.current;
    run.muted = st.muted;
    run.keepPaused = pauseOf(hold, st.paused);
    log.warn('playback: recovering', {
      ...about(run.ctx),
      engine: hold.route.engine,
      cause,
      error: error?.kind,
      httpStatus: error?.httpStatus,
    });
    setState({ s: 'recovering', ctx: run.ctx, attempt: 1 }, run.gen);
    void retry(run, 1);
  }

  /** Resolves true after `ms`, false if the attempt is aborted first (`stopTimer` cancels it). */
  function waitFor(run: Run, ms: number): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const cancel = clock.after(ms, () => {
        run.stopTimer = nothing;
        resolve(true);
      });
      run.stopTimer = () => {
        cancel();
        resolve(false);
      };
    });
  }

  /**
   * Recovery's try `n` (DESIGN.md §7.1): the hold let go first, so the provider has the wait to
   * free the slot (03 §4.5; U5); then 1, 2 or 4 s; then the original URL again, for a fresh token.
   */
  async function retry(run: Run, n: 1 | 2 | 3): Promise<void> {
    run.stopTimer();
    run.tries += 1;
    const turn = run.tries;
    const mine = (): boolean => isCurrent(run) && run.tries === turn;
    const hold = held;
    if (hold !== null && hold.run === run) {
      hold.letGo = true;
      await releaseHold(hold, 'error');
      if (held === hold) held = null;
      if (!mine()) return;
    }
    gap = run;
    if (run.lastAt !== null) position.show(run.lastAt);
    if (!(await waitFor(run, timings.recoveryWaitsMs[n - 1] ?? 0)) || !mine()) return;
    await execute(run, n);
  }

  /** Recovery's try `n` failed: the next one (T11), or after the third the failure path (T13). */
  async function nextTry(run: Run, n: 1 | 2 | 3, failure: StartFailure): Promise<void> {
    if (!isCurrent(run)) return;
    log.info('playback: recovery try failed', { ...about(run.ctx), try: n });
    if (n === 3) {
      await fail(run, { ...failure, phase: 'playing' });
      return;
    }
    const next = n === 1 ? 2 : 3;
    setState({ s: 'recovering', ctx: run.ctx, attempt: next }, run.gen);
    await retry(run, next);
  }

  /** Whose pause a stream that opens again keeps. */
  const pauseOf = (hold: Hold, paused: boolean): Run['keepPaused'] =>
    paused ? (hold.userPaused ? 'user' : 'platform') : null;

  /** The seek made in place on `hold` a moment ago, while its watch is on (§7.3). */
  function seekOf(hold: Hold): { readonly at: number; readonly until: number } | null {
    const watch = hold.seekWatch;
    return watch !== null && clock.monotonic() <= watch.until ? watch : null;
  }

  /**
   * Opens the item of `hold` again at `atSec` (DESIGN.md §7.3): a far seek (BUG-SEEK-1) and Play
   * after a long pause (US-46 AC2). The old stream goes at once: `starting` now (T10), its events
   * heard no more, the engine paused, the head kept at `atSec`, so a Play/Pause or a seek pressed
   * meanwhile belongs to the reopen, never to the old stream. Then the original URL resolved again
   * (a fresh token), the lease re-acquired (the old stream detached before the request, no
   * `releasing` state), loaded at `atSec` with the sound as it is, paused again if `paused` (T5).
   * If it gives no first frame, recovery's tries go on at `atSec` (T21), not the start's failure
   * path.
   */
  function reopen(hold: Hold, atSec: number, paused: boolean, why: ReopenWhy): void {
    const { run } = hold;
    const st = cell.store.get();
    if (held !== hold || !isCurrent(run) || run.failing || st.s !== 'playing') return;
    const at = snapshotOf(hold.engine, isLive(run.ctx));
    run.phase = 'running';
    run.lastAt = { ...at, current: atSec };
    run.startAt = atSec;
    run.muted = st.muted;
    run.keepPaused = pauseOf(hold, paused);
    run.reopening = why;
    log.info('playback: reopen', { ...about(run.ctx), engine: hold.route.engine, why });
    hold.letGo = true;
    for (const off of hold.listeners.splice(0)) off();
    stopStall(hold);
    hold.seekWatch = null;
    hold.engine.pause();
    setState({ s: 'starting', ctx: run.ctx, route: hold.route, since: clock.monotonic() }, run.gen);
    position.show(run.lastAt);
    void execute(run);
  }

  /**
   * A reopen gave no first frame (T21): recovery's tries go on at its place, after 1, 2 and 4 s,
   * as for a stream that broke (§7.1), so the provider has the wait to free its slot. The item was
   * playing a moment ago: a refusal now is no start's (US-46 AC1).
   */
  async function reopenFailed(run: Run, failure: StartFailure): Promise<void> {
    if (!isCurrent(run)) return;
    const why = run.reopening;
    run.reopening = null;
    log.warn('playback: recovering', {
      ...about(run.ctx),
      cause: why === 'long-pause' ? 'long-pause' : 'seek',
      error: failure.engine?.kind ?? failure.error?.code,
      httpStatus: failure.engine?.httpStatus,
    });
    setState({ s: 'recovering', ctx: run.ctx, attempt: 1 }, run.gen);
    await retry(run, 1);
  }

  /** A start that failed before its first frame: the failure path, or a reopen's T21. */
  function startFailed(run: Run, failure: StartFailure): Promise<void> {
    return run.reopening === null ? fail(run, failure) : reopenFailed(run, failure);
  }

  /**
   * The failure path (DESIGN.md §6.5): with an in-app holder, release it first (`error` for this
   * attempt's own, `zap` for an older channel's), then classify with the lease free (03 §6.3), then
   * `failed` (T2, T13, T17, T19). A start the classifier finds refused (`ACCOUNT_BUSY`), or one
   * that may have been with no status to say so (`maybeRefused`, BUG-PLY-13), gets one automatic
   * retry first (03 §6.1), in `releasing`, so the player still shows "Starting…".
   */
  async function fail(run: Run, failure: StartFailure): Promise<void> {
    if (!isCurrent(run) || run.failing) return;
    run.failing = true;
    run.tries += 1;
    run.stopTimer();
    const hold = held;
    if (hold !== null) {
      const reason: ReleaseReason = hold.run === run ? 'error' : 'zap';
      announce(hold, reason, run.gen, false);
      await releaseHold(hold, reason);
      if (held === hold) held = null;
      if (!isCurrent(run)) return;
    } else {
      closeGap(gap === run ? 'error' : 'zap', run.gen);
    }
    let found: ClassifiedFailure;
    try {
      found = await classify(failure, run.ctx, run.signal);
    } catch (caught) {
      found = toAppError(caught, 'play');
    }
    if (!isCurrent(run)) return;
    const { maybeRefused = false, ...error } = found;
    const busy = error.code === 'ACCOUNT_BUSY';
    // A copy from another account (PLY-28, E1) gets no busy retry: the next source is the retry. Nor
    // does a start that hung and has a next copy in its account (CORE-20): nobody waits 15 s twice.
    if (
      (busy || maybeRefused) &&
      failure.phase === 'start' &&
      !run.busyRetried &&
      run.ctx.origin === undefined &&
      !(failure.timedOut === true && movesOn(run.ctx))
    ) {
      run.busyRetried = true;
      const ms = error.retryAfterMs ?? timings.busyRetryMs;
      log.info(busy ? 'playback: account busy, one retry' : 'playback: failed, one retry', {
        ...about(run.ctx),
        afterMs: ms,
      });
      if (!(await waitFor(run, ms)) || !isCurrent(run)) return;
      run.failing = false;
      run.fellBack = false;
      run.mutedRetry = false;
      await execute(run);
      return;
    }
    log.info('playback: failed', { ...about(run.ctx), code: error.code, op: error.op });
    run.phase = 'failed';
    setState({ s: 'failed', ctx: run.ctx, error, external: externalKinds(run) }, run.gen);
    run.settle();
  }

  /**
   * Format, decode or CORS: the next in-app route, once. Anything else, a `blocked` after the muted
   * retry included, takes the failure path. A recovery try has no fallback: its route played. Only
   * a `format` failure is remembered (US-28 AC3, "fails with a format error"; DESIGN.md §6.3): a
   * `decode` error comes after the element took the source as playable (HTML's MEDIA_ERR_DECODE),
   * so it says more about the file than about its container on this device.
   */
  function retryOrFail(
    run: Run,
    source: PlaybackSource,
    routes: readonly DirectRoute[],
    index: number,
    muted: boolean,
    recovery: Recovery,
    error: EngineError,
  ): Promise<void> {
    const engine = routes[index]?.engine;
    const formatError = error.kind === 'format' || error.kind === 'decode';
    if (error.kind === 'format' && engine !== undefined) remember(source, engine);
    if (recovery !== 0) return nextTry(run, recovery, { phase: 'playing', engine: error });
    if ((formatError || error.kind === 'cors') && !run.fellBack && index + 1 < routes.length) {
      run.fellBack = true;
      return tryRoute(run, source, routes, index + 1, muted, recovery);
    }
    return startFailed(run, { phase: 'start', engine: error });
  }

  /** A try that gave no first frame in time: the next recovery try, else the failure path. */
  function timedOut(run: Run, recovery: Recovery): Promise<void> {
    return recovery === 0
      ? startFailed(run, { phase: 'start', timedOut: true })
      : nextTry(run, recovery, { phase: 'playing', timedOut: true });
  }

  /**
   * The muted retry after `blocked` (DESIGN.md §6.3; decided by PLY-01c's contract test in
   * Chromium): the engine keeps the source attached when autoplay is refused, so the same stream
   * starts muted, `setMuted(true)` then `play()`, with no new request and under its own start
   * timeout. Resolves `started`; `reload` when that play was refused too, found no source
   * (`aborted`) or failed with no EngineError (the caller then reloads muted under the lease, the
   * fallback for an engine that let the source go); or the source's own failure (a refused stream,
   * a container it can't play), which goes to `retryOrFail`: a reload would only ask the provider
   * again. The caller checks its try is still current.
   */
  async function startMuted(
    run: Run,
    engine: PlayerEngine,
    route: DirectRoute,
    mine: () => boolean,
    recovery: Recovery,
  ): Promise<'started' | 'reload' | EngineError> {
    run.stopTimer = clock.after(timings.startTimeoutMs, () => {
      if (!mine()) return;
      log.warn('playback: start timed out', { ...about(run.ctx), engine: route.engine });
      void timedOut(run, recovery);
    });
    log.info('playback: muted start', { ...about(run.ctx), engine: route.engine });
    try {
      engine.setMuted(true);
      await engine.play();
      return 'started';
    } catch (caught) {
      const error = caught instanceof EngineFailure ? caught.error : null;
      if (mine()) {
        log.warn('playback: muted start failed', {
          ...about(run.ctx),
          engine: route.engine,
          error: error?.kind ?? 'unknown',
        });
      }
      return error === null || error.kind === 'blocked' || error.kind === 'aborted'
        ? 'reload'
        : error;
    }
  }

  /** US-28 AC3: the selector stores the container and codecs, never the URL. */
  function remember(source: PlaybackSource, engine: EngineId): void {
    settled(() => deps.routes.rememberFailure(source, engine)).catch(() => {
      log.warn('playback: could not remember a format failure', { engine });
    });
  }

  /** US-43: it played, so a failure the selector learned for it is dropped (`ForgetsFailures`). */
  function unlearn(source: PlaybackSource, engine: EngineId): void {
    const forget = (deps.routes as Partial<ForgetsFailures>).forgetFailure;
    if (forget === undefined) return;
    settled(() => forget.call(deps.routes, source, engine)).catch(() => {
      log.warn('playback: could not forget a format failure', { engine });
    });
  }

  /**
   * One route of one attempt: engine, lease, `starting`, load (DESIGN.md §6.1 steps 4–8). A
   * recovery try (`recovery` 1–3) keeps `recovering` through its load and reaches `playing` at its
   * first frame (T12); a reopen or a busy retry starts as any start (T10, T16, T18).
   */
  async function tryRoute(
    run: Run,
    source: PlaybackSource,
    routes: readonly DirectRoute[],
    index: number,
    muted: boolean,
    recovery: Recovery,
  ): Promise<void> {
    const route = routes[index];
    if (route === undefined) return;
    run.tries += 1;
    const turn = run.tries;
    const mine = (): boolean => isCurrent(run) && run.tries === turn;

    let engine: PlayerEngine;
    try {
      engine = await slot.get(route.engine);
    } catch {
      if (!mine()) return;
      log.warn('playback: engine failed to load', { ...about(run.ctx), engine: route.engine });
      const failure: StartFailure = { phase: 'start', engine: { kind: 'network' } };
      await (recovery === 0 ? startFailed(run, failure) : nextTry(run, recovery, failure));
      return;
    }
    if (!mine()) return;

    // Step 5. The old channel played until now; an internal re-acquisition (a route fallback, the
    // muted retry, a recovery try, a reopen) doesn't pass through `releasing` (DESIGN.md §4.3).
    const previous = held;
    if (previous !== null && previous.run !== run) announce(previous, 'zap', run.gen, false);
    else if (previous !== null) previous.letGo = true;
    else if (gap !== run) closeGap('zap', run.gen);
    const hold: Hold = {
      run,
      engine,
      route,
      listeners: [],
      grant: null,
      announced: false,
      reason: 'zap',
      userPaused: false,
      played: false,
      letGo: false,
      pausedAt: null,
      stall: null,
      savedAt: 0,
      seekWatch: null,
    };
    let grant: LeaseGrant;
    try {
      grant = await lease.acquire(
        { itemKey: run.ctx.itemKey, via: 'direct', engine: route.engine },
        () => detachHold(hold),
        run.signal,
      );
    } catch {
      return; // LeaseAborted: superseded, and the newer path owns the lease.
    }
    hold.grant = grant;
    if (!mine()) {
      void releaseHold(hold, 'zap'); // G4: no load was made; let the grant go at once.
      return;
    }

    // Step 6.
    held = hold;
    if (gap === run) gap = null;
    if (recovery === 0) {
      setState({ s: 'starting', ctx: run.ctx, route, since: clock.monotonic() }, run.gen);
    }
    listen(hold);
    zapper.tuned(run.ctx);
    tracks.begin(engine, run.ctx);
    if (run.lastAt !== null) position.show(run.lastAt);
    const load = new AbortController();
    run.load = load;
    run.stopTimer = clock.after(timings.startTimeoutMs, () => {
      if (!mine()) return;
      log.warn('playback: start timed out', { ...about(run.ctx), engine: route.engine });
      load.abort();
      void timedOut(run, recovery);
    });

    // Step 7.
    const request = clock.monotonic();
    const startAtSec = run.startAt ?? run.ctx.startAtSec;
    const opensPaused = run.keepPaused !== null;
    let startedMuted = muted;
    log.info('playback: load', { ...about(run.ctx), engine: route.engine, muted, try: turn });
    try {
      await engine.load(source, {
        ...(startAtSec === undefined ? {} : { startAtSec }),
        muted,
        ...(opensPaused ? { paused: true } : {}),
        signal: load.signal,
      });
    } catch (caught) {
      if (!mine()) return;
      run.load = null;
      run.stopTimer();
      const error: EngineError =
        caught instanceof EngineFailure ? caught.error : { kind: 'network' };
      log.warn('playback: load failed', {
        ...about(run.ctx),
        engine: route.engine,
        error: error.kind,
        httpStatus: error.httpStatus,
      });
      if (error.kind !== 'blocked' || run.mutedRetry) {
        await retryOrFail(run, source, routes, index, muted, recovery, error);
        return;
      }
      // `blocked`: the same source, muted, once (DESIGN.md §6.3); the reload is the fallback.
      run.mutedRetry = true;
      const started = await startMuted(run, engine, route, mine, recovery);
      if (!mine()) return;
      run.stopTimer();
      if (started === 'reload') {
        await tryRoute(run, source, routes, index, true, recovery);
        return;
      }
      if (started !== 'started') {
        await retryOrFail(run, source, routes, index, true, recovery, started);
        return;
      }
      startedMuted = true;
    }
    if (!mine()) return;

    // Step 8: the first frame (T5; T12 for a recovery try).
    run.load = null;
    run.stopTimer();
    const firstFrame = clock.monotonic();
    run.phase = 'playing';
    run.muted = startedMuted;
    hold.played = true;
    hold.savedAt = firstFrame;
    if (run.keepPaused !== null) {
      // A paused item reopened or recovered stays paused (§7.3): an engine that can't open so plays.
      hold.userPaused = run.keepPaused === 'user';
      hold.pausedAt = firstFrame;
      engine.pause();
    } else if (opensPaused && engine.paused()) {
      // Play was pressed while it loaded.
      resume(hold);
    }
    // A seek made while a reopen loaded (BUG-SEEK-1, US-46) moved its place after the load began.
    const movedTo = run.reopening !== null && run.startAt !== startAtSec ? run.startAt : undefined;
    run.keepPaused = null;
    run.playAsked = false;
    run.startAt = undefined;
    run.lastAt = null;
    run.reopening = null;
    setState(
      { s: 'playing', ctx: run.ctx, route, paused: engine.paused(), muted: startedMuted },
      run.gen,
    );
    // The item's outside subtitles (PLY-07a) on the stream again: every load let the old go.
    subtitles.attach(engine, run.ctx);
    tracks.update(engine.tracks());
    position.sample(engine, isLive(run.ctx), true);
    if (recovery === 0) log.info('playback: playing', { ...about(run.ctx), engine: route.engine });
    else
      log.info('playback: recovered', { ...about(run.ctx), engine: route.engine, try: recovery });
    if (!run.started) {
      run.started = true;
      unlearn(source, route.engine);
      notify('started', () =>
        observer?.started?.(infoOf(run.ctx), route, { ...run.marks, request, firstFrame }, run.ctx),
      );
    }
    if (movedTo !== undefined) {
      const st = cell.store.get();
      if (st.s === 'playing') seekPlaying(st, hold, clamp(movedTo, engine.duration()));
    }
    run.settle();
  }

  /**
   * Resolve, then routes, then the first in-app route (DESIGN.md §6.1 steps 1–3): for a start, a
   * busy retry, a reopen and each recovery try, so every one asks for the original URL again.
   */
  async function execute(run: Run, recovery: Recovery = 0): Promise<void> {
    try {
      run.tries += 1;
      const turn = run.tries;
      const mine = (): boolean => isCurrent(run) && run.tries === turn;
      const target = targetOf(run.ctx);
      if (target === null) {
        log.info('playback: nothing to play for a series', about(run.ctx));
        await fail(run, { phase: 'resolve', error: appError('UNKNOWN', 'play') });
        return;
      }
      let source: PlaybackSource;
      try {
        source = await deps.resolver.resolvePlayback(run.ctx.accountId, target, prefs());
      } catch (caught) {
        if (!mine()) return;
        const error = toAppError(caught, 'play');
        log.warn('playback: resolve failed', { ...about(run.ctx), code: error.code });
        await (recovery === 0
          ? startFailed(run, { phase: 'resolve', error })
          : nextTry(run, recovery, { phase: 'resolve', error }));
        return;
      }
      if (!mine()) return;
      run.routes = deps.routes.routes(source, deps.profile, deps.server?.get() ?? null);
      if (run.routes.some((r) => r.via === 'relay')) {
        log.debug('playback: relay route skipped in v0.1', about(run.ctx));
      }
      const inApp = run.routes.filter(
        (r): r is DirectRoute => r.via === 'direct' && slot.available(r.engine),
      );
      if (inApp.length === 0) {
        log.info('playback: no in-app route', about(run.ctx));
        await fail(run, { phase: 'start', error: appError('FORMAT_UNSUPPORTED', 'play') });
        return;
      }
      await tryRoute(run, source, inApp, 0, run.muted, recovery);
    } catch (caught) {
      // A bug: the state machine refused a write (thrown with `strict`), or a port threw.
      log.error('playback: attempt failed unexpectedly', about(run.ctx));
      run.settle();
      if (deps.strict === true) throw caught;
    }
  }

  /**
   * PLY-28 (ADR-0020 §3.3 item 8): the `refuse` hook's answer for a start, null to go on. A hook
   * that throws refuses nothing: it is logged, and the start goes on.
   */
  function refusal(ctx: PlayContext): AppError | null {
    const ask = deps.refuse;
    if (ask === undefined) return null;
    try {
      return ask(ctx);
    } catch {
      log.error('playback: refuse hook failed', about(ctx));
      return null;
    }
  }

  /** CORE-20: the `movesOn` hook's answer; false for one that throws, which is logged. */
  function movesOn(ctx: PlayContext): boolean {
    try {
      return deps.movesOn?.(ctx) === true;
    } catch {
      log.error('playback: movesOn hook failed', about(ctx));
      return false;
    }
  }

  /**
   * A start the `refuse` hook answered (PLY-28; E6): it fails at once with that error, as a
   * resolve failure does (T2, T17 or T19): no resolve, no lease, no engine, no busy retry.
   */
  async function refused(run: Run, error: AppError): Promise<void> {
    try {
      log.info('playback: start refused', { ...about(run.ctx), code: error.code });
      await fail(run, { phase: 'resolve', error });
    } catch (caught) {
      log.error('playback: attempt failed unexpectedly', about(run.ctx));
      run.settle();
      if (deps.strict === true) throw caught;
    }
  }

  /**
   * `play()`, a settled zap or previous channel. The `refuse` hook is asked here only: recovery's
   * tries, a reopen and the busy retry run `execute` again without it (PLY-28, E6).
   */
  function start(ctx: PlayContext, marks: InputMarks): Promise<void> {
    const gen = cell.next();
    attempt?.abort();
    // Another item's outside subtitles go; the same item's stay (Try again, Play again; §10.2).
    subtitles.follow(ctx);
    const run = createRun(gen, ctx, marks, startsMuted);
    attempt = run;
    const error = refusal(ctx);
    void (error === null ? execute(run) : refused(run, error));
    return run.done;
  }

  /**
   * Ends what plays or starts: a new generation, the attempt aborted, the holder released with
   * `reason`, then `idle` (T6, T8, T13, T14, then T15; T3, T20 with nothing held). Resolves after
   * the detach (G2); concurrent calls share it through the grant. What it ends stays the item to zap
   * from: the one on the picture, before one still resolving, whose channel the screen hasn't tuned.
   */
  function halt(reason: ReleaseReason): Promise<void> {
    const ended = held?.run ?? gap ?? (attempt !== null && isCurrent(attempt) ? attempt : null);
    if (ended !== null) kept = ended.ctx;
    const gen = cell.next();
    attempt?.abort();
    const hold = held;
    if (hold === null) {
      closeGap(reason, gen);
      if (cell.store.get().s !== 'idle') setState(IDLE, gen);
      return Promise.resolve();
    }
    announce(hold, reason, gen, true);
    return releaseHold(hold, reason).then(() => {
      if (held === hold) held = null;
      setState(IDLE, gen);
    });
  }

  /**
   * DESIGN.md §8.2: a zap press while the newest attempt isn't watched yet frees the slot at once.
   * That includes an attempt still resolving or creating its engine while an older channel's hold
   * still plays: it would release that channel and load its own stream within moments, a channel
   * the user has moved past (US-20 AC3). Only an attempt that reached its first frame plays on
   * until the settle delay ends (03 §4.5).
   */
  function abortUnwatched(): void {
    const run = attempt;
    if (run === null || !isCurrent(run) || run.phase !== 'running') return;
    void halt('zap');
  }

  /** T3: an external holder is let go at once (L6). */
  function letGoExternal(reason: ReleaseReason): Promise<void> {
    const grant = external;
    external = null;
    return grant === null ? Promise.resolve() : grant.release(reason);
  }

  /**
   * A stop that leaves the person on a failure keeps it (BUG-PLY-12; DESIGN.md §5.4, §11): the
   * page hidden, or the failed item handed to another app. `failed` holds nothing in-app (§4.1), so
   * only a zap not settled yet and an external holder go. The attempt stays the newest: a zap and
   * previous channel still step from its channel, and the banner still names it, as the failure's
   * words do.
   */
  function keepFailure(reason: ReleaseReason, failed: PlayContext): Promise<void> {
    zapper.cancel();
    // A zap pressed from the failure and not settled: the failed channel's name comes back.
    if (isLive(failed) && zapper.banner.get()?.itemKey !== failed.itemKey) zapper.show(failed);
    log.info('playback: failure kept', { ...about(failed), reason });
    return letGoExternal(reason);
  }

  function stop(reason: ReleaseReason): Promise<void> {
    intended();
    const st = cell.store.get();
    if (reason === 'hidden' && st.s === 'failed') return keepFailure(reason, st.ctx);
    zapper.cancel();
    zapper.show(null);
    idle.setLive(false);
    // Off the player, the outside subtitles and the channel to zap from go; a stop by the page
    // hidden (the file picker on a phone may hide it) keeps them for Try again (§8.1, §10.2).
    const off = reason === 'back' || reason === 'account-switch';
    if (off) subtitles.drop();
    const grant = letGoExternal(reason);
    const halted = halt(reason);
    if (off) kept = null;
    return halted.then(() => grant);
  }

  /** The Lifecycle said hidden or frozen, and nothing has shown the page since (DESIGN.md §5.4). */
  const away = (): boolean => pageHidden || pageFrozen;

  /**
   * A `play()` while the page is hidden or frozen starts nothing (BUG-PLY-12; DESIGN.md §5.4): a
   * Next episode whose details came late, an autoplay. It settles at once, and the state stays as
   * the hidden stop left it: `idle`, which the player shows as "Playback stopped" with Play again,
   * or the failure of this same item. Another item's failure goes first (T20), so its words don't
   * stay under the item the screen moved to, which is the one to zap from then (§8.1).
   */
  function refuseHidden(ctx: PlayContext): Promise<void> {
    log.info('playback: not started, the page is hidden', about(ctx));
    const st = cell.store.get();
    if (st.s === 'failed' && !sameChannel(st.ctx, ctx)) {
      zapper.show(null);
      void halt('hidden');
    }
    kept = ctx;
    return Promise.resolve();
  }

  function play(ctx: PlayContext): Promise<void> {
    intended();
    if (away()) return refuseHidden(ctx);
    const now = clock.monotonic();
    sawInput(now);
    zapper.cancel();
    zapper.show(ctx);
    const run = attempt;
    // DESIGN.md §8.5: the same live channel, playing, being started or recovering, adopts the new
    // context.
    if (
      run !== null &&
      isCurrent(run) &&
      isLive(ctx) &&
      sameChannel(run.ctx, ctx) &&
      run.phase !== 'failed' &&
      !run.failing
    ) {
      run.adopt(ctx);
      tracks.adopt(ctx);
      const st = cell.store.get();
      if (st.s === 'starting' || st.s === 'playing' || st.s === 'recovering') {
        setState({ ...st, ctx }, run.gen);
        zapper.tuned(ctx);
      }
      return run.phase === 'playing' ? Promise.resolve() : run.done;
    }
    return start(ctx, { input: now });
  }

  /** `sec` within 0 and `duration`, when that is known. */
  function clamp(sec: number, duration: number | undefined): number {
    const end = duration !== undefined && Number.isFinite(duration) ? duration : Infinity;
    return Math.min(Math.max(0, sec), end);
  }

  /** The state playing now and its hold, for the user's controls. */
  function watched(): { readonly st: Playing; readonly hold: Hold } | null {
    const st = cell.store.get();
    return st.s === 'playing' && held !== null ? { st, hold: held } : null;
  }

  function noteInput(): void {
    sawInput(clock.monotonic());
  }

  /**
   * §10, §7.3 (BUG-SEEK-1): a place the engine holds is a seek in place, watched for `seekWatchMs`;
   * any other would need a new byte range on the old token, which a provider may refuse (its one
   * connection, a short-lived token), so the stream opens again there, with a fresh one.
   */
  function seek(to: (fromSec: number) => number): void {
    noteInput();
    const w = watched();
    if (w === null) {
      seekReopening(to);
      return;
    }
    if (isLive(w.st.ctx)) return;
    const { engine } = w.hold;
    seekPlaying(w.st, w.hold, clamp(to(engine.position()), engine.duration()));
  }

  /** A seek to `target` (already within the item) while `hold` plays. */
  function seekPlaying(st: Playing, hold: Hold, target: number): void {
    const { engine } = hold;
    if (!seeksInPlace(engine, target)) {
      reopen(hold, target, st.paused, 'seek');
      return;
    }
    // A stall counting from before the seek starts again from it, with the seek's threshold.
    stopStall(hold);
    hold.seekWatch = { at: target, until: clock.monotonic() + timings.seekWatchMs };
    engine.seek(target);
    position.sample(engine, false, true);
  }

  /**
   * A seek while a reopen (a far seek's, the long pause's) waits for its first frame (BUG-SEEK-1,
   * US-46): it moves the place the reopen loads at, or, once the load is asked, the place it seeks
   * to at its first frame. Any other state that isn't playing ignores seeks, as before.
   */
  function seekReopening(to: (fromSec: number) => number): void {
    const run = attempt;
    const st = cell.store.get();
    if (run === null || !isCurrent(run) || run.reopening === null || st.s !== 'starting') return;
    const at = run.lastAt;
    if (at === null) return;
    const target = clamp(to(at.current), at.duration);
    run.lastAt = { ...at, current: target };
    run.startAt = target;
    position.show(run.lastAt);
  }

  function resume(hold: Hold): void {
    settled(() => hold.engine.play()).catch((caught: unknown) => {
      const kind = caught instanceof EngineFailure ? caught.error.kind : 'unknown';
      log.warn('playback: resume refused', { ...about(hold.run.ctx), error: kind });
    });
  }

  /**
   * Play/Pause while the stream opens again: a film's reopen (CHORE-UI-9; a far seek's or the long
   * pause's, `starting` after the attempt's first frame), or recovery, in its waits and its tries. It
   * ends paused, or playing, as asked last. On a channel, which a person can't pause, only the
   * platform's pause goes, and comes back. A first start and the other states ignore it.
   */
  function pauseReopening(): void {
    const run = attempt;
    const st = cell.store.get();
    if (run === null || !isCurrent(run) || !run.started || run.phase !== 'running') return;
    if (st.s !== 'starting' && st.s !== 'recovering') return;
    if (run.keepPaused !== null) {
      run.playAsked = run.keepPaused === 'platform';
      run.keepPaused = null;
    } else if (!isLive(run.ctx)) run.keepPaused = 'user';
    else if (run.playAsked) run.keepPaused = 'platform';
    watch(st);
  }

  function externalOptions(ctx: PlayContext): readonly ExternalKind[] {
    const live = isLive(ctx);
    return deps.external.options({
      mode: live ? 'live' : 'vod',
      // A VOD item without a container gives '': the port decides on the mode alone.
      container: live ? prefs().liveFormat : (ctx.item.container ?? ''),
    });
  }

  /** The route list's external kinds this device offers, in order, once each (DESIGN.md §11). */
  function externalKinds(run: Run): readonly ExternalKind[] {
    const offered = externalOptions(run.ctx);
    const kinds: ExternalKind[] = [];
    for (const route of run.routes) {
      if (
        route.via === 'external' &&
        offered.includes(route.external) &&
        !kinds.includes(route.external)
      ) {
        kinds.push(route.external);
      }
    }
    return kinds;
  }

  /** The context the state shows: what "the item playing now" means for `openExternally`. */
  function shown(): PlayContext | null {
    const st = cell.store.get();
    return st.s === 'idle' || st.s === 'releasing' ? null : st.ctx;
  }

  async function openExternally(option: ExternalKind, ctx?: PlayContext): Promise<ExternalOutcome> {
    const item = ctx ?? shown();
    if (item === null) {
      log.info('external: nothing to open', { option });
      return FAILED;
    }
    const target = targetOf(item);
    if (target === null || !externalOptions(item).includes(option)) {
      log.info('external: option not offered', { ...about(item), option });
      return FAILED;
    }
    // PLY-13: the lease is released first, always. From this item's failure nothing in-app is
    // held: the failure stays, with its channel to zap from and its words (BUG-PLY-12).
    // Any other item left on the screen stays the one to zap from (`halt`, BUG-PLY-13).
    const st = cell.store.get();
    const released =
      st.s === 'failed' && sameChannel(st.ctx, item)
        ? keepFailure('external', st.ctx)
        : stop('external');
    const asked = intents.get();
    await released;
    let source: PlaybackSource;
    try {
      source = await deps.resolver.resolvePlayback(item.accountId, target, prefs());
    } catch (caught) {
      const error = toAppError(caught, 'open-external');
      log.warn('external: resolve failed', {
        ...about(item),
        code: error.code,
        op: 'open-external',
      });
      return FAILED;
    }
    // A play, a zap (not settled yet too), a stop or the page hidden since the press, the release
    // included: no other app over what the person does now, and no lease taken from it.
    if (intents.get() !== asked) {
      log.info('external: superseded', { ...about(item), option });
      return FAILED;
    }
    // US-45 AC3: the UI shows the link in a field; it is never stored or logged.
    if (option === 'copy-link') return { result: 'show-link', source };
    const box: { grant: LeaseGrant | null } = { grant: null };
    box.grant = await lease.acquire(
      { itemKey: item.itemKey, via: 'external' },
      () => {
        // L6: the other app's connection is outside our control.
        if (external !== null && external === box.grant) external = null;
        return Promise.resolve();
      },
      new AbortController().signal,
    );
    external = box.grant;
    let result: ExternalOpenResult;
    try {
      result = await deps.external.open(option, source, { title: item.item.title });
    } catch {
      result = 'failed';
    }
    log.info('external: handed over', { ...about(item), option, result });
    return { result };
  }

  /** `hidden` or `frozen`: released at once (US-47 AC1), and nothing starts until shown (§5.4). */
  function pageGone(frozen: boolean): void {
    if (frozen) pageFrozen = true;
    else pageHidden = true;
    void stop('hidden');
  }

  /**
   * A key, a tap or a click reached the page: someone sees it, whatever the Lifecycle said last (an
   * adapter that missed `visible` on a device nobody tested must not block playback for good).
   */
  function pageSeen(at: number): void {
    if (away()) {
      pageHidden = false;
      pageFrozen = false;
      log.info('playback: input while hidden, the page is taken as shown');
    }
    sawInput(at);
  }

  const subscriptions: Unsubscribe[] = [
    deps.lifecycle.on('hidden', () => {
      pageGone(false);
    }),
    deps.lifecycle.on('frozen', () => {
      pageGone(true);
    }),
    deps.lifecycle.on('visible', () => {
      pageHidden = false;
      pageFrozen = false;
    }),
    // A page unfrozen may still be hidden (Page Lifecycle): only `visible` ends that.
    deps.lifecycle.on('resumed', () => {
      pageFrozen = false;
    }),
    // Every input restarts the live idle count and the watchdog's; the listener never consumes.
    deps.input.subscribe((event) => {
      pageSeen(event.at);
    }),
    // A tap, a click, a mouse move: input too (US-47 AC2), which `InputSource` doesn't send.
    ...(deps.activity === undefined ? [] : [deps.activity.subscribe(pageSeen)]),
  ];

  return {
    state: cell.store,
    intents,
    position: position.store,
    banner: zapper.banner,
    tracks: tracks.store,
    stillWatching: idle.stillWatching,
    play,
    // Hidden or frozen, a zap would start a stream (§5.4): nothing, not even a banner.
    zap(step) {
      intended();
      if (away()) return;
      const now = clock.monotonic();
      sawInput(now);
      zapper.step(step, now);
    },
    previousChannel() {
      intended();
      if (away()) return;
      const now = clock.monotonic();
      sawInput(now);
      zapper.previous(now);
    },
    togglePause() {
      noteInput();
      const w = watched();
      if (w === null) {
        pauseReopening();
        return;
      }
      const { st, hold } = w;
      if (st.paused) {
        // US-46 AC2: after a long pause the token may be gone: the original URL again, same place.
        const since = hold.pausedAt;
        if (!isLive(st.ctx) && since !== null && clock.monotonic() - since > timings.longPauseMs) {
          reopen(hold, snapshotOf(hold.engine, false).current, false, 'long-pause');
          return;
        }
        resume(hold);
        return;
      }
      // Live only resumes a platform pause: pausing live is LIVE-20 (Later).
      if (isLive(st.ctx)) return;
      hold.userPaused = true;
      hold.engine.pause();
    },
    unmute() {
      noteInput();
      const w = watched();
      if (w === null || !w.st.muted) return;
      // Synchronously, inside the key press's user gesture (US-20b).
      w.hold.engine.setMuted(false);
      setState({ ...w.st, muted: false }, w.hold.run.gen);
    },
    seekBy(deltaSec) {
      seek((fromSec) => fromSec + deltaSec);
    },
    seekTo(sec) {
      seek(() => sec);
    },
    selectAudio(id) {
      noteInput();
      tracks.select('audio', id);
    },
    selectText(id) {
      noteInput();
      tracks.select('text', id);
    },
    outsideText: subtitles.store,
    addSubtitles(added) {
      noteInput();
      // The film or episode playing, or the last one started (a stop between the picker's press
      // and the file, a failure): Try again or Play again of that item shows them (§10.2).
      const run = attempt;
      if (run === null || (run.ctx.item.kind !== 'movie' && run.ctx.item.kind !== 'episode')) {
        return false;
      }
      const hold = held;
      if (hold !== null && hold.run === run && !subtitles.canShow(hold.engine)) {
        log.info('playback: outside subtitles not offered', { engine: hold.route.engine });
        return false;
      }
      subtitles.set(run.ctx.itemKey, added);
      tracks.outsideAdded();
      return true;
    },
    shiftSubtitles(deltaSec) {
      noteInput();
      subtitles.shift(deltaSec);
    },
    confirmStillWatching() {
      noteInput();
      idle.confirm();
    },
    externalOptions,
    openExternally,
    stop,
    dispose() {
      for (const off of subscriptions.splice(0)) off();
      zapper.dispose();
      idle.dispose();
      watchdog.dispose();
      attempt?.stopTimer();
      if (held !== null) stopStall(held);
      for (const cancel of releaseWarnings) cancel();
      releaseWarnings.clear();
    },
  };
}
