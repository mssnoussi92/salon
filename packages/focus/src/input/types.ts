// The input source's own types (US-11b, US-12; DESIGN.md §13, §14). The port it implements,
// `InputSource`, and `InputEvent`, `InputMode`, `KeyMapProfile` and `BackDeliveries` are the frozen
// contracts in core/ports (input.ts).
import type {
  BackDeliveries,
  Clock,
  InputAction,
  InputEvent,
  InputMode,
  InputSource,
  UiMode,
} from '@salon/core/ports';
import type { TrapHistory } from './history-trap.ts';

/** What a key map reads of a `KeyboardEvent` (PLT-03's `KeyFacts`, the same shape). */
export interface KeyIdentity {
  readonly key: string;
  readonly keyCode: number;
}

/**
 * The device's key map as a function. Focus imports ports only (03 §3.1), so the composition root
 * passes PLT-03's lookup in: `(key) => actionForKey(platform.keyMap, key)`. A key mapped to `back`
 * is already dropped there when the profile doesn't take Back from `keydown` (BackDeliveries).
 */
export type KeyLookup = (key: KeyIdentity) => InputAction | undefined;

/**
 * One key the page received, for the Diagnostics key log (ADR-0006 §1; DIAG-10, US-52a; US-14 AC1:
 * which keys a device delivers), mapped or not. Every `down` and `up`, and the first `repeat` of
 * each press (a held key would push every older key out). Nothing pressed in a text field is
 * logged unless it is an action (a character, Backspace, Delete, a dead key, an IME's key, a
 * modifier, Tab, a shortcut are not), nor that key's repeats and key-up wherever they land, so
 * nothing typed reaches it (DESIGN.md §13). Only keys the page received: the `up` that a window
 * `blur` makes is not one. A Back the history trap caught is logged too (`delivery`), with no key,
 * so the owner's test shows how each device delivers Back (GA-3; US-12).
 */
export interface KeyLogEntry {
  /** When it came, in `Clock.monotonic()`'s time (DESIGN.md §13, "When"). */
  readonly at: number;
  readonly phase: InputEvent['phase'];
  readonly key: string;
  readonly code: string;
  readonly keyCode: number;
  /** Absent: no action (not in the map, a browser shortcut, an IME composition). */
  readonly action?: InputAction;
  /** A subscriber consumed it, or it belongs to a press consumed on its `down`: default prevented. */
  readonly consumed: boolean;
  /**
   * Not a key: a history step the trap caught (`key`, `code` empty, `keyCode` 0). With `action`
   * `back` when it became the app's Back; without, when it was the same press as a key's Back, or
   * the profile doesn't take Back from `popstate`.
   */
  readonly delivery?: 'popstate';
}

/** What `createInputSource` listens to and writes. */
export interface InputSourceOptions {
  /** Keys (`keydown`, `keyup`) and the pointer (`pointerdown`, `pointermove`, `wheel`). */
  readonly document: Pick<Document, 'addEventListener' | 'removeEventListener' | 'documentElement'>;
  /** Its `blur` ends the keys held now: their key-up never comes (a window switch). */
  readonly window?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  readonly keys: KeyLookup;
  /** `monotonic()` for `at` and `heldMs`; `after()` for the `data-key-repeat` timers. */
  readonly clock: Pick<Clock, 'monotonic' | 'after'>;
  /** The mode before any input: `INITIAL_INPUT_MODE[uiMode]`. */
  readonly mode: InputMode;
  /** Each key received (the root keeps the ring; CORE-14 persists it). */
  readonly keyLog?: (entry: KeyLogEntry) => void;
  /**
   * `window.history`: the history trap (US-12; DESIGN.md §14), whose `popstate` and `pageshow` come
   * on `window`. Absent: no trap, Back comes from keys only and the history is left alone.
   */
  readonly history?: TrapHistory;
  /**
   * Where the device's Back comes from: the key map's `backDelivery` (PLT-03). Default
   * `START_BACK_DELIVERY`. Without `popstate`, the trap's `popstate` only pushes it again; a key
   * mapped to `back` is already dropped by `keys` where `keydown` isn't listed.
   */
  readonly backDelivery?: BackDeliveries;
}

/** The web input source: the port, `exit()` for "Leave Salon?" and `dispose()` for the root. */
export interface InputSourceHandle extends InputSource {
  /**
   * The web's `Platform.exit()` (ADR-0006 §4: "going back past the trap"): back past Salon's history
   * entries to the page the tab showed before; true when the page is going. False when it can't:
   * no trap, or Salon is the tab's first page, so it steps back to Salon's first entry and lets the
   * device's next Back go to the browser (the phone leaves Chrome; the LG is UNVERIFIED, WOS-03).
   */
  exit(): boolean;
  /** Removes every listener and timer, and the two root attributes. The history stays as it is. */
  dispose(): void;
}

/**
 * The input mode before the first input, by UI mode: a TV starts on keys (the ring shows), a phone
 * on touch, a desktop on the mouse, so a mouse user sees no ring until a key is pressed (05 §2.8).
 */
export const INITIAL_INPUT_MODE: Readonly<Record<UiMode, InputMode>> = {
  tv: 'keys',
  touch: 'touch',
  desktop: 'pointer',
};
