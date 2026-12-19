// The two root attributes the input source writes on `<html>` (03 §3.4.10, recorded by
// DOC-SYNC-M1a #46; UI-02a's stylesheets read them):
//   data-input="keys|pointer|touch": the input mode. focus-ring.css hides the ring for touch, and
//     for the mouse on the desktop (05 §2.8); the LG pointer keeps it (hover is focus there).
//   data-key-repeat: present while an arrow is held and for 100 ms after its key-up; tokens.css then
//     makes focus moves and scrolling instant (05 §2.9, §5.3 rule 5).
import type { Clock, InputMode, Unsubscribe } from '@salon/core/ports';

export const INPUT_MODE_ATTRIBUTE = 'data-input';
export const KEY_REPEAT_ATTRIBUTE = 'data-key-repeat';

/** "The normal timing returns 100 ms after the key is released" (05 §2.9). */
export const KEY_REPEAT_TAIL_MS = 100;

/**
 * A held arrow whose key-up never comes (UNVERIFIED on the TVs) would keep motion instant for
 * good: with no repeat for this long, the attribute goes. Far above a repeat interval (≈ 30–100
 * ms), so a slow frame never makes it flicker.
 */
export const KEY_REPEAT_STALE_MS = 1000;

type Root = Pick<Element, 'setAttribute' | 'removeAttribute' | 'hasAttribute'>;

export function writeInputMode(root: Root, mode: InputMode): void {
  root.setAttribute(INPUT_MODE_ATTRIBUTE, mode);
}

export interface KeyRepeatCue {
  /** An arrow's `repeat`: the attribute is set, and goes if no repeat or key-up follows. */
  repeat(): void;
  /** An arrow's `up`: the attribute goes 100 ms later, unless a repeat comes first. */
  release(): void;
  /** Removes the attribute and its timer. */
  clear(): void;
}

export function createKeyRepeatCue(root: Root, clock: Pick<Clock, 'after'>): KeyRepeatCue {
  let timer: Unsubscribe | undefined;
  const clear = (): void => {
    timer?.();
    timer = undefined;
    root.removeAttribute(KEY_REPEAT_ATTRIBUTE);
  };
  const clearIn = (ms: number): void => {
    timer?.();
    timer = clock.after(ms, clear);
  };
  return {
    repeat() {
      if (!root.hasAttribute(KEY_REPEAT_ATTRIBUTE)) root.setAttribute(KEY_REPEAT_ATTRIBUTE, '');
      clearIn(KEY_REPEAT_STALE_MS);
    },
    release() {
      if (root.hasAttribute(KEY_REPEAT_ATTRIBUTE)) clearIn(KEY_REPEAT_TAIL_MS);
    },
    clear,
  };
}
