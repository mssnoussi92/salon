// Test support for the focus engine specifications (engine*.test.ts): an engine with a manual
// `defer` queue and a recording logger, input events, buttons in the document, measured rectangles
// and a fake virtualiser's tile pool. Imported by tests only; nothing in the package uses it.
import {
  writable,
  type InputAction,
  type InputEvent,
  type LogFields,
  type Logger,
  type WritableStore,
} from '@salon/core/ports';
import { createFocusEngine } from './engine.ts';
import type { ElementLookup, FocusEngine, FocusTarget, WritingDirection } from './types.ts';

interface Harness {
  readonly engine: FocusEngine;
  readonly dir: WritableStore<WritingDirection>;
  /** The warnings logged, as `message` and fields. */
  readonly warnings: { readonly message: string; readonly fields?: LogFields }[];
  /** How many deferred callbacks are waiting. */
  readonly queued: () => number;
  /** Runs the deferred callbacks (one batch of free-zone measures). */
  readonly flush: () => void;
  readonly press: (action: InputAction, phase?: InputEvent['phase'], heldMs?: number) => boolean;
  readonly at: () => FocusTarget | null;
}

export function harness(start: WritingDirection = 'ltr'): Harness {
  const dir = writable<WritingDirection>(start);
  const queue: (() => void)[] = [];
  const warnings: { message: string; fields?: LogFields }[] = [];
  const ignore = (): void => undefined;
  const logger: Logger = {
    debug: ignore,
    info: ignore,
    warn: (message, fields) =>
      warnings.push(fields === undefined ? { message } : { message, fields }),
    error: ignore,
  };
  const engine = createFocusEngine({ dir, logger, defer: (fn) => queue.push(fn) });
  return {
    engine,
    dir,
    warnings,
    queued: () => queue.length,
    flush: () => {
      for (let fn = queue.shift(); fn !== undefined; fn = queue.shift()) fn();
    },
    press: (action, phase = 'down', heldMs = 0) =>
      engine.handle({ action, phase, heldMs, at: 0, source: 'keys' }),
    at: () => engine.focused.get(),
  };
}

/** A button in the document, so it can take the DOM focus. */
export function button(name: string): HTMLButtonElement {
  const element = document.createElement('button');
  element.setAttribute('name', name);
  document.body.append(element);
  return element;
}

/** Gives `element` a fixed rectangle and returns the spy that counts the reads. */
export function place(
  element: HTMLElement,
  left: number,
  top: number,
  width: number,
  height: number,
): { calls: number } {
  const reads = { calls: 0 };
  element.getBoundingClientRect = () => {
    reads.calls += 1;
    const box = { left, top, right: left + width, bottom: top + height, width, height };
    return { ...box, x: left, y: top, toJSON: () => box };
  };
  return reads;
}

/** A virtualiser's tile pool: the window [from, to) is rendered, one button per index. */
interface Pool {
  readonly lookup: ElementLookup;
  /** Every index `lookup` was asked for, in order (undefined: the container). */
  readonly asked: (number | undefined)[];
  readonly container: HTMLElement;
  render(from: number, to: number): void;
  tile(index: number): HTMLElement | null;
}

export function pool(from = 0, to = 0): Pool {
  const container = document.createElement('div');
  document.body.append(container);
  const tiles = new Map<number, HTMLElement>();
  const asked: (number | undefined)[] = [];
  const self: Pool = {
    container,
    asked,
    lookup: (index) => {
      asked.push(index);
      return index === undefined ? container : (tiles.get(index) ?? null);
    },
    render(start, end) {
      // Recycle: the same elements show the new window, as UI-04 reuses its tiles.
      const free = Array.from(tiles.values());
      tiles.clear();
      for (let i = start; i < end; i += 1) {
        const tile = free.shift() ?? document.createElement('button');
        tile.setAttribute('data-focus-index', String(i));
        container.append(tile);
        tiles.set(i, tile);
      }
      for (const unused of free) unused.remove();
    },
    tile: (index) => tiles.get(index) ?? null,
  };
  self.render(from, to);
  return self;
}

/** The elements that hold `className` in the document. */
export function ringed(className = 'is-focused'): Element[] {
  return Array.from(document.getElementsByClassName(className));
}
