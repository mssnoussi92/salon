// VirtualGrid (UI-04; DESIGN.md): the core with a GridLayout and a `grid` focus node, columns from
// the measured geometry. Poster grids (Movies, Series).
import type { VNode } from 'preact';
import type { VirtualGridComponent, VirtualGridProps } from './types.ts';
import { VirtualView } from './virtual-view.tsx';

function Grid<T>(props: VirtualGridProps<T>): VNode {
  return <VirtualView<T> {...props} type="grid" />;
}

export const VirtualGrid: VirtualGridComponent = Grid;
