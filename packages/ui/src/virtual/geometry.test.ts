// Layouts resolved for a viewport, and where tiles and the track go (UI-04 design; DESIGN.md §3,
// §12). The TV numbers are 05 §3.2's: 6 posters of 206 × 345 TV px with 24 px gaps.
import { describe, expect, it } from 'vitest';
import {
  contentSize,
  GRID_ANCHOR,
  LIST_ANCHOR,
  lineCount,
  lineOf,
  lineStart,
  RAIL_ANCHOR,
  resolveGeometry,
  tilePosition,
  trackShift,
  type GridLayout,
  type ListLayout,
} from './geometry.ts';
import { CHANNEL_LIST, POSTER_GRID } from './layouts.ts';

/** The S11 grid's viewport on the 1920 canvas: 1,356 TV px of posters and 16 on each side. */
const TV = { inline: 1388, block: 1004, rootPx: 16 } as const;

describe('resolveGeometry: grids', () => {
  it('gives the TV poster grid 6 columns of 206 × 345 and a 369 px pitch (05 §3.2)', () => {
    const g = resolveGeometry(POSTER_GRID.tv, TV);
    expect(g).toMatchObject({
      axis: 'block',
      columns: 6,
      tileCross: 206,
      crossPitch: 230,
      tileSize: 345,
      pitch: 369,
      padStart: 16,
      padEnd: 16,
      padCross: 16,
      viewport: 1004,
      anchor: GRID_ANCHOR,
    });
  });

  it('scales every TV length by the root font size: a 1280 × 720 panel is 2/3 of the canvas (UX-2)', () => {
    const g = resolveGeometry(POSTER_GRID.tv, { inline: 925, block: 669, rootPx: 1280 / 120 });
    expect(g.columns).toBe(6);
    expect(g.tileCross).toBeCloseTo((206 * 2) / 3, 6);
    expect(g.pitch).toBeCloseTo((369 * 2) / 3, 6);
    expect(g.padStart).toBeCloseTo((16 * 2) / 3, 6);
  });

  it('fits three phone posters of about 112 px in a 358 px column (05 §3.1: 390 wide less margins)', () => {
    const g = resolveGeometry(POSTER_GRID.touch, { inline: 358, block: 700, rootPx: 16 });
    expect(g.columns).toBe(3);
    expect(g.tileCross).toBeCloseTo((358 - 2 * 8) / 3, 6);
    expect(g.tileSize).toBeCloseTo(g.tileCross * 1.5 + 48, 6);
  });

  it('auto-fills desktop columns of at least 160 px and stretches them to fill', () => {
    const g = resolveGeometry(POSTER_GRID.desktop, { inline: 1000, block: 800, rootPx: 16 });
    expect(g.columns).toBe(5);
    expect(g.tileCross).toBe(184);
  });

  it('caps a stretched tile at maxTileInline and leaves the rest at the inline end', () => {
    const g = resolveGeometry(POSTER_GRID.desktop, { inline: 246, block: 800, rootPx: 16 });
    expect(g.columns).toBe(1);
    expect(g.tileCross).toBe(220);
  });

  it('stretches a fixed column count without tileInline', () => {
    const layout: GridLayout = { ...POSTER_GRID.tv, columns: { count: 4 } };
    const g = resolveGeometry(layout, { inline: 1032, block: 600, rootPx: 16 });
    expect(g.tileCross).toBe((1000 - 3 * 24) / 4);
  });

  it('keeps at least one column and no negative size before the viewport is measured', () => {
    const g = resolveGeometry(POSTER_GRID.desktop, { inline: 0, block: 0, rootPx: 16 });
    expect(g.columns).toBe(1);
    expect(g.tileCross).toBe(0);
    expect(g.viewport).toBe(0);
    const fixed = resolveGeometry({ ...POSTER_GRID.tv, columns: { count: 0 } }, TV);
    expect(fixed.columns).toBe(1);
  });
});

describe('resolveGeometry: lists and rails', () => {
  it('gives TV channel rows of 80, 8 apart, that span the list, less the ring room (05 §2.16, §3.3)', () => {
    const g = resolveGeometry(CHANNEL_LIST.tv, { inline: 800, block: 1004, rootPx: 16 });
    expect(g).toMatchObject({
      axis: 'block',
      columns: 1,
      tileSize: 80,
      pitch: 88,
      tileCross: 768,
      viewport: 1004,
      anchor: LIST_ANCHOR,
    });
  });

  it('scrolls a rail along the inline axis, with fixed cards', () => {
    const rail: ListLayout = {
      kind: 'list',
      scroll: 'transform',
      axis: 'inline',
      tileSize: 176,
      tileCross: 316,
      gap: 24,
      padding: { start: 0, end: 0, cross: 16 },
      anchor: RAIL_ANCHOR,
    };
    const g = resolveGeometry(rail, { inline: 1728, block: 348, rootPx: 16 });
    expect(g).toMatchObject({
      axis: 'inline',
      columns: 1,
      pitch: 200,
      tileCross: 316,
      viewport: 1728,
    });
  });
});

describe('lines and content size', () => {
  const g = resolveGeometry(POSTER_GRID.tv, TV);

  it('puts index 7 on line 1, counts partial lines, and starts lines after the padding', () => {
    expect(lineOf(7, g)).toBe(1);
    expect(lineCount(0, g)).toBe(0);
    expect(lineCount(6, g)).toBe(1);
    expect(lineCount(2000, g)).toBe(334);
    expect(lineStart(0, g)).toBe(16);
    expect(lineStart(2, g)).toBe(16 + 2 * 369);
  });

  it('measures the content from the first padding to the last, without a trailing gap', () => {
    expect(contentSize(0, g)).toBe(0);
    expect(contentSize(1, g)).toBe(16 + 345 + 16);
    expect(contentSize(2000, g)).toBe(16 + 334 * 369 - 24 + 16);
  });
});

describe('tilePosition and trackShift', () => {
  const g = resolveGeometry(POSTER_GRID.tv, TV);

  it('places a tile from its index alone, in whole pixels', () => {
    expect(tilePosition(0, g, 'ltr')).toEqual({ x: 16, y: 16 });
    expect(tilePosition(7, g, 'ltr')).toEqual({ x: 16 + 230, y: 16 + 369 });
    const scaled = resolveGeometry(POSTER_GRID.tv, { inline: 925, block: 669, rootPx: 1280 / 120 });
    const at = tilePosition(13, scaled, 'ltr');
    expect(Number.isInteger(at.x) && Number.isInteger(at.y)).toBe(true);
  });

  it('mirrors the columns in right-to-left: column 0 at the inline-start (right) edge', () => {
    expect(tilePosition(7, g, 'rtl')).toEqual({ x: -(16 + 230), y: 16 + 369 });
    expect(Object.is(tilePosition(0, { ...g, padCross: 0 }, 'rtl').x, -0)).toBe(false);
  });

  it('moves a list or grid track up, and a rail track toward inline-start', () => {
    expect(trackShift(645, g, 'ltr')).toEqual({ x: 0, y: -645 });
    const rail = { ...g, axis: 'inline' as const, columns: 1 };
    expect(trackShift(400, rail, 'ltr')).toEqual({ x: -400, y: 0 });
    expect(trackShift(400, rail, 'rtl')).toEqual({ x: 400, y: 0 });
    expect(tilePosition(3, rail, 'ltr')).toEqual({ x: 16 + 3 * 369, y: 16 });
  });

  it('writes no negative zero, so a style string never reads "-0px"', () => {
    expect(Object.is(trackShift(0, g, 'ltr').y, 0)).toBe(true);
    expect(Object.is(trackShift(0, { ...g, axis: 'inline' }, 'rtl').x, 0)).toBe(true);
  });
});
