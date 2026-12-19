// The position pill's rules (UI-04 design; DESIGN.md §10; 05 §5.3 rule 5).
import { describe, expect, it } from 'vitest';
import { nextPill, PILL_HIDDEN, PILL_MIN_COUNT, type PillState } from './pill.ts';

const held = (index: number) => ({ type: 'move', index, held: true }) as const;
const press = (index: number) => ({ type: 'move', index, held: false }) as const;

describe('nextPill', () => {
  it('appears while an arrow is held on a list of more than 100 items, at the focused position', () => {
    expect(nextPill(PILL_HIDDEN, held(1239), 5000)).toEqual({ visible: true, position: 1240 });
  });

  it('never appears on a list of 100 items or fewer', () => {
    expect(nextPill(PILL_HIDDEN, held(50), PILL_MIN_COUNT)).toBe(PILL_HIDDEN);
    expect(nextPill(PILL_HIDDEN, { type: 'wheel', firstVisible: 9 }, 80)).toBe(PILL_HIDDEN);
  });

  it('stays hidden on a single press, and follows single presses while it is up', () => {
    expect(nextPill(PILL_HIDDEN, press(10), 5000)).toBe(PILL_HIDDEN);
    const up = nextPill(PILL_HIDDEN, held(10), 5000);
    expect(nextPill(up, press(11), 5000)).toEqual({ visible: true, position: 12 });
  });

  it('shows the first visible item while the wheel turns', () => {
    expect(nextPill(PILL_HIDDEN, { type: 'wheel', firstVisible: 600 }, 5000)).toEqual({
      visible: true,
      position: 601,
    });
  });

  it('hides when idle, and keeps the same object when nothing changes', () => {
    const up: PillState = nextPill(PILL_HIDDEN, held(10), 5000);
    expect(nextPill(up, { type: 'idle' }, 5000)).toBe(PILL_HIDDEN);
    expect(nextPill(PILL_HIDDEN, { type: 'idle' }, 5000)).toBe(PILL_HIDDEN);
    expect(nextPill(up, held(10), 5000)).toBe(up);
  });

  it('hides when the list shrank to 100 items or fewer', () => {
    const up = nextPill(PILL_HIDDEN, held(10), 5000);
    expect(nextPill(up, held(11), 90)).toBe(PILL_HIDDEN);
  });

  it('keeps the position between 1 and the count', () => {
    expect(nextPill(PILL_HIDDEN, held(-4), 500).position).toBe(1);
    expect(nextPill(PILL_HIDDEN, held(900), 500).position).toBe(500);
  });
});
