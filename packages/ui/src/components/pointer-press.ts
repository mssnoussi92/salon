// What a press of the pointer may not move (CHORE-FORM-16, -17; 05 §4.2 "The page never moves under
// a press"). The mouse's or the LG pointer's `mousedown` takes the focus from the field being
// edited. If leaving that field then moves the page (the TV's form comes down, a line comes under
// the field), the release lands beside the button that was pressed, and there is no click. So what
// moves the page waits for the release, and comes in the first frame after it: the click comes in
// the task of its `mouseup`, always before that frame. No timer. A finger's tap sends the same
// `mousedown` and `mouseup`; OK on the keys and Enter send neither, so nothing waits for them.
import { writable, type ReadableStore } from '@salon/core/ports';
import { useRef } from 'preact/hooks';
import { useStore } from '../shell/use-store.ts';

/**
 * What ends a press: its release; or, without one, the menu that Ctrl+click opens on a Mac (the main
 * button's `mousedown`, then neither `mouseup` nor click), selected text dragged away and the keys
 * taking over (so a release that never came can't hold the page for good). The `contextmenu` of a
 * finger's long press comes before any `mousedown`: it finds no press to end.
 */
const PRESS_ENDS = ['mouseup', 'contextmenu', 'pointercancel', 'keydown'] as const;

const pressed = writable(false);
let readers = 0;
let frame = 0;

function down(event: MouseEvent): void {
  // Another button's press has no click, and may end in a menu, without a `mouseup`.
  if (event.button !== 0) return;
  cancelAnimationFrame(frame);
  pressed.set(true);
}

function up(): void {
  if (!pressed.get()) return;
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => pressed.set(false));
}

/** In the capture phase: a field's blur comes after its `mousedown`. */
function listen(): void {
  document.addEventListener('mousedown', down, true);
  for (const end of PRESS_ENDS) document.addEventListener(end, up, true);
  window.addEventListener('blur', up);
}

function unlisten(): void {
  document.removeEventListener('mousedown', down, true);
  for (const end of PRESS_ENDS) document.removeEventListener(end, up, true);
  window.removeEventListener('blur', up);
  cancelAnimationFrame(frame);
  pressed.set(false);
}

/**
 * The main button, or a finger, is down, or was let go in this very frame. The document is listened
 * to only while a component reads it (`useStore`).
 */
export const pointerPress: ReadableStore<boolean> = {
  get: () => pressed.get(),
  subscribe(listener) {
    const stop = pressed.subscribe(listener);
    if (readers === 0) listen();
    readers += 1;
    let reading = true;
    return () => {
      if (!reading) return;
      reading = false;
      stop();
      readers -= 1;
      if (readers === 0) unlisten();
    };
  },
};

/**
 * `value` for what takes room on the page above a button (a field's line, a note): during a press,
 * the one that was on the page when it began. Only what is shown waits, never what is checked or
 * sent.
 */
export function useStill<T>(value: T): T {
  const pressing = useStore(pointerPress);
  const shown = useRef(value);
  if (!pressing) shown.current = value;
  return shown.current;
}
