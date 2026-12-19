// The fixed sizes of a virtual list or grid (05 §3.3, UX-4) and what they become in one viewport
// (UI-04 design; DESIGN.md §3). Pure arithmetic: the component measures its viewport and the root
// font size once per layout (mount, resize, UI mode, locale), never on a key press (04 §7.3), and
// every position below is computed from those numbers.
import type { WritingDirection } from '@salon/focus';

/**
 * A length as 05 writes it: TV px on the 1920 canvas in TV mode, CSS px at the browser's default
 * 16 px root elsewhere. 16 design px are 1 rem in every mode (UX-2, 05 §7.2), so one rule converts
 * them: `px = design × rootPx / 16`, and text-size settings scale the tiles with their text.
 */
export type DesignPx = number;

/**
 * How the content moves. `transform` (TV): the viewport clips, and one `transform` on the track
 * scrolls it, written from the focus (anchored scrolling) or the Magic Remote's wheel.
 * `native` (touch, desktop): the viewport is the browser's scroller, with momentum and a scrollbar;
 * arrow keys on desktop write `scrollTop`.
 */
export const SCROLL_MODELS = ['transform', 'native'] as const;
export type ScrollModel = (typeof SCROLL_MODELS)[number];

/** `block`: a vertical list or a grid. `inline`: a rail, which scrolls toward inline-end. */
export type ScrollAxis = 'block' | 'inline';

/**
 * Where the focused line sits while the content scrolls (05 §5.3 rule 4, UX-4), measured from where
 * the first line starts when nothing is scrolled.
 */
export interface AnchorSpec {
  /** Whole lines of context kept before the focused one: 2 keeps a list's focus in the third slot. */
  readonly linesBefore: number;
  /**
   * How much of the line before still shows, as a fraction of a tile's size on the scroll axis
   * (with the gap): 0.2 for grids, "the previous row's bottom 20 % peeking above".
   */
  readonly peek: number;
  /** The first lines never scroll the content: 2 for grids, "rows 1–2 don't scroll". */
  readonly stillLines: number;
}

/** Grids: the focused row is the first fully visible one, the previous row's bottom 20 % above it. */
export const GRID_ANCHOR: AnchorSpec = { linesBefore: 0, peek: 0.2, stillLines: 2 };
/** Vertical lists (channels, episodes, categories, settings): the focus in the third slot. */
export const LIST_ANCHOR: AnchorSpec = { linesBefore: 2, peek: 0, stillLines: 0 };
/** Rails: the focused card in the first visible slot. */
export const RAIL_ANCHOR: AnchorSpec = { linesBefore: 0, peek: 0, stillLines: 0 };

/** A fixed number of columns (TV: 6; phone portrait: 3). Without `tileInline` the tiles stretch to fill. */
export interface FixedColumns {
  readonly count: number;
  readonly tileInline?: DesignPx;
}

/**
 * As many columns as fit tiles of at least `minTileInline` (tablet, desktop: "auto-fill, 160–220");
 * the tiles stretch to fill, up to `maxTileInline`, and leave the rest at the inline end.
 */
export interface AutoColumns {
  readonly minTileInline: DesignPx;
  readonly maxTileInline?: DesignPx;
}

/**
 * Room inside the viewport for the focus ring and the focused tile's scale (05 §2.8: 16 TV px on
 * the cross side): before the first line, after the last, and on both cross sides.
 */
export interface Padding {
  readonly start: DesignPx;
  readonly end: DesignPx;
  readonly cross: DesignPx;
}

/** A grid: lines of tiles along the block axis (Movies, Series). Focus node type `grid`. */
export interface GridLayout {
  readonly kind: 'grid';
  readonly scroll: ScrollModel;
  readonly columns: FixedColumns | AutoColumns;
  /**
   * A tile's block size from its inline size: `inline × perInline + plus` (a 2:3 poster is
   * `perInline: 1.5`, and `plus` holds the gap under it and the title lines).
   */
  readonly tileBlock: { readonly perInline: number; readonly plus: DesignPx };
  readonly gapInline: DesignPx;
  readonly gapBlock: DesignPx;
  readonly padding: Padding;
  readonly anchor: AnchorSpec;
}

/**
 * A list: one tile per line. `axis: 'block'` is a vertical list (focus node type `column`);
 * `axis: 'inline'` is a rail (focus node type `row`).
 */
export interface ListLayout {
  readonly kind: 'list';
  readonly scroll: ScrollModel;
  readonly axis: ScrollAxis;
  /** A tile's size along the scroll axis: an 88 TV px channel row, a 176 TV px rail poster. */
  readonly tileSize: DesignPx;
  /** Its size across; omitted: the viewport's, less the cross padding (a list row spans the list). */
  readonly tileCross?: DesignPx;
  readonly gap: DesignPx;
  readonly padding: Padding;
  readonly anchor: AnchorSpec;
}

export type VirtualLayout = GridLayout | ListLayout;

/** What the component measures once per layout, in CSS px. */
export interface Measure {
  /** The viewport's content box. */
  readonly inline: number;
  readonly block: number;
  /** The root element's font size: 16 TV px = 1 rem (UX-2). */
  readonly rootPx: number;
}

/** A layout resolved for one viewport, in CSS px: all the window maths needs. */
export interface Geometry {
  readonly axis: ScrollAxis;
  /** Tiles per line: a grid's columns, 1 for a list. */
  readonly columns: number;
  /** A tile's size along the scroll axis, and from one line's start to the next (with the gap). */
  readonly tileSize: number;
  readonly pitch: number;
  /** A tile's size across, and from one tile's start to the next in a line. */
  readonly tileCross: number;
  readonly crossPitch: number;
  readonly padStart: number;
  readonly padEnd: number;
  readonly padCross: number;
  /** The viewport's size along the scroll axis. */
  readonly viewport: number;
  readonly anchor: AnchorSpec;
}

const DESIGN_PX_PER_REM = 16;

/** The layout in CSS px for one measured viewport. Columns ≥ 1; sizes ≥ 0. */
export function resolveGeometry(layout: VirtualLayout, measure: Measure): Geometry {
  const scale = measure.rootPx / DESIGN_PX_PER_REM;
  const px = (design: DesignPx): number => design * scale;
  const padding = {
    padStart: px(layout.padding.start),
    padEnd: px(layout.padding.end),
    padCross: px(layout.padding.cross),
  };
  if (layout.kind === 'list') {
    const block = layout.axis === 'block';
    const across = (block ? measure.inline : measure.block) - 2 * padding.padCross;
    const tileSize = px(layout.tileSize);
    const tileCross = Math.max(0, layout.tileCross === undefined ? across : px(layout.tileCross));
    return {
      axis: layout.axis,
      columns: 1,
      tileSize,
      pitch: tileSize + px(layout.gap),
      tileCross,
      crossPitch: tileCross,
      ...padding,
      viewport: Math.max(0, block ? measure.block : measure.inline),
      anchor: layout.anchor,
    };
  }
  const available = Math.max(0, measure.inline - 2 * padding.padCross);
  const gapInline = px(layout.gapInline);
  const { columns, tileCross } = gridColumns(layout.columns, available, gapInline, px);
  const tileSize = tileCross * layout.tileBlock.perInline + px(layout.tileBlock.plus);
  return {
    axis: 'block',
    columns,
    tileSize,
    pitch: tileSize + px(layout.gapBlock),
    tileCross,
    crossPitch: tileCross + gapInline,
    ...padding,
    viewport: Math.max(0, measure.block),
    anchor: layout.anchor,
  };
}

function gridColumns(
  spec: FixedColumns | AutoColumns,
  available: number,
  gap: number,
  px: (design: DesignPx) => number,
): { readonly columns: number; readonly tileCross: number } {
  const stretch = (columns: number): number =>
    Math.max(0, (available - (columns - 1) * gap) / columns);
  if ('count' in spec) {
    const columns = Math.max(1, Math.floor(spec.count));
    return {
      columns,
      tileCross: spec.tileInline === undefined ? stretch(columns) : px(spec.tileInline),
    };
  }
  const min = px(spec.minTileInline);
  const columns = Math.max(1, Math.floor((available + gap) / (min + gap)));
  const tileCross = stretch(columns);
  return {
    columns,
    tileCross:
      spec.maxTileInline === undefined ? tileCross : Math.min(tileCross, px(spec.maxTileInline)),
  };
}

/** The line an index is on. */
export function lineOf(index: number, g: Geometry): number {
  return Math.floor(index / g.columns);
}

/** How many lines `count` items fill. */
export function lineCount(count: number, g: Geometry): number {
  return count <= 0 ? 0 : Math.ceil(count / g.columns);
}

/** Where a line starts on the scroll axis, from the content's start (unrounded). */
export function lineStart(line: number, g: Geometry): number {
  return g.padStart + line * g.pitch;
}

/** The content's length on the scroll axis: the native scroller's range, the clamp of every offset. */
export function contentSize(count: number, g: Geometry): number {
  const lines = lineCount(count, g);
  return lines === 0 ? 0 : g.padStart + lines * g.pitch - (g.pitch - g.tileSize) + g.padEnd;
}

/** A translation in CSS px, physical (x to the right, y down), whole pixels so text stays sharp. */
export interface Shift {
  readonly x: number;
  readonly y: number;
}

/**
 * Where a tile goes inside the track. Tiles sit at the track's inline-start corner (CSS: `left: 0`,
 * `right: 0` under `[dir='rtl']`), so in right-to-left the x shift is negative: column 0 is at the
 * right (05 §5.3 rule 10). Positions depend on the index only, so a window shift never moves a
 * tile that stays on screen.
 */
export function tilePosition(index: number, g: Geometry, dir: WritingDirection): Shift {
  const sign = dir === 'rtl' ? -1 : 1;
  const along = Math.round(lineStart(lineOf(index, g), g));
  const across = Math.round(g.padCross + (index % g.columns) * g.crossPitch);
  return g.axis === 'block'
    ? { x: sign * across || 0, y: along }
    : { x: sign * along || 0, y: across };
}

/**
 * The track's translation for a scroll offset in the transform model: up for a list or a grid;
 * toward inline-start for a rail (left in LTR, right in RTL).
 */
export function trackShift(offset: number, g: Geometry, dir: WritingDirection): Shift {
  const back = -Math.round(offset) || 0;
  if (g.axis === 'block') return { x: 0, y: back };
  return { x: dir === 'rtl' ? -back || 0 : back, y: 0 };
}
