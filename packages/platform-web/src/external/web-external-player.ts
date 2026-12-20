// The web ExternalPlayerPort (03 §3.4.7; PLY-13, US-45; core/app/playback DESIGN.md §11): which
// other apps this device offers for an item, and handing a stream to one. Which kind works on
// which route is profile data (PLT-03): `options` lists the external routes of the profile's rule
// for the item (its mode and container; no URL, so a page can draw its buttons) that this platform
// implements, in the rule's order, once each.
// - `copy-link` (desktop, US-45a): the controller gives the link to the UI, which shows it in a
//   field to select (no Clipboard API, ADR-0013), so `open` is never called for it.
// - `android-intent` (US-45d): a Chrome-based browser on Android (the Fold 4: `android-browser`;
//   a TV's browser: `android-tv-browser`) goes to the stream's `intent:` URL (./intent-url.ts),
//   and Android offers it to a video player. Only from the user's tap: Chrome blocks an intent
//   navigation once the page has lost the tap's activation (5 s), so `open` answers `failed`
//   then instead of going. The page can't tell whether an app took it; if the page is hidden
//   within 2 s (the other app in front) it says `opened`, otherwise `unknown`, and the screen
//   shows the "install a video player" hint (US-45 AC1). Where no app takes it, Chrome comes back
//   to Salon's page (the fallback), never to the stream URL.
// - `vlc-ios` (US-45c) and the CHiQ's `launcher-bridge` (US-45b) are not here yet, nor
//   `android-intent` in the APK's WebView (DIST-01, Later: an `intent:` URL works there only if
//   the app handles it): a device whose rules list only those is offered nothing, and the screens
//   say what the table means instead (US-28's badge).
// The stream URL goes to the browser's navigation only: never logged, stored or put in a route
// (AGENTS.md rule 12; lint `salon/no-raw-stream-url-log`).
import { selectRule } from '@salon/core/capabilities';
import type {
  CapabilityProfile,
  Clock,
  DeviceFamily,
  ExternalKind,
  ExternalOpenResult,
  ExternalPlayerPort,
  Lifecycle,
} from '@salon/core/ports';
import { intentUrlOf } from './intent-url.ts';

/** How long the page waits to see the other app come to the front before the hint (US-45 AC1). */
export const HINT_AFTER_MS = 2000;

/** The kinds this platform can hand a stream to on every device whose rules list them. */
const IMPLEMENTED: readonly ExternalKind[] = ['copy-link'];

/** The families whose browser understands Chrome's `intent:` URLs (Chromium on Android). */
const INTENT_FAMILIES: readonly DeviceFamily[] = ['android-browser', 'android-tv-browser'];

/** What `open` needs of the page: where it is, whether it has the user's tap, and leaving it. */
export interface ExternalPage {
  /** Salon's page as it is now (its route never holds a credential): the intent's fallback. */
  here(): string;
  /**
   * Whether the page still has the activation of the user's tap (`navigator.userActivation`);
   * undefined where the browser doesn't say.
   */
  activated(): boolean | undefined;
  /** Navigates the page to `url`: the browser hands it to an app or goes to its fallback. */
  go(url: string): void;
}

/** The browser's page: `location` and `navigator.userActivation`, read by feature check. */
export function browserPage(): ExternalPage {
  return {
    here() {
      const { origin, pathname, search, hash } = window.location;
      return `${origin}${pathname}${search}${hash}`;
    },
    activated() {
      const activation: unknown = Reflect.get(navigator, 'userActivation');
      if (typeof activation !== 'object' || activation === null) return undefined;
      const active: unknown = Reflect.get(activation, 'isActive');
      return typeof active === 'boolean' ? active : undefined;
    },
    go(url) {
      window.location.assign(url);
    },
  };
}

export interface WebExternalPlayerDeps {
  /** This device's capability profile (`capabilityProfileFor`). */
  readonly profile: CapabilityProfile;
  /** `DeviceInfo.engine.major`, for the rules' engine ranges. */
  readonly engineMajor: number;
  /** The 2-s wait before `unknown`. */
  readonly clock: Clock;
  /** `hidden`: the other app came to the front. */
  readonly lifecycle: Lifecycle;
  /** Default: the browser's page. */
  readonly page?: ExternalPage;
}

/** Waits up to HINT_AFTER_MS for the page to be hidden: `opened`, else `unknown`. */
function watchHidden(
  clock: Clock,
  lifecycle: Lifecycle,
): {
  readonly result: Promise<ExternalOpenResult>;
  /** `go` failed: nothing left the page. */
  readonly fail: () => void;
} {
  let settle: (result: ExternalOpenResult) => void = () => undefined;
  const result = new Promise<ExternalOpenResult>((resolve) => {
    settle = resolve;
  });
  let done = false;
  const finish = (answer: ExternalOpenResult): void => {
    if (done) return;
    done = true;
    stopHidden();
    stopTimer();
    settle(answer);
  };
  const stopHidden = lifecycle.on('hidden', () => finish('opened'));
  const stopTimer = clock.after(HINT_AFTER_MS, () => finish('unknown'));
  return { result, fail: () => finish('failed') };
}

export function createWebExternalPlayer(deps: WebExternalPlayerDeps): ExternalPlayerPort {
  const { profile, engineMajor, clock, lifecycle } = deps;
  const page = deps.page ?? browserPage();
  const implemented: readonly ExternalKind[] = INTENT_FAMILIES.includes(profile.match.family)
    ? [...IMPLEMENTED, 'android-intent']
    : IMPLEMENTED;
  return {
    options(media) {
      const rule = selectRule(
        profile,
        { mode: media.mode, container: media.container },
        engineMajor,
      );
      const kinds: ExternalKind[] = [];
      for (const route of rule?.routes ?? []) {
        if (
          route.via === 'external' &&
          implemented.includes(route.external) &&
          !kinds.includes(route.external)
        ) {
          kinds.push(route.external);
        }
      }
      return kinds;
    },
    // Never called for `copy-link` (the port's contract).
    open(kind, source, meta) {
      if (kind !== 'android-intent' || !implemented.includes(kind)) {
        return Promise.resolve('failed');
      }
      const url = intentUrlOf(source, { title: meta.title, fallback: page.here() });
      // Without the tap's activation Chrome blocks the navigation: Try again is a new tap.
      if (url === null || page.activated() === false) return Promise.resolve('failed');
      // Watching first: the other app may come to the front before `go` returns.
      const watch = watchHidden(clock, lifecycle);
      try {
        page.go(url);
      } catch {
        watch.fail();
      }
      return watch.result;
    },
  };
}
