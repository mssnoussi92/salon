// A sheet over the player closes by itself (05 §4.11.1, §4.11.3): the options (./options-sheet.tsx), the
// seasons and the episodes (./episodes-sheet.tsx).
import type { Unsubscribe } from '@salon/core/ports';
import { useEffect } from 'preact/hooks';
import { useApp } from '../../shell/context.ts';
import { useFocusEngine } from '../../shell/focus/index.ts';

/** As the channel list (US-21 AC4). */
const IDLE_MS = 10_000;

/** Closes the sheet 10 s after the last press, finger or move of the mouse. */
export function useIdleClose(close: () => void): void {
  const { clock } = useApp();
  const { engine } = useFocusEngine();
  useEffect(() => {
    let stop: Unsubscribe | undefined;
    const again = (): void => {
      stop?.();
      stop = clock.after(IDLE_MS, close);
    };
    const events = ['pointerdown', 'pointermove', 'wheel', 'keydown'] as const;
    for (const name of events) window.addEventListener(name, again, true);
    const unfocus = engine.focused.subscribe(again);
    again();
    return () => {
      for (const name of events) window.removeEventListener(name, again, true);
      unfocus();
      stop?.();
    };
  }, [clock, engine, close]);
}
