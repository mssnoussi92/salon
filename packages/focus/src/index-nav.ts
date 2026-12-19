// Index moves in rows, lists and grids (ADR-0006 §2; 05 §5.3 rules 2 and 3). Arithmetic on count
// and columns only: no element and no layout, so a tile that isn't rendered is reached like any
// other and a move costs the same in a 20-item rail and a 5,000-item grid. The engine and the
// virtualiser (UI-04) share it, so they agree on rows and the short last row.
import type { GridSpec, ListSpec, LogicalDir } from './types.ts';

/** A row is one line of `count`; a column is `count` lines of one; a grid has lines of `columns`. */
export type IndexShape =
  Pick<ListSpec, 'type' | 'count'> | Pick<GridSpec, 'type' | 'count' | 'columns'>;

/** Positions per line. */
export function lineLength(shape: IndexShape): number {
  switch (shape.type) {
    case 'row':
      return Math.max(1, shape.count);
    case 'column':
      return 1;
    case 'grid':
      return Math.max(1, shape.columns);
  }
}

/**
 * The position one step from `index` in `dir`, or null at an edge: nothing wraps (05 §5.3 rule 3),
 * so the move leaves the node instead (a link, or the parent's layout). In a grid, prev and next
 * stay on the line, Up and Down keep the column, and Down onto a shorter last line lands on its
 * last item. An index outside 0..count-1 has no neighbour.
 */
export function stepIndex(shape: IndexShape, index: number, dir: LogicalDir): number | null {
  const { count } = shape;
  if (!Number.isInteger(index) || index < 0 || index >= count) return null;
  const columns = lineLength(shape);
  const column = index % columns;
  switch (dir) {
    case 'prev':
      return column > 0 ? index - 1 : null;
    case 'next':
      return column < columns - 1 && index + 1 < count ? index + 1 : null;
    case 'up':
      return index >= columns ? index - columns : null;
    case 'down': {
      const lastLineStart = count - 1 - ((count - 1) % columns);
      return index < lastLineStart ? Math.min(index + columns, count - 1) : null;
    }
  }
}
