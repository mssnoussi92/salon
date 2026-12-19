// VirtualList (UI-04; DESIGN.md): the core with a ListLayout: a vertical list (`axis: 'block'`,
// a `column` node, with an optional second target per tile) or a rail (`axis: 'inline'`, a `row`
// node, which ignores `second`). Channel rows, category rows, rails.
import type { VNode } from 'preact';
import type { VirtualListComponent, VirtualListProps } from './types.ts';
import { VirtualView } from './virtual-view.tsx';

function List<T>(props: VirtualListProps<T>): VNode {
  return <VirtualView<T> {...props} type={props.layout.axis === 'block' ? 'column' : 'row'} />;
}

export const VirtualList: VirtualListComponent = List;
