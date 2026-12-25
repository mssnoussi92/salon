// Everything a composition root assembles for one platform (03 §3.4.7, §3.4.10, §8.2).
// Contract file (CORE-01): a change needs an ADR. Only composition roots import adapters (03 §3.1
// rule 4): `apps/web/src/main.ts` builds a Platform with `createWebPlatform()`.
import type { DeviceInfo } from './device.ts';
import type { ExternalPlayerPort } from './external.ts';
import type { HttpTransport } from './http.ts';
import type { InputSource, KeyMapProfile } from './input.ts';
import type { Lifecycle } from './lifecycle.ts';
import type { PlayerEngineFactory } from './player.ts';
import type { SecretStore } from './secrets.ts';
import type { StorageFactory } from './storage.ts';

/**
 * `web` serves the browsers; `android-apk` is the Android app, one for the TV and the phone
 * (ADR-0021); `android-launcher` (DIST-07) goes when that app replaces the owner's test app.
 */
export type PlatformId = 'web' | 'android-launcher' | 'android-apk' | 'webos-app';

export interface Platform {
  readonly id: PlatformId;
  readonly device: DeviceInfo;
  /** Chosen from data by `DeviceInfo.family`. */
  readonly keyMap: KeyMapProfile;
  readonly input: InputSource;
  readonly lifecycle: Lifecycle;
  readonly storage: StorageFactory;
  readonly secrets: SecretStore;
  readonly engines: readonly PlayerEngineFactory[];
  readonly external: ExternalPlayerPort;
  /** The transport sources use (wrapped by the RequestScheduler in the data runtime). */
  readonly http: HttpTransport;
  /** Web: same-origin `/api/v1` (404 in v0.1). The Android app: from its settings, or null (ADR-0021 §3). */
  companionBaseUrl(): string | null;
  /**
   * After "Leave Salon?" (ADR-0006 §4). Web: steps back past the history trap, through the input
   * source; the launcher: `SalonHost.exit()` (Android `finish()`); the Android app: `app.exit`
   * (ports/native.ts); webOS app: `platformBack`.
   */
  exit?(): void;
}
