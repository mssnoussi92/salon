// What the Settings feature takes and shares (UI-08; 05 §4.12). In their own file so the feature's
// entry (index.ts, in the first download) and its lazy screens share them without an import cycle.
import type {
  AccountsView,
  BackupService,
  GroupedLiveSetting,
  OtherSources,
} from '@salon/core/app';
import type { AppError, SalonCategoryId, SalonChoices } from '@salon/core/domain';
import type { ReadableStore, WritableStore } from '@salon/core/ports';
import type { ScreenModule } from '../../shell/types.ts';
import type { SavedAccounts } from '../accounts/types.ts';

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
  /** Accounts → Home server (AND-03; 05 §4.12.5), the Android app's: `/settings/server`. */
  readonly homeserver?: () => Promise<ScreenModule>;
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

/** What Salon opens on: Home, or the channel watched last with Home under it. */
export type StartScreen = 'home' | 'last-channel';

/** Playback → When Salon opens (PERS-05, J14; 05 §4.12): this device's `start.screen`, Home by default. */
export interface SettingsStart {
  readonly value: ReadableStore<StartScreen>;
  /** Kept for the next start; a write that fails puts the old choice back and rejects. */
  set(next: StartScreen): Promise<void>;
}

/**
 * Playback → Autoplay next episode (US-35 AC2; 05 §4.12): a switch of this device
 * (`playback.autoplayNext`), on by default. The player follows the same store.
 */
export interface SettingsAutoplay {
  readonly on: ReadableStore<boolean>;
  /** Applies at once, then stores it; a write that fails puts the old value back and rejects. */
  set(on: boolean): Promise<void>;
}

/**
 * Playback → When a stream fails (US-66; ADR-0020 §3.1, 05 §4.12.4): the other-sources policy's
 * device setting (PLY-28, `playback.otherSources`): Switch automatically (the default), Ask me or
 * Do nothing. The group shows with two or more saved accounts (US-66 AC1, AC3).
 */
export interface SettingsOtherSources {
  /**
   * The policy's own store and setter: the choice applies at once, then is stored on this device;
   * a write that fails puts the old choice back and rejects.
   */
  readonly setting: Pick<OtherSources, 'mode' | 'setMode'>;
  /** Every saved account (OD-11), read when Settings opens: two or more show the group. */
  readonly accounts: Pick<SavedAccounts, 'list'>;
}

/**
 * Accounts → Live TV from every account (US-66 AC2, US-67; ADR-0020 §4.1, 05 §4.12.4): CORE-19d's
 * device setting (`live.allAccounts`), on by default. The row shows with two or more saved
 * accounts (US-66 AC3); it acts under All accounts only, and its help line says so otherwise.
 */
export interface SettingsLiveTogether {
  /**
   * The setting and its setter: applies at once, then is stored on this device; a write that fails
   * puts the old value back and rejects.
   */
  readonly setting: Pick<GroupedLiveSetting, 'setting' | 'setSetting'>;
  /** The chooser's view (US-69): with one account chosen, the switch changes nothing on screen. */
  readonly view: Pick<AccountsView, 'view'>;
  /** Every saved account (OD-11), read when Settings opens: two or more show the row. */
  readonly accounts: Pick<SavedAccounts, 'list'>;
}

/**
 * Content → Hidden from Salon's categories (US-72 AC12; ADR-0024 §7): the entries that the household took
 * off the lists. The row shows with one or more, counted when Settings opens.
 */
export interface SettingsSalon {
  readonly value: ReadableStore<Pick<SalonChoices, 'hidden'>>;
  /** Applies at once, then stores it; a write that fails puts it back and rejects. */
  show(id: SalonCategoryId): Promise<void>;
}

/**
 * Data and privacy (US-53, SET-04; 05 §4.12): what the root does for each row. Each action stops
 * playback first, so nothing is left playing and no stream is held (AGENTS.md rule 4), and
 * resolves with null once done, or with its AppError (nothing logged here: the root logs codes).
 * Remove all accounts is US-10's, through `accounts.removeAll`.
 */
export interface SettingsData {
  /**
   * Every saved account (OD-11), as the Accounts manager has them: the rows say which ones an
   * action applies to (the one in use, or all of them), and Remove all accounts removes them.
   */
  readonly accounts: Pick<SavedAccounts, 'list' | 'removeAll'>;
  /** Welcome (S01): where Remove all accounts lands (05 §4.15.2). */
  readonly welcome: string;
  /**
   * Clear watch progress goes by title (US-71 AC9): under All accounts, every saved account's, or one
   * would give its minutes back. Else the account in use's.
   */
  readonly progressOfAll: ReadableStore<boolean>;
  /**
   * Clear catalogue cache: the lists every saved account keeps on this device (salon-cache) go;
   * accounts, library and settings stay (ADR-0007; 05 §4.12: the content languages and the track
   * preferences are settings, not cache). Op `clear-cache`.
   */
  clearCache(): Promise<AppError | null>;
  /**
   * Clear watch progress: the resume points and Watched marks of the account in use's server (the
   * library belongs to the server, LIB-05), or of every saved account's (`progressOfAll`); favourites
   * and other servers' progress stay. Op
   * `clear-progress`.
   */
  clearProgress(): Promise<AppError | null>;
  /**
   * Reset app (US-53 AC2): everything Salon keeps on this device goes (accounts and their logins,
   * library, settings, caches), then the page starts again at Welcome, as at the first launch: null
   * once the reload is under way. A failure resolves with its AppError (op `reset-app`); the page
   * then needs `reload()`, since its storage may be closed.
   */
  reset(): Promise<AppError | null>;
  reload(): void;
  /**
   * Export and Import library (US-41): the library in a file, and back. Absent, both rows are
   * hidden: the browser keeps nothing, or the device has no file picker worth offering (a TV).
   */
  readonly backup?: BackupService;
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
  /** Playback → When Salon opens (PERS-05). Absent: the row is hidden. */
  readonly start?: SettingsStart;
  /** Playback → Autoplay next episode (US-35). Absent: the switch is hidden. */
  readonly autoplay?: SettingsAutoplay;
  /** Playback → When a stream fails (US-66). Absent: the group is hidden. */
  readonly otherSources?: SettingsOtherSources;
  /** Accounts → Live TV from every account (US-67). Absent: the row is hidden. */
  readonly liveTogether?: SettingsLiveTogether;
  /**
   * `/version.json`'s body (FND-07), parsed as JSON: the About pane checks it field by field.
   * Default: `fetchVersionJson`, the page's own server. Tests give their own.
   */
  readonly version?: () => Promise<unknown>;
  /**
   * The build's licence list (US-54; tools/licences.ts writes it at build time), parsed as JSON:
   * About → Open-source licences reads it when it opens, and checks it field by field. The root
   * reads it from the build's own assets (no new host). Absent: the row and its page are hidden.
   */
  readonly licences?: () => Promise<unknown>;
  /**
   * What the home server says of itself, `GET /api/v1/health`'s body (CMP-06), asked as About shows;
   * null without a companion. Absent, or without a key: About has no Film database.
   */
  readonly health?: () => Promise<unknown>;
  readonly pages?: SettingsPages;
  /** With `pages.homeserver`: the address in use, for its row; null without one. */
  readonly serverAddress?: () => string | null;
  /**
   * Data and privacy's actions (US-53), a lazy part of the root's: Settings asks for them with its
   * own chunk and shows once both are there (CHORE-SIZE-17). Absent: the section is hidden (05 P6).
   */
  readonly data?: () => Promise<SettingsData>;
  /** What of Salon's categories is hidden (US-72), a lazy part too; null with one account. Never rejects. */
  readonly salon?: () => Promise<SettingsSalon | null>;
}

/** The deps as Settings' screens read them: Data and privacy's actions are there. */
export interface SettingsParts extends Omit<SettingsDeps, 'data' | 'salon'> {
  readonly data?: SettingsData;
  readonly salon?: SettingsSalon;
}

/** The sections of 05 §4.12, in its order. */
export type SectionId =
  'accounts' | 'playback' | 'content' | 'display' | 'data' | 'diagnostics' | 'about';

/** The rows Settings can show. A section's pane lists its rows in this order. */
export type RowId =
  | 'accounts'
  | 'live-together'
  /** The Android app's (AND-03): folded away on the web. */
  | 'homeserver'
  | 'start'
  | 'autoplay'
  | 'other-sources'
  | 'tracks'
  | 'languages'
  | 'salon-hidden'
  | 'adult'
  | 'interface-language'
  | 'interface-mode'
  | BackupRowId
  | DataRowId
  | 'diagnostics'
  | 'about';

/** Data and privacy's first rows (US-41 AC1; 05 §4.12): not in the TV's layout, nor on a TV. */
export type BackupRowId = 'export' | 'import';

/** Data and privacy's rows (US-53; 05 §4.12), in its order. */
export type DataRowId = 'clear-cache' | 'clear-progress' | 'remove-accounts' | 'reset-app';

/** Which of Data and privacy's actions runs: one at a time, whichever row it is. */
export type Working = WritableStore<BackupRowId | DataRowId | null>;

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

/** An open-source package of the build, as the licence list has it (US-54; tools/licences.ts). */
export interface LicenceEntry {
  /** The npm package's name: `preact`, `hls.js`. */
  readonly name: string;
  readonly version: string;
  /** Its SPDX licence id or expression: `MIT`, `Apache-2.0`. */
  readonly license: string;
  /** Its licence files' copyright lines. */
  readonly copyright: readonly string[];
}

/** The Open-source licences page's list (US-54). */
export type LicencesState =
  | { readonly s: 'loading' }
  | { readonly s: 'ready'; readonly packages: readonly LicenceEntry[] }
  /** `retrying`: Try again is reading it; the button stays, busy, and keeps the focus. */
  | { readonly s: 'unavailable'; readonly retrying: boolean };

/** Shared by the screens of one feature instance. */
export interface SettingsShared extends Omit<SettingsParts, 'data' | 'salon'> {
  /** Set as Settings opens (`SettingsDeps.data`). */
  data?: SettingsData;
  /** The same, `SettingsDeps.salon`; absent with one account. */
  salon?: SettingsSalon;
  /** `/version.json` once read, so the About pane doesn't ask again each time it shows. */
  known: VersionInfo | null;
  /** The licence list once read: the build's, so it never changes while the page lives. */
  knownLicences: readonly LicenceEntry[] | null;
  /** The home server's last answer: it has a film database's key, so About shows it at once. */
  knownFilms: boolean;
  /** The section open last: Settings opens on it again (05 §4.12). */
  section?: SectionId;
  /** Kept between two openings of Settings: a long import left behind still runs (US-41). */
  working?: Working;
}
