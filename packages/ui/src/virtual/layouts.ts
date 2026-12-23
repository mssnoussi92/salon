// The fixed tile sizes per UI mode for the lists the first screens need (UI-04 design; DESIGN.md
// §3; 05 §3.1–§3.3), as data a view picks by `ui.mode`. The sizes are 05's; the paddings are this
// design's proposal (05 §2.8 asks for 16 TV px on the cross side for the ring). Features with
// other tiles (episodes, the S20 review list, Home rails) write their own layouts of the same type.
import type { UiMode } from '@salon/core/ports';
import {
  GRID_ANCHOR,
  LIST_ANCHOR,
  type GridLayout,
  type ListLayout,
  type Padding,
} from './geometry.ts';

/**
 * Room for the frame in TV mode; the viewport keeps 12 TV px more around it, so nothing within 28 of a
 * tile is cut (05 §2.8, at least 24).
 */
const TV_PADDING: Padding = { start: 16, end: 16, cross: 16 };
/** The keyboard ring on desktop. */
const DESKTOP_PADDING: Padding = { start: 8, end: 8, cross: 8 };
/** No ring in touch mode; the page sets the margins. */
const TOUCH_PADDING: Padding = { start: 0, end: 0, cross: 0 };

/** Poster grids, Movies and Series (S11): 2:3 posters with their title lines under them. */
export const POSTER_GRID: Readonly<Record<UiMode, GridLayout>> = {
  // 6 columns × 206, 24 gaps; poster 309 + 8 + a 28 title line = 345 (05 §3.2); the new look's line
  // of 30 takes 2 of the gap under it.
  tv: {
    kind: 'grid',
    scroll: 'transform',
    columns: { count: 6, tileInline: 206 },
    tileBlock: { perInline: 1.5, plus: 36 },
    gapInline: 24,
    gapBlock: 24,
    padding: TV_PADDING,
    anchor: GRID_ANCHOR,
  },
  // Phone portrait: 3 columns of about 112 at 390 wide, two title lines (05 §3.1, §3.3).
  touch: {
    kind: 'grid',
    scroll: 'native',
    columns: { minTileInline: 112 },
    tileBlock: { perInline: 1.5, plus: 48 },
    gapInline: 8,
    gapBlock: 16,
    padding: TOUCH_PADDING,
    anchor: GRID_ANCHOR,
  },
  // "auto-fill, 160–220 px each" (05 §3.1).
  desktop: {
    kind: 'grid',
    scroll: 'native',
    columns: { minTileInline: 160, maxTileInline: 220 },
    tileBlock: { perInline: 1.5, plus: 48 },
    gapInline: 16,
    gapBlock: 24,
    padding: DESKTOP_PADDING,
    anchor: GRID_ANCHOR,
  },
};

/** Rows from one start to the next, per mode; `tvGap` of it is air on TV. */
const rows = (
  tv: number,
  touch: number,
  desktop: number,
  tvGap = 0,
): Readonly<Record<UiMode, ListLayout>> => ({
  tv: {
    kind: 'list',
    scroll: 'transform',
    axis: 'block',
    tileSize: tv - tvGap,
    gap: tvGap,
    padding: TV_PADDING,
    anchor: LIST_ANCHOR,
  },
  touch: {
    kind: 'list',
    scroll: 'native',
    axis: 'block',
    tileSize: touch,
    gap: 0,
    padding: TOUCH_PADDING,
    anchor: LIST_ANCHOR,
  },
  desktop: {
    kind: 'list',
    scroll: 'native',
    axis: 'block',
    tileSize: desktop,
    gap: 0,
    padding: DESKTOP_PADDING,
    anchor: LIST_ANCHOR,
  },
});

/** Live channel rows (S10): 80 tall and 8 apart on TV, 64 touch, 56 desktop (05 §2.16, §3.3). */
export const CHANNEL_LIST = rows(88, 64, 56, 8);

/** Category rows, the rail of Live, Movies and Series: 64 on TV, 48 touch, 40 desktop (05 §3.3). */
export const CATEGORY_LIST = rows(64, 48, 40);
