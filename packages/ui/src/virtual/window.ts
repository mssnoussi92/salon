// Anchored scrolling and the render window (UI-04 design; DESIGN.md §5–§6; 05 §5.3 rules 4 and 7;
// US-56 AC1). Arithmetic on a resolved Geometry and a count: no element, no layout read, so it
// costs the same in a 20-row list and a 5,000-poster grid, and runs inside `reveal` on a key press.
import { contentSize, lineCount, lineOf, lineStart, type Geometry } from './geometry.ts';

/** Lines or indexes from `start` (included) to `end` (excluded). */
export interface IndexRange {
  readonly start: number;
  readonly end: number;
}

export const EMPTY_RANGE: IndexRange = { start: 0, end: 0 };

/** The largest scroll offset: the content's end at the viewport's end ("without sliding past the end"). */
export function maxOffset(count: number, g: Geometry): number {
  return Math.max(0, Math.round(contentSize(count, g) - g.viewport));
}

/** A whole-pixel offset between 0 and `maxOffset`. */
export function clampOffset(offset: number, count: number, g: Geometry): number {
  return Math.min(Math.max(0, Math.round(offset)), maxOffset(count, g));
}

/**
 * The last word on every offset that follows the focus: the still lines don't scroll, the focused
 * line is fully on screen (US-11 AC6, 05 §5.3 rule 7; if it is taller than the viewport, its start
 * shows), and the content's ends hold (`clampOffset`).
 */
export function settleOffset(target: number, index: number, count: number, g: Geometry): number {
  const line = lineOf(Math.max(0, index), g);
  let offset = line < g.anchor.stillLines ? 0 : target;
  const start = lineStart(line, g);
  const end = start + g.tileSize;
  if (end > offset + g.viewport) offset = end - g.viewport;
  if (start < offset) offset = start;
  return clampOffset(offset, count, g);
}

/**
 * The offset that keeps the line of `index` in its lane (05 §5.3 rule 4): `linesBefore` whole
 * lines and `peek` of one more before it, counted from where the first line starts at offset 0.
 * Called from `reveal` on every key move: the transform model writes it to the track, the native
 * model to `scrollTop`.
 */
export function anchoredOffset(index: number, count: number, g: Geometry): number {
  const { linesBefore, peek } = g.anchor;
  const peekLength = peek > 0 ? peek * g.tileSize + (g.pitch - g.tileSize) : 0;
  const lead = linesBefore * g.pitch + peekLength;
  const line = lineOf(Math.max(0, index), g);
  return settleOffset(lineStart(line, g) - g.padStart - lead, index, count, g);
}

/** Where an item was: its index, the offset then, and the geometry then. */
export interface Placed {
  readonly index: number;
  readonly offset: number;
  readonly geometry: Geometry;
}

/**
 * The offset that shows the item now at `index` where `before` showed it on screen: a revalidated
 * list whose items moved (03 §3.5, "revalidation without jumps", by ItemKey), or a resize that
 * changed the columns. Not clamped or settled: the transform model passes it to `settleOffset`
 * with the focused index, the native model to `clampOffset`.
 */
export function keepInPlace(before: Placed, index: number, g: Geometry): number {
  const onScreen =
    lineStart(lineOf(before.index, before.geometry), before.geometry) - before.offset;
  return lineStart(lineOf(index, g), g) - onScreen;
}

/** The lines that show, even in part, in the viewport at `offset`. */
export function visibleLines(offset: number, count: number, g: Geometry): IndexRange {
  const lines = lineCount(count, g);
  if (lines === 0 || g.pitch <= 0) return EMPTY_RANGE;
  const start = Math.max(0, Math.floor((offset - g.padStart - g.tileSize) / g.pitch) + 1);
  const end = Math.min(
    lines,
    Math.max(start, Math.ceil((offset + g.viewport - g.padStart) / g.pitch)),
  );
  return { start: Math.min(start, lines), end };
}

/** Screens of tiles kept either side of the visible ones (US-56 AC1: "plus one screen either side"). */
export const OVERSCAN_SCREENS = 1;
/**
 * The window is kept until fewer than this many screens remain rendered beyond a visible edge,
 * then recomputed: a move renders nothing until then, and the next tile is always ready (≥ 1 line).
 */
export const MARGIN_SCREENS = 0.5;

export interface WindowOptions {
  readonly overscan?: number;
  readonly margin?: number;
}

/** Whole lines covering `screens` viewports, at least one. */
export function screenLines(screens: number, g: Geometry): number {
  return Math.max(1, Math.ceil((screens * g.viewport) / g.pitch));
}

/**
 * The lines to render (DESIGN.md §6): the visible ones and `overscan` screens either side, kept
 * as they are while they still cover `margin` screens beyond each visible edge. `previous` is the
 * window rendered now; pass null after a layout change (resize, UI mode), so it is recomputed.
 */
export function windowLines(
  previous: IndexRange | null,
  offset: number,
  count: number,
  g: Geometry,
  options: WindowOptions = {},
): IndexRange {
  const lines = lineCount(count, g);
  const visible = visibleLines(offset, count, g);
  if (lines === 0 || g.pitch <= 0) return EMPTY_RANGE;
  const keep = screenLines(options.margin ?? MARGIN_SCREENS, g);
  const needStart = Math.max(0, visible.start - keep);
  const needEnd = Math.min(lines, visible.end + keep);
  if (
    previous !== null &&
    previous.start <= needStart &&
    previous.end >= needEnd &&
    previous.end <= lines
  ) {
    return previous;
  }
  const over = screenLines(options.overscan ?? OVERSCAN_SCREENS, g);
  return { start: Math.max(0, visible.start - over), end: Math.min(lines, visible.end + over) };
}

/** The visible lines and `room` more either side. */
export function linesAround(offset: number, count: number, g: Geometry, room: number): IndexRange {
  const { start, end } = visibleLines(offset, count, g);
  return { start: Math.max(0, start - room), end: Math.min(lineCount(count, g), end + room) };
}

/** Whether a window has all of these lines. */
export function holds(window: IndexRange, lines: IndexRange): boolean {
  return window.start <= lines.start && window.end >= lines.end;
}

/** The window one line on toward `target`: a shift that renders one line of tiles, not two or three. */
export function lineOn(window: IndexRange, target: IndexRange): IndexRange {
  return {
    start: window.start + Math.sign(target.start - window.start),
    end: window.end + Math.sign(target.end - window.end),
  };
}

/**
 * The indexes to render, ascending: every item on the window's lines, and the focused index when
 * it is outside them (pinned, so its element and the DOM focus survive a wheel or a touch scroll
 * that took the window away from it).
 */
export function windowIndexes(
  lines: IndexRange,
  count: number,
  g: Geometry,
  focused?: number,
): number[] {
  const start = Math.min(count, lines.start * g.columns);
  const end = Math.min(count, lines.end * g.columns);
  const indexes: number[] = [];
  const pinned =
    focused !== undefined && Number.isInteger(focused) && focused >= 0 && focused < count
      ? focused
      : undefined;
  if (pinned !== undefined && pinned < start) indexes.push(pinned);
  for (let index = start; index < end; index += 1) indexes.push(index);
  if (pinned !== undefined && pinned >= end) indexes.push(pinned);
  return indexes;
}

/**
 * The most tiles a window can hold in this geometry: the pool's size, which bounds the elements a
 * list or grid adds to the page (US-56 AC1: ≤ 1,500 in TV mode with everything else).
 */
export function poolCapacity(g: Geometry, options: WindowOptions = {}): number {
  if (g.pitch <= 0) return 0;
  const visible = Math.ceil(g.viewport / g.pitch) + 1;
  const over = screenLines(options.overscan ?? OVERSCAN_SCREENS, g);
  return (visible + 2 * over) * g.columns + 1;
}

/** Pixels per wheel notch in Chromium (`deltaMode` 0). UNVERIFIED for the Magic Remote. */
export const WHEEL_NOTCH_PX = 100;

/** Whole lines to scroll for a wheel event, and the pixels left over for the next one. */
export interface WheelStep {
  readonly lines: number;
  readonly carry: number;
}

/**
 * One line per wheel notch (05 §5.6, US-13 AC1), in the transform model's block axis. Pixel
 * deltas add up across events (trackpads send many small ones); a line or page delta is one notch.
 */
export function wheelLines(deltaY: number, deltaMode: number, carry: number): WheelStep {
  if (deltaMode !== 0) return { lines: Math.sign(deltaY), carry: 0 };
  const total = carry + deltaY;
  const lines = Math.trunc(total / WHEEL_NOTCH_PX);
  return { lines: lines || 0, carry: total - lines * WHEEL_NOTCH_PX };
}
