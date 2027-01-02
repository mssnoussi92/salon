// The composition root (03 §3.4.10; UI-01, WSK-01, WSK-02): what main.ts starts, kept apart so a
// test can start it with its own page, worker, storage and factories. In this order:
//   1. the Clock (CORE-04d) and the main Logger (CORE-03), which ingests the worker's entries; the
//      DiagnosticsService (CORE-14: the perf log, the key log, the M8 counters, the log kept in
//      salon-diag, which opens on its first write, after start-up);
//   2. the device, its capability profile and the UI mode (US-15: the device, the session's
//      `?ui=`, salon.boot's copy of the Settings choice), bound to the root attributes `data-ui`
//      and `data-effects` before the first paint; the interface language (UI-03: the device, or
//      salon.boot's copy of the Settings choice, UI-09);
//   3. the data worker's DataClient (CORE-07c), whose failure opens "Salon can't start";
//   4. `salon-library`, the eviction canary's check, the web SecretStore and the LibraryRepository
//      (CORE-08; accounts.ts); if the library doesn't open, the login keeps the account for the
//      page only (03 §6.4); the UI mode's and the interface language's Settings records, which
//      replace salon.boot's copies (UI-09: the stored language loads before the shell mounts); the
//      track preferences (US-44a: `playback.trackPrefs`, read in the background) and When a stream
//      fails (US-66: `playback.otherSources`, read in the background);
//   5. the input source (US-11b: the device's key map, key phases, data-input and data-key-repeat,
//      the key log, kept by Diagnostics; US-12: the history trap, so the browser's Back and the
//      Android back gesture stay in Salon) and the page lifecycle (PLY-01e: `hidden` also writes
//      what Diagnostics holds); the one `<video>`, which the Android app's page never shows (its
//      picture is under the page: android/platform.ts);
//   6. the PlaybackController (PLY-01a) with the html5 (PLY-01c) and hls.js (PLY-01d, a lazy
//      chunk) engines, the web ExternalPlayerPort (US-45a: Copy stream link on the desktop), the
//      RouteSelector (US-43: the capability table refined by the engines'
//      prerequisites, `canPlayType` and the format failures learned in salon-library; also the
//      screens' playability answer) and the track preferences (PLY-01f, remembered
//      per item in `salon-library`; the orders from Settings, US-44a), the failure classifier,
//      resume saving and the live banner's now/next (PLY-01b, US-23b: the session's account
//      check, the library and the catalogue, bound once step 7 made them) and the perf log's
//      plays and failures (CORE-14), BEFORE the focus engine: it subscribes to the input first, so
//      it sees every key, even one the focus engine consumes (core/app/playback/DESIGN.md §15);
//   7. the account services (CORE-11a) over the library and the controller, which open the saved
//      active account (its status checked in the background), and the CatalogueService (CORE-10)
//      that follows `session.active`; the view of the saved accounts, every account's catalogue
//      and the `?acc=` pages (US-69a: several-accounts.ts); then the active host's content
//      languages (CORE-18b, with the adult keywords) and library (CORE-11b: favourites, progress,
//      badges, Home's rows), with the channel watched last (CORE-11e); Live TV across the accounts
//      over them all (US-67: grouped-live.ts, its lists a lazy chunk; its zap lists' rows kept for
//      other sources and the player, US-67b), with the household's library and the film and series
//      rails across them (US-69b); Data and privacy's actions over them (US-53: data-privacy.ts);
//   8. the focus engine (US-11a), whose free zones are measured again after a UI-mode switch;
//   9. the shell with the UI mode, the image pipeline (US-30: sizes for this screen, 6 at a time;
//      CORE-14 times a category's list and its first images, and the cold start to Home),
//      the welcome (US-01) and the account form (US-02, WSK-02's session), Home (US-16), Live TV
//      (US-19), Movies (US-26: its sort remembered in salon-library) and the film detail it opens
//      (US-27), Series (US-32, the same grid) and the series page it opens (US-33), the player
//      (US-42) and Settings (UI-08) with its Audio and subtitles page (US-44a) and Diagnostics
//      (US-52a: CORE-14's logs, the device, the screen and the rules' versions), fed by the input
//      after the press feedback (UI-02b): the Back pipeline (US-12; 03 §3.6) runs the focused
//      node's `onBack`, the top dialog, the screen below, then "Leave Salon?", whose Leave steps
//      back past the trap; the UpdateService (CORE-13: `/version.json` on returning to Home,
//      "Update available" there, Reload now on a screen whose chunk didn't load after a deploy);
//      mounted on #app: at Home when a saved account opened, else at the welcome;
//  10. the CompanionClient (CORE-12, made before the shell): `/api/v1/capabilities` asked once,
//      after the first paint, never waited for; v0.1's 404 means no companion, so every feature
//      that needs it stays hidden (handoff.ts: US-05a's Receive from my phone on TV; US-05b's Send
//      to TV, Accounts' entries and `#/send?code=`, read at start from the TV's QR code).
// PLT's `createWebPlatform()` (it takes over the SecretStore line and `exit`) replaces parts of it.
import {
  adultCategoryRule,
  createCatalogueService,
  createCatalogueTiming,
  createContentLanguageService,
  createDiagnosticsService,
  createFailureClassifier,
  createLibraryService,
  createLogger,
  createPlaybackController,
  createPlaybackDiagnostics,
  createResumeSaver,
  createRouteSelector,
  createStreamLease,
  createTrackPolicy,
  createTrackService,
  createUpdateService,
  followLastChannel,
  joinObservers,
  openDiagDb,
  watchBusyRetry,
  type AccountCheck,
  type AppLogger,
  type BackupService,
  type BootStorage,
  type CreatePlaybackController,
  type DiagnosticsService,
  type LibraryService,
  type NowNextLookup,
  type PlaybackControllerHandle,
  type ResumeSaverDeps,
  type UpdateService,
  type UpdateServiceDeps,
  goesByTitle,
} from '@salon/core/app';
import {
  actionForKey,
  subtitleFilesFor,
  subtitleGapsFor,
  tellsPictureSize,
} from '@salon/core/capabilities';
import {
  derived,
  type CompanionClient,
  type HttpTransport,
  type StorageFactory,
} from '@salon/core/ports';
import { connectDataWorker, type DataWorkerPort } from '@salon/core/worker';
import {
  createIdbStorage,
  createPointerActivity,
  createVideoHost,
  createWebClock,
  type IdbStorage,
} from '@salon/platform-web';
import {
  accountForm,
  ACCOUNTS_PATH,
  accountsFeature,
  accountStatusPath,
  accountSwitcher,
  bindDocumentLanguage,
  bindUiModeRoot,
  browserAddressBar,
  channelProgrammes,
  createFocusEngine,
  createGroupedZapLists,
  createI18n,
  createImagePipeline,
  createLinkWarning,
  createPressFeedback,
  diagnosticsPage,
  engineFocusKeeper,
  expiryLine,
  headerAccountsView,
  HOME_PATH,
  homeFeature,
  homeServerPage,
  startOnChannel,
  INITIAL_INPUT_MODE,
  languagesFeature,
  languagesSettingsPage,
  liveFeature,
  movieDetailFeature,
  moviesFeature,
  onboardingFeature,
  parseLanguageChoice,
  playerFeature,
  pseudoCatalogue,
  receiveFeature,
  replaceAccountPath,
  searchFeature,
  seriesDetailFeature,
  sendToTvFeature,
  SERVER_PATH,
  seriesFeature,
  settingsFeature,
  trackSettingsPage,
  watchImageScreen,
  WELCOME_PATH,
  type AccountSession,
  type AddressBar,
  type CreateFocusEngine,
  type DeviceReport,
  type DiagnosticsPageDeps,
  type FocusEngine,
  type HomeServerAddress,
  type SettingsData,
  type Shell,
  type UiModeControl,
} from '@salon/ui';
import {
  openAccountStorage,
  startAccounts,
  type CreateAccountServices,
  type StartedAccounts,
} from './accounts.ts';
import { createBackupSlot } from './backup.ts';
import { afterFirstPaint, indexPlaceOf } from './companion.ts';
import { homeReadyKeeper, watchImages } from './diagnostics.ts';
import { handoffParts, opensSend } from './handoff.ts';
import {
  createAutoplaySetting,
  createLastChannelSetting,
  createStartSetting,
} from './stored-setting.ts';
import {
  CAPABILITY_TABLE,
  KEY_MAP_TABLE,
  WEB_COMPANION_BASE_URL,
  capabilityProfileFor,
  createCompanionClient,
  createFetchTransport,
  createHlsjsEngineFactory,
  createHtml5EngineFactory,
  createInputSource,
  createShell,
  createWebExternalPlayer,
  createWebLifecycle,
  keyMapFor,
  webDevice,
} from './platform/index.ts';
import { createRedactor, createSavedSession, type WebSession } from './session.ts';
import { bootLanguage, connectLanguageSetting } from './interface-language.ts';
import { createGroupedLiveSlot, type GroupedLiveSlot } from './grouped-live.ts';
import { fetchLicences } from './licences.ts';
import { createSourcesSlot } from './other-sources.ts';
import { createOtherSourcesSetting } from './other-sources-setting.ts';
import { createSearchSlot, type SearchSlot } from './search.ts';
import { startSeveralAccounts, type SeveralAccounts } from './several-accounts.ts';
import { isStagingOrigin } from './staging.ts';
import { showStartFailure } from './start-failure.tsx';
import { connectUiModeSetting, startUiMode } from './ui-mode.ts';
import { fetchVersionJson, runningBuild } from './updates.ts';

export interface Browser {
  readonly window: Pick<
    Window,
    | 'addEventListener'
    | 'removeEventListener'
    | 'devicePixelRatio'
    | 'innerWidth'
    | 'innerHeight'
    | 'isSecureContext'
    | 'localStorage'
    | 'sessionStorage'
    | 'matchMedia'
    | 'requestAnimationFrame'
  >;
  readonly document: Document;
  readonly location: Pick<Location, 'hash' | 'port' | 'search' | 'reload'>;
  /** The router writes the address (`replaceState`); the input source keeps its trap (US-12). */
  readonly history: Pick<History, 'state' | 'length' | 'pushState' | 'replaceState' | 'go'>;
  readonly navigator: Pick<Navigator, 'language' | 'userAgent' | 'onLine'>;
  readonly screen: Pick<Screen, 'width' | 'height'>;
  /** `getRandomValues` only: it needs no secure context (ADR-0013). */
  readonly crypto: Pick<Crypto, 'getRandomValues'>;
  /** How the page was opened (PERS-05). Absent: not known, so it opens on Home. */
  readonly performance?: Pick<Performance, 'getEntriesByType'>;
}

/** What the root builds from; a test replaces the factories to watch the order. */
export interface AppParts {
  /** main.ts: `new Worker(new URL('./data-worker.ts', import.meta.url))`, literal for Vite. */
  readonly worker: () => DataWorkerPort;
  /**
   * The main thread's storage for `salon-library`. Default: IndexedDB (`createIdbStorage`), whose
   * `deleteDatabase` Reset app uses (US-53).
   */
  readonly storage?: StorageFactory & Partial<Pick<IdbStorage, 'deleteDatabase'>>;
  readonly createPlaybackController?: CreatePlaybackController;
  readonly createAccountServices?: CreateAccountServices;
  readonly createFocusEngine?: CreateFocusEngine;
  /** CORE-13; a test gives the real one its own build, `/version.json` and clock. */
  readonly createUpdateService?: (deps: UpdateServiceDeps) => UpdateService;
  /** CORE-12: what the companion client asks through. Default: the browser fetch transport. */
  readonly companionHttp?: HttpTransport;
  /** The Android app's (android/start.ts): the home server's address, typed by the person (AND-03). */
  readonly homeServer?: HomeServerAddress;
  /** The Android app's: Diagnostics' device report, from what the app says of the device (AND-06). */
  readonly deviceReport?: DeviceReport;
}

export interface App {
  readonly shell: Shell;
  readonly engine: FocusEngine;
  readonly playback: PlaybackControllerHandle;
  readonly session: AccountSession;
  /** The UI mode (US-15), as screens and Settings see it. */
  readonly ui: UiModeControl;
  readonly log: AppLogger;
  /** The perf log, the key log, the M8 counters and the last errors: US-52a shows `snapshot()`. */
  readonly diagnostics: DiagnosticsService;
  /** CORE-12: `capabilities` is null without a companion (v0.1); `requires.server` reads it (v0.2). */
  readonly companion: Pick<CompanionClient, 'capabilities'>;
  /** Export and Import library (US-41), a lazy part; null when the browser keeps nothing. */
  readonly backup: BackupService | null;
  /**
   * Tests (and a reload's stand-in): unmounts the shell, stops the playback, removes every
   * listener, and closes the library and the data client.
   */
  stop(): Promise<void>;
}

/** `?lang=pseudo` (US-61 AC1; 04 §3.1). Only a test-mode build looks at it: see `startApp`. */
function asksForPseudoLocale(search: string): boolean {
  return new URLSearchParams(search).get('lang') === 'pseudo';
}

/**
 * The address bar, written but read only where `opens` says: every load starts at Home (a saved
 * account opened) or at the login, but for Send to TV from the TV's QR code (US-05b: `#/send?code=`
 * above it). The player takes what the screen before it chose, so a reload can't reopen it; the
 * real screens' routes bring that back (03 §3.6).
 */
function writeOnly(bar: AddressBar, opens: (hash: string) => boolean): AddressBar {
  return {
    read: () => {
      const hash = bar.read();
      return opens(hash) ? hash : '';
    },
    write: (hash) => bar.write(hash),
  };
}

/**
 * `localStorage`, looked up at each call: the lookup itself throws where storage is switched off,
 * and the canary catches what its calls throw (CORE-08).
 */
function bootStorage(win: Pick<Window, 'localStorage'>): BootStorage {
  return {
    getItem: (key) => win.localStorage.getItem(key),
    setItem: (key, value) => win.localStorage.setItem(key, value),
    removeItem: (key) => win.localStorage.removeItem(key),
  };
}

/**
 * Builds the app and mounts it on `#app`; undefined when the page has no such element. Rejects
 * when no catalogue loads (main.ts then loads another deployed build once, CORE-13).
 */
export async function startApp(browser: Browser, parts: AppParts): Promise<App | undefined> {
  const doc = browser.document;
  const element = doc.getElementById('app');
  if (element === null) return undefined;
  const homeServer = import.meta.env.SALON_ANDROID ? parts.homeServer : undefined;

  // 1. Time, the log and Diagnostics (salon-diag opens on its first write, a second after start).
  const clock = createWebClock();
  const log = createLogger({ thread: 'main', clock });
  const storage = parts.storage ?? createIdbStorage({ clock });
  const diagnostics = createDiagnosticsService({
    clock,
    logger: log,
    open: () => openDiagDb(storage),
  });
  const frame = (fn: () => void): void => {
    browser.window.requestAnimationFrame(fn);
  };

  // 2. The device and its profile, the UI mode (synchronous: the TV layout's root size is there
  // before the first paint), then the language.
  const device = webDevice({
    document: doc,
    navigator: browser.navigator,
    screen: browser.screen,
    devicePixelRatio: browser.window.devicePixelRatio,
    isSecureContext: browser.window.isSecureContext,
  });
  const profile = capabilityProfileFor(device);
  const boot = bootStorage(browser.window);
  const ui = startUiMode(
    {
      search: browser.location.search,
      matchMedia: (query) => browser.window.matchMedia(query),
      session: () => browser.window.sessionStorage,
      boot,
    },
    device,
  );
  const unbindUi = bindUiModeRoot(ui.state, doc.documentElement);
  const i18n = await createI18n({
    deviceLanguage: browser.navigator.language,
    // Settings → Display → Interface language (UI-09), as salon.boot's copy has it.
    choice: bootLanguage(boot),
    // The mode test first and inline: a production build folds it to `false` and drops the
    // pseudo-locale from the bundle.
    ...(import.meta.env.MODE === 'test' && asksForPseudoLocale(browser.location.search)
      ? { pseudo: pseudoCatalogue }
      : {}),
  });
  bindDocumentLanguage(i18n, doc.documentElement);

  // 3. The data worker. Its failure can come before the shell exists: shown once it does.
  const mounted: { shell?: Shell; accounts?: StartedAccounts } = {};
  let workerFailed = false;
  const reportFailure = (): void => {
    workerFailed = true;
    const { shell } = mounted;
    if (shell !== undefined)
      showStartFailure(shell.context.overlays, () => browser.location.reload());
  };
  const data = connectDataWorker(parts.worker(), {
    limits: profile.limits,
    log,
    // The saved accounts come with step 7, before any category is opened.
    indexOf: (id) => indexPlaceOf(mounted.accounts?.services.account(id)),
    onFailed: reportFailure,
  });

  // 4. The library and the secrets, before the controller (CORE-11a §11.6).
  const randomBytes = (): Uint8Array => browser.crypto.getRandomValues(new Uint8Array(16));
  const redactor = createRedactor(log);
  const stored = await openAccountStorage({
    storage,
    boot,
    clock,
    log,
    randomBytes,
  });
  // At start, and again after an import (US-41).
  const readLanguage = (): Promise<void> =>
    stored === undefined
      ? Promise.resolve()
      : connectLanguageSetting(i18n, { db: stored.db, boot, clock, log });
  if (stored !== undefined) {
    const settings = { db: stored.db, boot, clock, log };
    await Promise.all([connectUiModeSetting(ui, settings), readLanguage()]);
  }
  // The track preferences (US-44a), read while the rest starts: the first play is the user's, long
  // after. US-44 AC9's notice reads this device's capability data.
  const trackService = createTrackService({
    clock,
    log,
    subtitleGaps: subtitleGapsFor(profile.id),
    ...(stored === undefined ? {} : { db: stored.db }),
  });
  void trackService.load();
  // Settings → Playback → When a stream fails (US-66): the choice, held and written here; the
  // other-sources policy, made later with the player (US-65), reads it and follows it.
  const kept = { clock, log, ...(stored === undefined ? {} : { db: stored.db }) };
  const otherSources = createOtherSourcesSetting(kept);
  void otherSources.load();
  // Settings → Playback → Autoplay next episode (US-35), which the player follows.
  const autoplay = createAutoplaySetting(kept);
  void autoplay.load();
  // The channel watched last (CORE-11e), for Home's row "Continue"; step 7 follows the player.
  const lastChannel = createLastChannelSetting(kept);
  const lastChannelRead = lastChannel.load();
  // Settings → Playback → When Salon opens (PERS-05), read before step 9.
  const startSetting = createStartSetting(kept);
  const startRead = startSetting.load();

  // 5. Input, lifecycle, and the one `<video>` (AGENTS.md rule 4): `playsinline` for the iPhone.
  // The key map is PLT-03's data for this device; focus imports ports only, so the lookup is
  // passed in. The history trap goes in at the first input; where Back comes from is the map's.
  const keyMap = keyMapFor(device);
  // No key is kept but by Diagnostics' key test, while it runs (US-52 AC5).
  let keyTest: Parameters<DiagnosticsPageDeps['listenToKeys']>[0] = null;
  const input = createInputSource({
    document: doc,
    window: browser.window,
    keys: (key) => actionForKey(keyMap, key),
    clock,
    mode: INITIAL_INPUT_MODE[ui.mode.get()],
    keyLog: (entry) => keyTest?.(entry),
    history: browser.history,
    backDelivery: keyMap.backDelivery,
  });
  const lifecycle = createWebLifecycle({
    document: doc,
    window: browser.window,
    navigator: browser.navigator,
    log,
  });
  const stopFlushing = lifecycle.on('hidden', () => void diagnostics.flush());
  // Taps, clicks and mouse moves, which the InputSource doesn't send: input too for the 4-h
  // "Still watching?" count and the 30 s watchdog (US-47).
  const activity = createPointerActivity({ document: doc, clock });
  const video = doc.createElement('video');
  video.setAttribute('playsinline', '');

  // 6. The controller, before the focus engine (see the header). The classifier's account check,
  // resume saving and the banner's now/next reach services step 7 makes: the session's paced
  // check once it exists (03 §6.3: `play-refused` bypasses the 30 s pacing once), else the data
  // runtime's; the library; an account's catalogue (US-23b, and an episode's place, CORE-20).
  const playDiagnostics = createPlaybackDiagnostics(diagnostics);
  const late: {
    check: AccountCheck;
    library: LibraryService | null;
    catalogueOf: ResumeSaverDeps['catalogueOf'];
    nowNext: NowNextLookup | null;
  } = {
    check: (id, signal) => data.checkAccount(id, signal),
    library: null,
    catalogueOf: () => null,
    nowNext: null,
  };
  // The engines and the RouteSelector (US-43) over them; its learned failures are read while the
  // rest starts (`routes()` is synchronous; a play before then goes by the table alone).
  const engines = [
    createHtml5EngineFactory({ clock, pictureSize: tellsPictureSize(profile.id) }),
    createHlsjsEngineFactory({ clock }),
  ];
  const routes = createRouteSelector({
    device,
    profile,
    dataVersion: CAPABILITY_TABLE.dataVersion,
    engines,
    clock,
    log,
    ...(stored === undefined ? {} : { db: stored.db }),
  });
  void routes.load();
  // The classifier watched (US-51b): a refused start names its item while the controller waits
  // its 3 s and tries once more, so the player says why.
  const busy = watchBusyRetry();
  // Other sources (US-65): the resolver holds a copy's account session, and the policy refuses a
  // start from an account it holds out, once its lazy parts are made (./other-sources.ts).
  const sources = createSourcesSlot(data);
  // Grouped Live TV's zap lists and their rows (US-67b): a failed row's other sources are known at
  // once (ADR-0020 §4.9), and the list over the video shows the entry's rows.
  const zap = createGroupedZapLists();
  const playback = (parts.createPlaybackController ?? createPlaybackController)({
    clock,
    log,
    resolver: sources.resolver,
    refuse: sources.refuse,
    movesOn: sources.movesOn,
    routes,
    profile,
    device,
    engines,
    host: createVideoHost(video),
    // US-45d: an `intent:` URL on an Android browser; the hint's wait and the page hidden.
    external: createWebExternalPlayer({
      profile,
      engineMajor: device.engine.major,
      clock,
      lifecycle,
    }),
    lifecycle,
    input,
    activity,
    lease: createStreamLease({ log }),
    // The orders from Settings → Audio and subtitles (US-44a; the household's defaults FR → AR → EN
    // audio, AR → FR → EN subtitles for another language), read at each choice, and the item's
    // remembered choice in salon-library (none when it didn't open: the page session).
    tracks: createTrackPolicy({
      log,
      clock,
      prefs: () => trackService.prefs.get(),
      ...(stored === undefined ? {} : { memory: stored.library }),
    }),
    classify: busy.watch(
      createFailureClassifier({
        online: lifecycle.online,
        check: (id, signal) => late.check(id, signal),
      }),
    ),
    observer: joinObservers(
      createResumeSaver({
        library: () => late.library,
        catalogueOf: (id) => late.catalogueOf(id),
      }),
      playDiagnostics.observer,
    ),
    nowNext: (channel, signal, accountId) =>
      late.nowNext?.(channel, signal, accountId) ?? Promise.resolve([]),
  });
  const unwatchPlayback = playDiagnostics.watch(playback.state);

  // 7. The accounts: the saved active one opens; the catalogue follows it.
  const accounts: StartedAccounts | undefined =
    stored === undefined
      ? undefined
      : await startAccounts(stored, {
          data,
          playback,
          clock,
          log,
          randomBytes,
          setSecrets: (values) => redactor.accounts(values),
          ...(parts.createAccountServices === undefined
            ? {}
            : { createAccountServices: parts.createAccountServices }),
        });
  if (accounts !== undefined) {
    mounted.accounts = accounts;
    const saved = accounts.services.session;
    late.check = (id) => saved.refreshStatus(id, 'play-refused');
  }
  const session: WebSession =
    accounts === undefined
      ? (await import('./login-parts.ts')).createPageSession({
          data,
          clock,
          log,
          redactor,
          randomBytes,
        })
      : createSavedSession({
          session: accounts.services.session,
          accounts: accounts.services.accounts,
          clock,
          log,
          redactor,
          problem: accounts.problem,
          ...(stored === undefined
            ? {}
            : { settings: stored.db, details: { db: stored.db, secrets: stored.secrets } }),
        });
  const catalogue = createCatalogueService({ data, active: session.active, log });
  // The view (US-69: All accounts, or the account in use alone), read before the shell mounts, and
  // any saved account's catalogue, for the banner and a route that names one (./several-accounts.ts).
  let several: SeveralAccounts | undefined;
  /** What the accounts have together, made below. */
  let groupedLive: GroupedLiveSlot | undefined;
  late.catalogueOf = (id) => several?.catalogues.of(id) ?? catalogue;
  // The banner asks for the channel of each press once it has stayed 300 ms (US-23 AC4), from the
  // account it plays from: a row of grouped Live TV and a copy have their own provider's channel
  // ID, which is another channel in the account in use (ADR-0020 §4.8). The page session has the
  // one account in use.
  late.nowNext = (channel, signal, accountId) => {
    const reader = accountId === undefined ? undefined : several?.catalogues.of(accountId);
    return channelProgrammes({ catalogue: reader ?? catalogue, clock })(channel, signal);
  };
  // The companion (CORE-12), asked at step 10: until it has answered, no part of it is there.
  const companionHttp =
    parts.companionHttp ??
    createFetchTransport({ clock, isOnline: () => browser.navigator.onLine });
  const companion = createCompanionClient({
    http: companionHttp,
    baseUrl: WEB_COMPANION_BASE_URL,
    log,
  });
  if (accounts !== undefined && stored !== undefined) {
    several = await startSeveralAccounts({
      services: accounts.services,
      saved: session.saved,
      catalogue,
      data,
      db: stored.db,
      clock,
      log,
      replace: replaceAccountPath,
      status: accountStatusPath,
    });
    sources.connect({
      playback,
      data,
      services: accounts.services,
      accounts: accounts.services.session.accounts,
      catalogues: several.catalogues,
      mode: otherSources.mode,
      sourcesOf: zap.sourcesOf,
      household: {
        load: () => groupedLive?.across.load() ?? Promise.resolve(null),
        loaded: () => groupedLive?.across.loaded() ?? null,
        takingPart: several.view.takingPart,
        languages: () => trackService.prefs.get().audio,
      },
      companion: {
        capabilities: companion.capabilities,
        http: companionHttp,
        baseUrl: WEB_COMPANION_BASE_URL,
      },
      profile,
      engineMajor: device.engine.major,
      db: stored.db,
      clock,
      log,
    });
  }
  const stopLastChannel = followLastChannel({
    kept: lastChannel,
    playback: playback.state,
    clock,
    ...(accounts === undefined ? {} : { services: accounts.services }),
  });
  // The active host's choices and library: for the page only when salon-library didn't open.
  const keep = stored === undefined ? {} : { library: stored.library };
  const languages = createContentLanguageService({
    active: session.active,
    catalogue,
    clock,
    log,
    isAdult: adultCategoryRule(),
    ...keep,
  });
  const library = createLibraryService({
    active: session.active,
    languages,
    clock,
    log,
    lifecycle,
    lastChannel: lastChannel.value,
    ...keep,
    ...(stored === undefined
      ? {}
      : {
          onStored: (listener) =>
            stored.library.onStored((records) => {
              if (records.imported === true) listener(records);
            }),
        }),
  });
  late.library = library;
  let search: SearchSlot | undefined;
  // Live TV, the library and the film and series rails across the accounts (US-67, US-69b): one
  // lazy chunk, loaded by the first screen that needs it with two or more saved accounts.
  if (several !== undefined && accounts !== undefined && stored !== undefined) {
    groupedLive = createGroupedLiveSlot({
      zap,
      setting: several.groupedLive,
      view: several.view,
      catalogues: several.catalogues,
      accounts: accounts.services.session.accounts,
      account: accounts.services.account,
      pool: accounts.services.pool,
      data,
      languages,
      library,
      records: stored.library,
      lastChannel: lastChannel.value,
      playback: playback.state,
      device: {
        languages: () => trackService.prefs.get().audio,
        profile,
        engineMajor: device.engine.major,
      },
      // Salon's own categories (US-72).
      salon: {
        replacedSince: accounts.services.replacedSince,
        db: stored.db,
        maxCategoryBytes: profile.limits.maxCategoryBytes,
        lifecycle,
        home: () => search?.home() ?? Promise.reject(new Error('no search')),
        offersOrigins: () => companion.capabilities.get()?.features.titleOrigins === true,
      },
      clock,
      log,
    });
  }
  // Search across the accounts (US-37): a lazy chunk, loaded when Search first opens. Only where the
  // accounts are saved: the page's own session has neither its tab nor its screen.
  if (several !== undefined && accounts !== undefined && stored !== undefined) {
    search = createSearchSlot({
      across: () => groupedLive?.across.load() ?? Promise.resolve(null),
      accounts: accounts.services.session.accounts,
      account: accounts.services.account,
      keep: accounts.services.keepIndexRef,
      pool: accounts.services.pool,
      secrets: stored.secrets,
      library: stored.library,
      view: several.view,
      live: several.groupedLive,
      catalogues: several.catalogues,
      companion: {
        capabilities: companion.capabilities,
        start: () => companion.start(),
        http: companionHttp,
        baseUrl: WEB_COMPANION_BASE_URL,
      },
      playback: playback.state,
      data,
      languages,
      clock,
      log,
    });
  }
  // Export and import (US-41): what it changes, its owners here read again.
  const backup =
    stored === undefined || accounts === undefined || several === undefined
      ? null
      : createBackupSlot({
          stored,
          services: accounts.services,
          flush: () => library.flush(),
          reload: {
            tracks: () => trackService.load(),
            autoplay: autoplay.load,
            otherSources: otherSources.load,
            groupedLive: () => several.groupedLive.load(),
            language: readLanguage,
            salonCategories: () => groupedLive?.choices.reload() ?? Promise.resolve(),
          },
          parseLanguage: parseLanguageChoice,
          buildId: import.meta.env.SALON_ANDROID ? import.meta.env.SALON_BUILD_ID : runningBuild(),
          randomBytes,
          clock,
          log,
        });
  // Settings → Data and privacy (US-53): each action stops playback first. A part of its own, asked
  // for with Settings' chunk (CHORE-SIZE-17).
  const dataPrivacy = async (): Promise<SettingsData> => {
    const { createDataPrivacy } = await import('./data-privacy.ts');
    const actions = createDataPrivacy({
      playback,
      session,
      data,
      library,
      lastChannel,
      libraryOpened: stored !== undefined,
      deleteDatabase: (name) => storage.deleteDatabase?.(name) ?? Promise.resolve(),
      boot,
      clock,
      log,
      reload: () => browser.location.reload(),
      welcome: WELCOME_PATH,
      ...(accounts === undefined ? {} : { accounts: accounts.services.accounts }),
      ...(stored === undefined ? {} : { canary: stored.canary }),
      ...(several === undefined || accounts === undefined
        ? {}
        : {
            household: {
              byTitle: goesByTitle(several.view, accounts.services.session.accounts),
              load: () => groupedLive?.across.load() ?? Promise.resolve(null),
            },
          }),
    });
    // Export and Import library (US-41): where there is a file picker, as for a subtitle file.
    return filePicker && backup !== null ? { ...actions, backup } : actions;
  };

  // 8. The focus engine. The DOM focus moved by itself (a click, the Tab key): it follows (05 §5.7).
  const engine = (parts.createFocusEngine ?? createFocusEngine)({
    dir: derived([i18n.translator], ([translator]) => translator.dir),
    logger: log,
  });
  const follow = (event: FocusEvent): void => {
    if (event.target instanceof Element) engine.followDom(event.target);
  };
  doc.addEventListener('focusin', follow);
  // A UI-mode switch restyles the page: the free zones are measured again once the views that
  // read the mode have rendered (ADR-0006 §2), on the next frame.
  let stopped = false;
  const stopRelayout = ui.mode.subscribe(() => {
    browser.window.requestAnimationFrame(() => {
      if (!stopped) engine.relayout();
    });
  });

  // 9. The shell. The lists hand a chosen item to the player through its launcher (US-42), which
  // reads the UI mode each time it opens, so a switch applies from the next play. A film's Subtitles menu
  // loads a subtitle file where the device has a file picker (PLY-07a: capability data). The
  // film page and the player share the first-use link warning before Copy stream link (US-45a).
  const links = createLinkWarning(stored === undefined ? undefined : stored.db);
  const filePicker = subtitleFilesFor(profile.id, device);
  const player = playerFeature({
    get uiMode() {
      return ui.mode.get();
    },
    subtitleFiles: filePicker,
    links,
    busyRetry: busy.refused,
    sources: () => sources.load(),
    autoplay: autoplay.value,
    // Another saved account's item names it in the route (US-69); a player opened with one account
    // gets the other sources once a second is saved.
    session,
    several: () => session.saved.list.get().length >= 2,
    // A channel chosen from grouped Live TV (US-67b): the list over the video shows its entry. One resumed
    // from Home finds its list among Live TV's.
    ...(groupedLive === undefined
      ? {}
      : {
          grouped: {
            zap,
            lists: groupedLive.loaded,
            copies: sources.load,
            accounts: groupedLive.live,
          },
        }),
  });
  // A chosen film opens its detail page (US-27), whose Play hands it to the player.
  const movieDetail = movieDetailFeature({ session, player, links, sources: () => sources.load() });
  // A chosen series opens its page (US-33): its seasons, its episodes, and Play through the player.
  const seriesDetail = seriesDetailFeature({ session, player, sources: () => sources.load() });
  // Receive from my phone (US-05a, TV) and Send to TV (US-05b, the other modes) show while the
  // companion offers the handoff and accounts can be saved here; their calls go through its transport.
  const handoff = handoffParts({
    companion,
    http: companionHttp,
    baseUrl: WEB_COMPANION_BASE_URL,
    accounts:
      accounts === undefined || stored === undefined
        ? undefined
        : { services: accounts.services, secrets: stored.secrets, session },
    clock,
    log,
    ...(import.meta.env.SALON_ANDROID &&
      homeServer !== undefined && {
        server: {
          path: SERVER_PATH,
          known: homeServer.origin() !== null,
          silent: companion.silent,
        },
        lifecycle,
      }),
  });
  // The account form (US-02), its check card's Save and send to TV with the companion (US-05b).
  const addAccount = accountForm({
    session,
    receive: handoff.formEntry,
    ...(handoff.send === null ? {} : { send: handoff.send.entry }),
  });
  // The Accounts manager (US-06) and the header's account switcher (US-07): every saved account
  // (or the page's one), the form's route for Add account and its replace mode (US-08); Home after
  // a switch, Welcome once the last one is deleted. With two or more, the switcher is the chooser
  // (US-69: All accounts or one), over the same view as the header's chip and Home's banners.
  const accountsDeps = {
    accounts: session.saved,
    ...(several === undefined ? {} : { view: several.view }),
    add: addAccount.path,
    receive: handoff.entry,
    // Send to TV (US-05b) after Add account and in each account's menu, with the companion.
    ...(handoff.send === null ? {} : { send: handoff.send.entry }),
    replace: replaceAccountPath,
    home: HOME_PATH,
    welcome: WELCOME_PATH,
  };
  // Every poster and logo loads through one queue, at the size its use needs on this screen.
  const imageScreen = watchImageScreen(browser.window, ui.mode);
  // The screens' lists and their first images, timed for the perf log (CORE-14).
  const timing = createCatalogueTiming({ diagnostics, clock, frame });
  // "Update available" on Home and Reload now on a screen whose chunk didn't load (CORE-13).
  const updates = (parts.createUpdateService ?? createUpdateService)({
    clock,
    log,
    running: runningBuild(),
    fetchVersion: fetchVersionJson,
    playback,
    lifecycle,
    reload: () => browser.location.reload(),
  });
  // What the home server says of itself, its film database's key with it (CMP-06): Diagnostics' line
  // and About's notice.
  const health = async () => {
    const { readHealth } = await import('./device-report.ts');
    return readHealth(companion, companionHttp, WEB_COMPANION_BASE_URL);
  };
  // The channel watched last, at a fresh start of a device that chose it (PERS-05); else null: Home.
  await startRead;
  const opens =
    startSetting.value.get() === 'home' || session.active.get() === null
      ? null
      : await startOnChannel({
          page: { hash: browser.location.hash, performance: browser.performance },
          read: lastChannelRead,
          library,
          languages,
          db: stored?.db,
          clock,
          playback: playback.state,
          together: several?.view.together,
          across: groupedLive?.across,
          account: session.active,
          player,
          accounts: { zap },
        }).catch(() => null);
  const shell = createShell({
    env: { staging: isStagingOrigin(browser.location) },
    clock,
    i18n,
    ui,
    images: watchImages(createImagePipeline({ screen: imageScreen.get, clock }), () =>
      timing.imageShown(),
    ),
    // Live TV (US-19): a chosen channel plays in the player. Movies (US-26): a chosen film opens
    // its detail page (US-27); the sort is kept per host in salon-library (for the page only when
    // it didn't open). Settings (UI-08): Accounts opens the Accounts manager, Audio and subtitles
    // US-44a's, Show adult categories the library's (US-49), Content languages US-63b's,
    // Diagnostics US-52a's and Data and privacy's actions the root's (US-53).
    features: [
      // Welcome (US-01): Add an account opens the form; Try again asks a silent home server.
      onboardingFeature({
        form: addAccount.path,
        problem: session.problem,
        receive: handoff.entry,
        server: { silent: companion.silent, ask: () => companion.start() },
      }),
      addAccount.feature,
      accountsFeature(accountsDeps),
      // Receive from my phone (US-05a): the code, then the accounts received, and Keep.
      receiveFeature(
        handoff.deps({
          form: addAccount.path,
          welcome: WELCOME_PATH,
          accounts: ACCOUNTS_PATH,
        }),
      ),
      // Send to TV (US-05b; S05 at `#/send?code=`), over the same HandoffService.
      ...(handoff.send === null ? [] : [sendToTvFeature(handoff.send.deps)]),
      // "What does your family watch?" (US-63a): after the first save on a host with no choice yet.
      languagesFeature(),
      homeFeature({
        account: session.active,
        player,
        details: { movie: movieDetail, series: seriesDetail },
        ...(several === undefined
          ? {}
          : { accounts: { takingPart: several.view.takingPart, zap, copies: sources.load } }),
        expiry: expiryLine(accountsDeps),
      }),
      liveFeature({
        session,
        player,
        ...(groupedLive === undefined ? {} : { accounts: groupedLive.live, copies: sources.load }),
      }),
      moviesFeature({
        session,
        player,
        details: movieDetail,
        ...(stored === undefined ? {} : { prefs: stored.library }),
        ...(several === undefined
          ? {}
          : { takingPart: several.view.takingPart, view: several.view.view }),
        ...(groupedLive === undefined
          ? {}
          : { salon: groupedLive.salonTitles, offersSalon: groupedLive.offersSalonTitles }),
      }),
      movieDetail,
      // Series (US-32): the same grid, its sort in the same record; US-33's page is its `details`.
      seriesFeature({
        session,
        player,
        details: seriesDetail,
        ...(stored === undefined ? {} : { prefs: stored.library }),
        ...(several === undefined
          ? {}
          : { takingPart: several.view.takingPart, view: several.view.view }),
        ...(groupedLive === undefined
          ? {}
          : { salon: groupedLive.salonTitles, offersSalon: groupedLive.offersSalonTitles }),
      }),
      seriesDetail,
      // Search (US-37): channels, films and series of every account, each in its own screens.
      ...(search === undefined
        ? []
        : [
            searchFeature({
              service: search.service,
              movies: movieDetail,
              series: seriesDetail,
              player,
              zap,
              ...(import.meta.env.SALON_ANDROID &&
                homeServer?.origin() === null && { server: SERVER_PATH }),
            }),
          ]),
      player,
      settingsFeature({
        accounts: ACCOUNTS_PATH,
        adult: library,
        // Playback → When a stream fails (US-66): shown with two or more saved accounts; so is
        // Accounts → Live TV from every account (US-67).
        otherSources: { setting: otherSources, accounts: session.saved },
        ...(several === undefined
          ? {}
          : {
              liveTogether: {
                setting: several.groupedLive,
                view: several.view,
                accounts: session.saved,
              },
            }),
        // Content → Hidden from Salon's categories (US-72 AC12): with two or more saved accounts.
        ...(groupedLive === undefined ? {} : { salon: groupedLive.choices.get }),
        ...(stored === undefined ? {} : { start: startSetting }),
        autoplay: { on: autoplay.value, set: autoplay.set },
        // About → Open-source licences (US-54): the build's own list, read when the page opens.
        licences: fetchLicences,
        health,
        ...(import.meta.env.SALON_ANDROID &&
          homeServer !== undefined && { serverAddress: () => homeServer.origin() }),
        pages: {
          ...(import.meta.env.SALON_ANDROID &&
            homeServer !== undefined && { homeserver: homeServerPage(homeServer) }),
          tracks: trackSettingsPage,
          // Content languages (US-63b): the step's screen in its Settings variant; with two or more
          // saved accounts, for each server (US-68).
          languages: languagesSettingsPage(groupedLive?.languages),
          // Diagnostics (US-52a): CORE-14's logs and the facts only the root knows; the host of
          // every account this page has known is masked wherever it would show (US-10), as every
          // URL and IP address is.
          diagnostics: diagnosticsPage({
            diagnostics,
            device,
            profile: profile.id,
            viewport: () => ({ w: browser.window.innerWidth, h: browser.window.innerHeight }),
            rules: { formats: CAPABILITY_TABLE.dataVersion, keys: KEY_MAP_TABLE.dataVersion },
            hosts: () => session.hosts(),
            listenToKeys: (listener) => {
              keyTest = listener;
            },
            report: async () => {
              if (import.meta.env.SALON_ANDROID && parts.deviceReport !== undefined) {
                return parts.deviceReport;
              }
              const { readDeviceReport } = await import('./device-report.ts');
              const { window, navigator } = browser;
              return readDeviceReport({ device, profile, clock, window, navigator });
            },
            health,
          }),
        },
        data: dataPrivacy,
      }),
    ],
    root: session.active.get() === null ? WELCOME_PATH : HOME_PATH,
    // The header (UI-07): the account chip, which opens the account switcher (US-07); so does the
    // check card's Switch account. With two or more saved accounts it names the view (US-69).
    header: { account: { ...session.header, several: headerAccountsView(accountsDeps) } },
    switcher: accountSwitcher(accountsDeps),
    // A route may name another saved account (`?acc=`, US-69; ADR-0020 §12).
    ...(several === undefined ? {} : { accounts: several.pages }),
    // An error about the account in use offers its replace form (US-08) and its Status (US-50).
    replaceActive: derived([session.active], ([active]) =>
      active === null ? null : replaceAccountPath(active.id),
    ),
    statusActive: derived([session.active], ([active]) =>
      active === null ? null : accountStatusPath(active.id),
    ),
    address: writeOnly(
      browserAddressBar(browser),
      (hash) => handoff.send !== null && opensSend(hash),
    ),
    engine,
    // The first screen taking the focus, when it is Home, ends the cold start (M1, CORE-14).
    focus: homeReadyKeeper(engineFocusKeeper(engine, doc), {
      atHome: session.active.get() !== null && opens === null,
      clock,
      frame,
      diagnostics,
      // Then what a press on an account needs (docs/04 B7), so that no press waits for it.
      shown: () => void accounts?.services.loadChanges(),
    }),
    // "Leave Salon?" → Leave: back past the history trap (ADR-0006 §4; `Platform.exit` on the web).
    exit: () => input.exit(),
    services: {
      catalogue: timing.wrap(catalogue),
      playback,
      languages,
      library,
      ...(groupedLive === undefined ? {} : { across: groupedLive.across }),
      tracks: trackService,
      playability: routes,
      // An offline panel tries again once the device is back; an error about the active account
      // words its expiry and the screens it reports (US-51b).
      online: lifecycle.online,
      accountStatus: derived([session.header.active], ([view]) => view?.status ?? null),
    },
    video: { element: video },
    updates,
    onError: () => log.error('shell: a screen failed to open'),
  });
  mounted.shell = shell;
  const stopHome = shell.context.navigation.path.subscribe((path) =>
    updates.atHome(path === HOME_PATH),
  );
  // Every input after the controller's (step 6): the press feedback, then the focus engine and
  // the rest of the Back pipeline. A Back is always the app's: one press never leaves the page.
  const press = createPressFeedback(doc);
  input.subscribe((event) => {
    press(event);
    return shell.handle(event);
  });
  shell.mount(element);
  // Over Home, whose screen isn't made before Back shows it.
  opens?.(shell.context.navigation);
  if (workerFailed) reportFailure();

  // 10. The companion (CORE-12): asked once the first screen has painted, never waited for.
  // Its answer turns the handoff's screens on, or keeps them hidden; once it is in, Send to TV
  // stops saying it is asking (US-05b; ADR-0012 §11).
  const stopAsking = afterFirstPaint(frame, clock, () => {
    void companion.start().then(() => handoff.answered());
  });

  return {
    shell,
    engine,
    playback,
    session,
    ui,
    log,
    diagnostics,
    companion,
    backup,
    async stop() {
      stopAsking();
      companion.dispose();
      shell.unmount();
      stopHome();
      updates.dispose();
      stopped = true;
      stopRelayout();
      imageScreen.dispose();
      unbindUi();
      await playback.stop('back');
      sources.dispose();
      playback.dispose();
      stopLastChannel();
      search?.dispose();
      groupedLive?.dispose();
      several?.catalogues.dispose();
      // The positions still paced are stored before the library closes.
      await library.flush();
      library.dispose();
      languages.dispose();
      unwatchPlayback();
      stopFlushing();
      await diagnostics.flush();
      diagnostics.dispose();
      input.dispose();
      activity.dispose();
      lifecycle.dispose();
      doc.removeEventListener('focusin', follow);
      accounts?.dispose();
      data.close();
    },
  };
}
