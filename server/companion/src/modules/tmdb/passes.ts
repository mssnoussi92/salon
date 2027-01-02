// The passes (CMP-06; US-73 AC5; OD-31; docs/briefs/CMP-06.md §5, "When"): when the home server asks
// the film database, and when it doesn't. One pass at a time, in stretches of an hour (stretch.ts),
// each in a worker of its own: between two of them, and before a build, all of its memory is back.
//
// - A pass starts when the companion does, after a build, and every night at 01:00.
// - After five failures in a row the way to TMDB may be cut: it tries again by itself, with one request
//   and after longer and longer pauses (`PAUSES_MS`).
// - After a refused key, five times TMDB's word to wait, a full disk or a stretch that broke off by
//   itself, only the next 01:00 or a restart asks again.
// - Whatever it rests for, a build still gets what the cache knows, at once.
// - Without a key nothing is asked, and nothing deleted but what is too old: the nights go on for that.
//
// It logs a line a stretch, with numbers alone.
import type { IndexId } from '@salon/core/domain';
import type { Clock, Logger } from '@salon/core/ports';
import type { IndexFiles } from '../search-index/types.ts';
import type { TmdbKey } from '../../tmdb-key.ts';
import { nextNight } from './night.ts';
import type { BrokenOff, RunningStretch, StartStretch } from './run-stretch.ts';
import type { StretchEnd } from './stretch.ts';

const DAY_MS = 24 * 60 * 60_000;
/** No fact stays longer in a file. After 8 days it is written again (fill-file.ts). */
export const MOST_FILLED_MS = 10 * DAY_MS;
/** Under a day, so that a night that starts a little early compares them too. */
const CHECK_GENRES_MS = 20 * 60 * 60_000;
/** Between a stretch that ended with `failures` and the next try; the last one from then on. */
const PAUSES_MS = [5, 15, 60].map((minutes) => minutes * 60_000);

export interface PassesDeps {
  readonly clock: Clock;
  readonly key: Pick<TmdbKey, 'read' | 'refused' | 'accepted'>;
  readonly dir: string;
  readonly cacheFile: string;
  readonly hasCache: () => boolean;
  /** Of the cache, on this thread: cache.ts. */
  readonly dropOldAnswers: () => Promise<void>;
  readonly files: Pick<IndexFiles, 'all' | 'lost'>;
  readonly startStretch: StartStretch;
  readonly log: Pick<Logger, 'info' | 'warn'>;
}

export interface Passes {
  /** Once the index files are known. */
  readonly open: () => void;
  /** A build wants the machine. Resolves when the worker is gone, its answers saved. */
  readonly pause: () => Promise<void>;
  /** The build is over. `built`: its index, which gets what the cache knows first of all. */
  readonly resume: (built?: IndexId) => void;
  /** Resolves as `pause` does; nothing starts any more. */
  readonly close: () => Promise<void>;
}

export function createPasses(deps: PassesDeps): Passes {
  const { clock, key, dir, cacheFile, files, log } = deps;
  let running: (RunningStretch & { readonly over: Promise<void> }) | undefined;
  /** How many want the machine: no stretch starts meanwhile. */
  let paused = 0;
  let isClosed = false;
  /** Of the pass: what failed isn't asked twice in it. */
  let failed: readonly string[] = [];
  let failuresInRow = 0;
  let waitsInRow = 0;
  /** It ended badly: only the end of the rest, the night, or a restart, asks again. */
  let isResting = false;
  /** How many tries in a row brought no answer: each makes the next pause longer. */
  let emptyTries = 0;
  /** Another stretch follows the one that runs. */
  let isMore = false;
  /** 01:00 came during it: whatever that one says, a new pass follows. */
  let isNightDue = false;
  let genresCheckedAt = -Infinity;
  /** TMDB's own word, on the clock that never goes back. */
  let notBefore = -Infinity;
  let first: IndexId | undefined;
  let cancelNight = (): void => undefined;
  let cancelWait = (): void => undefined;
  let cancelRest = (): void => undefined;

  function start(): void {
    if (isClosed || paused > 0) return;
    if (running !== undefined) {
      isMore = true;
      return;
    }
    isMore = false;
    const all = files.all();
    const mayAsk = !isResting && clock.monotonic() >= notBefore && all.length > 0;
    const token = mayAsk ? key.read() : undefined;
    // Without a cache and without facts in a file there is nothing to put in, nor to take out.
    const isAny = deps.hasCache() || all.some(([, { filledAt }]) => filledAt !== undefined);
    if (token === undefined && !isAny) return;
    const ids = all.map(([indexId]) => indexId);
    const indexes = ids.toSorted((a, b) => Number(b === first) - Number(a === first));
    first = undefined;
    const from = clock.monotonic();
    const checkGenres = from - genresCheckedAt >= CHECK_GENRES_MS;
    const order = { dir, cacheFile, indexes, checkGenres, failed, failuresInRow, waitsInRow };
    const stretch = deps.startStretch({ ...order, token });
    const over = stretch.ended.then((end) => onEnd(end, token !== undefined, from));
    running = { ...stretch, over };
  }

  async function onEnd(
    end: StretchEnd | BrokenOff,
    hasAsked: boolean,
    from: number,
  ): Promise<void> {
    const ms = Math.round(clock.monotonic() - from);
    if (typeof end === 'string') {
      log.warn('film database stretch ended', { ms, why: end });
      // Unless it was told to stop, and took too long: then it is the machine that was slow.
      if (paused === 0 && !isClosed) rest();
    } else {
      const isGood = ['done', 'hour', 'wait', 'stopped'].includes(end.why);
      if (hasAsked) onAsked(end);
      const restMs = end.why === 'failures' ? Math.max(nextPause(), end.waitMs ?? 0) : undefined;
      log[isGood ? 'info' : 'warn']('film database stretch ended', {
        ms,
        why: end.why,
        ...(end.waitMs === undefined ? {} : { waitMs: end.waitMs }),
        ...(restMs === undefined ? {} : { restMs }),
        ...end.counts,
      });
      if (!isGood) rest(restMs);
    }
    // After days without the server every file is an old one, and a build may stop the first stretch
    // before it has written them again. The next one, right after that build, does it or removes them.
    const isStopped = typeof end === 'string' ? paused > 0 || isClosed : end.why === 'stopped';
    if (!isStopped) await dropOld();
    // Else the stretch has saved the cache, and that took them out.
    if (typeof end === 'string' || end.why === 'disk') {
      await deps.dropOldAnswers().catch(() => undefined);
    }
    running = undefined;
    if (isNightDue) startNight();
    else if (isMore || (typeof end !== 'string' && end.why === 'hour')) start();
  }

  function nextPause(): number {
    const pause = PAUSES_MS[Math.min(emptyTries, PAUSES_MS.length - 1)] as number;
    emptyTries += 1;
    return pause;
  }

  /**
   * Nothing is asked any more: for so long, or until the night. The pass then goes on where it was, and
   * `failuresInRow` stays, so that one request tells whether the way is free: no more of the titles
   * are spent on it, when one that failed isn't asked again in the pass.
   */
  function rest(ms?: number): void {
    isResting = true;
    cancelRest();
    if (ms === undefined) return;
    cancelRest = clock.after(ms, () => {
      isResting = false;
      // While a build has the machine this does nothing, and its end does.
      start();
    });
  }

  /** A new pass, whatever the last one ended with. */
  function startNight(): void {
    isNightDue = running !== undefined;
    if (isNightDue) return;
    cancelRest();
    isResting = false;
    emptyTries = 0;
    failed = [];
    failuresInRow = 0;
    waitsInRow = 0;
    start();
  }

  function onAsked({ why, waitMs, counts, ...pass }: StretchEnd): void {
    if (why === 'refused') key.refused();
    else if (counts.asked > 0) key.accepted();
    if (counts.asked > 0) emptyTries = 0;
    if (counts.genresUnknown !== undefined) genresCheckedAt = clock.monotonic();
    // The pass is over with `done`: the next one asks again about what failed.
    failed = why === 'done' ? [] : pass.failed;
    failuresInRow = why === 'done' ? 0 : pass.failuresInRow;
    waitsInRow = why === 'done' ? 0 : pass.waitsInRow;
    if (waitMs === undefined) return;
    notBefore = clock.monotonic() + waitMs;
    cancelWait();
    cancelWait = clock.after(waitMs, () => {
      // Its timer may be a moment early, and nothing else would start the pass again by day.
      notBefore = -Infinity;
      // After five times "wait" the end of the last one is no reason: 01:00 is.
      if (!isResting) start();
    });
  }

  /** Their writing failed for days, or their worker did: the index is built again when asked for. */
  async function dropOld(): Promise<void> {
    for (const [indexId, { filledAt }] of files.all()) {
      if (filledAt === undefined) continue;
      const age = clock.now() - filledAt;
      // Of a day to come: the clock was wrong then, and it would stay too long.
      if (age > -DAY_MS && age < MOST_FILLED_MS) continue;
      await files.lost(indexId, 'broken').catch(() => undefined);
    }
  }

  function waitForNight(): void {
    const night = nextNight(clock.now());
    cancelNight = clock.after(night - clock.now(), () => {
      // A timer may be a moment early, and a clock put back.
      const isThere = clock.now() >= night;
      waitForNight();
      if (isThere) startNight();
    });
  }

  async function pause(): Promise<void> {
    running?.stop();
    await running?.over;
  }

  return {
    open() {
      waitForNight();
      start();
    },
    async pause() {
      paused += 1;
      await pause();
    },
    resume(built) {
      paused = Math.max(0, paused - 1);
      first = built ?? first;
      start();
    },
    async close() {
      isClosed = true;
      cancelNight();
      cancelWait();
      cancelRest();
      await pause();
    },
  };
}
