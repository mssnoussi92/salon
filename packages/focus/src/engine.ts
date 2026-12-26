// createFocusEngine (US-11a; DESIGN.md; ADR-0006 §2): one object per app that owns the focus. It
// wires the node table, the moves, the free-zone cache, the memory and the DOM ring. A key press
// walks the tree and does index arithmetic only: it never reads layout and renders nothing.
import { writable, type InputEvent, type LogFields } from '@salon/core/ports';
import { isArrow } from './direction.ts';
import { domTarget, Ring } from './dom.ts';
import { measure } from './free-zone.ts';
import { inScope, Memory } from './memory.ts';
import {
  entry,
  keyAt,
  move,
  rescue,
  resolveIndex,
  type MoveContext,
  type Position,
} from './moves.ts';
import { createOkHold } from './ok-hold.ts';
import { isFree, isIndexed, Tree, whole, type FocusNode, type IndexedNode } from './tree.ts';
import {
  FOCUS_CLASS,
  type ArrowAction,
  type CreateFocusEngine,
  type FocusEngine,
  type FocusId,
  type FocusOptions,
  type FocusSnapshot,
  type FocusSource,
  type FocusTarget,
  type IndexedPatch,
  type SnapshotTarget,
} from './types.ts';

/** The focused position, with the key it showed when it was focused (to follow it on updates). */
interface Current extends Position {
  readonly key: string | undefined;
}

/** A `focus()` or `restore()` that waits for its node (DESIGN.md §8). */
type Pending =
  | {
      readonly kind: 'focus';
      readonly id: FocusId;
      readonly index: number | undefined;
      readonly source: FocusSource;
    }
  | {
      readonly kind: 'restore';
      readonly target: SnapshotTarget;
      readonly scope: FocusId;
      /** The target itself, when only an open trap keeps the focus from it (a menu's opener). */
      readonly behind: FocusNode | undefined;
      /** It went while the trap closed: nothing to wait for once the focus is in the scope. */
      gone: boolean;
    };

interface OpenTrap {
  readonly node: FocusNode;
  /** The focus before it opened; it goes back there when the trap closes. */
  readonly previous: SnapshotTarget | null;
}

const targetOf = ({ node, index }: Position): FocusTarget =>
  index === undefined ? { id: node.id } : { id: node.id, index };

const sameTarget = (a: FocusTarget | null, b: FocusTarget | null): boolean =>
  a === b || (a !== null && b !== null && a.id === b.id && a.index === b.index);

const samePosition = (a: Position, b: Position | null): boolean =>
  b !== null && a.node === b.node && a.index === b.index;

function snapshotTarget({ node, index, key }: Current): SnapshotTarget {
  if (index === undefined) return { id: node.id };
  return key === undefined ? { id: node.id, index } : { id: node.id, index, key };
}

export const createFocusEngine: CreateFocusEngine = (options) => {
  const warn = (message: string, fields: LogFields): void => options.logger?.warn(message, fields);
  const defer = options.defer ?? ((fn: () => void) => queueMicrotask(fn));
  const tree = new Tree(warn);
  const memory = new Memory();
  const ring = new Ring(options.focusClass ?? FOCUS_CLASS);
  const focused = writable<FocusTarget | null>(null, sameTarget);
  const traps: OpenTrap[] = [];
  const dirty = new Set<FocusNode>();
  let current: Current | null = null;
  let pending: Pending | null = null;
  let flushQueued = false;
  const hold = createOkHold();
  /** OK's `down`, which waits for its release while a node on the focus' path listens to a held one. */
  let kept: InputEvent | null = null;

  const topTrap = (): FocusNode | undefined => traps[traps.length - 1]?.node;
  const allowed = (node: FocusNode): boolean => {
    const trap = topTrap();
    return trap === undefined || tree.contains(trap, node);
  };
  const usable = (node: FocusNode | undefined): node is FocusNode =>
    node !== undefined && tree.attached(node) && allowed(node);
  const ctx = (): MoveContext => ({ tree, memory, dir: options.dir.get(), allowed, warn });
  const lookup = ({ node, index }: Position): HTMLElement | null =>
    (index === undefined ? node.element?.() : node.element?.(index)) ?? null;

  /**
   * Puts the focus on `pos` (DESIGN.md §7): memory along the path, `reveal` on the node and each
   * ancestor, the class and the DOM focus, then the store, once. `follow`: the DOM focus is there
   * already (followDom), so no reveal and no `focus()` call.
   */
  function land(pos: Position, source: FocusSource, follow = false): void {
    const now: Current = { node: pos.node, index: pos.index, key: keyAt(pos.node, pos.index) };
    current = now;
    if (isIndexed(now.node) && now.index !== undefined) {
      memory.setPosition(now.node.id, now.index, now.key);
    }
    let child = now.node;
    for (let parent = child.parent; parent !== undefined && parent !== tree.root;) {
      memory.setChild(parent.id, child.id);
      child = parent;
      parent = parent.parent;
    }
    const at = targetOf(now);
    if (!follow) {
      for (let n: FocusNode | undefined = now.node; n !== undefined; n = n.parent) {
        n.spec.reveal?.(at, source);
      }
    }
    ring.paint(lookup(now), !follow);
    focused.set(at);
  }

  function clear(): void {
    current = null;
    ring.paint(null, false);
    focused.set(null);
  }

  /** The focus was on what is gone or empty: the rescue rule (DESIGN.md §8). */
  function rescueFrom(parent: FocusNode | undefined, place: number): void {
    const at = parent === undefined ? null : rescue(ctx(), parent, place);
    if (at === null) clear();
    else land(at, 'restore');
  }

  /** Nothing focused, or the focus is outside an open trap: enter the trap, else the root. */
  function enterTop(): void {
    const at = entry(ctx(), topTrap() ?? tree.root);
    if (at !== null) land(at, 'keys');
  }

  /** A saved position on `node` now: by key, else clamped; an item or a container by its entry. */
  function savedOn(node: FocusNode, target: SnapshotTarget): Position | null {
    if (!isIndexed(node)) return entry(ctx(), node);
    if (node.count <= 0) return null;
    return { node, index: resolveIndex(node, target.index ?? 0, target.key) };
  }

  /** Applies the pending focus or restore if its node can take the focus now. */
  function settle(): void {
    const wait = pending;
    if (wait === null) return;
    const node = tree.get(wait.kind === 'focus' ? wait.id : wait.target.id);
    let at: Position | null = null;
    if (usable(node)) {
      if (wait.kind === 'restore') at = savedOn(node, wait.target);
      else if (!isIndexed(node) || wait.index === undefined) at = entry(ctx(), node);
      else if (wait.index < node.count) at = { node, index: wait.index };
    }
    if (at === null) {
      if (wait.kind !== 'restore') return;
      holdOnScope(wait.scope);
      const scope = tree.get(wait.scope);
      if (wait.gone && usable(scope) && current !== null && tree.contains(scope, current.node)) {
        pending = null;
      }
      return;
    }
    pending = null;
    if (!samePosition(at, current)) land(at, wait.kind === 'focus' ? wait.source : 'restore');
  }

  /** While a restore waits, the focus sits on its scope's entry (05 §5.3 rule 1). */
  function holdOnScope(scope: FocusId): void {
    const node = tree.get(scope);
    if (!usable(node) || (current !== null && tree.contains(node, current.node))) return;
    const at = entry(ctx(), node);
    if (at !== null) land(at, 'restore');
  }

  function schedule(zone: FocusNode): void {
    dirty.add(zone);
    if (flushQueued) return;
    flushQueued = true;
    defer(() => {
      flushQueued = false;
      const zones = Array.from(dirty);
      dirty.clear();
      for (const z of zones) if (z.live) measure(z, warn);
    });
  }

  function add(node: FocusNode): void {
    if (node.parent !== undefined && isFree(node.parent)) schedule(node.parent);
    if (isFree(node)) schedule(node);
    if (node.spec.type === 'trap') openTrap(node);
    settle();
  }

  /**
   * Puts a trap on the stack and makes the topmost trap the pending focus. Preact registers child
   * first: a dialog that mounts with a menu inside it already open registers after the menu, so it
   * goes below the lowest trap it holds and the menu stays on top (DESIGN.md §4.6).
   */
  function openTrap(node: FocusNode): void {
    const previous = current === null ? null : snapshotTarget(current);
    const inner = traps.findIndex((t) => tree.contains(node, t.node));
    traps.splice(inner < 0 ? traps.length : inner, 0, { node, previous });
    const top = topTrap() ?? node;
    pending = { kind: 'focus', id: top.id, index: undefined, source: 'program' };
  }

  /**
   * Takes out of the stack every open trap at or below `node`, and returns the focus the lowest of
   * them recorded, the one before any of them opened. Preact unmounts parent first: a dialog goes
   * while a menu inside it is still open, and the menu must not stay on top as an orphan that no
   * node lies in (DESIGN.md §4.6).
   */
  function closeTraps(node: FocusNode): SnapshotTarget | null {
    const closing = traps.filter((t) => tree.contains(node, t.node));
    for (const t of closing) traps.splice(traps.indexOf(t), 1);
    return closing[0]?.previous ?? null;
  }

  function remove(node: FocusNode): void {
    const held = current !== null && tree.contains(node, current.node);
    const { parent } = node;
    const place = parent === undefined ? 0 : tree.ordered(parent).indexOf(node);
    const previous = closeTraps(node);
    if (pending?.kind === 'restore' && pending.behind !== undefined) {
      if (tree.contains(node, pending.behind)) pending.gone = true;
    }
    tree.remove(node);
    if (parent !== undefined && isFree(parent)) schedule(parent);
    if (held && !(previous !== null && returnTo(previous))) rescueFrom(parent, place);
    settle();
  }

  /** A closing trap gives the focus back where it was, if that still exists (05 §5.2 row 2). */
  function returnTo(target: SnapshotTarget): boolean {
    const node = tree.get(target.id);
    const at = usable(node) ? savedOn(node, target) : null;
    if (at !== null) land(at, 'restore');
    return at !== null;
  }

  function update(node: IndexedNode, patch: IndexedPatch): void {
    if (patch.columns !== undefined) node.columns = whole(patch.columns, 1);
    if (patch.count !== undefined) node.count = whole(patch.count, 0);
    const saved = memory.position(node.id);
    if (saved !== undefined && node.count > 0) {
      const index = resolveIndex(node, saved.index, saved.key);
      memory.setPosition(node.id, index, keyAt(node, index));
    }
    if (current !== null && current.node === node) {
      const { parent } = node;
      if (node.count === 0) {
        rescueFrom(parent, parent === undefined ? 0 : tree.ordered(parent).indexOf(node));
      } else {
        const index = resolveIndex(node, current.index ?? 0, current.key);
        if (index !== current.index) land({ node, index }, 'restore');
        else current = { node, index, key: keyAt(node, index) };
      }
    }
    settle();
  }

  /** The focused node, then each ancestor up to the nearest trap (included) or the root. */
  function chain(node: FocusNode): FocusNode[] {
    const out: FocusNode[] = [];
    for (let n: FocusNode | undefined = node; n !== undefined;) {
      out.push(n);
      n = n.spec.type === 'trap' ? undefined : n.parent;
    }
    return out;
  }

  /**
   * The focus, if the topmost trap allows it. A trap that is open but has nothing focusable yet
   * leaves the focus behind it: no handler there may then consume a key, Back must reach the shell.
   */
  function inTop(): Current | null {
    return current !== null && allowed(current.node) ? current : null;
  }

  /** Back's `down` (05 §5.2 rows 3–7): `onBack` up the chain; false lets the shell go on. */
  function back(): boolean {
    const from = inTop();
    if (from === null) return false;
    const at = targetOf(from);
    return chain(from.node).some((node) => node.spec.onBack?.(at) === true);
  }

  /** One step. At an edge the focus stays and its frame says so, once: not while the key is held. */
  function arrow(action: ArrowAction, held: boolean): void {
    const from = inTop();
    if (from === null) {
      enterTop();
      return;
    }
    const next = move(ctx(), from, action);
    if (next !== null && !samePosition(next, from)) land(next, 'keys');
    else if (!held) ring.nudge(action);
  }

  /** Every action but Back: `onAction` up the chain, then the engine's own. */
  function give(event: InputEvent): boolean {
    const { action, phase } = event;
    const from = inTop();
    if (from !== null) {
      const at = targetOf(from);
      for (const node of chain(from.node)) {
        const answer = node.spec.onAction?.(event, at);
        if (answer === true) return true;
        if (answer === 'native') return false;
      }
    }
    if (isArrow(action)) {
      if (phase === 'up') return false;
      pending = null;
      arrow(action, phase === 'repeat');
      return true;
    }
    if (action !== 'ok') return false;
    if (phase === 'down') {
      const now = inTop(); // a handler above may have moved the focus without consuming
      if (now === null) enterTop();
      else lookup(now)?.click();
    }
    return true;
  }

  /** OK, which acts on its `down` unless a node on the focus' path has `onHold` (ok-hold.ts). */
  function ok(event: InputEvent): boolean {
    const from = inTop();
    const at = from === null ? null : targetOf(from);
    const nodes = from === null ? [] : chain(from.node);
    let step = hold.next(
      event,
      at,
      nodes.some((node) => node.spec.onHold !== undefined),
    );
    if (step === 'hold') {
      if (at !== null && nodes.some((node) => node.spec.onHold?.(at) === true)) return true;
      step = hold.untaken();
    }
    if (step === 'through') return give(event);
    if (step === 'keep' && event.phase === 'down') kept = event;
    if (step !== 'press') return true;
    const down = kept;
    kept = null;
    if (down !== null) give(down);
    give(event);
    return true;
  }

  const engine: FocusEngine = {
    focused,

    register(spec, element) {
      const old = tree.get(spec.id);
      if (old !== undefined) {
        warn('focus: a node with this id is registered already; the newer one replaces it', {
          id: spec.id,
        });
        remove(old);
      }
      const node = tree.add(spec, element);
      add(node);
      return {
        unregister: () => {
          if (node.live) remove(node);
        },
        rendered: () => {
          if (node.live && current !== null && current.node === node) {
            ring.paint(lookup(current), true);
          }
        },
        update: (patch) => {
          if (node.live && isIndexed(node)) update(node, patch);
        },
      };
    },

    focus(id, opts: FocusOptions = {}) {
      const node = tree.get(id);
      if (node !== undefined && tree.attached(node) && !allowed(node)) return;
      const index = opts.index === undefined ? undefined : whole(opts.index, 0);
      pending = { kind: 'focus', id, index, source: opts.source ?? 'program' };
      settle();
    },

    handle(event: InputEvent): boolean {
      const { action, phase } = event;
      // Back acts on `down` only: one press never does two things (a popstate Back has no `up`).
      if (action === 'back') return phase !== 'down' || back();
      return action === 'ok' ? ok(event) : give(event);
    },

    relayout(zoneId) {
      const zones = zoneId === undefined ? tree.all() : [tree.get(zoneId)];
      for (const zone of zones) if (zone !== undefined && isFree(zone)) measure(zone, warn);
    },

    followDom(element) {
      const target = domTarget(element);
      const node = target === null ? undefined : tree.get(target.id);
      if (target === null || !usable(node)) return;
      const { index } = target;
      if (isIndexed(node)) {
        if (index === undefined || !Number.isInteger(index) || index < 0 || index >= node.count) {
          return;
        }
      } else if (node.spec.type !== 'item') return;
      const at: Position = { node, index: isIndexed(node) ? index : undefined };
      // The engine's own focus() call comes back here as a focusin: nothing to do.
      if (samePosition(at, current)) return;
      pending = null;
      land(at, 'program', true);
    },

    remembered: (id) => memory.remembered(id),

    snapshot(scope = ''): FocusSnapshot {
      const target = current !== null && inScope(current.node.id, scope) ? current : null;
      return {
        scope,
        focused: target === null ? null : snapshotTarget(target),
        memory: memory.list(scope),
      };
    },

    restore(snapshot) {
      memory.put(snapshot.memory);
      const target = snapshot.focused;
      const node = target === null ? undefined : tree.get(target.id);
      const behind = node !== undefined && tree.attached(node) && !allowed(node) ? node : undefined;
      pending =
        target === null
          ? null
          : { kind: 'restore', target, scope: snapshot.scope, behind, gone: false };
      settle();
    },

    forget(scope = '') {
      memory.forget(scope);
    },
  };
  return engine;
};
