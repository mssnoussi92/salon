// Test support for the virtualiser's component tests (virtual*.test.tsx; UI-04): the real focus
// engine and binding, a viewport of a set size, a stubbed ResizeObserver and requestAnimationFrame,
// a manual Clock, and a log of the layout reads and of the style and scroll writes in the order
// they happen. Imported by tests only.
import {
  writable,
  type Clock,
  type InputAction,
  type InputEvent,
  type WritableStore,
} from '@salon/core/ports';
import {
  createFocusEngine,
  type ElementLookup,
  type FocusEngine,
  type FocusNodeSpec,
  type IndexedPatch,
  type WritingDirection,
} from '@salon/focus';
import { options, render, type ComponentChildren, type ComponentType, type VNode } from 'preact';
import { act } from 'preact/test-utils';
import { vi } from 'vitest';
import { AppContextProvider } from '../shell/context.ts';
import { FocusProvider, FocusScope, FocusZone, useFocusItem } from '../shell/focus/index.ts';
import type { AppContext } from '../shell/types.ts';
import { paintedTiles, type PaintedTiles } from './painted.ts';
import type { TileControl, TileProps } from './types.ts';

/** Runs `fn` and flushes the renders and effects it scheduled. */
export const sync = (fn: () => void): void => void act(fn);

/** The getters that make the browser lay out the page (04 §7.3). */
const LAYOUT_GETTERS = [
  'clientWidth',
  'clientHeight',
  'clientTop',
  'clientLeft',
  'offsetWidth',
  'offsetHeight',
  'offsetTop',
  'offsetLeft',
  'scrollWidth',
  'scrollHeight',
  'scrollTop',
  'scrollLeft',
] as const;

/** One entry of the write log: a style or scroll write, or a computed-style read. */
export interface LogEntry {
  readonly what: string;
  readonly value: string;
  /** The style object written, or the element read or scrolled. */
  readonly on: object;
}

export interface Dom {
  /** The viewport's content box; change it, then `resize()`. */
  readonly size: { inline: number; block: number };
  /** Layout reads by name since the last `reset()`. */
  readonly reads: Map<string, number>;
  /** Style writes (`transition`, `transform`, `scrollBehavior`), scroll writes and style reads, in order. */
  readonly log: LogEntry[];
  /** `addEventListener` calls on elements: type and options. */
  readonly listeners: { readonly type: string; readonly options: unknown }[];
  /** Called on every layout read, with the getter's name. */
  onRead: ((name: string) => void) | undefined;
  /** Total layout reads since the last `reset()`. */
  readonly total: () => number;
  readonly reset: () => void;
  /** Calls every ResizeObserver's callback, as the browser does after a resize. */
  readonly resize: () => void;
  /** Runs the queued animation frames. */
  readonly frames: () => void;
  /** The frame that shows a key's move, and the next one, where the window shifts (DESIGN.md §6). */
  readonly afterMove: () => void;
  readonly queuedFrames: () => number;
  readonly restore: () => void;
}

/** Installs the stubs; `restore()` takes them out (call it in afterEach). */
export function installDom(inline = 1388, block = 1004): Dom {
  const reads = new Map<string, number>();
  const log: LogEntry[] = [];
  const undo: (() => void)[] = [];
  const observers = new Set<() => void>();
  let frames: (FrameRequestCallback | undefined)[] = [];
  const dom: Dom = {
    size: { inline, block },
    reads,
    log,
    listeners: [],
    onRead: undefined,
    total: () => Array.from(reads.values()).reduce((sum, n) => sum + n, 0),
    reset: () => {
      reads.clear();
      log.length = 0;
    },
    resize: () => sync(() => observers.forEach((notify) => notify())),
    frames: () =>
      sync(() => {
        const due = frames;
        frames = [];
        due.forEach((fn) => fn?.(0));
      }),
    afterMove: () => {
      dom.frames();
      dom.frames();
    },
    queuedFrames: () => frames.filter((fn) => fn !== undefined).length,
    restore: () => {
      undo.forEach((fn) => fn());
      vi.unstubAllGlobals();
      document.documentElement.style.fontSize = '';
      document.body.style.direction = '';
    },
  };
  const count = (name: string): void => {
    reads.set(name, (reads.get(name) ?? 0) + 1);
    dom.onRead?.(name);
  };

  // Layout getters, counted; the viewport's size; scroll offsets kept per element and logged.
  const scroll = new WeakMap<Element, { top: number; left: number }>();
  for (const name of LAYOUT_GETTERS) {
    const scrolling = name === 'scrollTop' || name === 'scrollLeft';
    Object.defineProperty(HTMLElement.prototype, name, {
      configurable: true,
      get(this: HTMLElement): number {
        count(name);
        if (name === 'clientWidth') return dom.size.inline;
        if (name === 'clientHeight') return dom.size.block;
        const at = scroll.get(this);
        if (name === 'scrollTop') return at?.top ?? 0;
        if (name === 'scrollLeft') return at?.left ?? 0;
        return 0;
      },
      ...(scrolling
        ? {
            set(this: HTMLElement, value: number): void {
              const at = scroll.get(this) ?? { top: 0, left: 0 };
              if (name === 'scrollTop') at.top = value;
              else at.left = value;
              scroll.set(this, at);
              const behavior = this.style.scrollBehavior;
              log.push({ what: `${name}@${behavior}`, value: String(value), on: this });
            },
          }
        : {}),
    });
    undo.push(() => delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name]);
  }

  const element = Element.prototype as unknown as {
    getBoundingClientRect: (this: Element) => DOMRect;
  };
  const rect = element.getBoundingClientRect;
  element.getBoundingClientRect = function (this: Element): DOMRect {
    count('getBoundingClientRect');
    return rect.call(this);
  };
  undo.push(() => {
    element.getBoundingClientRect = rect;
  });

  const computed = window.getComputedStyle.bind(window);
  vi.stubGlobal('getComputedStyle', (element: Element): CSSStyleDeclaration => {
    count('getComputedStyle');
    const what = element === document.documentElement ? 'root' : 'read';
    log.push({ what, value: '', on: element });
    return computed(element);
  });

  // Style writes, logged in order, with the style object written. happy-dom routes every write,
  // `style.transform = …` included, through the prototype's setProperty and removeProperty.
  const styleProto = Object.getPrototypeOf(document.createElement('div').style) as {
    setProperty: (this: object, name: string, value: string | null, priority?: string) => void;
    removeProperty: (this: object, name: string) => string;
  };
  const setProperty = styleProto.setProperty;
  const removeProperty = styleProto.removeProperty;
  styleProto.setProperty = function (this: object, name, value, priority) {
    if (probe !== undefined) probe(this);
    else log.push({ what: name, value: value ?? '', on: this });
    setProperty.call(this, name, value, priority);
  };
  styleProto.removeProperty = function (this: object, name) {
    log.push({ what: name, value: '', on: this });
    return removeProperty.call(this, name);
  };
  undo.push(() => {
    styleProto.setProperty = setProperty;
    styleProto.removeProperty = removeProperty;
  });

  // Listener options, from the prototype that owns addEventListener in this DOM.
  let owner = Object.getPrototypeOf(document.createElement('div')) as object | null;
  while (owner !== null && !Object.prototype.hasOwnProperty.call(owner, 'addEventListener')) {
    owner = Object.getPrototypeOf(owner) as object | null;
  }
  type Add = (
    this: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    opts?: boolean | AddEventListenerOptions,
  ) => void;
  const target = (owner ?? EventTarget.prototype) as { addEventListener: Add };
  const add = target.addEventListener;
  target.addEventListener = function (
    this: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    opts?: boolean | AddEventListenerOptions,
  ): void {
    if (this instanceof HTMLElement) dom.listeners.push({ type, options: opts });
    add.call(this, type, listener, opts);
  };
  undo.push(() => {
    target.addEventListener = add;
  });

  class FakeResizeObserver {
    private readonly notify: () => void;
    constructor(callback: () => void) {
      this.notify = callback;
    }
    observe(): void {
      observers.add(this.notify);
    }
    unobserve(): void {
      observers.delete(this.notify);
    }
    disconnect(): void {
      observers.delete(this.notify);
    }
  }
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback): number => frames.push(fn));
  vi.stubGlobal('cancelAnimationFrame', (id: number): void => {
    frames[id - 1] = undefined;
  });
  return dom;
}

/** Set while `styleTarget` finds the object an element's style writes land on. */
let probe: ((target: object) => void) | undefined;

/** The object `setProperty` sees for `element.style` (happy-dom's style is a proxy over it). */
function styleTarget(element: HTMLElement): object {
  let found: object = element.style;
  probe = (target) => {
    found = target;
  };
  try {
    element.style.setProperty('--probe', '0');
  } finally {
    probe = undefined;
  }
  element.style.removeProperty('--probe');
  return found;
}

/** The log entries of one element: its style writes, its scroll writes and its style reads. */
export function logOf(dom: Dom, element: HTMLElement): LogEntry[] {
  const style = styleTarget(element);
  return dom.log.filter(
    (entry) => (entry.on === style && entry.what !== '--probe') || entry.on === element,
  );
}

/** The track's transform writes: `instant` when written under `transition: none`, else `animated`. */
export function trackWrites(dom: Dom, element: HTMLElement): ('instant' | 'animated')[] {
  const out: ('instant' | 'animated')[] = [];
  let none = false;
  for (const entry of logOf(dom, element)) {
    if (entry.what === 'transition') none = entry.value === 'none';
    if (entry.what === 'transform') out.push(none ? 'instant' : 'animated');
  }
  return out;
}

/** The viewport's scroll writes: `instant` under `scroll-behavior: auto`, else `animated`. */
export function scrollWrites(dom: Dom, element: HTMLElement): ('instant' | 'animated')[] {
  return logOf(dom, element)
    .filter((entry) => entry.what.startsWith('scrollTop') || entry.what.startsWith('scrollLeft'))
    .map((entry) => (entry.what.endsWith('@auto') ? 'instant' : 'animated'));
}

/** Counts Preact's diffs, by component type, while `fn` runs. */
export function diffs(fn: () => void): Map<unknown, number> {
  const seen = new Map<unknown, number>();
  const hooks = options as { diffed?: (vnode: VNode) => void };
  const previous = hooks.diffed;
  hooks.diffed = (vnode: VNode) => {
    seen.set(vnode.type, (seen.get(vnode.type) ?? 0) + 1);
    previous?.(vnode);
  };
  try {
    fn();
  } finally {
    if (previous === undefined) delete hooks.diffed;
    else hooks.diffed = previous;
  }
  return seen;
}

/** A Clock the test advances: `advance(ms)` runs every timer due by then. */
function manualClock(): Clock & { advance(ms: number): void; pending(): number } {
  let now = 0;
  let timers: { at: number; fn: () => void }[] = [];
  return {
    now: () => now,
    monotonic: () => now,
    after(ms, fn) {
      const timer = { at: now + ms, fn };
      timers.push(timer);
      return () => {
        timers = timers.filter((t) => t !== timer);
      };
    },
    advance(ms) {
      now += ms;
      const due = timers.filter((t) => t.at <= now);
      timers = timers.filter((t) => t.at > now);
      sync(() => due.forEach((t) => t.fn()));
    },
    pending: () => timers.length,
  };
}

export interface Harness {
  readonly engine: FocusEngine;
  readonly dir: WritableStore<WritingDirection>;
  readonly clock: ReturnType<typeof manualClock>;
  /** Every spec registered, in order. */
  readonly registered: FocusNodeSpec[];
  /** `rendered()` calls per node ID. */
  readonly renderedCalls: Map<string, number>;
  /** `update()` calls, in order. */
  readonly updates: { readonly id: string; readonly patch: IndexedPatch }[];
  /** The element lookup each node registered with, by node ID (the latest registration). */
  readonly elements: Map<string, ElementLookup>;
  press(action: InputAction, phase?: InputEvent['phase']): boolean;
}

export function harness(): Harness {
  const dir = writable<WritingDirection>('ltr');
  const engine = createFocusEngine({ dir, defer: () => undefined });
  const registered: FocusNodeSpec[] = [];
  const renderedCalls = new Map<string, number>();
  const updates: { id: string; patch: IndexedPatch }[] = [];
  const elements = new Map<string, ElementLookup>();
  const register = engine.register.bind(engine);
  engine.register = (spec, element) => {
    registered.push(spec);
    if (element !== undefined) elements.set(spec.id, element);
    const registration = register(spec, element);
    return {
      ...registration,
      rendered: () => {
        renderedCalls.set(spec.id, (renderedCalls.get(spec.id) ?? 0) + 1);
        registration.rendered();
      },
      update: (patch) => {
        updates.push({ id: spec.id, patch });
        registration.update(patch);
      },
    };
  };
  return {
    engine,
    dir,
    clock: manualClock(),
    registered,
    renderedCalls,
    updates,
    elements,
    press(action, phase = 'down') {
      let consumed = false;
      sync(() => {
        consumed = engine.handle({ action, phase, heldMs: 0, at: 0, source: 'keys' });
      });
      return consumed;
    },
  };
}

/**
 * Time goes by, frames included; the remote repeats `held` every 50 ms, if one is held. `h`: a
 * harness, or a whole screen's (features/).
 */
export function pass(
  h: {
    press(action: InputAction, phase?: InputEvent['phase']): unknown;
    readonly clock: { advance(ms: number): void };
  },
  dom: Dom,
  ms: number,
  held?: InputAction,
): void {
  for (let gone = 0; gone < ms; gone += 25) {
    h.clock.advance(25);
    if (held !== undefined && gone % 50 === 25) h.press(held, 'repeat');
    dom.frames();
  }
}

function Button(props: { readonly id: string }): VNode {
  const ref = useFocusItem(props.id);
  return <button type="button" ref={ref} data-name={props.id} />;
}

/**
 * A screen: scope `s`, a row zone `content` with a rail button (`rail`, order 0) before the view
 * and a toolbar button (`toolbar`) in a column with it, as Movies lays them out (focus DESIGN.md §9).
 */
export function Screen(props: {
  readonly h: Harness;
  readonly children: ComponentChildren;
  /** More of the app context: the image pipeline (US-30). */
  readonly app?: Partial<AppContext>;
}): VNode {
  const app = { clock: props.h.clock, ...props.app } as unknown as AppContext;
  return (
    <AppContextProvider value={app}>
      <FocusProvider engine={props.h.engine}>
        <FocusScope scope="s">
          <FocusZone id="content" layout="row">
            <FocusZone id="side" layout="column" order={0}>
              <Button id="rail" />
            </FocusZone>
            <FocusZone id="main" layout="column" order={1}>
              <Button id="toolbar" />
              {props.children}
            </FocusZone>
          </FocusZone>
        </FocusScope>
      </FocusProvider>
    </AppContextProvider>
  );
}

let root: HTMLElement | undefined;

/** Renders into a fresh root in the document. */
export function mount(node: ComponentChildren): HTMLElement {
  root ??= document.createElement('div');
  document.body.append(root);
  const into = root;
  sync(() => render(node, into));
  return into;
}

export function unmount(): void {
  if (root === undefined) return;
  const from = root;
  sync(() => render(null, from));
  from.remove();
  root = undefined;
}

export interface Film {
  readonly id: string;
  readonly name: string;
}

export const films = (count: number, prefix = 'f'): Film[] =>
  Array.from({ length: count }, (_, index) => ({ id: `${prefix}${index}`, name: `Film ${index}` }));

/** Tile renders since the last reset. */
export const tileRenders = { count: 0 };

/** A one-control tile: a button showing the item's name. */
export function NameTile(props: TileProps<Film>): VNode {
  tileRenders.count += 1;
  return (
    <button type="button" {...props.control} data-key={props.item.id}>
      {props.item.name}
    </button>
  );
}

/** 05 §4.7's poster card, counted generously: li, button and 9 more elements (layouts.test.ts). */
export function PosterTile(props: TileProps<Film>): VNode {
  tileRenders.count += 1;
  return (
    <button type="button" {...props.control} data-key={props.item.id}>
      <div>
        <img alt="" />
      </div>
      <span>{props.item.name}</span>
      <span>{props.index}</span>
      <span>{props.index + 1}</span>
      <span>{props.item.id}</span>
      <span>{props.index * 2}</span>
      <div>
        <div />
      </div>
    </button>
  );
}

/** 05 §4.6's channel row with its star (the second control): li and 9 more elements. */
export function ChannelRow(props: TileProps<Film>): VNode {
  tileRenders.count += 1;
  const { control, second, item } = props;
  return (
    <>
      <button type="button" {...control} data-key={item.id}>
        <span>{props.index + 1}</span>
        <div>
          <img alt="" />
        </div>
        <span>{item.name}</span>
        <span>{item.id}</span>
      </button>
      {second === undefined ? null : (
        <button type="button" {...second} data-star={item.id}>
          <svg>
            <use href="#star" />
          </svg>
        </button>
      )}
    </>
  );
}

/** What a painted twin is told besides (DESIGN.md §17, §18): a held key races past it. */
export interface PaintedProps extends TileProps<Film> {
  readonly passing?: boolean;
}

/** True: the lists of these tests draw painted tiles on the TV (painted-parity.test.tsx). */
export const painting = { on: false };

const twins = new Map<unknown, PaintedTiles<Film>>();

/** Painted twins made so far: a list makes none for the rows it gets from the one before (UI-21b). */
export const twinsMade = { count: 0 };

/**
 * The painted twin of a test's tile (DESIGN.md §18): the same nodes, made once and written to through a
 * root of their own, so the same test reads both. Nothing while `painting` is off.
 */
export function twinOf(Tile: ComponentType<PaintedProps>): {
  readonly painted?: PaintedTiles<Film>;
} {
  if (!painting.on) return {};
  let twin = twins.get(Tile);
  if (twin === undefined) {
    twin = paintedTiles<Film>({
      tile(starred) {
        twinsMade.count += 1;
        const host = document.createElement('div');
        const found: { control?: HTMLElement; second?: HTMLElement } = {};
        const control = (index: number, name: 'control' | 'second'): TileControl => ({
          ref: (element) => {
            if (element !== null) found[name] = element;
          },
          tabIndex: -1,
          'data-focus-index': index,
        });
        const draw = (item: Film, index: number, passing: boolean): void =>
          render(
            <Tile
              item={item}
              index={index}
              passing={passing}
              control={control(index, 'control')}
              {...(starred
                ? { second: { ...control(index, 'second'), 'data-focus-id': 's/stars' } }
                : {})}
            />,
            host,
          );
        draw({ id: '', name: '' }, 0, false);
        const nodes = Array.from(host.children) as HTMLElement[];
        return {
          nodes,
          control: found.control ?? document.createElement('i'),
          ...(found.second === undefined ? {} : { second: found.second }),
          show: draw,
          clear: () => undefined,
        };
      },
      focus: () => ({ over: document.createElement('div'), show: () => undefined }),
    });
    twins.set(Tile, twin);
  }
  return { painted: twin };
}

export function SkeletonTile(): VNode {
  return <div data-skeleton="" />;
}

/** The list element and the viewport around it. */
export function track(host: ParentNode): HTMLElement {
  const element = host.querySelector<HTMLElement>('ul[role="list"]');
  if (element === null) throw new Error('no track');
  return element;
}

export function viewport(host: ParentNode): HTMLElement {
  const element = track(host).parentElement;
  if (element === null) throw new Error('no viewport');
  return element;
}

/**
 * The translation in an element's inline `transform`, `translate(xpx, ypx)`: a painted tile's with that of
 * the line it is in (UI-21).
 */
export function shift(element: HTMLElement): { readonly x: number; readonly y: number } {
  const match = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(element.style.transform);
  const own = match === null ? { x: 0, y: 0 } : { x: Number(match[1]), y: Number(match[2]) };
  const line = element.parentElement;
  if (line?.getAttribute('role') !== 'none') return own;
  const { x, y } = shift(line);
  return { x: own.x + x, y: own.y + y };
}

/** The tile wrappers of the pool, in DOM order. */
export function tiles(host: ParentNode): HTMLElement[] {
  return Array.from(track(host).querySelectorAll<HTMLElement>('li[aria-posinset]'));
}

/** The indexes rendered, ascending. */
export function indexes(host: ParentNode): number[] {
  return tiles(host)
    .map((li) => Number(li.getAttribute('aria-posinset')) - 1)
    .sort((a, b) => a - b);
}

/** The tile wrapper showing `index`. */
export function tileAt(host: ParentNode, index: number): HTMLElement | undefined {
  return tiles(host).find((li) => li.getAttribute('aria-posinset') === String(index + 1));
}

/** Where the line of `index` shows on screen: the tile's y plus the track's (transform model). */
export function screenY(host: ParentNode, index: number): number {
  const li = tileAt(host, index);
  if (li === undefined) throw new Error(`index ${index} is not rendered`);
  return shift(li).y + shift(track(host)).y;
}

/** The index the DOM focus shows, from `data-focus-index`. */
export function focusedIndex(): number | undefined {
  const value = document.activeElement?.getAttribute('data-focus-index');
  return value === null || value === undefined ? undefined : Number(value);
}

/** Every element in the document. */
export const pageElements = (): number => document.getElementsByTagName('*').length;

/** What an element and all in it are: tags, attributes in one order, words. For nodes used again. */
export function drawing(node: Node | null | undefined): unknown {
  if (!(node instanceof Element)) return node?.textContent;
  const attributes = [...node.attributes].map(({ name, value }) => `${name}=${value}`);
  const inside = [...node.childNodes].map(drawing).filter((words) => words !== '');
  return [node.tagName, attributes.filter((one) => !/^(class|style)=$/.test(one)).sort(), inside];
}
