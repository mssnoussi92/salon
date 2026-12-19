// Now/next for the visible channels (CORE-07b; PRD US-23 AC3–AC4, 03 §6.2 `get_short_epg`,
// ADR-0007 §3): at most 2 requests at a time, in the `visible` lane; each answer kept 5 min; after
// 3 failures in a row, no request for 1 hour. A failure or an empty answer is not an error for the
// caller: that channel just shows no programme (the frozen `SourceCapabilities.nowNext` note).
// Kept in memory only: a 5-minute answer is rarely worth a record that would then need pruning.
// The scheduler's own limit (4 at a time) still applies on top of this one.
import { fail, toAppError, type ItemSummary, type Programme } from '../domain/index.ts';
import type { Clock, Logger, SourceProvider } from '../ports/index.ts';
import { SharedFlights, type Flight } from './shared-flights.ts';

/** US-23 AC4: "kept for 5 min". */
export const NOW_NEXT_TTL_MS = 5 * 60_000;
/** US-23 AC4: "at most 2 requests at a time". */
export const NOW_NEXT_MAX_IN_FLIGHT = 2;
/** US-23 AC3: "After 3 failures in a row, EPG requests for that provider stop for 1 hour." */
export const NOW_NEXT_FAILURES_BEFORE_PAUSE = 3;
export const NOW_NEXT_PAUSE_MS = 60 * 60_000;
/** Channels whose answer stays in memory; the oldest answer goes first. */
const KEPT_CHANNELS = 500;

export interface NowNextLoaderDeps {
  readonly source: Pick<SourceProvider, 'getNowNext'>;
  /** Ages and the pause run on `monotonic()`: memory only, so wall-clock jumps don't matter. */
  readonly clock: Clock;
  readonly log: Logger;
}

export interface NowNextLoader {
  /** By `ItemSummary.id`; a channel without an answer (none yet, a failure, the pause) is absent. */
  load(
    channels: readonly ItemSummary[],
    signal?: AbortSignal,
  ): Promise<ReadonlyMap<string, readonly Programme[]>>;
  /** Forgets every answer ("Clear cache"). */
  clear(): void;
  /** Aborts every request; later loads reject. */
  dispose(): void;
}

interface Kept {
  readonly programmes: readonly Programme[];
  readonly at: number;
}

const noop = (): void => undefined;

export function createNowNextLoader(deps: NowNextLoaderDeps): NowNextLoader {
  const { source, clock, log } = deps;
  const kept = new Map<string, Kept>();
  /** `null`: no answer (aborted, failed, paused). */
  const flights = new SharedFlights<readonly Programme[] | null>();
  const waiting: (() => void)[] = [];
  let active = 0;
  let failures = 0;
  let pausedUntil = Number.NEGATIVE_INFINITY;
  let disposed = false;

  const paused = (): boolean => clock.monotonic() < pausedUntil;

  function fresh(id: string): readonly Programme[] | undefined {
    const entry = kept.get(id);
    if (entry === undefined) return undefined;
    if (clock.monotonic() - entry.at <= NOW_NEXT_TTL_MS) return entry.programmes;
    kept.delete(id);
    return undefined;
  }

  function keep(id: string, programmes: readonly Programme[]): void {
    kept.delete(id);
    kept.set(id, { programmes, at: clock.monotonic() });
    for (const oldest of kept.keys()) {
      if (kept.size <= KEPT_CHANNELS) break;
      kept.delete(oldest);
    }
  }

  /** One of the 2 slots; false when the request was aborted while it waited. */
  function slot(signal: AbortSignal): Promise<boolean> {
    if (active < NOW_NEXT_MAX_IN_FLIGHT) {
      active += 1;
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      const go = (): void => {
        signal.removeEventListener('abort', drop);
        active += 1;
        resolve(true);
      };
      const drop = (): void => {
        waiting.splice(waiting.indexOf(go), 1);
        resolve(false);
      };
      waiting.push(go);
      signal.addEventListener('abort', drop, { once: true });
    });
  }

  function release(): void {
    active -= 1;
    waiting.shift()?.();
  }

  function failed(caught: unknown): void {
    const { code } = toAppError(caught, 'load-epg');
    // Offline is the device's state, not the provider's EPG failing.
    if (code === 'DEVICE_OFFLINE') return;
    failures += 1;
    if (failures < NOW_NEXT_FAILURES_BEFORE_PAUSE) return;
    failures = 0;
    pausedUntil = clock.monotonic() + NOW_NEXT_PAUSE_MS;
    log.info('now/next paused after failures in a row', {
      code,
      op: 'load-epg',
      failures: NOW_NEXT_FAILURES_BEFORE_PAUSE,
      pauseMs: NOW_NEXT_PAUSE_MS,
    });
  }

  function request(channel: ItemSummary, signal: AbortSignal): Flight<readonly Programme[] | null> {
    const data = (async (): Promise<readonly Programme[] | null> => {
      if (!(await slot(signal))) return null;
      try {
        // The pause may have started while this one waited.
        if (signal.aborted || paused()) return null;
        const programmes = await source.getNowNext?.(channel, { signal, priority: 'visible' });
        if (programmes === undefined) return null;
        failures = 0;
        keep(channel.id, programmes);
        return programmes;
      } catch (caught) {
        if (!signal.aborted) failed(caught);
        return null;
      } finally {
        release();
      }
    })();
    return { data, done: data.then(noop, noop) };
  }

  return {
    async load(channels, signal) {
      if (disposed || signal?.aborted === true) throw fail('UNKNOWN', 'load-epg');
      const answers = new Map<string, readonly Programme[]>();
      const asked: Promise<void>[] = [];
      const seen = new Set<string>();
      for (const channel of channels) {
        if (seen.has(channel.id)) continue;
        seen.add(channel.id);
        const known = fresh(channel.id);
        if (known !== undefined) {
          answers.set(channel.id, known);
          continue;
        }
        if (source.getNowNext === undefined || paused()) continue;
        const caller =
          signal === undefined ? { op: 'load-epg' as const } : { signal, op: 'load-epg' as const };
        asked.push(
          flights
            .join(channel.id, (s) => request(channel, s), caller)
            .then((programmes) => {
              if (programmes !== null) answers.set(channel.id, programmes);
            }),
        );
      }
      // An abort rejects at once (the flights' rule); the other answers are dropped with it.
      await Promise.all(asked);
      return answers;
    },
    clear() {
      kept.clear();
    },
    dispose() {
      disposed = true;
      flights.abortAll();
      kept.clear();
    },
  };
}
