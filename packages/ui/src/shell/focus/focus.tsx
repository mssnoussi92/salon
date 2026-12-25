// The Preact binding of the focus engine (US-11a; packages/focus/DESIGN.md §9). Thin: views write
// local IDs, the hooks scope them, register in layout effects (before paint) and hand the engine
// one stable spec per node whose fields read the latest props, so a re-render never re-registers
// and a focus move renders nothing (04 §2.1). Only `useIsFocused` subscribers render on a move.
import { derived } from '@salon/core/ports';
import {
  FOCUS_ID_ATTRIBUTE,
  type DistributiveOmit,
  type FocusEngine,
  type FocusId,
  type FocusNodeSpec,
  type FocusRegistration,
  type IndexedPatch,
  type IndexedSpec,
  type ItemSpec,
  type LogicalDir,
  type TrapSpec,
  type ZoneSpec,
} from '@salon/focus';
import { createContext, createElement, type ComponentChildren, type VNode } from 'preact';
import { useContext, useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { useStore } from '../use-store.ts';

interface FocusContextValue {
  readonly engine: FocusEngine;
  /** '' outside any FocusScope. */
  readonly scope: string;
  /** The nearest FocusZone or FocusScope; undefined: the engine's root. */
  readonly parent: FocusId | undefined;
}

const FocusContext = createContext<FocusContextValue | null>(null);

/** `<scope>/<id>`, or the ID itself outside a scope. */
const scopedId = (scope: string, id: string): FocusId => (scope === '' ? id : `${scope}/${id}`);

function useFocusContext(): FocusContextValue {
  const value = useContext(FocusContext);
  if (value === null) throw new Error('focus: a focus hook is used outside FocusProvider');
  return value;
}

/** The fields a re-render may change; the engine reads them from the latest props at each use. */
const LIVE_FIELDS = [
  'order',
  'next',
  'beside',
  'onBack',
  'onHold',
  'onAction',
  'reveal',
  'defaultChild',
  'rememberLast',
  'count',
  'columns',
  'entryIndex',
  'keys',
] as const;

/**
 * One stable spec object: `id`, `type`, `parent` and `layout` are fixed (a change re-registers);
 * every other field is a getter over the latest props, with `next`, `beside` and `defaultChild` scoped.
 */
function liveSpec(
  fixed: {
    readonly id: FocusId;
    readonly type: FocusNodeSpec['type'];
    readonly parent: FocusId | undefined;
    readonly layout?: string;
  },
  props: { readonly current: object },
  scope: string,
): FocusNodeSpec {
  const spec: Record<string, unknown> = { id: fixed.id, type: fixed.type };
  if (fixed.parent !== undefined) spec.parent = fixed.parent;
  if (fixed.layout !== undefined) spec.layout = fixed.layout;
  for (const field of LIVE_FIELDS) {
    Object.defineProperty(spec, field, {
      enumerable: true,
      get: () => {
        const value: unknown = (props.current as Record<string, unknown>)[field];
        if (value === undefined) return undefined;
        if (field === 'defaultChild' || field === 'beside') return scopedId(scope, value as string);
        if (field !== 'next') return value;
        const links: Partial<Record<LogicalDir, FocusId>> = {};
        for (const [dir, target] of Object.entries(value as Record<LogicalDir, string>)) {
          links[dir as LogicalDir] = scopedId(scope, target);
        }
        return links;
      },
    });
  }
  // The getters above give each field its spec type; TypeScript can't see through defineProperty.
  return spec as unknown as FocusNodeSpec;
}

/** Under AppContext (UI-01): makes the engine and the root parent available. */
export function FocusProvider(props: {
  readonly engine: FocusEngine;
  readonly children?: ComponentChildren;
}): VNode {
  const { engine } = props;
  const value = useMemo(() => ({ engine, scope: '', parent: undefined }), [engine]);
  return <FocusContext.Provider value={value}>{props.children}</FocusContext.Provider>;
}

/**
 * One per navigation entry: a column zone with the scope as its ID, so `snapshot(scope)`,
 * `restore()` and `forget(scope)` cover the screen and the focus can wait on its entry. IDs below
 * become `<scope>/<id>`. The scope is a whole ID, not added to an outer scope.
 */
export function FocusScope(props: {
  readonly scope: string;
  /**
   * Its place among its siblings, smaller first (omitted: 0, then registration order): the header
   * (UI-07) is above every screen, whichever registered first.
   */
  readonly order?: number;
  readonly children?: ComponentChildren;
}): VNode {
  const outer = useFocusContext();
  const { engine, parent } = outer;
  const { scope, order } = props;
  useLayoutEffect(() => {
    const spec: ZoneSpec = {
      id: scope,
      type: 'zone',
      layout: 'column',
      ...(parent === undefined ? {} : { parent }),
      ...(order === undefined ? {} : { order }),
    };
    const registration = engine.register(spec);
    return () => registration.unregister();
  }, [engine, parent, scope, order]);
  const value = useMemo(() => ({ engine, scope, parent: scope }), [engine, scope]);
  return <FocusContext.Provider value={value}>{props.children}</FocusContext.Provider>;
}

type ZoneProps = Omit<ZoneSpec, 'parent' | 'type'> & { readonly type?: 'zone' };
type TrapProps = Omit<TrapSpec, 'parent' | 'type'> & { readonly type: 'trap' };

export type FocusZoneProps = (ZoneProps | TrapProps) & {
  readonly as?: 'div' | 'nav' | 'section' | 'ul';
  readonly class?: string | undefined;
  readonly children?: ComponentChildren;
};

/** A zone or a trap: renders its element (with `data-focus-id`), registers it, and is the parent of what's inside. */
export function FocusZone(props: FocusZoneProps): VNode {
  const { engine, scope, parent } = useFocusContext();
  const id = scopedId(scope, props.id);
  const type = props.type ?? 'zone';
  const { layout } = props;
  const latest = useRef<object>(props);
  latest.current = props;
  const element = useRef<HTMLElement | null>(null);
  const setElement = useRef((el: HTMLElement | null): void => {
    element.current = el;
  });
  useLayoutEffect(() => {
    const spec = liveSpec({ id, type, parent, layout }, latest, scope);
    const registration = engine.register(spec, () => element.current);
    return () => registration.unregister();
  }, [engine, scope, parent, id, type, layout]);
  const value = useMemo(() => ({ engine, scope, parent: id }), [engine, scope, id]);
  const attributes: Record<string, unknown> = {
    ref: setElement.current,
    class: props.class,
    [FOCUS_ID_ATTRIBUTE]: id,
  };
  return createElement(
    props.as ?? 'div',
    attributes,
    <FocusContext.Provider value={value}>{props.children}</FocusContext.Provider>,
  );
}

export type FocusItemProps = Omit<ItemSpec, 'id' | 'type' | 'parent'>;

/**
 * An item: the ref callback for its element (a button, a field, a tab, a tile outside a virtual
 * list). The element gets `data-focus-id`; a new element takes over the ring if it was focused.
 */
export function useFocusItem(
  id: string,
  spec: FocusItemProps = {},
): (element: HTMLElement | null) => void {
  const { engine, scope, parent } = useFocusContext();
  const fullId = scopedId(scope, id);
  const latest = useRef<object>(spec);
  latest.current = spec;
  const element = useRef<HTMLElement | null>(null);
  const registration = useRef<FocusRegistration | null>(null);
  useLayoutEffect(() => {
    // The ref callback is stable: a new ID (or scope) on the same element is written here.
    element.current?.setAttribute(FOCUS_ID_ATTRIBUTE, fullId);
    const own = engine.register(
      liveSpec({ id: fullId, type: 'item', parent }, latest, scope),
      () => element.current,
    );
    registration.current = own;
    return () => {
      own.unregister();
      registration.current = null;
    };
  }, [engine, scope, parent, fullId]);
  // A render that writes the element's `class` again (a category becomes the selected one under
  // the focus) drops the ring's class: the item that holds the DOM focus paints its ring again.
  // Only that one, so a re-render never pulls the DOM focus away from where it is.
  useLayoutEffect(() => {
    const el = element.current;
    if (el !== null && el.ownerDocument.activeElement === el) registration.current?.rendered();
  });
  const currentId = useRef(fullId);
  currentId.current = fullId;
  const ref = useRef((el: HTMLElement | null): void => {
    element.current = el;
    el?.setAttribute(FOCUS_ID_ATTRIBUTE, currentId.current);
    registration.current?.rendered();
  });
  return ref.current;
}

export type FocusIndexedProps = DistributiveOmit<IndexedSpec, 'parent'>;

/** What `useFocusIndexed` gives the virtualiser; the same object on every render. */
export interface FocusIndexedHandle {
  /** On the list's container: it gets `data-focus-id`; each tile carries `data-focus-index`. */
  readonly ref: (element: HTMLElement | null) => void;
  /** After each window render (DESIGN.md §7). */
  rendered(): void;
  /** The count or the columns changed outside a render (`count` and `columns` props are followed already). */
  update(patch: IndexedPatch): void;
}

/**
 * A row, column or grid for VirtualList and VirtualGrid (UI-04). `element(index)` answers from the
 * tile pool, or null. Changes of the `count` and `columns` props go through `update()` in a layout
 * effect. The handle's calls do nothing before the node is registered.
 */
export function useFocusIndexed(
  spec: FocusIndexedProps,
  element: (index: number) => HTMLElement | null,
): FocusIndexedHandle {
  const { engine, scope, parent } = useFocusContext();
  const fullId = scopedId(scope, spec.id);
  const { type, count } = spec;
  const columns = spec.type === 'grid' ? spec.columns : undefined;
  const latest = useRef<object>(spec);
  latest.current = spec;
  const lookup = useRef(element);
  lookup.current = element;
  const container = useRef<HTMLElement | null>(null);
  const currentId = useRef(fullId);
  currentId.current = fullId;
  const registration = useRef<FocusRegistration | null>(null);
  useLayoutEffect(() => {
    container.current?.setAttribute(FOCUS_ID_ATTRIBUTE, fullId);
    const own = engine.register(liveSpec({ id: fullId, type, parent }, latest, scope), (index) =>
      index === undefined ? container.current : lookup.current(index),
    );
    registration.current = own;
    return () => {
      own.unregister();
      registration.current = null;
    };
  }, [engine, scope, parent, fullId, type]);
  useLayoutEffect(() => {
    registration.current?.update(columns === undefined ? { count } : { count, columns });
  }, [count, columns]);
  const handle = useRef<FocusIndexedHandle>({
    ref: (el) => {
      container.current = el;
      el?.setAttribute(FOCUS_ID_ATTRIBUTE, currentId.current);
    },
    rendered: () => registration.current?.rendered(),
    update: (patch) => registration.current?.update(patch),
  });
  return handle.current;
}

/** The engine and this view's scope, to call `focus()` with a local ID (OK on the rail → the grid). */
export function useFocusEngine(): {
  readonly engine: FocusEngine;
  readonly scoped: (id: string) => FocusId;
  /** The navigation entry's scope ('' outside any FocusScope). */
  readonly scope: string;
} {
  const { engine, scope } = useFocusContext();
  return useMemo(
    () => ({ engine, scope, scoped: (id: string) => scopedId(scope, id) }),
    [engine, scope],
  );
}

/** Rare: a component that must render on focus (a tab that selects after 350 ms, UX-5). */
export function useIsFocused(id: string): boolean {
  const { engine, scope } = useFocusContext();
  const fullId = scopedId(scope, id);
  const store = useMemo(
    () => derived([engine.focused], ([target]) => target?.id === fullId),
    [engine, fullId],
  );
  return useStore(store);
}

/**
 * A free zone whose layout changed for a reason the engine can't see (an error line appears under
 * a field): measures it again after the render that changed `deps`. Not on mount: the engine
 * measures a new zone by itself.
 */
export function useRelayout(zoneId: string, deps: readonly unknown[]): void {
  const { engine, scope } = useFocusContext();
  const fullId = scopedId(scope, zoneId);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    if (mounted.current) engine.relayout(fullId);
    mounted.current = true;
  }, [engine, fullId, ...deps]);
}
