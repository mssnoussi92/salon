// Focus memory by node ID (DESIGN.md §4.4, §8; 05 §5.5): the child each container went through and
// the position (and key) of each row, column and grid. It outlives the nodes, so a remount or a
// Back finds it, until `forget`. Snapshots are plain data.
import type { FocusId, RememberedPosition } from './types.ts';

interface SavedPosition {
  readonly index: number;
  readonly key?: string;
}

/**
 * An ID is under a scope when it is the scope or starts with `<scope>/`, so `s1` never takes
 * `s10/grid`. The empty scope holds everything.
 */
export function inScope(id: FocusId, scope: FocusId): boolean {
  return scope === '' || id === scope || id.startsWith(`${scope}/`);
}

function savedPosition(index: number, key: string | undefined): SavedPosition {
  return key === undefined ? { index } : { index, key };
}

export class Memory {
  private readonly childOf = new Map<FocusId, FocusId>();
  private readonly positionOf = new Map<FocusId, SavedPosition>();

  child(id: FocusId): FocusId | undefined {
    return this.childOf.get(id);
  }

  position(id: FocusId): SavedPosition | undefined {
    return this.positionOf.get(id);
  }

  setChild(id: FocusId, child: FocusId): void {
    this.childOf.set(id, child);
  }

  setPosition(id: FocusId, index: number, key: string | undefined): void {
    this.positionOf.set(id, savedPosition(index, key));
  }

  remembered(id: FocusId): RememberedPosition | undefined {
    const child = this.childOf.get(id);
    if (child !== undefined) return { id, child };
    const position = this.positionOf.get(id);
    return position === undefined ? undefined : { id, ...position };
  }

  list(scope: FocusId): RememberedPosition[] {
    const out: RememberedPosition[] = [];
    for (const [id, child] of this.childOf) if (inScope(id, scope)) out.push({ id, child });
    for (const [id, position] of this.positionOf) {
      if (inScope(id, scope)) out.push({ id, ...position });
    }
    return out;
  }

  put(entries: readonly RememberedPosition[]): void {
    for (const entry of entries) {
      if ('child' in entry) this.childOf.set(entry.id, entry.child);
      else this.positionOf.set(entry.id, savedPosition(entry.index, entry.key));
    }
  }

  forget(scope: FocusId): void {
    for (const map of [this.childOf, this.positionOf]) {
      for (const id of Array.from(map.keys())) if (inScope(id, scope)) map.delete(id);
    }
  }
}
