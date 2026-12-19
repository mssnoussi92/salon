// The one writer of the controller's state (DESIGN.md §4.3). A write names the attempt generation
// that makes it: one from a superseded attempt is dropped; one that `canTransition` refuses is a
// bug, which throws with `strict` (the test harness) and is logged at error level otherwise.
import type { Logger, PlaybackState } from '../../ports/index.ts';
import { writable } from '../../ports/index.ts';
import type { StateCell } from './internal.ts';
import { canTransition } from './transitions.ts';

export const IDLE: PlaybackState = { s: 'idle' };

export function createStateCell(deps: {
  readonly log: Logger;
  readonly strict: boolean;
}): StateCell {
  const store = writable<PlaybackState>(IDLE);
  let gen = 0;
  return {
    store,
    get gen() {
      return gen;
    },
    next() {
      gen += 1;
      return gen;
    },
    write(state, at) {
      if (at !== gen) return false;
      const from = store.get();
      if (!canTransition(from, state)) {
        if (deps.strict) throw new Error(`refused transition ${from.s} → ${state.s}`);
        deps.log.error('playback: refused transition', { from: from.s, to: state.s });
        return false;
      }
      store.set(state);
      return true;
    },
  };
}
