// The position pill (UI-04; DESIGN.md §10; 05 §0.2 item 3, §4.7): "1,240 of 5,000" at the
// viewport's top end while an arrow is held or the wheel turns, in the transform model. A leaf bound
// to its own store, so only it renders while it counts; it hides PILL_IDLE_MS after its last change
// through the Clock port (04 §7.3).
import type { WritableStore } from '@salon/core/ports';
import type { VNode } from 'preact';
import { useLayoutEffect } from 'preact/hooks';
import { useApp } from '../shell/context.ts';
import { useStore } from '../shell/use-store.ts';
import { nextPill, PILL_IDLE_MS, type PillState } from './pill.ts';
import styles from './virtual.module.css';

export function PositionPill(props: {
  readonly store: WritableStore<PillState>;
  readonly total: number;
  readonly text: (position: number, total: number) => string;
}): VNode | null {
  const { store, total } = props;
  const { clock } = useApp();
  const state = useStore(store);
  useLayoutEffect(() => {
    if (!state.visible) return undefined;
    return clock.after(PILL_IDLE_MS, () =>
      store.set(nextPill(store.get(), { type: 'idle' }, total)),
    );
  }, [clock, store, state, total]);
  if (!state.visible) return null;
  return (
    <div class={styles.pill} aria-hidden="true">
      {props.text(state.position, total)}
    </div>
  );
}
