// The grid keeps still while the other accounts' films join it (US-71 AC3; core/app/sources/cards/DESIGN.md
// §4): what the look tells the model of the person. Among the posters, by the remote's focus, a finger or a
// scroll: those up to the last one on screen are held. What belongs above them waits until the grid is
// back at its top, or the focus leaves it.
import type { FocusTarget } from '@salon/focus';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { useFocusEngine } from '../../shell/focus/index.ts';
import type { IndexRange } from '../../virtual/window.ts';
import type { BrowseModel } from './browse-view.ts';

/** What the grid of a look is given, and what stands around it. */
export interface Still {
  readonly grid: {
    /** What joins above a grid at its top shows there: what must not move is held by the model. */
    readonly topStays: boolean;
    readonly onVisible: (range: IndexRange) => void;
    readonly onScrolled: (scrolled: boolean) => void;
    readonly onBack: (at: FocusTarget) => boolean;
  };
  readonly finger: {
    readonly onTouchStart: () => void;
    readonly onTouchEnd: () => void;
    readonly onTouchCancel: () => void;
  };
}

/** `byFocus`: the focus says where the person is; on touch it doesn't, a finger does. */
export function useStill(
  model: BrowseModel,
  items: readonly unknown[],
  gridId: string,
  byFocus: boolean,
): Still {
  const { engine, scoped } = useFocusEngine();
  /** Back went to the first poster while films waited: it is on the first one of now, once drawn. */
  const toFirst = useRef(false);
  const still = useMemo(() => {
    let end = 0;
    let among = false;
    let scrolled = false;
    let finger = false;
    /** Back at the top with the finger still down: what waits takes its place once it is up. */
    let owed = false;
    let back = false;
    const focusedIn = (): number | undefined => {
      const at = engine.focused.get();
      return at?.id === scoped(gridId) ? at.index : undefined;
    };
    // The focus may be past what was last said to be on screen: a held arrow races.
    const hold = (): void => {
      if (among) model.hold?.(Math.max(end, (byFocus ? (focusedIn() ?? -1) : -1) + 1));
    };
    const enter = (): void => {
      among = true;
      hold();
    };
    const atTop = (): void => {
      // Up to the first row by the arrows: the focus is on a poster of it, which stays there.
      if (byFocus && focusedIn() !== undefined && !back) return;
      const before = model.items.get();
      model.settle?.();
      toFirst.current = back && model.items.get() !== before;
      back = false;
      hold();
    };
    const lifted = (): void => {
      finger = false;
      if (owed) atTop();
      owed = false;
    };
    return {
      grid: {
        topStays: model.hold !== undefined,
        onVisible(range: IndexRange) {
          ({ end } = range);
          hold();
        },
        onScrolled(now: boolean) {
          scrolled = now;
          owed = !now && finger;
          if (now) enter();
          else if (!finger) atTop();
        },
        onBack() {
          back = scrolled;
          return false;
        },
      },
      finger: {
        onTouchStart() {
          finger = true;
          enter();
        },
        onTouchEnd: lifted,
        onTouchCancel: lifted,
      },
      follow() {
        let inside = focusedIn() !== undefined;
        if (inside) enter();
        return engine.focused.subscribe(() => {
          const now = focusedIn() !== undefined;
          if (now) enter();
          else if (inside) {
            among = false;
            model.settle?.();
          }
          inside = now;
        });
      },
      hold,
    };
  }, [engine, scoped, model, gridId, byFocus]);
  useEffect(() => (byFocus ? still.follow() : undefined), [still, byFocus]);
  useLayoutEffect(() => {
    if (!toFirst.current) return;
    toFirst.current = false;
    if (engine.focused.get()?.id === scoped(gridId)) engine.focus(scoped(gridId), { index: 0 });
    still.hold();
  }, [items, engine, scoped, gridId, still]);
  return still;
}
