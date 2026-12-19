// Type-level checks of how the controller is built (DESIGN.md §2, §3), and the few values.
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { DataClient } from '../../data/index.ts';
import { createPlaybackController } from './controller.ts';
import { createStreamLease } from './lease.ts';
import type {
  PlaybackController,
  PlaybackSource,
  PlaybackState,
  PlaybackTracks,
  PlayContext,
  StillWatching,
  StreamLease,
} from '../../ports/index.ts';
import type {
  Attempt,
  EngineSlot,
  IdleWatch,
  PositionModel,
  StateCell,
  TracksModel,
  Zapper,
  ZapperDeps,
} from './internal.ts';
import { createPlaybackHarness } from './testing/harness.ts';
import {
  BUSY_RETRY_MS,
  DEFAULT_SETTLE_MS,
  DEFAULT_TIMINGS,
  LIVE_IDLE_MS,
  LONG_PAUSE_MS,
  LeaseAborted,
  RECOVERY_WAITS_MS,
  RELEASE_WARN_MS,
  RESUME_SAVE_MS,
  SEEK_STALL_MS,
  SEEK_WATCH_MS,
  STALL_LIVE_MS,
  STALL_VOD_MS,
  START_TIMEOUT_MS,
  STILL_WATCHING_MS,
  WATCHDOG_MS,
  type CreatePlaybackController,
  type CreateStreamLease,
  type FailureClassifier,
  type PlaybackControllerDeps,
  type PlaybackObserver,
  type PlaybackResolver,
  type PositionSnapshot,
  type StartFailure,
} from './types.ts';

describe('construction (DESIGN.md §3)', () => {
  it('returns the frozen PlaybackController, plus dispose for tests', () => {
    expectTypeOf(createPlaybackController).toEqualTypeOf<CreatePlaybackController>();
    expectTypeOf(createStreamLease).toEqualTypeOf<CreateStreamLease>();
    expectTypeOf<ReturnType<CreatePlaybackController>>().toExtend<PlaybackController>();
    expectTypeOf<ReturnType<CreatePlaybackController>['dispose']>().toEqualTypeOf<() => void>();
    expectTypeOf<ReturnType<CreateStreamLease>>().toEqualTypeOf<StreamLease>();
  });

  it('reaches the provider only through DataClient.resolvePlayback, keyed by the account', () => {
    expectTypeOf<PlaybackResolver['resolvePlayback']>().toEqualTypeOf<
      DataClient['resolvePlayback']
    >();
    expectTypeOf<PlaybackControllerDeps>().not.toHaveProperty('dataClient');
  });

  it('needs the platform pieces and takes the later items’ seams as options', () => {
    type Required = {
      [K in keyof PlaybackControllerDeps]-?: undefined extends PlaybackControllerDeps[K]
        ? never
        : K;
    }[keyof PlaybackControllerDeps];
    expectTypeOf<Required>().toEqualTypeOf<
      | 'clock'
      | 'log'
      | 'resolver'
      | 'routes'
      | 'profile'
      | 'device'
      | 'engines'
      | 'host'
      | 'external'
      | 'lifecycle'
      | 'input'
    >();
  });

  it('assembles from the test harness', () => {
    const h = createPlaybackHarness();
    expectTypeOf(h.deps).toEqualTypeOf<PlaybackControllerDeps>();
    expect(h.deps.engines.map((f) => f.id)).toEqual(['html5', 'hlsjs']);
  });
});

describe('what never carries a URL (03 §4.5; AGENTS.md rule 12)', () => {
  it('the classifier input, the observer and the snapshots hold no PlaybackSource', () => {
    expectTypeOf<StartFailure>().not.toHaveProperty('source');
    expectTypeOf<StartFailure>().not.toHaveProperty('url');
    expectTypeOf<Parameters<NonNullable<PlaybackObserver['started']>>>().not.toExtend<
      [PlaybackSource, ...unknown[]]
    >();
    expectTypeOf<PositionSnapshot>().not.toHaveProperty('url');
    expectTypeOf<Attempt>().not.toHaveProperty('source');
  });

  it('the classifier runs on a context and a signal, after the release', () => {
    expectTypeOf<Parameters<FailureClassifier>[1]>().toEqualTypeOf<PlayContext>();
    expectTypeOf<Parameters<FailureClassifier>[2]>().toEqualTypeOf<AbortSignal>();
  });
});

describe('the internal parts (DESIGN.md §2)', () => {
  it('write state through one cell, by attempt generation', () => {
    expectTypeOf<StateCell['write']>().parameters.toEqualTypeOf<[PlaybackState, number]>();
    expectTypeOf<Attempt['done']>().toEqualTypeOf<Promise<void>>();
  });

  it('back the public stores', () => {
    expectTypeOf<IdleWatch['stillWatching']['get']>().returns.toEqualTypeOf<StillWatching | null>();
    expectTypeOf<TracksModel['store']['get']>().returns.toEqualTypeOf<PlaybackTracks>();
    expectTypeOf<PositionModel['store']['get']>().returns.toEqualTypeOf<PositionSnapshot>();
    expectTypeOf<ReturnType<PlaybackController['position']['get']>>().toExtend<PositionSnapshot>();
  });

  it('zap from the pending target or the current context, and commit with the marks', () => {
    expectTypeOf<Parameters<Zapper['show']>[0]>().toEqualTypeOf<PlayContext | null>();
    expectTypeOf<Parameters<ZapperDeps['commit']>[1]>().toHaveProperty('settled');
    expectTypeOf<ReturnType<EngineSlot['available']>>().toEqualTypeOf<boolean>();
  });
});

describe('values', () => {
  it('keeps the timings the PRD gives', () => {
    expect(DEFAULT_SETTLE_MS).toBe(400);
    expect(START_TIMEOUT_MS).toBe(15_000);
    expect(LIVE_IDLE_MS).toBe(14_400_000);
    expect(STILL_WATCHING_MS).toBe(60_000);
    expect(RELEASE_WARN_MS).toBe(2_000);
    expect(WATCHDOG_MS).toBe(30_000);
    // PLY-01b: US-24 AC1, US-46 AC1, AC2, US-40 AC1, 03 §6.1.
    expect(STALL_LIVE_MS).toBe(8_000);
    expect(STALL_VOD_MS).toBe(10_000);
    expect(RECOVERY_WAITS_MS).toEqual([1_000, 2_000, 4_000]);
    expect(LONG_PAUSE_MS).toBe(300_000);
    expect(RESUME_SAVE_MS).toBe(10_000);
    expect(BUSY_RETRY_MS).toBe(3_000);
    // BUG-SEEK-1: a seek's watch, and the stall in it that reopens.
    expect(SEEK_WATCH_MS).toBe(5_000);
    expect(SEEK_STALL_MS).toBe(3_000);
    expect(DEFAULT_TIMINGS).toEqual({
      settleMs: 400,
      startTimeoutMs: 15_000,
      liveIdleMs: 14_400_000,
      stillWatchingMs: 60_000,
      positionIntervalMs: 250,
      releaseWarnMs: 2_000,
      watchdogMs: 30_000,
      stallLiveMs: 8_000,
      stallVodMs: 10_000,
      recoveryWaitsMs: [1_000, 2_000, 4_000],
      longPauseMs: 300_000,
      resumeSaveMs: 10_000,
      busyRetryMs: 3_000,
      seekWatchMs: 5_000,
      seekStallMs: 3_000,
    });
  });

  it('rejects a lease wait with a named Error', () => {
    const aborted = new LeaseAborted();
    expect(aborted).toBeInstanceOf(Error);
    expect(aborted.name).toBe('LeaseAborted');
  });
});
