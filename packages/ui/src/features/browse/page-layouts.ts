// The poster grids of the phone, the Fold and the laptop (UI-15; 05 §3.1, §3.3, §4.7): 2:3 posters, their
// title and their year under them, in two lines on touch and in one on the laptop. Constants: a new layout
// object makes the grid measure again.
import type { TouchLayout } from '../../shell/touch-layout.ts';
import { GRID_ANCHOR, type GridLayout } from '../../virtual/geometry.ts';

/** On an upright phone 3 across, whatever its width: 118 at 412, 98 at 344. 8 and two lines of 20 under them. */
const PHONE: GridLayout = {
  kind: 'grid',
  scroll: 'native',
  columns: { count: 3 },
  tileBlock: { perInline: 1.5, plus: 48 },
  gapInline: 9,
  gapBlock: 12,
  padding: { start: 0, end: 12, cross: 0 },
  anchor: GRID_ANCHOR,
};

export const TOUCH_GRIDS: Readonly<Record<TouchLayout, GridLayout>> = {
  phone: PHONE,
  landscape: { ...PHONE, columns: { minTileInline: 112 } },
  /** 4 to 6 across: 6 of 124 on the Fold opened. */
  tablet: { ...PHONE, columns: { minTileInline: 124 }, gapInline: 20, gapBlock: 20 },
};

/** 5 across at 1366 and at 1440, 7 at 1920; room for the keyboard's ring around them. */
export const LAPTOP_GRID: GridLayout = {
  ...PHONE,
  columns: { minTileInline: 176, maxTileInline: 220 },
  tileBlock: { perInline: 1.5, plus: 28 },
  gapInline: 24,
  gapBlock: 24,
  padding: { start: 8, end: 24, cross: 8 },
};
