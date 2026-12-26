// One list beside the other (US-72): Salon's own categories and the providers', in Live TV, Movies and
// Series. The rail that is on screen says the way to the other one, and the providers' has the way back
// as its first row. Framework-free, over any model with such a rail.
import {
  derived,
  writable,
  type Clock,
  type ReadableStore,
  type Unsubscribe,
} from '@salon/core/ports';
import { SLOW_MS, type LiveEntry, type OtherList, type RailState } from './live-view.ts';

/** What Live TV's models and Movies' have alike. */
interface WithRail<E extends LiveEntry> {
  readonly rail: ReadableStore<RailState<E>>;
  select(id: string): void;
  focusCategory(id: string | null, waitMs?: number): void;
  canHide(entry: E | null): boolean;
}

/** With the way to the other list, for as long as the rail has no row that is it. */
export function withOther<
  M extends { readonly rail: ReadableStore<{ readonly s: string }>; dispose(): void },
>(
  model: M,
  way: Omit<OtherList, 'late'>,
  clock: Pick<Clock, 'after'>,
): M & { readonly other: OtherList } {
  const late = writable(false);
  let timer: Unsubscribe | undefined;
  const follow = (): void => {
    if (model.rail.get().s === 'loading') {
      timer ??= clock.after(SLOW_MS, () => late.set(true));
      return;
    }
    timer?.();
    timer = undefined;
    late.set(false);
  };
  const stop = model.rail.subscribe(follow);
  follow();
  return {
    ...model,
    other: { ...way, late },
    dispose() {
      stop();
      timer?.();
      model.dispose();
    },
  };
}

/** The providers' own list, with the way back to Salon's as its first row. `row`: in the model's shape. */
export function withWayBack<E extends LiveEntry, M extends WithRail<E>>(
  model: M & WithRail<E>,
  row: E,
  toSalon: () => void,
): M {
  return {
    ...model,
    rail: derived([model.rail], ([state]) =>
      state.s === 'ready' && state.shown.length > 0
        ? { ...state, shown: [row, ...state.shown] }
        : state,
    ),
    select(id: string) {
      if (id === row.id) toSalon();
      else model.select(id);
    },
    focusCategory(id: string | null, waitMs?: number) {
      model.focusCategory(id === row.id ? null : id, waitMs);
    },
    canHide: (entry: E | null) => entry?.id !== row.id && model.canHide(entry),
  };
}
