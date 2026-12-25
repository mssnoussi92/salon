// OK held (J13; 05 §6.3): the rule, phase by phase, as a remote sends them.
import { describe, expect, it } from 'vitest';
import { createOkHold, OK_HOLD_MS, type OkStep } from './ok-hold.ts';
import type { FocusTarget } from './types.ts';

const CARD: FocusTarget = { id: 's1/continue', index: 0 };

/** One press: a `down`, a repeat at each time given, an `up`. */
function press(
  repeats: readonly number[],
  upAt: number,
  { listens = true, at = CARD }: { listens?: boolean; at?: FocusTarget } = {},
): OkStep[] {
  const hold = createOkHold();
  return [
    hold.next({ phase: 'down', heldMs: 0 }, CARD, listens),
    ...repeats.map((heldMs) => hold.next({ phase: 'repeat', heldMs }, at, listens)),
    hold.next({ phase: 'up', heldMs: upAt }, at, listens),
  ];
}

describe('OK on a node nobody can hold', () => {
  it('acts on its down, as always, however long it is held', () => {
    expect(press([400, 500, 550], 600, { listens: false })).toEqual([
      'through',
      'through',
      'through',
      'through',
      'through',
    ]);
  });
});

describe('OK on a node that listens', () => {
  it('a press: the down is kept, and given with the release', () => {
    expect(press([], 120)).toEqual(['keep', 'press']);
  });

  it('a slow press, repeats and all, is still a press', () => {
    expect(press([400, 450], OK_HOLD_MS - 1)).toEqual(['keep', 'keep', 'keep', 'press']);
  });

  it('held: one hold on the first repeat past the delay, and the release does nothing', () => {
    expect(press([400, 450, 500, 550, 600], 700)).toEqual([
      'keep',
      'keep',
      'keep',
      'hold',
      'drop',
      'drop',
      'drop',
    ]);
  });

  it('a remote that never repeats: the hold is heard at the release', () => {
    expect(press([], 900)).toEqual(['keep', 'hold']);
  });

  it('the focus moved under the key: neither, the press was meant for what is gone', () => {
    expect(press([450], 480, { at: { ...CARD, index: 1 } })).toEqual(['keep', 'drop', 'drop']);
    expect(press([500], 700, { at: { id: 's1/rail' } })).toEqual(['keep', 'drop', 'drop']);
  });

  it('nobody took the hold: the release is a press', () => {
    const hold = createOkHold();
    hold.next({ phase: 'down', heldMs: 0 }, CARD, true);
    expect(hold.next({ phase: 'repeat', heldMs: 500 }, CARD, true)).toBe('hold');
    expect(hold.untaken()).toBe('keep');
    expect(hold.next({ phase: 'repeat', heldMs: 550 }, CARD, true)).toBe('keep');
    expect(hold.next({ phase: 'up', heldMs: 600 }, CARD, true)).toBe('press');
  });

  it('nobody took the hold of a remote that never repeats: that same release is the press', () => {
    const hold = createOkHold();
    hold.next({ phase: 'down', heldMs: 0 }, CARD, true);
    expect(hold.next({ phase: 'up', heldMs: 900 }, CARD, true)).toBe('hold');
    expect(hold.untaken()).toBe('press');
    // Once only, and the next press starts afresh.
    expect(hold.untaken()).toBe('keep');
    expect(hold.next({ phase: 'down', heldMs: 0 }, CARD, true)).toBe('keep');
    expect(hold.next({ phase: 'up', heldMs: 90 }, CARD, true)).toBe('press');
  });

  it('a lost key-up: the next down starts afresh', () => {
    const hold = createOkHold();
    hold.next({ phase: 'down', heldMs: 0 }, CARD, true);
    expect(hold.next({ phase: 'down', heldMs: 0 }, CARD, true)).toBe('keep');
    expect(hold.next({ phase: 'up', heldMs: 90 }, CARD, true)).toBe('press');
    expect(hold.next({ phase: 'up', heldMs: 95 }, CARD, true)).toBe('through');
  });
});
