// What the Settings feature takes and shares (UI-08; 05 §4.12). In their own file so the feature's
// entry (index.ts, in the first download) and its lazy screens share them without an import cycle.
import type { ReadableStore } from '@salon/core/ports';
import type { ScreenModule } from '../../shell/types.ts';

/**
 * The pages other items build behind a Settings row (05 §4.12), each a lazy screen chunk. Given,
 * Settings registers its route (03 §3.6) and shows its row; not given, the row is hidden (05 P6).
 */
export interface SettingsPages {
  /** Playback → Audio and subtitles (US-44a; 05 §4.12.2): `/settings/audio`. */
  readonly tracks?: () => Promise<ScreenModule>;
  /** Content → Content languages (US-63b; 05 §4.12.1, §4.17): `/settings/languages`. */
  readonly languages?: () => Promise<ScreenModule>;
  /** Diagnostics (US-52a; S18, 05 §4.13): `/diagnostics`. */
  readonly diagnostics?: () => Promise<ScreenModule>;
}

/**
 * Content → Show adult categories (US-49; PAR-02 lite): the LibraryService's switch, the
 * ContentLanguageService's value (CORE-18b), kept per provider host like the content languages.
 */
export interface SettingsAdult {
  /** On: adult categories and items show in the lists and on Home. Off by default (US-49 AC2). */
  readonly showAdult: ReadableStore<boolean>;
  /**
   * Applies at once, then stores it for the active host; a write that fails puts the old value back
   * and rejects.
   */
  setShowAdult(on: boolean): Promise<void>;
}

/** What `settingsFeature` takes from the composition root. */
export interface SettingsDeps {
  /**
   * The Accounts manager's route (US-06, `/accounts`): Accounts → Manage accounts opens it (05
   * §4.12: "Opens the Accounts manager (S07)"). Absent: the Accounts section is hidden.
   */
  readonly accounts?: string;
  /** Absent: no library service (a test's shell), and the switch is hidden. */
  readonly adult?: SettingsAdult;
  /**
   * `/version.json`'s body (FND-07), parsed as JSON: the About pane checks it field by field.
   * Default: `fetchVersionJson`, the page's own server. Tests give their own.
   */
  readonly version?: () => Promise<unknown>;
  readonly pages?: SettingsPages;
}

/** The sections of 05 §4.12, in its order. */
export type SectionId =
  'accounts' | 'playback' | 'content' | 'display' | 'data' | 'diagnostics' | 'about';

/** The rows Settings can show. A section's pane lists its rows in this order. */
export type RowId =
  | 'accounts'
  | 'tracks'
  | 'languages'
  | 'adult'
  | 'interface-language'
  | 'interface-mode'
  | 'diagnostics'
  | 'about';

export interface Section {
  readonly id: SectionId;
  readonly rows: readonly RowId[];
}

/** The app's own `/version.json` (FND-07; tools/version-json.ts). */
export interface VersionInfo {
  /** The product version, from the root package.json: `0.1.0`. */
  readonly version: string;
  /** `YYYYMMDD-HHMM-<git short sha>`, UTC. */
  readonly buildId: string;
  /** The build time, epoch ms. */
  readonly builtAt: number;
  /** A test-mode build runs on staging only (ADR-0009 §4). */
  readonly test: boolean;
}

/** The About pane's version line. */
export type VersionState =
  | { readonly s: 'loading' }
  | { readonly s: 'ready'; readonly info: VersionInfo }
  /** `retrying`: Try again is reading it; the button stays, busy, and keeps the focus. */
  | { readonly s: 'unavailable'; readonly retrying: boolean };

/** Shared by the screens of one feature instance. */
export interface SettingsShared extends SettingsDeps {
  readonly version: () => Promise<unknown>;
  /** `/version.json` once read, so the About pane doesn't ask again each time it shows. */
  known: VersionInfo | null;
}
