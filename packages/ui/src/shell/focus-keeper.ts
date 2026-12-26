// The shell's focus keepers (ADR-0006 §2; 05 §5.3 rules 1 and 9: one focus, always, and the DOM
// focus follows it). `engineFocusKeeper` is the app's (WSK-01): a screen's focus is the focus
// engine's (US-11a), saved as a snapshot of its navigation entry's scope and given back by key on
// Back (US-11 AC2); what the engine doesn't know (a dialog's plain buttons) falls back to the DOM.
import { FOCUS_ID_ATTRIBUTE, type FocusEngine, type FocusSnapshot } from '@salon/focus';
import type { FocusKeeper } from './types.ts';

/**
 * What can take the focus, in document order, when a container has no `[data-autofocus]`. Links
 * only by `a[href]`: an icon's `<use href>` (UI-02a) has an href too and can't take the focus.
 */
const FOCUSABLE = [
  'button:not([disabled])',
  'a[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/** On a screen's container: the ID of the screen's FocusScope (the navigation entry's scope). */
export const SCOPE_ATTRIBUTE = 'data-focus-scope';

/**
 * In a screen, on any element of its own: where its first focus goes instead of its entry rule, a focus ID
 * without the scope. A laptop's film page says `wall/keys`: they stand on the wall, which the frame draws
 * after the screen.
 */
export const ENTER_ATTRIBUTE = 'data-focus-enter';

/**
 * `save()` is the focused element. `restore()` works while that element is still in the document
 * (a dialog's opener). The focus never scrolls the page: the engine scrolls.
 */
export function domFocusKeeper(doc: Document): FocusKeeper {
  const focusOn = (element: HTMLElement): boolean => {
    element.focus({ preventScroll: true });
    return doc.activeElement === element;
  };
  return {
    save() {
      const active = doc.activeElement;
      return active instanceof HTMLElement && active !== doc.body ? active : undefined;
    },
    restore: (saved, options) =>
      options?.memoryOnly !== true &&
      saved instanceof HTMLElement &&
      saved.isConnected &&
      focusOn(saved),
    enter(container) {
      focusOn(
        container.querySelector<HTMLElement>('[data-autofocus]') ??
          container.querySelector<HTMLElement>(FOCUSABLE) ??
          container,
      );
    },
  };
}

/** A screen's saved focus: the engine's snapshot of its scope. */
interface ScopeFocus {
  readonly scope: FocusSnapshot;
}

const isScopeFocus = (saved: unknown): saved is ScopeFocus =>
  typeof saved === 'object' && saved !== null && 'scope' in saved;

/** `s3/grid` → `s3`; an ID outside any scope (a dialog's) has none. */
function scopeOf(id: string): string | undefined {
  const slash = id.indexOf('/');
  return slash > 0 ? id.slice(0, slash) : undefined;
}

/**
 * The focus engine's keeper. `save()` snapshots the scope the engine's focus is in (memory
 * included, so a remounted grid starts on its remembered window); `save(scope)`, a screen's, when
 * the focus is on the header's tabs (UI-07): the screen's memory, no focus, so Back gives the
 * screen its remembered item and never a header tab. `restore()` hands it back and the engine
 * focuses the saved item, by key, once its node registers (the memory alone with `memoryOnly`);
 * `enter()` focuses a screen's scope by its entry rule, and while nothing in it can take the focus
 * yet (a list still loading) the container or its first plain control holds the DOM focus (05 §5.3
 * rule 1), or what the screen names with `data-focus-enter`; `forget()` drops a closed entry's memory.
 */
export function engineFocusKeeper(engine: FocusEngine, doc: Document): FocusKeeper {
  const dom = domFocusKeeper(doc);
  const inScope = (scope: string): boolean => {
    const id = engine.focused.get()?.id;
    return id !== undefined && scopeOf(id) === scope;
  };
  return {
    save(scope) {
      const id = engine.focused.get()?.id;
      const own = id === undefined ? undefined : scopeOf(id);
      // The engine's focus is in another scope (the header): the screen's memory, focused null.
      const kept = scope !== undefined && own !== undefined ? scope : own;
      if (kept !== undefined) return { scope: engine.snapshot(kept) } satisfies ScopeFocus;
      return dom.save();
    },
    restore(saved, options) {
      if (!isScopeFocus(saved)) return dom.restore(saved, options);
      if (options?.memoryOnly === true) {
        engine.restore({ ...saved.scope, focused: null });
        return false;
      }
      engine.restore(saved.scope);
      return saved.scope.focused !== null;
    },
    enter(container) {
      const scope = container.getAttribute(SCOPE_ATTRIBUTE);
      if (scope !== null) {
        const first = container
          .querySelector(`[${ENTER_ATTRIBUTE}]`)
          ?.getAttribute(ENTER_ATTRIBUTE);
        if (first !== null && first !== undefined) {
          // It may not be there yet: the engine's focus waits for it, the DOM focus in the container.
          engine.focus(`${scope}/${first}`);
          if (!inScope(scope)) container.focus({ preventScroll: true });
          return;
        }
        engine.focus(scope);
        if (inScope(scope)) return;
        // Nothing the engine can focus yet: its focus waits, the DOM focus stays in the container.
        dom.enter(container);
        return;
      }
      // A dialog whose panel is the engine's (a Dialog, a Sheet, an OptionsMenu: a trap): the
      // engine entered it by the trap's own rule when it registered, on its defaultChild (the
      // chosen option, the selected row, the safe action), or waits for that node (a list still
      // rendering). The first control in the document (a Sheet's ✕) must not take it (UI-06a).
      if (container.querySelector(`[${FOCUS_ID_ATTRIBUTE}]`) !== null) {
        const active = doc.activeElement;
        if (active !== container && active !== null && container.contains(active)) return;
        // The engine still waits: the container holds the DOM focus, inside the modal, meanwhile.
        container.focus({ preventScroll: true });
        return;
      }
      dom.enter(container);
    },
    forget(scope) {
      engine.forget(scope);
    },
  };
}
