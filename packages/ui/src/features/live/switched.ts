// The focus when one Live TV gives its place to another on the open screen (US-72 PR 3c): Salon's list, the
// providers', or one account's. The page is another one, so what had the focus is gone and it falls to the
// header. It goes into the new channels once they are there, as after OK on a category, unless the person
// has gone elsewhere meanwhile.
import type { FocusTarget } from '@salon/focus';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { useFocusEngine } from '../../shell/focus/index.ts';

/** Whether the page of this `key` took another's place while the focus was in it. Before the page is drawn. */
export function useSwitched(key: string): boolean {
  const { engine, scope } = useFocusEngine();
  const was = useRef({ key, isIn: false });
  if (was.current.key !== key) {
    was.current = { key, isIn: engine.focused.get()?.id.startsWith(`${scope}/`) === true };
  }
  return was.current.isIn;
}

/** In the new page: `entry` is where its column takes the focus, once it has something (`useMainEntry`). */
export function useSwitchedFocus(switched: boolean, entry: string | undefined): void {
  const { engine, scoped } = useFocusEngine();
  /** Where the focus fell; undefined before. */
  const fell = useRef<{ readonly to: FocusTarget | null } | undefined>(undefined);
  const isDone = useRef(!switched);
  useLayoutEffect(() => {
    if (isDone.current) return;
    const now = engine.focused.get();
    fell.current ??= { to: now };
    if (entry === undefined) return;
    isDone.current = true;
    const { to } = fell.current;
    if (now === null || (now.id === to?.id && now.index === to.index)) engine.focus(scoped('main'));
  }, [engine, scoped, entry]);
}
