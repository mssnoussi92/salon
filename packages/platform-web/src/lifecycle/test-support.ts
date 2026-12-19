// Page visibility for the browser-mode tests (PLY-01e). The test page can't really be hidden:
// CDP's `Page.setWebLifecycleState` answers, but no `visibilitychange` or `freeze` reaches the
// test's frame (tried in Vitest's Chromium, 2026-12-10). So a test overrides `visibilityState` on
// the real document and dispatches the browser's own events on the real document and window; the
// adapter, the controller, the engines and the mock provider all run for real. Imported by tests
// only.

export interface PageVisibility {
  /** `visibilityState` becomes `hidden`, then `visibilitychange`. */
  hide(): void;
  /** `visibilityState` becomes `visible`, then `visibilitychange`. */
  show(): void;
  /** `visibilityState` without an event (a page that loads hidden). */
  set(state: DocumentVisibilityState): void;
  /** `pagehide`, as when the page is left or put in the back/forward cache (`persisted`). */
  pagehide(persisted?: boolean): void;
  /** `pageshow`: `persisted` when the page comes back from the back/forward cache. */
  pageshow(persisted: boolean): void;
  /** `freeze` or `resume` (Page Lifecycle, Chromium). */
  dispatch(type: 'freeze' | 'resume'): void;
  /** Removes the override: the document's own `visibilityState` again. */
  restore(): void;
}

export function pageVisibility(doc: Document = document, win: Window = window): PageVisibility {
  let state: DocumentVisibilityState = doc.visibilityState;
  Object.defineProperty(doc, 'visibilityState', { configurable: true, get: () => state });
  const change = (next: DocumentVisibilityState): void => {
    state = next;
    doc.dispatchEvent(new Event('visibilitychange'));
  };
  return {
    hide: () => change('hidden'),
    show: () => change('visible'),
    set(next) {
      state = next;
    },
    pagehide(persisted = false) {
      win.dispatchEvent(new PageTransitionEvent('pagehide', { persisted }));
    },
    pageshow(persisted) {
      win.dispatchEvent(new PageTransitionEvent('pageshow', { persisted }));
    },
    dispatch(type) {
      doc.dispatchEvent(new Event(type));
    },
    restore() {
      Reflect.deleteProperty(doc, 'visibilityState');
    },
  };
}
