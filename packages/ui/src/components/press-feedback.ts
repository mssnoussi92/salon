// The pressed look for the keys (UI-02b; 05 §2.8 "Pressed: On OK key-down: scale 0.96 for 100 ms,
// back on key-up"). The pointer and touch get it from `:active`; a key press has no `:active`,
// because the engine consumes OK and clicks the element itself (focus DESIGN.md §6). The DOM focus
// follows the engine's focus (05 §5.3 rule 9), so the focused element is `document.activeElement`.
// The kit's stylesheets draw `[data-pressed]` like `:active`. No render: one attribute write.
import type { InputEvent } from '@salon/core/ports';

/** On the focused control between OK's key-down and its key-up. */
export const PRESSED_ATTRIBUTE = 'data-pressed';

/**
 * A listener for the input source, subscribed before the focus engine (US-11b, WSK-01). It never
 * consumes an event:
 *   const press = createPressFeedback(document);
 *   platform.input.subscribe((event) => { press(event); return shell.handle(event); });
 */
export function createPressFeedback(doc: Document): (event: InputEvent) => void {
  let pressed: Element | null = null;
  const release = (): void => {
    pressed?.removeAttribute(PRESSED_ATTRIBUTE);
    pressed = null;
  };
  return (event) => {
    if (event.action === 'ok' && event.phase === 'repeat') return;
    release();
    // Another key, or OK's key-up, ends the press; a held OK keeps it (05 §6.3: no long press).
    if (event.action !== 'ok' || event.phase !== 'down') return;
    const active = doc.activeElement;
    if (active === null || active === doc.body) return;
    active.setAttribute(PRESSED_ATTRIBUTE, '');
    pressed = active;
  };
}
