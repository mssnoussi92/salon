// Playback in the perf log and the M8 counters (CORE-14; DIAG-10; 03 §6.6; PRD §1.4 M2–M4, M8,
// §5.1; US-52 AC2; 03 §0.2 A1). Two seams the PlaybackController already has (PLY-01a/b):
// - its observer's `started`, at the first frame of an attempt, with the input, settle, request
//   and first-frame marks: one perf event (live, zap, film or episode, resume) with the engine, and
//   one play started;
// - its `state` store: a `failed` state is one failure, by code, before the first frame (M8) or
//   after it, and one of the last errors.
// PlayInfo carries kind and ItemKey: only the provider's id is kept, never the key or a URL.
import { splitItemKey, type ItemKind } from '../../domain/index.ts';
import type { PlayContext, PlaybackState, ReadableStore, Unsubscribe } from '../../ports/index.ts';
import type { PlaybackObserver } from '../playback/types.ts';
import type { DiagnosticsService } from './diagnostics-service.ts';
import type { PerfEventType } from './perf-log.ts';

export interface PlaybackDiagnostics {
  /** For `createPlaybackController({ observer })`, joined with the others (`joinObservers`). */
  readonly observer: PlaybackObserver;
  /** The controller's state: its failures, and whether a film starts at a saved position. */
  watch(state: ReadableStore<PlaybackState>): Unsubscribe;
}

type Recorder = Pick<
  DiagnosticsService,
  'recordSpan' | 'countStart' | 'countFailure' | 'recordError'
>;

/** A zap (CH±, ▲▼, previous channel: the settle delay ran), a channel, a film or episode, a resume. */
function typeOf(kind: ItemKind, zapped: boolean, resumed: boolean): PerfEventType {
  if (zapped) return 'zap';
  if (kind === 'live') return 'play-live';
  return resumed ? 'resume' : 'play-vod';
}

export function createPlaybackDiagnostics(diagnostics: Recorder): PlaybackDiagnostics {
  /** The plays that showed a first frame: a later failure of one is after it, not a start's. */
  const reached = new WeakSet<PlayContext>();
  let watched: ReadableStore<PlaybackState> | undefined;
  let lastFailed: PlaybackState | undefined;

  /** The context playing now, when it is this item's (the state is `playing` at `started`). */
  const playingNow = (itemKey: string): PlayContext | undefined => {
    const state = watched?.get();
    return state?.s === 'playing' && state.ctx.itemKey === itemKey ? state.ctx : undefined;
  };

  const observer: PlaybackObserver = {
    started(info, route, marks) {
      const ctx = playingNow(info.itemKey);
      if (ctx !== undefined) reached.add(ctx);
      const type = typeOf(info.kind, marks.settled !== undefined, (ctx?.startAtSec ?? 0) > 0);
      const id = splitItemKey(info.itemKey)?.providerId;
      diagnostics.recordSpan({
        type,
        start: marks.input,
        ...(marks.settled === undefined ? {} : { settled: marks.settled }),
        request: marks.request,
        end: marks.firstFrame,
        kind: info.kind,
        ...(id === undefined ? {} : { id }),
        ...(route.via === 'external' || route.engine === undefined ? {} : { engine: route.engine }),
      });
      diagnostics.countStart();
    },
  };

  const seen = (state: PlaybackState): void => {
    if (state.s === 'playing') reached.add(state.ctx);
    if (state.s !== 'failed' || state === lastFailed) return;
    lastFailed = state;
    diagnostics.countFailure(state.error.code, reached.has(state.ctx) ? 'playing' : 'start');
    diagnostics.recordError(state.error);
  };

  return {
    observer,
    watch(state) {
      watched = state;
      seen(state.get());
      const unsubscribe = state.subscribe(seen);
      return () => {
        unsubscribe();
        if (watched === state) watched = undefined;
      };
    },
  };
}

/**
 * Several observers as one, called in order (resume saving, then the perf log). One that throws
 * doesn't stop the others; the first error is thrown again after them, for the controller to log.
 */
export function joinObservers(...observers: readonly PlaybackObserver[]): PlaybackObserver {
  const each = (call: (observer: PlaybackObserver) => void): void => {
    const thrown: unknown[] = [];
    for (const observer of observers) {
      try {
        call(observer);
      } catch (caught) {
        thrown.push(caught);
      }
    }
    if (thrown.length > 0) throw thrown[0];
  };
  return {
    started: (info, route, marks, ctx) => each((o) => o.started?.(info, route, marks, ctx)),
    releasing: (info, reason, at) => each((o) => o.releasing?.(info, reason, at)),
    position: (ctx, at, moment) => each((o) => o.position?.(ctx, at, moment)),
  };
}
