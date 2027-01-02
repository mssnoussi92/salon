// The app shell's public types (UI-01; 03 §3.4.9–§3.4.10, §3.5, §3.6; ADR-0014; 04 §2.3). FE-1's
// own, not a CORE-01 contract. In one file so the shell's modules share them without an import
// cycle (dependency-cruiser counts type-only imports).
import type {
  AccountItem,
  AccountsLibrary,
  CardLibrary,
  CardMemory,
  OnAccount,
  CatalogueService,
  ContentLanguageService,
  Countdown,
  GroupedLive,
  GroupedTitles,
  LibraryLanguages,
  OneLibrary,
  PlayabilityService,
  TitleCard,
  TitleCards,
  TitleKind,
  TrackService,
  UpdateService,
} from '@salon/core/app';
import type {
  AccountId,
  AccountStatus,
  Favourite,
  ItemKey,
  LibraryKey,
  Progress,
} from '@salon/core/domain';
import type { Clock, PlaybackController, Platform, ReadableStore, UiMode } from '@salon/core/ports';
import type { ComponentChildren, ComponentType } from 'preact';
import type { ImagePipeline } from '../components/image-pipeline.ts';
import type { I18n } from '../i18n/types.ts';
import type { StageControl, StageLight, StageSpec } from './stage/types.ts';

/** A route's path parameters and query, decoded. IDs only, never credentials (03 §3.6). */
export type RouteParams = Readonly<Record<string, string>>;

/**
 * A screen's state, framework-free (ADR-0014 §4): stores and methods, no I/O in the view. Only the
 * screen on top of the stack has a live model; a covered screen keeps its snapshot instead.
 */
export interface ScreenModel {
  /** The screen closes or is covered: stop loads and timers, drop subscriptions. */
  dispose(): void;
  /** What Back needs to bring the screen back as it was (sort order, category); called when covered. */
  snapshot?(): unknown;
  /** Called on the new model when Back returns to the screen, with what `snapshot()` gave. */
  restore?(saved: unknown): void;
}

export interface ScreenProps<M extends ScreenModel> {
  readonly model: M;
}

/** What a lazy route chunk gives the shell (03 §3.4.9). Wrap it in `defineScreen()`. */
export interface ScreenModule<M extends ScreenModel = ScreenModel> {
  /** Called when the screen opens, and again when Back returns to it. */
  createModel(ctx: AppContext, params: RouteParams): M;
  /** A dumb view: it reads the model's stores with `useStore` and calls its methods. */
  readonly View: ComponentType<ScreenProps<M>>;
}

export interface RouteDef {
  /** `/movies/c/:catId`: literal segments and `:name` parameters (03 §3.6 lists the routes). */
  readonly pattern: string;
  /**
   * The screen's lazy chunk (04 B7): `() => import('./screen.tsx').then((m) => m.screen)`. The
   * context is for a load that waits for more than its chunk (account-routes.ts `acrossAccounts`).
   */
  readonly load: (ctx: AppContext) => Promise<ScreenModule>;
  /**
   * A top-level section (Home, Live TV, Movies, Series, Settings). Opening one replaces whatever is
   * above the bottom of the stack (UX-6), so Back from it goes to Home (05 §5.2 rule 9).
   */
  readonly topLevel?: boolean;
  /** Where a reload of this route opens instead: the player opens its detail page (03 §3.6). */
  readonly reload?: (params: RouteParams) => string;
  /**
   * The header's section this screen belongs to (UI-07): the header shows above it, with that tab
   * selected. A section's own screen (`/live`, top-level) and the screens inside it that keep the
   * header (`/live/c/:catId`, 05 §4.6, §4.7) name it; detail pages, the player and the forms don't.
   */
  readonly section?: TopSection;
  /**
   * The stage this screen stands on (UI-13b; 05 §3.2, §3.6), here so that the table's edge and the
   * lamp are right from the navigation on, before the chunk is there. Absent: the plain stage
   * (134), a page of words or a form. A screen changes it while it is open with `useStage`.
   * A film, a series and the player name their light in `touchLight`, once for every device. The laptop's frame reads it all; the TV's its light and its lamp, and the
   * table's edge from the screen alone (shell/stage/DESIGN.md §3).
   */
  readonly stage?: StageSpec;
  /**
   * The accounts' view changed (US-69; ADR-0020 §9.8, 05 §5.5): drops what the feature remembers
   * of this screen from one visit to the next (its category, its place in the list).
   */
  readonly forget?: () => void;
  /**
   * What `load` gave no longer holds: it runs again at the next opening (the player's other
   * sources, once a second account is saved in this page). Default: a loaded screen is kept.
   */
  readonly stale?: (ctx: AppContext) => boolean;
  /**
   * Touch: which line of 05 §2.12's table the screen stands on (UI-13c), apart from the TV's stage, so
   * that it freezes nothing of it. Every route of the app names one; absent (a test's), no light.
   */
  readonly touchLight?: TouchLight;
}

/**
 * Where the lamp stands on the phone and the Fold (05 §2.12).
 * - `home`, `section`: the place; the colours are the section's, Home's without one.
 * - `films`, `series`: a page one level down, its place and its colours in one word, `StageLight`'s.
 * - `player`: no light, until the screen says that nothing plays (`useStage`: its `light` and `lamp`).
 */
export type TouchLight = 'home' | 'section' | 'player' | Extract<StageLight, 'films' | 'series'>;

/**
 * The top-level sections, in the order of the header's tabs (05 UX-5). Each has one path (03 §3.6):
 * `/home`, `/live`, `/movies`, `/series`, `/settings`; and `/search` (US-37), which has a tab only
 * where a feature registered it.
 */
export type TopSection = 'home' | 'live' | 'movies' | 'series' | 'settings' | 'search';

/**
 * One area of the app, registered by the composition root (03 §3.4.9; adding one is a one-line
 * change in `apps/web`). A feature takes a header tab by registering that section's path with
 * `topLevel` and `section` (UI-07; packages/ui/DESIGN.md §2). Home rows and settings arrive with
 * US-16 and UI-08.
 */
export interface FeatureModule {
  readonly id: string;
  readonly routes?: readonly RouteDef[];
}

export interface AppEnv {
  /** The `:8080` origins: decided at run time, so a promoted build is byte-identical (FND-07). */
  readonly staging: boolean;
}

/**
 * What every taking-part account has together (US-69b; ADR-0020 §10, §11), each with the shape core
 * gives it. The screens show it while `AccountPages.together` says so; one server's library (`of`)
 * answers whatever the view is.
 */
export interface TogetherLists {
  /**
   * The household's library: Home's rows and badges across the accounts, each record with the
   * account it opens, and any one server's library for a page or a grid of it (CORE-11c).
   */
  readonly library: Omit<AccountsLibrary, 'dispose'>;
  /** Live TV's rail and rows, the ones the Live TV screen shows (CORE-19d): Home's favourite channels. */
  readonly live: Omit<GroupedLive, 'dispose'>;
  /** Movies' and Series' rails, one account's category at a time (CORE-19f). */
  readonly titles: Readonly<Record<TitleKind, Omit<GroupedTitles, 'dispose'>>>;
  /** Their open entry with one card for each title, whichever accounts have it (CORE-20; US-71). */
  readonly titleCards: Pick<TitleCards, 'open'>;
  /** The copy that a card opens (US-71 AC5). */
  readonly copyOf: (card: TitleCard) => AccountItem;
  /**
   * Stars and minutes go by title (US-71 AC8, AC9): All accounts, with two or more saved, also when one
   * alone takes part. False with one account chosen: each library is then its own.
   */
  readonly byTitle: ReadableStore<boolean>;
  /** The household's library by title: Home's rows, and a title's star and minute (US-71 AC7). */
  readonly cards: Omit<CardLibrary, 'left' | 'clearProgress'>;
  /** The cards met: what the player and the library know a title's copies by. */
  readonly cardMemory: CardMemory;
  /** The card of a row of Home, from its records, met from now on; null when they are damaged. */
  readonly cardOf: (records: readonly OnAccount<Progress | Favourite>[]) => TitleCard | null;
  /** The title's newest minute as the copy `itemKey` goes on from it; null when nothing goes on. */
  readonly minuteOf: (
    card: TitleCard,
    itemKey: ItemKey,
    durationSec: number | undefined,
  ) => Progress | null;
  /** Any one server's content-language choices (CORE-19d): what a page of its account shows. */
  readonly languages: Pick<LibraryLanguages, 'of'>;
}

/** Brings {@link TogetherLists}, a lazy chunk of the root's, with two or more saved accounts. */
export interface AcrossAccounts {
  /**
   * Made once, then kept. Null with one saved account, where nothing loads, and when the chunk didn't
   * load (the next call tries again): the screen is then the account in use's. Never rejects. A
   * route that needs them waits in its load (account-routes.ts `acrossAccounts`).
   */
  load(): Promise<TogetherLists | null>;
  /** What `load` brought, at once; null before. */
  loaded(): TogetherLists | null;
  /** Two or more accounts are saved and the lists aren't in: a screen loaded without them loads again. */
  missing(): boolean;
}

/**
 * The app services screen models use (03 §2.3, §3.4.4); views never call them. One field per
 * service, added by the item that builds it (`catalogue`: CORE-10; `playback`: the one
 * PlaybackController, PLY-01a, wired by WSK-01; session and accounts: CORE-11a; `languages`:
 * CORE-18b, the one visibility rule every list filters through; `library`: CORE-11b, favourites,
 * progress, the badge index and the rows Home draws; `tracks`: US-44a, the device's audio and
 * subtitle preferences and US-44 AC9's "Subtitles may not show on this device").
 */
export interface AppServices {
  readonly catalogue?: CatalogueService;
  readonly playback?: PlaybackController;
  readonly languages?: ContentLanguageService;
  /**
   * The account in use's library; on a page of another account (account-page.tsx), that account's.
   * Positions are the player's to save, through the root.
   */
  readonly library?: OneLibrary;
  /** Every taking-part account's together (US-69b). Absent: the browser keeps no account. */
  readonly across?: AcrossAccounts;
  readonly tracks?: TrackService;
  /** Before Play, on this device: plays, may not play, or won't play here, and why (US-43; US-28, US-45a). */
  readonly playability?: PlayabilityService;
  /**
   * The device is online (`Lifecycle.online`; 03 §3.5 `connectivity`): an offline panel tries again
   * by itself once it is back (03 §6.1 DEVICE_OFFLINE, US-51b).
   */
  readonly online?: ReadableStore<boolean>;
  /**
   * The active account's last status, as the header shows it: its expiry and the screens it
   * reports fill an error's words ("This account expired on ‹date›", US-51b); null with none.
   */
  readonly accountStatus?: ReadableStore<AccountStatus | null>;
}

/**
 * The one `<video>` element (AGENTS.md rule 4; 03 §3.4.10): platform-web makes it, the root hands
 * it to the PlaybackController as its VideoHost and here to the player screen, which mounts it.
 * Null until the playback items wire it (PLY-01c); the shell never makes a `<video>`.
 */
export interface VideoSlot {
  readonly element: HTMLVideoElement | null;
  /** In the Android app, in place of the element: its picture is under the page (AND-05a). */
  readonly under?: PictureUnder;
}

/** The Android app's picture, seen through the page (ADR-0021 §4); `@salon/ui/underlay` makes it. */
export interface PictureUnder {
  /** What the app holds of the film, as the `<video>` says its own (AND-05b). */
  readonly buffered: Pick<TimeRanges, 'length' | 'start' | 'end'>;
  /**
   * After each render of the player's screen: `stage` is the picture's place in `screen`. The page is
   * clear there while something plays, and nowhere else or later. Null: the screen has gone.
   */
  show(screen: HTMLElement | null, stage: HTMLElement | null, plays: boolean): void;
}

export interface NavigateOptions {
  /** In place of the top entry, instead of on top of it. */
  readonly replace?: boolean;
  /**
   * The new screen doesn't take the focus when it shows: a header tab selected on focus keeps it
   * (05 UX-5), so the next arrow still moves across the tabs. The screen's memory is restored.
   */
  readonly keepFocus?: boolean;
}

/** What Back did (US-12): closed a dialog, went to the top line (05 §5.2 row 7), popped a screen, or asked "Leave Salon?" at the root. */
export type BackOutcome = 'overlay' | 'top-line' | 'screen' | 'root';

/**
 * The app's own navigation stack (ADR-0006 §4). The top screen is mirrored into the address bar
 * with `replaceState`, so a reload reopens it; the browser history gets no entry per screen.
 */
export interface Navigation {
  /** Entries on the stack; 1 at the bottom (Home, or Welcome with no account). */
  readonly depth: ReadableStore<number>;
  /** The top screen's path, `/movies/c/123`. */
  readonly path: ReadableStore<string>;
  /**
   * Opens `path` (`/movie/42` or `#/movie/42`) on top, or in place of the top with `replace`. A
   * top-level route replaces everything above the bottom entry. The top's own path does nothing.
   * Returns false, changing nothing, when no route matches.
   */
  navigate(path: string, options?: NavigateOptions): boolean;
  /** Pops the top screen; the one below comes back with its snapshot and focus. False at the bottom. */
  back(): boolean;
  /**
   * What the address bar says of the top screen: `path`, what it shows now (Movies and Series under
   * All accounts: the category and its account, ADR-0020 §11.2), so a reload comes back to it; null:
   * the route's own. The screen, the stack and `path` stay as they are.
   */
  locate(path: string | null): void;
  /** Starts a new stack with `path` alone (after the first login, after removing the last account). */
  reset(path: string): boolean;
  /**
   * The accounts' view changed under the current section (US-69; ADR-0020 §9.8): it opens again as
   * on a first visit, a category's screen as its section's own, above the bottom entry; nothing any
   * screen remembered is kept, and the focus goes to the screen's first item (05 §4.4, §5.5).
   */
  reopen(): void;
}

/** `action`: the dialog's own button; `back`: the Back key (= Cancel, 05 §4.16); `navigation`: the screen changed. */
export type CloseReason = 'action' | 'back' | 'navigation';

export interface DialogSpec {
  /** The dialog's content; its buttons call `close`. `data-autofocus` marks the safe default (05 §4.16). */
  readonly render: (close: () => void) => ComponentChildren;
  /** Called once, however it closes. */
  readonly onClose?: (reason: CloseReason) => void;
  /** The id of the dialog's title, for `aria-labelledby`. */
  readonly labelledBy?: string;
}

export interface ToastSpec {
  /** A confirmation from the catalogue, read by screen readers through a polite live region (05 §7.3). */
  readonly text: string;
  /** Defaults to 3 s (05 §4.14.1). */
  readonly durationMs?: number;
}

/** Dialogs and toasts above the screen (05 §8.2 AppShell). Toasts never take the focus. */
export interface Overlays {
  /** Opens a modal dialog on top; the focus moves into it and comes back to the opener on close. Returns `close`. */
  openDialog(spec: DialogSpec): () => void;
  /** Shows a toast (on touch and on the TV at the top, on the laptop at the bottom end); returns `dismiss`. */
  showToast(spec: ToastSpec): () => void;
  readonly dialogOpen: ReadableStore<boolean>;
}

/** Settings → Display → Interface mode (05 §4.12): Automatic, or one mode forced on this device. */
export type UiModeChoice = 'auto' | UiMode;

/**
 * Why the mode is what it is, for Diagnostics ("UI mode, and whether it was automatic", 05 §4.13):
 * the device (`auto`), the `?ui=` kept for the tab's session (`url`), or the Settings choice.
 */
export type UiModeSource = 'auto' | 'url' | 'setting';

/** The UI mode and where it comes from (US-15; NAV-13, PERF-11; 05 §3.1). */
export interface UiModeState {
  /** What the screens lay out for: one layout family per mode (05 P1, UX-1). */
  readonly mode: UiMode;
  readonly source: UiModeSource;
  /** What the device alone gives: the row reads "Automatic (TV)" (05 §4.12). */
  readonly detected: UiMode;
  /** The Settings choice stored on this device; `auto` when none. */
  readonly setting: UiModeChoice;
  /**
   * The low-effect mode (PERF-11, US-15 AC3): no shadow, no image fade, no animated placeholder,
   * every transition 150 ms or less. On in TV mode; the root sets `data-effects="low"`.
   */
  readonly lowEffects: boolean;
}

/** The UI mode as the screens and Settings see it (03 §3.5 `ui.mode`). */
export interface UiModeControl {
  readonly state: ReadableStore<UiModeState>;
  /** `state`'s mode alone: a screen picks its layout from it (`useUiMode()` in views). */
  readonly mode: ReadableStore<UiMode>;
  /**
   * The Settings choice (UI-08's row): applied at once, keeping the screen and its data (US-15
   * AC4), and replacing the session's `?ui=`. Resolves once stored on this device; rejects with an
   * AppFailure, op `save-settings`, when it couldn't be (the mode still holds for this page).
   */
  choose(choice: UiModeChoice): Promise<void>;
}

/**
 * The active account as the header shows it (UI-07; 05 §4.4): CORE-11a's `ActiveSession` fits.
 * No secret, no full host (UX §1).
 */
export interface HeaderAccountView {
  /** The user's text (`dir="auto"`): the chip's words, cut to one line on TV and desktop. */
  readonly nickname: string;
  /** `http://pro•••:8080`, never the whole host. */
  readonly maskedHost: string;
  readonly status: AccountStatus;
  /** By the provider's clock (US-09 AC3), republished as minutes pass: the expiry chip. */
  readonly countdown: Countdown;
  /** A status check is running (05 §4.4). */
  readonly checking: boolean;
}

/**
 * The header's account (UI-07): the active one, as the chip shows it. The chip opens the account
 * switcher (US-07, `AppContext.switcher`), which lists every saved account.
 */
export interface HeaderAccount {
  readonly active: ReadableStore<HeaderAccountView | null>;
  /**
   * With two or more saved accounts, the view the chip names (US-69 AC1; ADR-0020 §9.2); null with
   * one, whose header is as before. Absent: one account at most (a page session, a test's shell).
   */
  readonly several?: ReadableStore<HeaderAccountsView | null>;
}

/** The accounts' view as the header names it, with two or more saved accounts (US-69; 05 §4.4). */
export interface HeaderAccountsView {
  /** `all`: "All accounts". `one`: the account in use, by its nickname. */
  readonly view: 'all' | 'one';
  /**
   * Under All accounts, the taking-part account that expires soonest within 7 days (US-69 AC6): its
   * countdown is the expiry chip's, its nickname in the chip's accessible name. Null when none does.
   */
  readonly expiry: { readonly nickname: string; readonly countdown: Countdown } | null;
}

/** A saved account as a page reads it (CORE-11a's `ActiveSession` fits). */
export interface PageAccount {
  readonly id: AccountId;
  readonly libraryKey: LibraryKey;
}

/**
 * The saved accounts for a route that names one (`?acc=‹AccountId›`; US-69, ADR-0020 §12; 03 §3.6)
 * and for the pages that name the account they read (05 §4.8, §4.9). The root's, over CORE-11a and
 * CORE-19e; no secret and no host.
 */
export interface AccountPages {
  /** Every saved account in the user's order, by the nickname every screen shows (US-10). */
  readonly list: ReadableStore<
    readonly {
      readonly id: AccountId;
      readonly nickname: string;
      readonly status: AccountStatus;
      readonly isActive: boolean;
    }[]
  >;
  /**
   * The screens show the taking-part accounts together (CORE-19e `AccountsView.together`): only then
   * can a category's route name another account (ADR-0020 §12.2).
   */
  readonly together: ReadableStore<boolean>;
  /** The saved account a route's `acc` names; null when it is no longer saved. */
  find(id: string): PageAccount | null;
  /** That account's catalogue (CORE-19e `AccountCatalogues.of`), whichever account is in use. */
  catalogue(id: AccountId): CatalogueService;
  /** Its replace form (US-08) and its Status (US-50), for an error about it. */
  readonly replace: (id: AccountId) => string;
  readonly status: (id: AccountId) => string;
}

/**
 * Where the account switcher was opened from (US-07; 05 §4.4): the line's accounts, whose sheet
 * has the open category's choices too, or a screen's **Switch account** (US-51 AC2: the check card's).
 */
export interface SwitcherOpening {
  readonly from: 'chip' | 'screen';
  /** Runs once when it closes, however (the chip's `aria-expanded`). */
  readonly onClose?: () => void;
}

/**
 * The account switcher (US-07; S06, 05 §4.4; OD-11): every saved account, one press to switch to
 * it (playback stops first), then Add account and Manage accounts…. The accounts feature makes it
 * (`accountSwitcher`); the root hands it to the shell, which gives it to every screen through
 * `AppContext.switcher`: the header's chip opens it, and so does an error's Switch account.
 */
export interface AccountSwitcher {
  /**
   * A saved account is Active (US-51 AC2: "another saved account is Active"): a message about the
   * account being checked offers Switch account only then.
   */
  readonly canSwitch: ReadableStore<boolean>;
  /** Opens it over the screen: a sheet, or a popover beside its key (desktop, when it is short). */
  open(ctx: AppContext, opening: SwitcherOpening): void;
}

/**
 * CORE-13's UpdateService as the shell uses it (US-62 AC4; 05 §4.5 item 5, §4.16): the
 * "Update available" line at the top of Home, which never takes the focus, and a screen whose
 * chunk didn't load after a deploy, which offers Reload now instead of a broken screen.
 */
export type ShellUpdates = Pick<UpdateService, 'banner' | 'chunkFailed' | 'dismiss' | 'reload'>;

/** The header (UI-07), when the root gives one; tests' shells may have none. */
export interface HeaderOptions {
  readonly account: HeaderAccount;
}

/** What the root hands to every screen model and, through `useApp()`, to views (04 §2.3). */
export interface AppContext {
  readonly env: AppEnv;
  /** Timers go through the Clock port (04 §7.3). */
  readonly clock: Clock;
  /** The platform ports (03 §3.4.10). Absent until platform-web's `createWebPlatform()` exists. */
  readonly platform?: Platform;
  readonly services: AppServices;
  /** The interface language (UI-03): views read it with `useTranslator()`, models through `translator.get()`. */
  readonly i18n: I18n;
  /** The UI mode (US-15): models read `ui.mode.get()`, views `useUiMode()`. */
  readonly ui: UiModeControl;
  readonly video: VideoSlot;
  readonly navigation: Navigation;
  /**
   * Whether Back goes to the top line from where the focus is (05 §5.2 row 7): a list then moves its view
   * to its top and leaves the key to the shell. Absent: it never does (a test's shell).
   */
  readonly climbs?: () => boolean;
  readonly overlays: Overlays;
  /**
   * The stage's stores (UI-13b): a screen writes them with `useTitleLine`, `useTableSlot` and the other
   * hooks of shell/stage, never directly. Absent: the hooks do nothing (a test's shell). On touch the
   * shell draws them (UI-13c); on TV and the desktop it doesn't yet (UI-13b).
   */
  readonly stage?: StageControl;
  /** The account switcher (US-07): the header's chip and an error's Switch account open it. */
  readonly switcher?: AccountSwitcher;
  /**
   * The saved accounts, for a route that names one and a page that names its own (US-69). Absent
   * when the browser keeps no account, and in a test's shell: the account in use alone.
   */
  readonly accounts?: AccountPages;
  /**
   * The replace form of the account in use (US-08; 05 §4.2 `#/accounts/:id/replace`): an error
   * about that account offers it as Replace details (05 §4.14.2: refused, expired, disabled). Null
   * while no account is in use; absent in a test's shell.
   */
  readonly replaceActive?: ReadableStore<string | null>;
  /**
   * The Status of the account in use (US-50; 05 §4.13 `#/accounts/:id`): an error about that
   * account offers it as Check account (the error table's `check-account`: refused, expired,
   * disabled). Null while no account is in use; absent in a test's shell.
   */
  readonly statusActive?: ReadableStore<string | null>;
  /**
   * The image pipeline (US-30): the kit's `Artwork` loads every poster and logo through it
   * (`useImagePipeline()`). The root's; absent in a test's shell, where a shared one stands in.
   */
  readonly images?: ImagePipeline;
}

/**
 * How the shell saves and gives back the focus around dialogs and screens: the focus engine's
 * snapshots (`engineFocusKeeper`, WSK-01), with `document.activeElement` for what the engine
 * doesn't know (a dialog's plain buttons).
 */
export interface FocusKeeper {
  /**
   * What has the focus now. With `scope`, a screen's: when the focus is outside that scope (on a
   * header tab), only the screen's memory, so Back gives the screen its remembered item.
   */
  save(scope?: string): unknown;
  /**
   * Gives the focus back; false when it can't (the element is gone). `memoryOnly`: the memory
   * only, the focus stays where it is (a tab selected on focus, UX-5); then false.
   */
  restore(saved: unknown, options?: { readonly memoryOnly?: boolean }): boolean;
  /**
   * Moves the focus into `container`: a screen's FocusScope by its entry rule; a dialog whose panel
   * is a focus trap, where the trap's entry rule put it (its `defaultChild`); else its
   * `[data-autofocus]` element, else its first focusable one, else itself.
   */
  enter(container: HTMLElement): void;
  /** A navigation entry left the stack: drop what the focus remembers of its scope (05 §5.5). */
  forget?(scope: string): void;
}

/** The address bar as the router sees it: read once at start, then written with `replaceState` only. */
export interface AddressBar {
  /** `location.hash`: `#/movie/42`, or `''`. */
  read(): string;
  write(hash: string): void;
}
