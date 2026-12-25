// OK held (J13; 05 §6.3; UI-13b's design pull request): one event a node of the focus tree can listen
// to, a shortcut only. This is its rule, without the engine: what each phase of OK does while a node on
// the focus' path listens. The engine will own one of these (the implementation pull request), because
// it alone knows the focused node and its ancestors; `NodeBase` then takes `onHold`, beside `onBack`,
// with the same path: the focused node, then each ancestor up to the nearest trap.
//
// - Nobody listens: OK acts on its `down`, as always. No key waits because another one can be held.
// - Somebody listens: the `down` is kept. Released before OK_HOLD_MS, it is a press: the engine gives
//   the kept `down` and then the `up` to the nodes, so a click and a player's `onAction` see a press
//   that is one tenth of a second old and nothing else. Held longer, it is a hold, and its release does nothing.
// - No timer: a remote that repeats says so within a repeat of the delay (`heldMs` on each event, 03
//   §3.4.6); one that never repeats is heard at the release, with the same `heldMs`.
import type { InputEvent } from '@salon/core/ports';
import type { FocusTarget } from './types.ts';

/**
 * How long OK is held for its shortcut: the finger's long press (05 §5.8, 500 ms), so one household
 * learns one gesture. Android's own first repeat of a held key comes at 400 or 500 ms and the next
 * ones every 50, so the shortcut falls on a repeat; a deliberate press lasts 80 to 250 ms.
 */
export const OK_HOLD_MS = 500;

/**
 * A node's answer to a held OK (`NodeBase.onHold`): true when it took it. Nobody did: the release is
 * a press, so a held OK on a thing without a shortcut still does what OK does.
 * @public `NodeBase` takes it in UI-13b's first pull request (types.ts).
 */
export type OnHold = (at: FocusTarget) => boolean;

/**
 * What the engine does with one phase of OK. `through`: gives it to the nodes as today. `keep`:
 * consumes it and waits. `hold`: calls `onHold` along the path; when nobody takes it, does what
 * `untaken()` answers instead. `press`: gives the kept `down`, then this `up`, to the nodes. `drop`:
 * consumes it, nothing happens.
 */
export type OkStep = 'through' | 'keep' | 'hold' | 'press' | 'drop';

export interface OkHold {
  /**
   * One phase of OK. `at`: the focused position; `listens`: a node on its path has `onHold`, read on
   * the `down` only.
   */
  next(
    event: Pick<InputEvent, 'phase' | 'heldMs'>,
    at: FocusTarget | null,
    listens: boolean,
  ): OkStep;
  /**
   * Nobody took the `hold` that `next` has just answered: what the engine does with that same phase.
   * `keep` on a repeat, the release will be a press; `press` at the release, which is the last word of
   * a remote that never repeats.
   */
  untaken(): Extract<OkStep, 'keep' | 'press'>;
}

const samePlace = (a: FocusTarget | null, b: FocusTarget | null): boolean =>
  a?.id === b?.id && a?.index === b?.index;

export function createOkHold(): OkHold {
  /** `kept`: a `down` waits. `over`: this press has done its work until its `up`. */
  let state: 'none' | 'kept' | 'untaken' | 'over' = 'none';
  let where: FocusTarget | null = null;
  /** The last step was a hold, and it came with the release. */
  let heldToTheEnd = false;
  return {
    next({ phase, heldMs }, at, listens) {
      heldToTheEnd = false;
      if (phase === 'down') {
        // A `down` without the `up` before it (a lost key-up) starts afresh.
        state = listens ? 'kept' : 'none';
        where = at;
        return listens ? 'keep' : 'through';
      }
      if (state === 'none') return 'through';
      // The focus moved under the key (a list refreshed): the press was meant for what is gone.
      if (state !== 'over' && !samePlace(where, at)) state = 'over';
      const was = state;
      if (phase === 'up') state = 'none';
      if (was === 'over') return 'drop';
      if (was === 'kept' && heldMs >= OK_HOLD_MS) {
        if (phase === 'repeat') state = 'over';
        else heldToTheEnd = true;
        return 'hold';
      }
      return phase === 'up' ? 'press' : 'keep';
    },
    untaken() {
      if (heldToTheEnd) {
        heldToTheEnd = false;
        return 'press';
      }
      if (state === 'over') state = 'untaken';
      return 'keep';
    },
  };
}
