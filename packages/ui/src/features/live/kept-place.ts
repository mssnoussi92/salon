// The list's place while its rows are away for a moment (US-72 PR 3c; 05 §5.5): one of Salon's own
// categories can go from its rows to loading and back, when a title in them may no longer show, or while
// a library's choices are read. The same list then comes back with the same row at its start, and the
// focus on the row it was on, unless the person has gone elsewhere meanwhile. Used by every look: the
// focus is enough where the view follows it (the TV).
import type { ReadableStore } from '@salon/core/ports';
import type { FocusTarget } from '@salon/focus';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { useFocusEngine } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import type { IndexRange } from '../../virtual/window.ts';

/** The list, whatever its rows are: Live TV's channels, Movies' posters. */
interface KeptList<R> {
  readonly list: ReadableStore<{ readonly s: string }>;
  readonly listId: ReadableStore<string>;
  readonly channels: ReadableStore<readonly R[]>;
  readonly keyOf: (row: R) => string;
  readonly entryIndex: () => number;
}

interface Place {
  readonly listId: string;
  /** The first row on screen: its key, and where it was. */
  readonly top: { readonly key: string; readonly index: number } | null;
  /** What had the focus before the rows left, when it was the list; else null. */
  readonly focus: FocusTarget | null;
  /** Where the focus went by itself. */
  fell: FocusTarget | null;
}

const isSame = (a: FocusTarget | null, b: FocusTarget | null): boolean =>
  a?.id === b?.id && a?.index === b?.index;

export interface KeptPlace {
  /** The rows on screen changed (`VirtualList.onVisible`). */
  readonly seen: (range: IndexRange) => void;
}

/**
 * `shown`: the rows are there. `toTop`: puts the row of this index first on screen, at once; absent where
 * the view follows the focus.
 */
export function useKeptPlace<R>(
  model: KeptList<R>,
  shown: boolean,
  toTop?: (index: number) => void,
): KeptPlace {
  const { engine, scoped } = useFocusEngine();
  const listId = useStore(model.listId);
  const channels = useStore(model.channels);
  const top = useRef<{ readonly listId: string; readonly key: string; readonly index: number }>();
  const was = useRef<{ readonly listId: string; readonly shown: boolean }>({ listId, shown });
  const place = useRef<Place | null>(null);
  const isAway = was.current.listId === listId && was.current.shown && !shown;
  // While it renders: the list's own effects, which run first, already move the focus off it.
  if (isAway && model.list.get().s === 'loading' && place.current === null) {
    const focus = engine.focused.get();
    place.current = {
      listId,
      top: top.current?.listId === listId ? top.current : null,
      focus: focus?.id === scoped(listId) ? focus : null,
      fell: null,
    };
  }
  useLayoutEffect(() => {
    const before = was.current;
    was.current = { listId, shown };
    const kept = place.current;
    if (kept === null) return;
    if (kept.listId !== listId) {
      place.current = null;
      return;
    }
    if (!shown) {
      if (before.shown) kept.fell = engine.focused.get();
      return;
    }
    place.current = null;
    if (kept.top !== null && toTop !== undefined) {
      const { key, index } = kept.top;
      const at = channels.findIndex((row) => model.keyOf(row) === key);
      toTop(at === -1 ? Math.min(index, channels.length - 1) : at);
    }
    const now = engine.focused.get();
    if (kept.focus !== null && (now === null || isSame(now, kept.fell))) {
      engine.focus(scoped(listId), { index: model.entryIndex() });
    }
  }, [engine, scoped, model, listId, shown, channels, toTop]);
  return {
    seen({ start, end }) {
      const row = shown && end > start ? channels[start] : undefined;
      if (row !== undefined) top.current = { listId, key: model.keyOf(row), index: start };
    },
  };
}
