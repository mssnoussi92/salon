// The `SalonHost` bridge of the DIST-07 CHiQ launcher (ADR-0009; 04 §4.2; PRD US-18 AC5; OD-04).
// **Replaced by ports/native.ts** (ADR-0021: DIST-07 was never built, the app takes its duties). This
// file and the `android-launcher` family stay until AND-02's app replaces the owner's test app, which
// sends this token and Back as Escape (CHORE-BACK-19). Nothing new is built on it.
// Contract file (CORE-01), owned by the TL (07 §7.1): the Kotlin side (`apps/android-launcher`,
// US-18d/e) and platform-web (PLT) both follow it. The launcher holds no app code and no player.
// OD-08 default; revisit after the owner's device test (G0-2, GA-3, UV-6): protocol 1 as below. The
// launcher bridges Back and the media keys (ADR-0009, 04 §4.2, US-18d): a stock Android WebView
// doesn't pass `KEYCODE_BACK` to the page (UNVERIFIED on the CHiQ), so the `android-launcher` key
// map lists `['native-event', 'keydown', 'popstate']`: `Escape` is Back there (CHORE-BACK-19). Other keys are bridged only where the WebView doesn't
// deliver them. Handing a stream to VLC through an intent (CHiQ criterion 3) is UNVERIFIED until
// the owner tries it.
import { INPUT_ACTIONS, type InputAction } from './input.ts';
import { LIFECYCLE_EVENTS, type LifecycleEvent } from './lifecycle.ts';

/** Appended to the WebView's user agent; makes `DeviceInfo.family` `android-launcher` (04 §4.2). */
export const LAUNCHER_UA_TOKEN = 'SalonLauncher/1';
/** The global the launcher injects with `addJavascriptInterface`. */
export const SALON_HOST_GLOBAL = 'SalonHost';
/**
 * The protocol this build speaks. Versions are additive: the page uses any bridge whose
 * `protocol()` is 1 or more, and calls a method only if the launcher's protocol has it. A new
 * method raises the number and never changes an older one, so a web deploy never cuts off an
 * installed launcher (which only adb can replace); a breaking change takes a new global name.
 */
export const SALON_HOST_PROTOCOL = 1;
/**
 * The DOM event the launcher dispatches on `window` (through `evaluateJavascript`) for native
 * events: a CustomEvent whose `detail` is a SalonHostEvent as a JSON string.
 */
export const SALON_HOST_EVENT = 'salonhost';

export const SALON_HOST_OPEN_RESULTS = ['opened', 'no-app', 'failed'] as const;
/** `no-app`: no app takes the stream (the UI suggests installing VLC). */
export type SalonHostOpenResult = (typeof SALON_HOST_OPEN_RESULTS)[number];

/**
 * `window.SalonHost` as Android's `addJavascriptInterface` exposes it: synchronous, strings,
 * numbers and booleans only. It answers only while the main frame is on the stored Salon origin
 * (US-18 AC5); elsewhere it is absent or every call throws. platform-web wraps it; nothing else
 * touches it.
 */
export interface SalonHost {
  /** {@link SALON_HOST_PROTOCOL} of the launcher. */
  protocol(): number;
  /** A SalonHostInfo as JSON. */
  info(): string;
  /**
   * Hand a stream to another app (an `ACTION_VIEW` intent; PLY-13, US-45b). The URL holds the
   * credentials: the launcher never logs (Logcat) or stores it. Returns a SalonHostOpenResult.
   */
  openExternal(url: string, mimeType: string, title: string): string;
  /** Leave the launcher: `Platform.exit()` after "Leave Salon?" (ADR-0006 §4). */
  exit(): void;
}

export interface SalonHostInfo {
  readonly protocol: number;
  /** The launcher's `versionName`. */
  readonly versionName: string;
  /** Android API level. */
  readonly sdkInt: number;
  /** The system WebView's version, when the launcher can read it (G0-2 reads the user agent). */
  readonly webView?: string;
}

/** A held key repeats as `repeat` (Android's `ACTION_DOWN` with a repeat count), as InputEvent does. */
export const SALON_HOST_KEY_PHASES = ['down', 'repeat', 'up'] as const;
export type SalonHostKeyPhase = (typeof SALON_HOST_KEY_PHASES)[number];

/**
 * Native events. Any `InputAction` may be bridged; which ones the launcher sends is its own data
 * (US-18d), OD-08 default; revisit after the owner's device test. The launcher sends the lifecycle
 * `hidden` before it calls `WebView.onPause()` or `pauseTimers()`, so the page can stop the stream
 * within 2 s (US-47 AC1).
 */
export type SalonHostEvent =
  | { readonly type: 'key'; readonly action: InputAction; readonly phase: SalonHostKeyPhase }
  | { readonly type: 'lifecycle'; readonly event: LifecycleEvent };

const isRecord = (value: unknown): value is object => typeof value === 'object' && value !== null;
const field = (value: object, key: string): unknown => Reflect.get(value, key);
const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);

function parseJson(text: unknown): unknown {
  if (typeof text !== 'string') return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** True when the user agent carries the launcher's token. */
export function isLauncherUserAgent(userAgent: string): boolean {
  return userAgent.split(' ').includes(LAUNCHER_UA_TOKEN);
}

/** Validates what `SalonHost.info()` returned; null for anything malformed or a protocol below 1. */
export function parseSalonHostInfo(json: unknown): SalonHostInfo | null {
  const v = parseJson(json);
  if (!isRecord(v)) return null;
  const protocol = field(v, 'protocol');
  const versionName = field(v, 'versionName');
  const sdkInt = field(v, 'sdkInt');
  const webView = field(v, 'webView');
  if (typeof protocol !== 'number' || !Number.isInteger(protocol) || protocol < 1) return null;
  if (typeof versionName !== 'string' || typeof sdkInt !== 'number' || !Number.isInteger(sdkInt)) {
    return null;
  }
  if (webView !== undefined && typeof webView !== 'string') return null;
  return webView === undefined
    ? { protocol, versionName, sdkInt }
    : { protocol, versionName, sdkInt, webView };
}

/** Validates a `salonhost` event's `detail`; null for anything malformed or unknown. */
export function parseSalonHostEvent(detail: unknown): SalonHostEvent | null {
  const v = parseJson(detail);
  if (!isRecord(v)) return null;
  const type = field(v, 'type');
  if (type === 'key') {
    const action = field(v, 'action');
    const phase = field(v, 'phase');
    if (!isOneOf(INPUT_ACTIONS, action) || !isOneOf(SALON_HOST_KEY_PHASES, phase)) return null;
    return { type, action, phase };
  }
  if (type === 'lifecycle') {
    const event = field(v, 'event');
    return isOneOf(LIFECYCLE_EVENTS, event) ? { type, event } : null;
  }
  return null;
}

/** Validates `SalonHost.openExternal()`'s return; anything unexpected counts as `failed`. */
export function parseSalonHostOpenResult(value: unknown): SalonHostOpenResult {
  return isOneOf(SALON_HOST_OPEN_RESULTS, value) ? value : 'failed';
}
