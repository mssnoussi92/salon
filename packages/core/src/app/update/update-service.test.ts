// The UpdateService (CORE-13; US-62 AC4; 03 §2.3, §3.5): `/version.json` read on returning to Home
// at most every 30 min, the offer on Home only and never while something plays, ✕, the reload, and
// a lazy chunk that didn't load. A fake clock and a fake `/version.json`; build IDs are made up.
import { describe, expect, it, vi } from 'vitest';
import { appError } from '../../domain/index.ts';
import { writable, type LifecycleEvent, type PlaybackState } from '../../ports/index.ts';
import { createLogger } from '../diagnostics/logger.ts';
import { createFakeClock, flush } from '../playback/testing/fake-clock.ts';
import { HTML5, film, vodContext } from '../playback/testing/fixtures.ts';
import {
  UPDATE_CHECK_INTERVAL_MS,
  UPDATE_CHECK_TIMEOUT_MS,
  buildIdFromBase,
  createUpdateService,
  deployedBuildId,
  type UpdateServiceDeps,
} from './update-service.ts';

const RUNNING = '20261212-0900-abc1234';
const NEWER = '20261212-1430-def5678';
const NEWEST = '20261213-0815-0a1b2c3';
const MINUTE = 60_000;

const CTX = vodContext(film());
const PLAYING: PlaybackState = {
  s: 'playing',
  ctx: CTX,
  route: HTML5,
  paused: false,
  muted: false,
};
const STATES: Readonly<Record<string, PlaybackState>> = {
  idle: { s: 'idle' },
  starting: { s: 'starting', ctx: CTX, route: HTML5, since: 0 },
  playing: PLAYING,
  recovering: { s: 'recovering', ctx: CTX, attempt: 1 },
  releasing: { s: 'releasing', reason: 'back' },
  failed: { s: 'failed', ctx: CTX, error: appError('STREAM_FAILED', 'play'), external: [] },
};

/** `/version.json` as the build writes it (tools/version-json.ts). */
const version = (buildId: string) => ({
  version: '0.1.0',
  buildId,
  builtAt: '2026-12-12T14:30:00.000Z',
  mode: 'production',
});

function setup(options: Partial<UpdateServiceDeps> & { readonly deployed?: string } = {}) {
  const time = createFakeClock();
  const log = createLogger({ thread: 'main', clock: time.clock, level: 'debug' });
  let deployed = options.deployed ?? RUNNING;
  const signals: AbortSignal[] = [];
  const fetchVersion = vi.fn((signal: AbortSignal) => {
    signals.push(signal);
    return Promise.resolve<unknown>(version(deployed));
  });
  const playback = writable<PlaybackState>({ s: 'idle' });
  const listeners = new Map<LifecycleEvent, () => void>();
  const lifecycle = {
    on: vi.fn((event: LifecycleEvent, listener: () => void) => {
      listeners.set(event, listener);
      return () => listeners.delete(event);
    }),
  };
  const reload = vi.fn();
  const service = createUpdateService({
    clock: time.clock,
    log,
    running: RUNNING,
    fetchVersion,
    playback: { state: playback },
    lifecycle,
    reload,
    ...options,
  });
  return {
    time,
    log,
    fetchVersion,
    signals,
    playback,
    listeners,
    reload,
    service,
    deploy: (id: string) => {
      deployed = id;
    },
    /** Moves time on and lets the read's answer settle. */
    after: (ms: number) => time.run(ms),
  };
}

describe('the builds', () => {
  it('the page’s build is the one its assets load from: /r/<buildId>/', () => {
    expect(buildIdFromBase(`/r/${RUNNING}/`)).toBe(RUNNING);
    // A dev server, the bootstrap release, or anything else: no build to compare.
    expect(buildIdFromBase('/')).toBeNull();
    expect(buildIdFromBase('/r/bootstrap/')).toBeNull();
    expect(buildIdFromBase(`/r/${RUNNING}/assets/`)).toBeNull();
    expect(buildIdFromBase(`/r/${RUNNING}`)).toBeNull();
  });

  it('the deployed build is /version.json’s buildId, when it has a valid one', () => {
    expect(deployedBuildId(version(NEWER))).toBe(NEWER);
    expect(deployedBuildId({ ...version(NEWER), buildId: 'bootstrap' })).toBeNull();
    expect(deployedBuildId({ buildId: 42 })).toBeNull();
    expect(deployedBuildId({})).toBeNull();
    expect(deployedBuildId(null)).toBeNull();
    expect(deployedBuildId('20261212-1430-def5678')).toBeNull();
  });
});

describe('returning to Home: at most one read every 30 min', () => {
  it('the page’s own load counts as the first read: Home within 30 min reads nothing', async () => {
    const { service, fetchVersion, after } = setup({ deployed: NEWER });
    service.atHome(true);
    await after(29 * MINUTE);
    service.atHome(false);
    service.atHome(true);
    expect(fetchVersion).not.toHaveBeenCalled();
    expect(service.available.get()).toBeNull();
  });

  it('back on Home after 30 min reads /version.json once; a deployed build is offered there', async () => {
    const { service, fetchVersion, signals, after } = setup({ deployed: NEWER });
    await after(45 * MINUTE);
    service.atHome(true);
    expect(fetchVersion).toHaveBeenCalledTimes(1);
    expect(service.banner.get()).toBeNull(); // not before the answer
    await after(0);
    expect(service.available.get()).toEqual({ buildId: NEWER });
    expect(service.banner.get()).toEqual({ buildId: NEWER });
    expect(signals[0]?.aborted).toBe(false);
    // Another screen: no banner; Home again: the same offer, without another read.
    service.atHome(false);
    expect(service.banner.get()).toBeNull();
    await after(60 * MINUTE);
    service.atHome(true);
    expect(service.banner.get()).toEqual({ buildId: NEWER });
    expect(fetchVersion).toHaveBeenCalledTimes(1);
  });

  it('the same build deployed: nothing offered, and the next read waits 30 min', async () => {
    const { service, fetchVersion, after } = setup();
    await after(30 * MINUTE);
    service.atHome(true);
    await after(0);
    expect(service.available.get()).toBeNull();
    service.atHome(false);
    await after(20 * MINUTE);
    service.atHome(true);
    expect(fetchVersion).toHaveBeenCalledTimes(1);
    service.atHome(false);
    await after(10 * MINUTE);
    service.atHome(true);
    expect(fetchVersion).toHaveBeenCalledTimes(2);
  });

  it('while Home stays open, it reads again each time 30 min have passed, and stops once offered', async () => {
    const { service, fetchVersion, deploy, after, time } = setup();
    service.atHome(true);
    expect(fetchVersion).not.toHaveBeenCalled();
    await after(30 * MINUTE);
    expect(fetchVersion).toHaveBeenCalledTimes(1);
    deploy(NEWER);
    await after(30 * MINUTE);
    expect(fetchVersion).toHaveBeenCalledTimes(2);
    expect(service.banner.get()).toEqual({ buildId: NEWER });
    await after(3 * 60 * MINUTE);
    expect(fetchVersion).toHaveBeenCalledTimes(2);
    expect(time.pending()).toBe(0);
  });

  it('away from Home, nothing is read by itself', async () => {
    const { service, fetchVersion, after, time } = setup({ deployed: NEWER });
    service.atHome(true);
    service.atHome(false);
    await after(5 * 60 * MINUTE);
    expect(fetchVersion).not.toHaveBeenCalled();
    expect(time.pending()).toBe(0);
  });

  it('the page back in the foreground on Home is a return to Home; elsewhere it reads nothing', async () => {
    const { service, fetchVersion, listeners, after } = setup({ deployed: NEWER });
    await after(40 * MINUTE);
    listeners.get('visible')?.();
    expect(fetchVersion).not.toHaveBeenCalled();
    service.atHome(true);
    await after(0);
    expect(fetchVersion).toHaveBeenCalledTimes(1);
    service.dismiss();
    await after(10 * MINUTE);
    listeners.get('visible')?.(); // within 30 min of the last read
    expect(fetchVersion).toHaveBeenCalledTimes(1);
    await after(20 * MINUTE); // the timer while on Home
    expect(fetchVersion).toHaveBeenCalledTimes(2);
    await after(31 * MINUTE);
    expect(fetchVersion).toHaveBeenCalledTimes(3);
    listeners.get('visible')?.();
    expect(fetchVersion).toHaveBeenCalledTimes(3);
  });

  it('a read that fails or says nothing usable offers nothing; it is logged without the body', async () => {
    const { service, fetchVersion, log, after } = setup();
    fetchVersion.mockRejectedValueOnce(new Error('version.json: HTTP 502'));
    await after(30 * MINUTE);
    service.atHome(true);
    await after(0);
    expect(service.available.get()).toBeNull();
    fetchVersion.mockResolvedValueOnce({ buildId: 'bootstrap' });
    await after(30 * MINUTE);
    expect(fetchVersion).toHaveBeenCalledTimes(2);
    expect(service.available.get()).toBeNull();
    const messages = log.entries().map((entry) => `${entry.level} ${entry.message}`);
    expect(messages).toEqual([
      'info update: version.json did not load',
      'warn update: version.json has no build ID',
    ]);
  });

  it('a read that hangs is aborted after 5 s and counts as no answer', async () => {
    const { service, fetchVersion, signals, after } = setup();
    fetchVersion.mockImplementationOnce((signal) => {
      signals.push(signal);
      return new Promise<unknown>(() => undefined);
    });
    await after(30 * MINUTE);
    service.atHome(true);
    await after(UPDATE_CHECK_TIMEOUT_MS);
    expect(signals[0]?.aborted).toBe(true);
    // The next one goes ahead 30 min after the hung one was sent.
    await after(UPDATE_CHECK_INTERVAL_MS - UPDATE_CHECK_TIMEOUT_MS);
    expect(fetchVersion).toHaveBeenCalledTimes(2);
  });

  it('a dev server (no /r/<buildId>/) never reads and never offers', async () => {
    const { service, fetchVersion, after, time } = setup({ running: null, deployed: NEWER });
    await after(60 * MINUTE);
    service.atHome(true);
    await expect(service.chunkFailed()).resolves.toBe(false);
    expect(fetchVersion).not.toHaveBeenCalled();
    expect(time.pending()).toBe(0);
  });
});

describe('the banner: Home only, never while something plays (US-62 AC4)', () => {
  it.each(['starting', 'playing', 'recovering', 'releasing'])('hidden while %s', async (name) => {
    const { service, playback, after } = setup({ deployed: NEWER });
    await after(30 * MINUTE);
    service.atHome(true);
    await after(0);
    playback.set(STATES[name] ?? PLAYING);
    expect(service.banner.get()).toBeNull();
    expect(service.available.get()).toEqual({ buildId: NEWER });
    playback.set({ s: 'idle' });
    expect(service.banner.get()).toEqual({ buildId: NEWER });
  });

  it('a failed play left behind doesn’t hold it back', async () => {
    const { service, playback, after } = setup({ deployed: NEWER });
    playback.set(STATES['failed'] ?? PLAYING);
    await after(30 * MINUTE);
    service.atHome(true);
    await after(0);
    expect(service.banner.get()).toEqual({ buildId: NEWER });
  });

  it('✕ hides it; a later read that finds another build shows it again, the same one doesn’t', async () => {
    const { service, fetchVersion, deploy, after } = setup({ deployed: NEWER });
    await after(30 * MINUTE);
    service.atHome(true);
    await after(0);
    service.dismiss();
    expect(service.banner.get()).toBeNull();
    expect(service.available.get()).toEqual({ buildId: NEWER });
    await after(30 * MINUTE);
    expect(fetchVersion).toHaveBeenCalledTimes(2);
    expect(service.banner.get()).toBeNull();
    deploy(NEWEST);
    await after(30 * MINUTE);
    expect(service.banner.get()).toEqual({ buildId: NEWEST });
  });

  it('a rollback is offered too: the channel’s build is the one to run', async () => {
    const { service, after } = setup({ running: NEWER, deployed: RUNNING });
    await after(30 * MINUTE);
    service.atHome(true);
    await after(0);
    expect(service.banner.get()).toEqual({ buildId: RUNNING });
  });

  it('Reload now reloads the page and logs the two build IDs only', async () => {
    const { service, reload, log, after } = setup({ deployed: NEWER });
    await after(30 * MINUTE);
    service.atHome(true);
    await after(0);
    service.reload();
    expect(reload).toHaveBeenCalledTimes(1);
    const entries = log.entries();
    expect(entries[entries.length - 1]).toMatchObject({
      message: 'update: reloading',
      fields: { running: RUNNING, deployed: NEWER },
    });
  });
});

describe('a lazy chunk that didn’t load', () => {
  it('reads at once, whatever the pacing: true when another build is deployed', async () => {
    const { service, fetchVersion, after } = setup({ deployed: NEWER });
    const answer = service.chunkFailed();
    expect(fetchVersion).toHaveBeenCalledTimes(1);
    await expect(answer).resolves.toBe(true);
    await after(0);
    // Known now: the next failure answers without a read.
    await expect(service.chunkFailed()).resolves.toBe(true);
    expect(fetchVersion).toHaveBeenCalledTimes(1);
    // The pacing counts it: Home 10 min later reads nothing more, and shows the offer.
    await after(10 * MINUTE);
    service.atHome(true);
    expect(service.banner.get()).toEqual({ buildId: NEWER });
    expect(fetchVersion).toHaveBeenCalledTimes(1);
  });

  it('false with the same build, or no answer: the screen offers Try again', async () => {
    const { service, fetchVersion } = setup();
    await expect(service.chunkFailed()).resolves.toBe(false);
    fetchVersion.mockRejectedValueOnce(new Error('offline'));
    await expect(service.chunkFailed()).resolves.toBe(false);
    // A fetch that throws before it returns a promise is no answer too, and the next read runs.
    fetchVersion.mockImplementationOnce(() => {
      throw new TypeError('fetch is not a function');
    });
    await expect(service.chunkFailed()).resolves.toBe(false);
    await expect(service.chunkFailed()).resolves.toBe(false);
    expect(fetchVersion).toHaveBeenCalledTimes(4);
    expect(service.available.get()).toBeNull();
  });

  it('shares a read that is already running', async () => {
    const { service, fetchVersion, after } = setup({ deployed: NEWER });
    await after(30 * MINUTE);
    service.atHome(true);
    await expect(service.chunkFailed()).resolves.toBe(true);
    expect(fetchVersion).toHaveBeenCalledTimes(1);
  });

  it('a hung read answers false after 5 s, so the screen never waits longer', async () => {
    const { service, fetchVersion, time } = setup();
    fetchVersion.mockReturnValueOnce(new Promise<unknown>(() => undefined));
    let answered: boolean | undefined;
    void service.chunkFailed().then((value) => {
      answered = value;
    });
    await time.run(UPDATE_CHECK_TIMEOUT_MS - 1);
    expect(answered).toBeUndefined();
    await time.run(1);
    await flush();
    expect(answered).toBe(false);
  });
});

describe('dispose', () => {
  it('aborts the read, drops its answer, stops the timer and the lifecycle listener', async () => {
    const { service, signals, listeners, time, after } = setup({ deployed: NEWER });
    await after(30 * MINUTE);
    service.atHome(true);
    const answer = service.chunkFailed();
    service.dispose();
    expect(signals[0]?.aborted).toBe(true);
    await expect(answer).resolves.toBe(false);
    expect(service.available.get()).toBeNull();
    expect(listeners.has('visible')).toBe(false);
    await after(UPDATE_CHECK_TIMEOUT_MS);
    expect(time.pending()).toBe(0);
    service.atHome(false);
    service.dismiss();
    service.dispose();
  });
});
