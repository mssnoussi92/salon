// The node table (DESIGN.md §3): registered nodes by ID, the parent links, children that wait for a
// parent registered later (Preact runs layout effects child-first), sibling order and the root.
import type { LogFields } from '@salon/core/ports';
import type {
  ContainerSpec,
  ElementLookup,
  FocusId,
  FocusNodeSpec,
  IndexedSpec,
  ZoneSpec,
} from './types.ts';

/** A rectangle relative to its free zone, from the last measure. */
export interface Rect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface FocusNode {
  readonly id: FocusId;
  /** The caller's object: handlers, links, order and entryIndex are read from it when used. */
  readonly spec: FocusNodeSpec;
  readonly element: ElementLookup | undefined;
  /** Registration order: siblings with the same `order` keep it. */
  readonly seq: number;
  /** Rows, columns and grids: set at registration, then by `update()`. */
  count: number;
  columns: number;
  /** The container it sits in; undefined while it waits for its parent (or for the root itself). */
  parent: FocusNode | undefined;
  /** Containers: the attached children, in no particular order (`ordered()` sorts). */
  readonly children: FocusNode[];
  /** Free zones: the children's rectangles from the last measure. */
  rects: ReadonlyMap<FocusNode, Rect> | undefined;
  /** Free zones: the FREE_ZONE_MAX warning was logged. */
  warned: boolean;
  /** False once unregistered or replaced: its registration handle then does nothing. */
  live: boolean;
}

export type IndexedNode = FocusNode & { readonly spec: IndexedSpec };
type ContainerNode = FocusNode & { readonly spec: ContainerSpec };

export function isIndexed(node: FocusNode): node is IndexedNode {
  const { type } = node.spec;
  return type === 'row' || type === 'column' || type === 'grid';
}

export function isContainer(node: FocusNode): node is ContainerNode {
  return node.spec.type === 'zone' || node.spec.type === 'trap';
}

export function isFree(node: FocusNode): node is ContainerNode {
  return isContainer(node) && node.spec.layout === 'free';
}

/** A count, a column count or an index from outside: a whole number, at least `min`. */
export const whole = (n: number, min: number): number =>
  Number.isFinite(n) ? Math.max(min, Math.floor(n)) : min;

/** The implicit root: a column holding every node registered without a parent (DESIGN.md §3). */
const ROOT_SPEC: ZoneSpec = { id: '\u0000root', type: 'zone', layout: 'column' };

function makeNode(spec: FocusNodeSpec, element: ElementLookup | undefined, seq: number): FocusNode {
  return {
    id: spec.id,
    spec,
    element,
    seq,
    count:
      spec.type === 'row' || spec.type === 'column' || spec.type === 'grid'
        ? whole(spec.count, 0)
        : 0,
    columns: spec.type === 'grid' ? whole(spec.columns, 1) : 1,
    parent: undefined,
    children: [],
    rects: undefined,
    warned: false,
    live: true,
  };
}

export class Tree {
  readonly root: FocusNode = makeNode(ROOT_SPEC, undefined, 0);
  private readonly byId = new Map<FocusId, FocusNode>();
  /** Parent ID → the nodes waiting for it. */
  private readonly waiting = new Map<FocusId, FocusNode[]>();
  private seq = 0;
  private readonly warn: (message: string, fields: LogFields) => void;

  constructor(warn: (message: string, fields: LogFields) => void) {
    this.warn = warn;
  }

  get(id: FocusId): FocusNode | undefined {
    return this.byId.get(id);
  }

  all(): FocusNode[] {
    return Array.from(this.byId.values());
  }

  /** Adds a node whose ID is free; it joins its parent, and the nodes waiting for it join it. */
  add(spec: FocusNodeSpec, element: ElementLookup | undefined): FocusNode {
    this.seq += 1;
    const node = makeNode(spec, element, this.seq);
    this.byId.set(node.id, node);
    this.adopt(node);
    const orphans = this.waiting.get(node.id);
    if (orphans !== undefined) {
      this.waiting.delete(node.id);
      for (const orphan of orphans) this.adopt(orphan);
    }
    return node;
  }

  /** Removes a node; its children wait for a node with the same ID (a remount). */
  remove(node: FocusNode): void {
    node.live = false;
    this.byId.delete(node.id);
    const { parent } = node;
    if (parent !== undefined) {
      parent.children.splice(parent.children.indexOf(node), 1);
      node.parent = undefined;
    } else if (node.spec.parent !== undefined) {
      // A node without a parent sits in the root, so this one waits for its parent.
      const list = this.waiting.get(node.spec.parent) ?? [];
      const at = list.indexOf(node);
      if (at >= 0) list.splice(at, 1);
    }
    for (const child of node.children) {
      child.parent = undefined;
      this.wait(node.id, child);
    }
    node.children.length = 0;
  }

  /** Reachable from the root: every parent on the way is registered. */
  attached(node: FocusNode): boolean {
    for (let n: FocusNode | undefined = node; n !== undefined; n = n.parent) {
      if (n === this.root) return true;
    }
    return false;
  }

  /** `node` is `ancestor` or lies below it. */
  contains(ancestor: FocusNode, node: FocusNode): boolean {
    for (let n: FocusNode | undefined = node; n !== undefined; n = n.parent) {
      if (n === ancestor) return true;
    }
    return false;
  }

  /** A container's children by `order` (omitted: 0), then by registration order. */
  ordered(container: FocusNode): FocusNode[] {
    return container.children
      .slice()
      .sort((a, b) => (a.spec.order ?? 0) - (b.spec.order ?? 0) || a.seq - b.seq);
  }

  private adopt(node: FocusNode): void {
    const parentId = node.spec.parent;
    if (parentId === undefined) {
      this.attach(node, this.root);
      return;
    }
    const parent = this.byId.get(parentId);
    if (parent === undefined) {
      this.wait(parentId, node);
      return;
    }
    if (!isContainer(parent) || this.contains(node, parent)) {
      this.warn('focus: the parent is not a zone or trap, or lies inside the node', {
        id: node.id,
        parent: parentId,
      });
      this.wait(parentId, node);
      return;
    }
    this.attach(node, parent);
  }

  private attach(node: FocusNode, parent: FocusNode): void {
    node.parent = parent;
    parent.children.push(node);
  }

  private wait(parentId: FocusId, node: FocusNode): void {
    const list = this.waiting.get(parentId);
    if (list === undefined) this.waiting.set(parentId, [node]);
    else list.push(node);
  }
}
