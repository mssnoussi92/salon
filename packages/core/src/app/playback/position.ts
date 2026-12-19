// The position store (DESIGN.md §10): `{ current, duration? }`, at most every
// `positionIntervalMs` from `timeupdate`, forced after the first frame, a seek and a pause; equal
// values notify nobody. Live has no duration, whatever the engine says (a live `<video>` reports
// Infinity). While recovery or a reopen loads the item again, it shows the last position known.
import type { Clock, PlayerEngine } from '../../ports/index.ts';
import { writable } from '../../ports/index.ts';
import type { PositionModel } from './internal.ts';
import type { PositionSnapshot } from './types.ts';

const ZERO: PositionSnapshot = { current: 0 };

const same = (a: PositionSnapshot, b: PositionSnapshot): boolean =>
  a.current === b.current && a.duration === b.duration;

/** The engine's position now, read synchronously (the release paths read it before the detach). */
export function snapshotOf(engine: PlayerEngine, live: boolean): PositionSnapshot {
  const at = engine.position();
  const current = Number.isFinite(at) ? at : 0;
  const duration = live ? undefined : engine.duration();
  return duration === undefined || !Number.isFinite(duration) ? { current } : { current, duration };
}

export function createPositionModel(clock: Clock, intervalMs: number): PositionModel {
  const store = writable<PositionSnapshot>(ZERO, same);
  let last = Number.NEGATIVE_INFINITY;
  return {
    store,
    sample(engine, live, force = false) {
      const now = clock.monotonic();
      if (!force && now - last < intervalMs) return;
      last = now;
      store.set(snapshotOf(engine, live));
    },
    show(at) {
      last = Number.NEGATIVE_INFINITY;
      store.set(at);
    },
    reset() {
      last = Number.NEGATIVE_INFINITY;
      store.set(ZERO);
    },
  };
}
