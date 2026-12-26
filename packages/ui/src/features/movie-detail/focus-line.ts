// Which card of a row the remote is on, for the words of the wall (UI-16; 05 §2.9, §4.7): the wall says
// them when a held arrow is let go, not at each of its steps.
import { KEY_REPEAT_ATTRIBUTE } from '@salon/focus';
import { useLayoutEffect, useState } from 'preact/hooks';
import { useApp } from '../../shell/context.ts';
import { useFocusEngine } from '../../shell/focus/index.ts';

/** How often a line that waits for a held key looks again whether it was let go. */
const WAIT_MS = 100;

/** The index the focus is on in the list whose local ID begins with `id`; null outside it, at once. */
export function useFocusLine(id: string): number | null {
  const { engine, scoped } = useFocusEngine();
  const { clock } = useApp();
  const [line, setLine] = useState<number | null>(null);
  useLayoutEffect(() => {
    const prefix = scoped(id);
    let said: number | null = null;
    let next: number | null = null;
    let stop: (() => void) | undefined;
    const say = (): void => {
      stop = undefined;
      // Between two cards of the row only: the way in and the way out change the stage itself.
      const moves = said !== null && next !== null && said !== next;
      if (moves && document.documentElement.hasAttribute(KEY_REPEAT_ATTRIBUTE)) {
        stop = clock.after(WAIT_MS, say);
        return;
      }
      said = next;
      setLine(next);
    };
    const off = engine.focused.subscribe((at) => {
      next = at?.id.startsWith(prefix) === true ? (at.index ?? null) : null;
      if (stop !== undefined && next !== null) return;
      stop?.();
      say();
    });
    return () => {
      off();
      stop?.();
    };
  }, [engine, scoped, clock, id]);
  return line;
}
