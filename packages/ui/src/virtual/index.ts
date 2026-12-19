// VirtualGrid and VirtualList (UI-04; design: ./DESIGN.md): the components, their props, the
// layouts per UI mode and the pure maths they run on.
export {
  contentSize,
  GRID_ANCHOR,
  LIST_ANCHOR,
  lineCount,
  lineOf,
  lineStart,
  RAIL_ANCHOR,
  resolveGeometry,
  SCROLL_MODELS,
  tilePosition,
  trackShift,
  type AnchorSpec,
  type AutoColumns,
  type DesignPx,
  type FixedColumns,
  type Geometry,
  type GridLayout,
  type ListLayout,
  type Measure,
  type Padding,
  type ScrollAxis,
  type ScrollModel,
  type Shift,
  type VirtualLayout,
} from './geometry.ts';
export { listKeys } from './keys.ts';
export { CATEGORY_LIST, CHANNEL_LIST, POSTER_GRID } from './layouts.ts';
export {
  nextPill,
  PILL_HIDDEN,
  PILL_IDLE_MS,
  PILL_MIN_COUNT,
  type PillEvent,
  type PillState,
} from './pill.ts';
export { assignSlots, type SlotMap } from './pool.ts';
export type {
  ListName,
  PlaceholderProps,
  SecondTarget,
  SecondTileControl,
  TileControl,
  TileProps,
  VirtualGridComponent,
  VirtualGridProps,
  VirtualListComponent,
  VirtualListProps,
  VirtualProps,
} from './types.ts';
export { VirtualGrid } from './virtual-grid.tsx';
export { VirtualList } from './virtual-list.tsx';
export {
  anchoredOffset,
  clampOffset,
  EMPTY_RANGE,
  keepInPlace,
  MARGIN_SCREENS,
  maxOffset,
  OVERSCAN_SCREENS,
  poolCapacity,
  settleOffset,
  visibleLines,
  WHEEL_NOTCH_PX,
  wheelLines,
  windowIndexes,
  windowLines,
  type IndexRange,
  type Placed,
  type WheelStep,
  type WindowOptions,
} from './window.ts';
