// The UpdateService (CORE-13; 03 §2.3, §3.5 `update.available`; PRD US-62 AC4, SRV-20; ADR-0009
// §4; ADR-0013: no service worker, so `/version.json` is how an open app learns of a deploy).
// Every asset of a build is served under `/r/<buildId>/`, cached for a year; `index.html` and
// `/version.json` come from the channel's link with `no-cache` (06 §3.4). So the page knows its
// own build from the path its assets load from, and the deployed one from `/version.json`:
// - the viewer returns to Home (or the page comes back to the foreground on Home): `/version.json`
//   is read, at most once every 30 min (the page's own load counts as the first). While Home
//   stays open, it is read again when 30 min have passed;
// - a deployed build that isn't this page's (a newer one, or a rollback) is offered: the banner at
//   the top of Home, "A new version of Salon is ready" with Reload now and ✕ (05 §4.16). Never on
//   another screen, never while something plays, never blocking, never taking the focus; ✕ hides
//   it until a later check finds yet another build;
// - a lazy chunk that didn't load (a screen opened after a deploy pruned this build's files)
//   reads `/version.json` at once, whatever the pacing: when a newer build is deployed, the screen
//   offers the reload instead of a broken screen (`chunkFailed`).
// Framework-free: the fetch, the reload and the page's build are the root's (apps/web).
import { derived, writable } from '../../ports/store.ts';
import type {
  Clock,
  Lifecycle,
  Logger,
  PlaybackController,
  PlaybackState,
  ReadableStore,
  Unsubscribe,
} from '../../ports/index.ts';

/** At most one read of `/version.json` in this window, the page's own load included (03 §2.3). */
export const UPDATE_CHECK_INTERVAL_MS = 30 * 60_000;
/** A read that hasn't answered by then is dropped: a failed screen waits no longer for it. */
export const UPDATE_CHECK_TIMEOUT_MS = 5_000;

/**
 * `YYYYMMDD-HHMM-<git short sha>` (04 §7.5; ADR-0009; tools/build-id.ts, and the pattern
 * `salon-activate` holds every release to). The server's `bootstrap` release has none.
 */
const BUILD_ID = /^[0-9]{8}-[0-9]{4}-[0-9a-f]{7,12}$/;

/** A build deployed on this page's channel that isn't the one running (03 §3.5 `update.available`). */
export interface UpdateOffer {
  readonly buildId: string;
}

export interface UpdateServiceDeps {
  readonly clock: Clock;
  readonly log: Logger;
  /** This page's build (`buildIdFromBase`); null on a dev server, where nothing is ever offered. */
  readonly running: string | null;
  /** `/version.json`'s body, parsed as JSON, read past the HTTP cache; rejects when it doesn't load. */
  readonly fetchVersion: (signal: AbortSignal) => Promise<unknown>;
  /** The PlaybackController: no banner while something plays (US-62 AC4). */
  readonly playback: Pick<PlaybackController, 'state'>;
  /** `visible`: the page came back to the foreground, a return to Home when Home is open. */
  readonly lifecycle?: Pick<Lifecycle, 'on'>;
  /** `location.reload()`: `index.html` is `no-cache`, so the page loads the deployed build. */
  readonly reload: () => void;
}

export interface UpdateService {
  /** The deployed build, once a read found one that isn't this page's; null until then. */
  readonly available: ReadableStore<UpdateOffer | null>;
  /** What the top of Home shows: `available` while Home is open and nothing plays, unless ✕ hid it. */
  readonly banner: ReadableStore<UpdateOffer | null>;
  /** The top screen is Home (true) or not: entering Home reads `/version.json` when it is due. */
  atHome(home: boolean): void;
  /**
   * A lazy chunk didn't load: reads `/version.json` now, whatever the pacing. True when a build
   * other than this page's is deployed, so the screen offers the reload; false otherwise (the
   * same build, or no answer): Try again. Never rejects.
   */
  chunkFailed(): Promise<boolean>;
  /** ✕: the banner hides until a later read finds another build. */
  dismiss(): void;
  /** Reload now: the page loads the deployed build. */
  reload(): void;
  dispose(): void;
}

/** The build a page's assets load from: `/r/<buildId>/` (the build's `base`); null otherwise. */
export function buildIdFromBase(base: string): string | null {
  const match = /^\/r\/([^/]+)\/$/.exec(base);
  const id = match?.[1];
  return id !== undefined && BUILD_ID.test(id) ? id : null;
}

/** `/version.json`'s `buildId` (tools/version-json.ts), or null when the body has no valid one. */
export function deployedBuildId(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const id = (body as Record<string, unknown>)['buildId'];
  return typeof id === 'string' && BUILD_ID.test(id) ? id : null;
}

/** Something holds the stream, or is about to (US-47): the banner waits. */
const isPlaying = (state: PlaybackState): boolean =>
  state.s === 'starting' ||
  state.s === 'playing' ||
  state.s === 'recovering' ||
  state.s === 'releasing';

export function createUpdateService(deps: UpdateServiceDeps): UpdateService {
  const { clock, log, running } = deps;

  const available = writable<UpdateOffer | null>(null);
  const home = writable(false);
  /** The build ✕ hid; a later read that finds another one shows the banner again. */
  const dismissed = writable<string | null>(null);
  const playing = derived([deps.playback.state], ([state]) => isPlaying(state));
  const banner = derived([available, home, playing, dismissed], ([offer, atHome, busy, hidden]) =>
    offer !== null && atHome && !busy && offer.buildId !== hidden ? offer : null,
  );

  /** `Clock.monotonic()` of the last read sent: the page's own load counts as one. */
  let lastSent = clock.monotonic();
  let flight: Promise<boolean> | null = null;
  let abort: AbortController | null = null;
  let stopTimer: Unsubscribe | null = null;
  let disposed = false;

  /** An offer the viewer hasn't hidden: reading again would change nothing on screen. */
  const shown = (): boolean => {
    const offer = available.get();
    return offer !== null && offer.buildId !== dismissed.get();
  };

  /** What a read's answer means: true when another build is deployed (and now offered). */
  function answer(body: unknown): boolean {
    const deployed = deployedBuildId(body);
    if (deployed === null) {
      log.warn('update: version.json has no build ID');
      return false;
    }
    if (deployed === running) return false;
    if (available.get()?.buildId !== deployed) {
      log.info('update: another build is deployed', { running, deployed });
      available.set({ buildId: deployed });
    }
    return true;
  }

  /**
   * Reads `/version.json`, shared by every caller while it runs: true when another build is
   * deployed. A read that hasn't answered in 5 s is aborted and counts as no answer.
   */
  function read(): Promise<boolean> {
    if (flight !== null) return flight;
    if (running === null || disposed) return Promise.resolve(false);
    lastSent = clock.monotonic();
    const controller = new AbortController();
    abort = controller;
    flight = new Promise<boolean>((resolve) => {
      let done = false;
      const finish = (result: () => boolean): void => {
        if (done) return;
        done = true;
        stopTimeout();
        abort = null;
        flight = null;
        resolve(disposed ? false : result());
        arm();
      };
      const stopTimeout = clock.after(UPDATE_CHECK_TIMEOUT_MS, () => {
        controller.abort();
        finish(() => {
          log.info('update: version.json did not answer in time');
          return false;
        });
      });
      // A fetch that throws before it returns a promise rejects here too: the read still ends.
      new Promise<unknown>((settle) => settle(deps.fetchVersion(controller.signal))).then(
        (body) => finish(() => answer(body)),
        () =>
          finish(() => {
            log.info('update: version.json did not load');
            return false;
          }),
      );
    });
    return flight;
  }

  /** Reads when 30 min have passed since the last read and nothing is offered yet. */
  function readIfDue(): void {
    if (shown() || clock.monotonic() - lastSent < UPDATE_CHECK_INTERVAL_MS) return;
    void read();
  }

  /** While Home stays open and nothing is offered: the next read, when it falls due. */
  function arm(): void {
    stopTimer?.();
    stopTimer = null;
    if (disposed || running === null || flight !== null || !home.get() || shown()) return;
    const wait = Math.max(0, lastSent + UPDATE_CHECK_INTERVAL_MS - clock.monotonic());
    stopTimer = clock.after(wait, () => {
      stopTimer = null;
      void read();
    });
  }

  const stopVisible = deps.lifecycle?.on('visible', () => {
    if (home.get()) readIfDue();
  });

  return {
    available,
    banner,

    atHome(atHome) {
      if (disposed || atHome === home.get()) return;
      home.set(atHome);
      if (atHome) readIfDue();
      arm();
    },

    async chunkFailed() {
      if (available.get() !== null) return true;
      return read();
    },

    dismiss() {
      const offer = available.get();
      if (offer === null) return;
      dismissed.set(offer.buildId);
      log.info('update: the offer was dismissed', { deployed: offer.buildId });
      arm();
    },

    reload() {
      log.info('update: reloading', { running, deployed: available.get()?.buildId ?? null });
      deps.reload();
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      stopTimer?.();
      stopTimer = null;
      stopVisible?.();
      abort?.abort();
      abort = null;
    },
  };
}
