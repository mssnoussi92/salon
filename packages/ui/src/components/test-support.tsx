// Test support for the component kit's tests (UI-02b): the real focus engine and binding, the app
// context with a manual Clock, a translator store and an image pipeline (US-30), and a page to
// render into. Imported by tests only.
import {
  writable,
  type Clock,
  type InputAction,
  type InputEvent,
  type UiMode,
  type WritableStore,
} from '@salon/core/ports';
import { createFocusEngine, type FocusEngine } from '@salon/focus';
import { render, type ComponentChildren } from 'preact';
import { act } from 'preact/test-utils';
import { en } from '../i18n/en.ts';
import { fr } from '../i18n/fr.ts';
import type { Locale } from '../i18n/locale.ts';
import { createTranslator } from '../i18n/translator.ts';
import { createImagePipeline, type ImagePipeline } from './image-pipeline.ts';
import type { Translator } from '../i18n/types.ts';
import { AppContextProvider } from '../shell/context.ts';
import { FocusProvider, FocusScope, FocusZone } from '../shell/focus/index.ts';
import type { AppContext } from '../shell/types.ts';

/** Runs `fn` and flushes the renders and effects it scheduled. */
export const sync = (fn: () => void): void => void act(fn);

interface ManualClock extends Clock {
  /** Moves the time on and runs every timer due by then. */
  advance(ms: number): void;
  pending(): number;
}

function manualClock(): ManualClock {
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

const translatorFor = (locale: Locale): Translator =>
  createTranslator(locale, locale === 'fr' ? fr : en);

/** The scope every kit test renders in: focus IDs are `k/<local id>`. */
const SCOPE = 'k';

export interface Kit {
  readonly engine: FocusEngine;
  readonly clock: ManualClock;
  readonly translator: WritableStore<Translator>;
  /** The kit's own image pipeline: desktop sizes, the kit's clock for its timeout. */
  readonly images: ImagePipeline;
  /** The element the page renders into. */
  readonly host: HTMLElement;
  /** Renders `node` in a column zone `page`, in scope `k`; again re-renders in place. */
  show(node: ComponentChildren): void;
  /** One input event through the engine, as the input source sends it; returns `consumed`. */
  press(action: InputAction, phase?: InputEvent['phase']): boolean;
  /** Focuses a local ID (or a zone: its entry rule). */
  focus(id: string): void;
  /** The focused local ID. */
  focused(): string | undefined;
  /** The element with this local focus ID. */
  item(id: string): HTMLElement;
  unmount(): void;
}

const live: Kit[] = [];

/** Unmounts every kit the test made: `afterEach(unmountKits)`. */
export function unmountKits(): void {
  for (const k of live.splice(0)) k.unmount();
}

export function kit(locale: Locale = 'en', mode: UiMode = 'desktop'): Kit {
  const made = makeKit(locale, mode);
  live.push(made);
  return made;
}

function makeKit(locale: Locale, mode: UiMode): Kit {
  const engine = createFocusEngine({ dir: writable('ltr'), defer: () => undefined });
  const clock = manualClock();
  const translator = writable(translatorFor(locale));
  const images = createImagePipeline({ clock });
  // The mode, unless a test asks for another, is the one whose layout doesn't follow the window's size.
  const ui = { mode: writable(mode) };
  const app = { clock, i18n: { translator }, images, ui } as unknown as AppContext;
  const host = document.createElement('div');
  document.body.append(host);
  return {
    engine,
    clock,
    translator,
    images,
    host,
    show(node) {
      sync(() =>
        render(
          <AppContextProvider value={app}>
            <FocusProvider engine={engine}>
              <FocusScope scope={SCOPE}>
                <FocusZone id="page" layout="column">
                  {node}
                </FocusZone>
              </FocusScope>
            </FocusProvider>
          </AppContextProvider>,
          host,
        ),
      );
    },
    press(action, phase = 'down') {
      let consumed = false;
      sync(() => {
        consumed = engine.handle({ action, phase, heldMs: 0, at: 0, source: 'keys' });
      });
      return consumed;
    },
    focus(id) {
      sync(() => engine.focus(`${SCOPE}/${id}`));
    },
    focused() {
      const id = engine.focused.get()?.id;
      return id?.startsWith(`${SCOPE}/`) === true ? id.slice(SCOPE.length + 1) : id;
    },
    item(id) {
      const element = host.querySelector<HTMLElement>(`[data-focus-id="${SCOPE}/${id}"]`);
      if (element === null) throw new Error(`no element with the focus ID ${id}`);
      return element;
    },
    unmount() {
      sync(() => render(null, host));
      host.remove();
    },
  };
}

/**
 * A CSS Module's class name: Vitest leaves the stylesheet empty but scopes the names
 * (`_button_259eef`), so a test asks the module for the name, as the component does.
 */
export function cls(module: Readonly<Record<string, string>>, name: string): string {
  const scoped = module[name];
  if (scoped === undefined) throw new Error(`no class ${name}`);
  return scoped;
}

/** The first element under `root` with the module's class. */
export function byClass(
  root: ParentNode,
  module: Readonly<Record<string, string>>,
  name: string,
): HTMLElement | null {
  return root.querySelector<HTMLElement>(`.${cls(module, name)}`);
}

/** The text a screen reader gets from an element's subtree, with the aria-hidden parts left out. */
export function spokenText(element: Element): string {
  const parts: string[] = [];
  const walk = (node: Node): void => {
    if (node.nodeType === 3) parts.push(node.textContent ?? '');
    if (node.nodeType !== 1) return;
    const el = node as Element;
    if (el.getAttribute('aria-hidden') === 'true') return;
    const label = el.getAttribute('aria-label');
    if (label !== null && el !== element) {
      parts.push(label);
      return;
    }
    node.childNodes.forEach(walk);
  };
  walk(element);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}
