// The passes (CMP-06; US-73 AC5; OD-31; docs/briefs/CMP-06.md §5, "When"): when the home server asks
// the film database, and when it doesn't. One pass at a time, in stretches of an hour (stretch.ts),
// each in a worker of its own: between two of them, and before a build, all of its memory is back.
//
// - A pass starts when the companion does, after a build, and every night at 01:00.
// - After five failures in a row, a refused key, a full disk or a stretch that broke off by itself, only
//   the next 01:00 or a restart asks again. A build still gets what the cache knows, at once.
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
/** No fact stays longer in a file. The 29 days are when it is written again (fill-file.ts). */
const MOST_FILLED_MS = 30 * DAY_MS;
/** Under a day, so that a night that starts a little early compares them too. */
const CHECK_GENRES_MS = 20 * 60 * 60_000;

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
  /** It ended badly: only the night, or a restart, asks again. */
  let isResting = false;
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
    const order = { dir, cacheFile, indexes, checkGenres, failed, failuresInRow };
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
      if (paused === 0 && !isClosed) isResting = true;
    } else {
      const isGood = end.why !== 'failures' && end.why !== 'refused' && end.why !== 'disk';
      log[isGood ? 'info' : 'warn']('film database stretch ended', {
        ms,
        why: end.why,
        ...(end.waitMs === undefined ? {} : { waitMs: end.waitMs }),
        ...end.counts,
      });
      if (hasAsked) onAsked(end);
      if (!isGood) isResting = true;
    }
    await dropOld();
    // Else the stretch has saved the cache, and that took them out.
    if (typeof end === 'string' || end.why === 'disk') {
      await deps.dropOldAnswers().catch(() => undefined);
    }
    running = undefined;
    if (isNightDue) startNight();
    else if (isMore || (typeof end !== 'string' && end.why === 'hour')) start();
  }

  /** A new pass, whatever the last one ended with. */
  function startNight(): void {
    isNightDue = running !== undefined;
    if (isNightDue) return;
    isResting = false;
    failed = [];
    failuresInRow = 0;
    start();
  }

  function onAsked({ why, waitMs, counts, ...pass }: StretchEnd): void {
    if (why === 'refused') key.refused();
    else if (counts.asked > 0) key.accepted();
    if (counts.genresUnknown !== undefined) genresCheckedAt = clock.monotonic();
    // The pass is over with `done`: the next one asks again about what failed.
    failed = why === 'done' ? [] : pass.failed;
    failuresInRow = why === 'done' ? 0 : pass.failuresInRow;
    if (waitMs === undefined) return;
    notBefore = clock.monotonic() + waitMs;
    cancelWait();
    cancelWait = clock.after(waitMs, () => {
      // Its timer may be a moment early, and nothing else would start the pass again by day.
      notBefore = -Infinity;
      // After five failures the end of the wait is no reason: 01:00 is.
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
      await pause();
    },
  };
}
