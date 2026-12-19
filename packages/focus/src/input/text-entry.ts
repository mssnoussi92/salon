// Text fields keep their typing (US-11b; 05 §5.7 "Backspace outside text fields", §6.2 "Digits
// type"; DESIGN.md §13). A key that edits text, pressed in an element that takes typed text, stays
// with the field (source.ts): no action, no key-log entry, no change of input mode, and its repeats
// and key-up stay the field's wherever they land. Arrows, Enter, Escape and the remote's Back (461,
// often reported as `''` or `'Unidentified'`) don't edit text, so they still act there: a focused
// field never traps the D-pad or Back. Any other key pressed there (Tab, a modifier, a shortcut)
// has no action and is not logged either.

/** Input types that take no typed text: a key on them is a key for the app. */
const NOT_TEXT: readonly string[] = [
  'button',
  'checkbox',
  'color',
  'file',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
];

/** The element takes typed text: an `<input>` that types, a `<textarea>`, an editable element. */
export function isTextEntry(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement) return true;
  return target instanceof HTMLInputElement && !NOT_TEXT.includes(target.type);
}

/** Named keys that edit text: erasing, or starting a character (an accent waiting for its letter). */
const EDITING_KEYS: readonly string[] = ['Backspace', 'Dead', 'Delete', 'Process'];

/**
 * The key changes a field's text: one character (Space and the digits included), Backspace or
 * Delete, or starts one (`Dead`, whose `code` would give the accent away; an IME's `Process`).
 * `'Unidentified'` is not one: webOS reports Back (461) that way (PLT-03), and an IME's keys (229)
 * are skipped as compositions or map to nothing.
 */
export function editsText(key: string): boolean {
  // By code points, so an emoji (two UTF-16 units) is one character too.
  return [...key].length === 1 || EDITING_KEYS.includes(key);
}
