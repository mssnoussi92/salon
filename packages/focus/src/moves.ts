// One move (DESIGN.md §4): the index step, bubbling through links and the parents' layouts, entry
// rules, and the rescue search (§8). Pure tree walking: no DOM, no layout.
import type { LogFields } from '@salon/core/ports';
import { toLogicalDir } from './direction.ts';
import { nearest, readingOrder } from './free-zone.ts';
import { stepIndex, type IndexShape } from './index-nav.ts';
import type { Memory } from './memory.ts';
import {
  isContainer,
  isFree,
  isIndexed,
  type FocusNode,
  type IndexedNode,
  type Tree,
} from './tree.ts';
import type { ArrowAction, LogicalDir, WritingDirection } from './types.ts';

/** A focusable position: an item, or one index of a row, column or grid. */
export interface Position {
  readonly node: FocusNode;
  readonly index: number | undefined;
}

export interface MoveContext {
  readonly tree: Tree;
  readonly memory: Memory;
  /** Read at each key press (05 §5.3 rule 10). */
  readonly dir: WritingDirection;
  /** Inside the topmost trap, or no trap is open. */
  allowed(node: FocusNode): boolean;
  warn(message: string, fields: LogFields): void;
}

function clampIndex(index: number, count: number): number {
  return Math.min(Math.max(0, Number.isFinite(index) ? Math.floor(index) : 0), count - 1);
}

/** The key at a position, when the node has keys. */
export function keyAt(node: FocusNode, index: number | undefined): string | undefined {
  return index !== undefined && isIndexed(node) ? node.spec.keys?.at(index) : undefined;
}

/** A saved position now: where its key is, else the same index, clamped (05 §5.3 rule 8). */
export function resolveIndex(node: IndexedNode, index: number, key: string | undefined): number {
  const keys = node.spec.keys;
  if (keys !== undefined && key !== undefined && keys.at(index) !== key) {
    const found = keys.indexOf(key);
    if (found >= 0 && found < node.count) return found;
  }
  return clampIndex(index, node.count);
}

/**
 * Where the focus lands entering `node` from outside (DESIGN.md §4.2), or null if it has nothing
 * focusable. An index node: `entryIndex()`, else its remembered position, else 0. A container: its
 * remembered child (zones with `rememberLast`; traps always start on `defaultChild`), else
 * `defaultChild`, else its children in order ('free': top inline-start first), recursively.
 */
export function entry(ctx: MoveContext, node: FocusNode): Position | null {
  if (isIndexed(node)) {
    if (node.count <= 0) return null;
    const { entryIndex } = node.spec;
    if (entryIndex !== undefined) return { node, index: clampIndex(entryIndex(), node.count) };
    const saved = ctx.memory.position(node.id);
    const index = saved === undefined ? 0 : resolveIndex(node, saved.index, saved.key);
    return { node, index };
  }
  if (!isContainer(node)) return { node, index: undefined };
  const { spec } = node;
  const ordered = ctx.tree.ordered(node);
  const preferred: (string | undefined)[] = [];
  if (spec.type === 'zone' && spec.rememberLast !== false)
    preferred.push(ctx.memory.child(node.id));
  preferred.push(spec.defaultChild);
  const candidates = preferred
    .map((id) => ordered.find((child) => child.id === id))
    .concat(isFree(node) ? readingOrder(node, ordered, ctx.dir) : ordered);
  return first(ctx, candidates);
}

/** The first of `nodes` that can take the focus, entered by its entry rule. */
function first(ctx: MoveContext, nodes: readonly (FocusNode | undefined)[]): Position | null {
  for (const node of nodes) {
    if (node === undefined || !ctx.allowed(node)) continue;
    const at = entry(ctx, node);
    if (at !== null) return at;
  }
  return null;
}

/** The axis a 'row' or 'column' zone moves on, as [backward, forward]. */
const AXES: Readonly<Record<'row' | 'column', readonly [LogicalDir, LogicalDir]>> = {
  row: ['prev', 'next'],
  column: ['up', 'down'],
};

/** The parent's layout: the next sibling that can take the focus in that direction (§4.2). */
function sibling(
  ctx: MoveContext,
  parent: FocusNode,
  child: FocusNode,
  dir: LogicalDir,
  arrow: ArrowAction,
): Position | null {
  if (!isContainer(parent)) return null;
  const ordered = ctx.tree
    .ordered(parent)
    .filter((n) => n === child || (n.spec.beside !== child.id && child.spec.beside !== n.id));
  if (parent.spec.layout === 'free') {
    const near = nearest(parent, child, arrow, (n) => ordered.indexOf(n));
    return first(
      ctx,
      near.filter((n) => ordered.includes(n)),
    );
  }
  const [back, forward] = AXES[parent.spec.layout];
  if (dir !== back && dir !== forward) return null;
  const at = ordered.indexOf(child);
  return dir === forward
    ? first(ctx, ordered.slice(at + 1))
    : first(ctx, ordered.slice(0, at).reverse());
}

/**
 * One arrow from `from` (DESIGN.md §4.1, §4.3): a step inside an index node, else bubbling: the
 * node's link, then its parent's layout, then the same for the parent, up to the root or a trap,
 * which nothing leaves. Null: nothing to move to (the arrow is still consumed).
 */
export function move(ctx: MoveContext, from: Position, arrow: ArrowAction): Position | null {
  const dir = toLogicalDir(arrow, ctx.dir);
  if (isIndexed(from.node) && from.index !== undefined) {
    const { node } = from;
    const shape: IndexShape =
      node.spec.type === 'grid'
        ? { type: 'grid', count: node.count, columns: node.columns }
        : { type: node.spec.type, count: node.count };
    const index = stepIndex(shape, from.index, dir);
    if (index !== null) return { node, index };
  }
  for (let child = from.node; ;) {
    if (child.spec.type === 'trap') return null;
    const link = child.spec.next?.[dir];
    if (link !== undefined) {
      const target = ctx.tree.get(link);
      const at = target !== undefined && ctx.tree.attached(target) ? first(ctx, [target]) : null;
      if (at !== null) return at;
      ctx.warn('focus: a link names a missing or empty node', { id: child.id, dir, target: link });
    }
    const parent = child.parent;
    if (parent === undefined) return null;
    const at = sibling(ctx, parent, child, dir, arrow);
    if (at !== null) return at;
    child = parent;
  }
}

/**
 * Where the focus goes when what held it is gone or empty (DESIGN.md §8): in `container`, the
 * child now at `place`, else the ones before it, else the same one level up, never out of a trap.
 */
export function rescue(ctx: MoveContext, container: FocusNode, place: number): Position | null {
  for (let parent: FocusNode | undefined = container, at = place; parent !== undefined;) {
    const ordered = ctx.tree.ordered(parent);
    const found = first(ctx, ordered.slice(at)) ?? first(ctx, ordered.slice(0, at).reverse());
    if (found !== null || parent.spec.type === 'trap') return found;
    const up: FocusNode | undefined = parent.parent;
    at = up === undefined ? 0 : ctx.tree.ordered(up).indexOf(parent);
    parent = up;
  }
  return null;
}
