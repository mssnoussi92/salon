// RTL-aware prev/next (ADR-0006 §2; 05 §5.3 rule 10, §7.7; US-11a).
import { INPUT_ACTIONS } from '@salon/core/ports';
import { describe, expect, it } from 'vitest';
import { isArrow, toLogicalDir } from './direction.ts';

describe('isArrow', () => {
  it('is true for the four arrows and false for every other action', () => {
    expect(INPUT_ACTIONS.filter(isArrow)).toEqual(['up', 'down', 'left', 'right']);
  });
});

describe('toLogicalDir', () => {
  it.each([
    ['up', 'ltr', 'up'],
    ['down', 'ltr', 'down'],
    ['left', 'ltr', 'prev'],
    ['right', 'ltr', 'next'],
    ['up', 'rtl', 'up'],
    ['down', 'rtl', 'down'],
    ['left', 'rtl', 'next'],
    ['right', 'rtl', 'prev'],
  ] as const)('%s in %s is %s', (arrow, dir, logical) => {
    expect(toLogicalDir(arrow, dir)).toBe(logical);
  });

  it('mirrors Left and Right only: a zone rule written "toward inline-start" needs no RTL code', () => {
    // 05 §7.7: "Left from column 1 → rail" becomes "Right from column 1 → rail" in RTL.
    expect(toLogicalDir('left', 'ltr')).toBe(toLogicalDir('right', 'rtl'));
    expect(toLogicalDir('right', 'ltr')).toBe(toLogicalDir('left', 'rtl'));
  });
});
