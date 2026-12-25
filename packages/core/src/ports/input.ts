// Input actions, key maps and the input source (03 §3.4.6, §3.6; ADR-0006 §1, §4; 05 §5.2).
// Contract file (CORE-01): a change needs an ADR. In ports rather than in `packages/focus`
// because `Platform` (here) names them and focus may import ports only (03 §3.1). The focus
// engine's own types (FocusEngine, FocusNodeSpec) are FE-1's, in its design PR (US-11a).
import type { DeviceFamily } from './device.ts';
import type { ReadableStore, Unsubscribe } from './store.ts';

export const INPUT_ACTIONS = [
  'up',
  'down',
  'left',
  'right',
  'ok',
  'back',
  'menu',
  'playPause',
  'play',
  'pause',
  'stop',
  'fastForward',
  'rewind',
  'channelUp',
  'channelDown',
  'red',
  'green',
  'yellow',
  'blue',
  'digit0',
  'digit1',
  'digit2',
  'digit3',
  'digit4',
  'digit5',
  'digit6',
  'digit7',
  'digit8',
  'digit9',
] as const;
/** The closed set of semantic actions every raw key becomes (ADR-0006 §1). */
export type InputAction = (typeof INPUT_ACTIONS)[number];

/**
 * The ways Back can reach the page (05 §6.1: "as a key, as a history change, or both"): a history
 * step caught by the trap (`popstate`), a key that `KeyMapProfile.keys` maps to `back` (`keydown`:
 * `kc:461` on the LG, Escape on desktop), or an app's bridge (`native-event`: the `back` message of the
 * Android app, ports/native.ts; SalonHost). The Android app takes it that way only, and its input
 * source has no history trap (ADR-0006 §4, ADR-0021 §6).
 */
export const BACK_DELIVERIES = ['popstate', 'keydown', 'native-event'] as const;
export type BackDelivery = (typeof BACK_DELIVERIES)[number];

/**
 * The ways a profile takes Back from: one or more, each once. A way the profile doesn't list never
 * gives `back` (a `popstate` then only re-arms the trap; a key mapped to `back` is dropped). One
 * press is one `back` however many listed ways carry it: the input source emits on the first
 * delivery of a press and absorbs a later delivery of the same press on another way, such as the
 * `popstate` a TV browser may add after key 461 (an absorbed `popstate` still re-arms the trap).
 * It pairs them by press, not by a fixed short window: after a key-delivered `back` it absorbs the
 * first `popstate` until the next key press or a generous timeout, so a slow TV can't turn one
 * press into two (US-11b, US-12; on the LG UNVERIFIED). OD-08 default; revisit after the owner's
 * device test (GA-3, G0-1, G0-2, UV-2, UV-6).
 */
export type BackDeliveries = readonly [BackDelivery, ...BackDelivery[]];

/**
 * OD-08 default; revisit after the owner's device test (GA-3). The history trap (ADR-0006 §4), plus
 * the keys a profile maps to `back` (`kc:461` on the LG: GT-4 shows the key path, the LG itself is
 * UNVERIFIED; Escape on desktop). A launcher profile adds `native-event` if its WebView doesn't
 * deliver Back itself (G0-2).
 */
export const START_BACK_DELIVERY: BackDeliveries = ['popstate', 'keydown'];

/** DATA, one per platform profile (PLT-03, `dataVersion`). */
export interface KeyMapProfile {
  /** 'lg-webos-browser', 'android-launcher', 'desktop-chromium', ... */
  readonly id: string;
  /** As `CapabilityProfile.match`: the first profile that matches `DeviceInfo` is used. */
  readonly match: {
    readonly family: DeviceFamily;
    readonly minEngine?: number;
    readonly maxEngine?: number;
  };
  /**
   * Looked up by `KeyboardEvent.key`; if that misses, by `kc:<keyCode>` (e.g. `kc:461`). `''` and
   * `'Unidentified'` are never keys of the map (webOS often reports them; GT-4 saw `''` for 461).
   */
  readonly keys: Readonly<Record<string, InputAction>>;
  readonly backDelivery: BackDeliveries;
}

export interface KeyMapTable {
  /** Shown in Diagnostics; bumped with evidence on every change (07 §8.2). */
  readonly dataVersion: number;
  readonly profiles: readonly KeyMapProfile[];
}

export type InputMode = 'keys' | 'pointer' | 'touch';

export interface InputEvent {
  readonly action: InputAction;
  readonly phase: 'down' | 'repeat' | 'up';
  /** How long the key has been held, for faster scrolling (NAV-06). */
  readonly heldMs: number;
  /** Clock.monotonic() at the event. */
  readonly at: number;
  readonly source: InputMode;
  /** For the Diagnostics key log (DIAG-05) only. */
  readonly raw?: { readonly key: string; readonly code: string; readonly keyCode: number };
}

/**
 * A Back press gives one `back`, however many of the profile's ways carry it (BackDeliveries).
 * The input source owns the history trap (ADR-0006 §4): it pushes and re-arms it, the router only
 * calls `replaceState` and never listens to `popstate` or `hashchange`, and "Leave Salon?" leaves
 * through `Platform.exit()`, so nothing else calls `history.back()`. A consumed event has its
 * platform default prevented; an unconsumed one keeps it. A `back` from `popstate` or the launcher
 * bridge arrives as one `down` with no `up`, so handlers act on `down`.
 */
export interface InputSource {
  /** Return true to consume the event; later subscribers don't see it. */
  subscribe(listener: (event: InputEvent) => boolean | void): Unsubscribe;
  /** The Magic Remote switches between pointer and keys (US-13). */
  readonly mode: ReadableStore<InputMode>;
}
