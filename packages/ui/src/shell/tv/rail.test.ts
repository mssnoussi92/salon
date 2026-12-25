// The rail's pace (UI-21b; 05 §5.3 rule 5) on a page that is busy after each opening: the remote's own
// time counts, not the page's. The input source, the rail's rule and a page that reads a key once it is
// free; the lists' own tests have the screens.
import type { InputAction, InputEvent } from '@salon/core/ports';
import { createInputSource } from '@salon/focus';
import { afterEach, describe, expect, it } from 'vitest';
import { railKey } from './rail.ts';

let dispose = (): void => undefined;
afterEach(() => {
  dispose();
});

/** Categories without end, the remote on `at`; opening one keeps the page busy for `busyMs`. */
function page(busyMs: number) {
  let now = 10_000;
  let at = 0;
  /** The page does nothing else before then. */
  let free = 0;
  let due: { readonly at: number; readonly id: string } | undefined;
  const opened: { readonly id: string; readonly at: number }[] = [];
  const rail = {
    selected: { get: () => ({ id: opened[opened.length - 1]?.id ?? '' }) },
    list: { get: () => ({ s: 'ready' }) },
    focusCategory: (id: string, waitMs: number) => void (due = { at: now + waitMs, id }),
  };
  const input = createInputSource({
    document,
    keys: ({ key }) => (key === 'ArrowDown' ? ('down' satisfies InputAction) : undefined),
    clock: { monotonic: () => now, after: () => () => undefined },
    mode: 'keys',
  });
  dispose = () => {
    input.dispose();
  };
  input.subscribe((event: InputEvent) => {
    if (event.phase !== 'up') {
      at += 1;
      // The shell's own wait, until the key-up.
      due = undefined;
    }
    return railKey(rail, { id: String(at) }, event, 'ltr');
  });
  const pass = (until: number): void => {
    if (due !== undefined && Math.max(due.at, free) <= until) {
      now = Math.max(due.at, free);
      opened.push({ id: due.id, at: now });
      due = undefined;
      free = now + busyMs;
    }
    now = Math.max(now, until);
  };
  /** A key, pressed at `when` and read once the page is free. */
  const key = (type: 'keydown' | 'keyup', when: number): void => {
    pass(when);
    now = Math.max(when, free);
    const event = new KeyboardEvent(type, { key: 'ArrowDown', bubbles: true });
    Object.defineProperty(event, 'timeStamp', { value: when });
    document.body.dispatchEvent(event);
  };
  return { key, pass, opened, start: now };
}

describe('the rail on a page that is busy after each opening', () => {
  it.each([0, 230, 300, 400])(
    'a press every 400 ms, busy for %i ms: none but the first, a lone press, opens on the way',
    (busyMs) => {
      const { key, pass, opened, start } = page(busyMs);
      const PRESSES = 14;
      for (let i = 0; i < PRESSES; i += 1) {
        key('keydown', start + i * 400);
        key('keyup', start + i * 400 + 80);
      }
      const last = start + (PRESSES - 1) * 400 + 80;
      expect(opened.map(({ id }) => id)).toEqual(['1']);
      pass(last + 2_000);
      expect(opened.map(({ id }) => id)).toEqual(['1', String(PRESSES)]);
      // One and a half of the remote's paces after its last key-up.
      expect(opened[1]?.at).toBe(last + 600);
    },
  );

  it('an arrow held after steps: 300 ms after its key-up, as after a lone press', () => {
    const { key, pass, opened, start } = page(0);
    for (let i = 0; i < 4; i += 1) {
      key('keydown', start + i * 600);
      key('keyup', start + i * 600 + 80);
    }
    // Held for two seconds from the next.
    const held = start + 4 * 600;
    for (let ms = 0; ms <= 2_000; ms += 50) key('keydown', held + ms);
    opened.length = 0;
    key('keyup', held + 2_020);
    pass(held + 2_020 + 299);
    expect(opened).toEqual([]);
    pass(held + 2_020 + 300);
    expect(opened).toHaveLength(1);
  });
});
