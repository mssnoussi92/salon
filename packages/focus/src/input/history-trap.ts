// The history trap (US-12; ADR-0006 §4; 03 §3.6; DESIGN.md §14). The frozen port (ports/input.ts)
// gives it to the input source: the router only ever calls `replaceState`. Salon keeps its own
// screen stack and adds at most one entry to the browser's history, the trap, above its own entry
// (the base). The browser's Back button, Alt+←, the Android back gesture and a TV browser's history
// Back step from the trap down to the base: that is a `popstate`, which pushes the trap again and
// becomes the app's `back`, so the page never leaves on a Back and a screen can consume one.
//
// Chrome skips, on Back, an entry a page pushed before the user ever touched it (the history
// manipulation intervention): the trap goes in at the first input, and every later push (in
// `popstate`) comes after one (UNVERIFIED on the TVs and in the launcher WebView, GA-3).

/** What the trap uses of `window.history`. */
export type TrapHistory = Pick<History, 'state' | 'length' | 'pushState' | 'replaceState' | 'go'>;

/**
 * The mark on Salon's history entries: the base and the trap above it. `depth` counts Salon's own
 * entries in the tab up to and including this one: a reload on the trap makes it a base with a
 * base below it from the page before, and Leave steps back past all of them. No URL, no ID.
 */
interface Mark {
  readonly salon: 'base' | 'trap';
  readonly depth: number;
}

/** The mark in a history state; null for any other state (none, or not Salon's). */
export function markOf(state: unknown): Mark | null {
  if (typeof state !== 'object' || state === null) return null;
  const salon: unknown = Reflect.get(state, 'salon');
  const depth: unknown = Reflect.get(state, 'depth');
  if (salon !== 'base' && salon !== 'trap') return null;
  if (typeof depth !== 'number' || !Number.isInteger(depth) || depth < 1) return null;
  return { salon, depth };
}

export interface HistoryTrap {
  /** A user input came: pushes the trap if it isn't there. */
  arm(): void;
  /**
   * After a `popstate`: true when the browser went back from the trap to the base, and the trap is
   * pushed again; false for a Forward onto the trap, a step Leave asked for, or an entry not
   * Salon's (a fragment typed into the address bar: the next input pushes a trap above it).
   */
  popped(state: unknown): boolean;
  /** After `pageshow` (the back-forward cache brought the page back): the trap reads the entry again. */
  shown(): void;
  /**
   * Leave ("Leave Salon?"): back past Salon's entries to the page before (true: the page is going).
   * When Salon opened the tab, back to Salon's first entry instead, with Back let go (false).
   */
  exit(): boolean;
  /** Leave stepped back to Salon's first entry: the device's next Back is the browser's. */
  readonly released: boolean;
}

export function createHistoryTrap(history: TrapHistory): HistoryTrap {
  // This entry is the base. A reload keeps the entry and its state: on the trap, the entry becomes
  // the base (the one below it belongs to the page before the reload: going back to it would load
  // the app again), and the next input pushes a trap above it.
  const start = markOf(history.state);
  /** The base's depth: the trap above it is `depth + 1`. */
  let depth = start?.depth ?? 1;
  history.replaceState({ salon: 'base', depth }, '');
  let armed = false;
  let released = false;
  /** Leave's step is under way: to another page (`out`) or to Salon's first entry (`first`). */
  let leaving: 'out' | 'first' | undefined;

  const push = (): void => {
    try {
      // No URL: the trap keeps the address; the router writes it with `replaceState`.
      history.pushState({ salon: 'trap', depth: depth + 1 }, '');
      armed = true;
    } catch {
      // Refused (Safari limits how often a page may push): this Back still counts; the next one is
      // the browser's, until an input pushes the trap again.
      armed = false;
    }
  };

  return {
    get released() {
      return released;
    },

    arm() {
      if (armed) return;
      // An input after Leave: the user stayed.
      released = false;
      leaving = undefined;
      push();
    },

    popped(state) {
      if (leaving === 'out') return false;
      const mark = markOf(state);
      if (mark?.salon === 'trap') {
        // Forward onto the trap (after Leave let go of Back): it holds again.
        depth = mark.depth - 1;
        armed = true;
        released = false;
        leaving = undefined;
        return false;
      }
      armed = false;
      if (mark === null) return false;
      depth = mark.depth;
      if (leaving === 'first') {
        leaving = undefined;
        released = true;
        return false;
      }
      push();
      return true;
    },

    shown() {
      leaving = undefined;
      const mark = markOf(history.state);
      armed = mark?.salon === 'trap';
      if (mark !== null) depth = armed ? mark.depth - 1 : mark.depth;
    },

    exit() {
      // Leave is pressed: an input, so the trap is there; if the browser refused it, nothing to do.
      if (!armed) return false;
      const trap = depth + 1;
      // The trap is the last entry (a push drops the entries after it): `trap` entries are Salon's,
      // and any before them are the pages the tab showed before Salon.
      if (history.length > trap) {
        leaving = 'out';
        history.go(-trap);
        return true;
      }
      leaving = 'first';
      history.go(1 - trap);
      return false;
    },
  };
}
