// Handing a stream to another app (03 §3.4.7; PLY-13, US-45; 04 §4.1). Contract file (CORE-01):
// a change needs an ADR. Implemented in platform-web (PLT).
import type { PlaybackSource } from './source.ts';

/**
 * iPhone → VLC (`vlc-x-callback`); CHiQ → the launcher bridge (`SalonHost.openExternal`) or an
 * `intent:` URL from a browser; desktop → copy the link into a selectable field. In the Android app
 * `android-intent` goes through its bridge (`app.openExternal`, ports/native.ts), not an address.
 * All four stay: OD-08 default; revisit after the owner's device test (G0-2, G0-3). Which kind
 * works on which route is profile data (PLT-03); a kind that doesn't is left out of that profile's
 * routes and hidden (US-45b). `copy-link` stays the second live route where hls.js may lack CORS
 * (G0-4 was open on 2 of 5 panels and unknown on the others).
 */
export const EXTERNAL_KINDS = [
  'vlc-ios',
  'android-intent',
  'launcher-bridge',
  'copy-link',
] as const;
export type ExternalKind = (typeof EXTERNAL_KINDS)[number];

/**
 * `unknown`: the platform can't tell whether the other app opened (VLC on iOS; a hint after 2 s,
 * US-45 AC1). The launcher's `no-app` (SalonHostOpenResult) becomes `failed`: US-45 AC2 hides the
 * action where it doesn't work, so the UI has nothing more to say.
 */
export type ExternalOpenResult = 'opened' | 'unknown' | 'failed';

/** What the options depend on: never a URL, so no credential is needed to draw a button. */
export interface ExternalMedia {
  readonly mode: PlaybackSource['mode'];
  readonly container: string;
}

export interface ExternalPlayerPort {
  /** Empty on LG. */
  options(media: ExternalMedia): ExternalKind[];
  /**
   * The PlaybackController releases the lease first (PLY-13). The URL goes to the other app only.
   * Never called for `copy-link`: the controller hands that link to the UI (ExternalOutcome).
   */
  open(
    kind: ExternalKind,
    source: PlaybackSource,
    meta: { readonly title: string },
  ): Promise<ExternalOpenResult>;
}
