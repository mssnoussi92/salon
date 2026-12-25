// The passes (CMP-06; US-73 AC5; OD-31; docs/briefs/CMP-06.md §5, "When"): when the home server asks
// the film database, and when it doesn't. One pass at a time, in stretches of an hour (stretch.ts),
// each in a worker of its own: between two of them, and before a build, all of its memory is back.
//
// - A pass starts when the companion does, after a build, and every night at 01:00.
// - After five failures in a row, a refused key or a stretch that broke off, only the next 01:00 or a
//   restart asks again. A build still gets what the cache knows, at once.
// - Without a key nothing is asked, and nothing deleted but what is too old: the nights go on for that.
//
// It logs a line a stretch, with numbers alone.
import type { IndexId } from '@salon/core/domain';
import type { Clock, Logger } from '@salon/core/ports';
import type { IndexFiles } from '../search-index/types.ts';
import type { TmdbKey } from '../../tmdb-key.ts';
import { nextNight } from './night.ts';
import type { RunningStretch, StartStretch } from './run-stretch.ts';
import type { StretchEnd } from './stretch.ts';

/** No fact stays longer in a file. The 29 days are when it is written again (fill-file.ts). */
const MOST_FILLED_MS = 30 * 24 * 60 * 60_000;
/** Under a day, so that a night that starts a little early compares them too. */
const CHECK_GENRES_MS = 20 * 60 * 60_000;

export interface PassesDeps {
  readonly clock: Clock;
  readonly key: Pick<TmdbKey, 'read' | 'refused' | 'accepted'>;
  readonly dir: string;
  readonly cacheFile: string;
  readonly hasCache: () => boolean;
  readonly files: Pick<IndexFiles, 'all' | 'lost'>;
  readonly startStretch: StartStretch;
  readonly log: Pick<Logger, 'info' | 'warn'>;
}

export interface Passes {
  /** Once the index files are known. */
  open(): void;
  /** A build wants the machine. Resolves when the worker is gone, its answers saved. */
  pause(): Promise<void>;
  /** The build is over. `built`: its index, which gets what the cache knows first of all. */
  resume(built?: IndexId): void;
  /** Resolves as `pause` does; nothing starts any more. */
  close(): Promise<void>;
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
  /** 01:00 came during a stretch: whatever that one says, another follows. */
  let isNightDue = false;
  let genresCheckedAt = -Infinity;
  /** TMDB's own word, on the clock that never goes back. */
  let notBefore = -Infinity;
  let first: IndexId | undefined;
  let cancelNight = (): void => undefined;
  let cancelWait = (): void => undefined;

  function start(): void {
    if (isClosed || paused > 0 || running !== undefined) return;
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
    end: StretchEnd | 'broken-off',
    hasAsked: boolean,
    from: number,
  ): Promise<void> {
    const ms = Math.round(clock.monotonic() - from);
    if (end === 'broken-off') {
      log.warn('film database stretch ended', { ms, why: end });
      isResting = true;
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
    running = undefined;
    const isMore = end !== 'broken-off' && end.why === 'hour';
    if (isMore || isNightDue) {
      isNightDue = false;
      start();
    }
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
    cancelWait = clock.after(waitMs, start);
  }

  /** Their writing failed for days, or their worker did: the index is built again when asked for. */
  async function dropOld(): Promise<void> {
    for (const [indexId, { filledAt }] of files.all()) {
      if (filledAt === undefined || clock.now() - filledAt < MOST_FILLED_MS) continue;
      await files.lost(indexId, 'broken').catch(() => undefined);
    }
  }

  function waitForNight(): void {
    cancelNight = clock.after(nextNight(clock.now()) - clock.now(), () => {
      waitForNight();
      isResting = false;
      failed = [];
      failuresInRow = 0;
      // What a build holds up starts after it.
      isNightDue = running !== undefined;
      start();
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
