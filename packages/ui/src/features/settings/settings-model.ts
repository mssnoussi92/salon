// The Settings screens' models (UI-08; 05 §4.12, §4.12.3; ADR-0014 §4): framework-free stores and
// methods, no I/O in the views. Settings itself (S17) keeps the section the pane shows, which Back
// brings back with the focus; About (S19) shares the version line and the row to the Open-source
// licences page (US-54, licences-model.ts). Choices apply at once and are
// announced with a toast in the language they are made in (05 §4.12 "Switches change at once";
// §4.12.3 "announced in the new language"). Show adult categories (US-49) is the library's switch
// for the active provider host: it flips at once, and the toast says so once it is stored; so does
// Autoplay next episode (US-35), this device's. The
// Content languages row carries its summary (US-63b; 05 §4.12), read while Settings shows. When a
// stream fails (US-66) is the other-sources policy's device setting: the choice moves at once, and
// the toast says so once it is stored (05 §4.12 "The new state is announced"). Data and privacy's
// actions are models of their own (US-53, data-model.ts; Export and Import library, US-41,
// backup-model.ts).
import {
  DEFAULT_OTHER_SOURCES_MODE,
  type AccountsViewMode,
  type OtherSourcesMode,
} from '@salon/core/app';
import { AppFailure, type SalonCategory } from '@salon/core/domain';
import { derived, writable, type ReadableStore, type UiMode } from '@salon/core/ports';
import type { MessageKey } from '../../i18n/types.ts';
import type { LanguageChoice, Locale } from '../../i18n/locale.ts';
import type { AppContext, ScreenModel, UiModeChoice, UiModeState } from '../../shell/types.ts';
import { createBackupModel, type BackupModel } from './backup-model.ts';
import { createDataModel, type DataModel, type DataScope } from './data-model.ts';
import { hasFilmDatabase } from './film-database.ts';
import { createLanguagesSummary, type LanguagesSummary } from './languages-summary.ts';
import { ABOUT_PATH, LICENCES_PATH, PAGE_PATHS, SETTINGS_PATH } from './paths.ts';
import { hiddenOf, visibleSections } from './sections.ts';
import type {
  Section,
  SectionId,
  SettingsShared,
  StartScreen,
  VersionState,
  Working,
} from './types.ts';
import { fetchVersionJson, parseVersionInfo } from './version.ts';

/** A language's own name (05 §7.6): the same words in both catalogues. */
export const LANGUAGE_NAME = {
  en: 'settings.language.en',
  fr: 'settings.language.fr',
} as const satisfies Readonly<Record<Locale, string>>;

export const MODE_NAME = {
  tv: 'settings.mode.tv',
  touch: 'settings.mode.touch',
  desktop: 'settings.mode.desktop',
} as const satisfies Readonly<Record<UiMode, string>>;

/** A switch's value without the switch (a test's shell): never on. */
const OFF: ReadableStore<boolean> = writable(false);

/** Without the chooser (one saved account): All accounts, the view's default. */
const ALL: ReadableStore<AccountsViewMode> = writable('all');

/** When a stream fails, in 05 §4.12.4's order. */
export const OTHER_SOURCES_CHOICES: readonly OtherSourcesMode[] = ['auto', 'ask', 'off'];

/** Each choice's name and help line (05 §4.12.4). */
export const OTHER_SOURCES_WORDS = {
  auto: { name: 'settings.sources.auto', help: 'settings.sources.auto.help' },
  ask: { name: 'settings.sources.ask', help: 'settings.sources.ask.help' },
  off: { name: 'settings.sources.off', help: 'settings.sources.off.help' },
} as const satisfies Readonly<
  Record<OtherSourcesMode, { readonly name: MessageKey; readonly help: MessageKey }>
>;

/** When Salon opens, in 05 §4.12's order (PERS-05), and each choice's name. */
export const START_CHOICES: readonly StartScreen[] = ['home', 'last-channel'];
export const START_NAME = {
  home: 'header.tab.home',
  'last-channel': 'settings.start.channel',
} as const satisfies Readonly<Record<StartScreen, MessageKey>>;

/** Without the row (a test's shell): its default. */
const AT_HOME: ReadableStore<StartScreen> = writable('home');

/** Without the group (a test's shell): the policy's default. */
const ASK: ReadableStore<OtherSourcesMode> = writable(DEFAULT_OTHER_SOURCES_MODE);

const NOBODY: ReadableStore<DataScope> = writable({ inUse: null, saved: 0, progressOfAll: false });

/** No Content languages row: no summary to read. */
const NO_SUMMARY: ReadableStore<LanguagesSummary | null> = writable(null);

/** The rows that open a screen of their own. */
type PageRow = keyof typeof PAGE_PATHS | 'about' | 'accounts';

/** What Settings and About share. */
export interface SettingsBaseModel extends ScreenModel {
  /** The About pane's version line. */
  readonly version: ReadableStore<VersionState>;
  /** Reads `/version.json` unless it is known; again after a failure. */
  loadVersion(): void;
  /** About shows Film database: the home server has a key (CMP-06, US-73 AC6). */
  readonly films: ReadableStore<boolean>;
  /** Asks the home server, once for this screen; again after no answer. */
  loadFilms(): void;
  /** About shows the Open-source licences row: the root gives the build's list (US-54). */
  readonly licences: boolean;
  /** Opens the Open-source licences page (US-54). */
  openLicences(): void;
  /** ‹ Back (05 P4): what the Back key does at this level. */
  back(): void;
}

export interface SettingsModel extends SettingsBaseModel {
  /** What Settings shows, in 05 §4.12's order (05 P6: nothing that isn't built). */
  readonly sections: readonly Section[];
  /** The address names one section: where there is one page at a time, its rows are the page. */
  readonly page: boolean;
  /** The section the pane shows (TV, desktop): it follows the focus in the section list. */
  readonly selected: ReadableStore<SectionId>;
  select(id: SectionId): void;
  /** The Interface mode row's state: US-15's mode, what the device gives, the stored choice. */
  readonly uiMode: ReadableStore<UiModeState>;
  open(row: PageRow): void;
  /** The phone's list: a section's page, or at once the page its one row opens. */
  openSection(id: SectionId): void;
  chooseLanguage(choice: LanguageChoice): void;
  chooseMode(choice: UiModeChoice): void;
  /** Content → Show adult categories (US-49 AC2): off by default, and off without the switch. */
  readonly showAdult: ReadableStore<boolean>;
  /** Shows or hides adult categories everywhere at once (PAR-02 lite), for the active host. */
  setShowAdult(on: boolean): void;
  /** Accounts → Live TV from every account (US-67): on by default; off without the switch. */
  readonly liveTogether: ReadableStore<boolean>;
  /** The chooser's view: with one account chosen, the switch's help says when it acts. */
  readonly accountsView: ReadableStore<AccountsViewMode>;
  /** Live TV puts the accounts' channels together under All accounts, or doesn't, on this device. */
  setLiveTogether(on: boolean): void;
  /** Content → Hidden from Salon's categories (US-72 AC12), in the order they were hidden. */
  readonly salonHidden: ReadableStore<readonly SalonCategory[]>;
  /** The entry is in its list again; `name`: what the toast calls it, in the interface's language. */
  showSalon(category: SalonCategory, name: string): void;
  /** Playback → When Salon opens (PERS-05): Home until changed. */
  readonly start: ReadableStore<StartScreen>;
  /** Keeps the choice for the next start; announced once it is stored. */
  chooseStart(next: StartScreen): void;
  /** Playback → Autoplay next episode (US-35 AC2): on by default; off without the switch. */
  readonly autoplay: ReadableStore<boolean>;
  /** The next episode starts by itself, or doesn't, from now on, on this device. */
  setAutoplay(on: boolean): void;
  /** Playback → When a stream fails (US-66): the policy's choice, Switch automatically until changed (J9). */
  readonly otherSources: ReadableStore<OtherSourcesMode>;
  /** Applies the choice at once and keeps it on this device; announced once it is stored. */
  chooseOtherSources(mode: OtherSourcesMode): void;
  /**
   * Content → Content languages' summary (US-63b; 05 §4.12): the switches on and the categories
   * shown over listed. Null without the row or the service: the row keeps its hint.
   */
  readonly languagesSummary: ReadableStore<LanguagesSummary | null>;
  /** Data and privacy (US-53): null when the root gives no actions (the section is hidden). */
  readonly data: DataModel | null;
  /** Whom its rows act on; nobody without it. */
  readonly dataScope: ReadableStore<DataScope>;
  /** Its Export and Import library (US-41): null when the root gives none (both rows are hidden). */
  readonly backup: BackupModel | null;
  /** Home server's row (AND-03): the address in use. The Android app's alone. */
  readonly serverAddress?: (() => string | null) | undefined;
}

const NONE_HIDDEN: ReadableStore<readonly SalonCategory[]> = writable([]);

function createBase(ctx: AppContext, shared: SettingsShared): SettingsBaseModel {
  const known = shared.known;
  const version = writable<VersionState>(
    known === null ? { s: 'loading' } : { s: 'ready', info: known },
  );
  const films = writable(shared.knownFilms);
  let disposed = false;
  let reading = false;
  let asked = false;
  return {
    version,
    loadVersion() {
      if (reading || version.get().s === 'ready') return;
      reading = true;
      version.set(
        version.get().s === 'unavailable' ? { s: 'unavailable', retrying: true } : { s: 'loading' },
      );
      const done = (state: VersionState): void => {
        reading = false;
        if (!disposed) version.set(state);
      };
      (shared.version ?? fetchVersionJson)().then(
        (body) => {
          const info = parseVersionInfo(body);
          if (info !== null) shared.known = info;
          done(info === null ? { s: 'unavailable', retrying: false } : { s: 'ready', info });
        },
        () => done({ s: 'unavailable', retrying: false }),
      );
    },
    films,
    loadFilms() {
      if (asked || shared.health === undefined) return;
      asked = true;
      shared.health().then(
        (body) => {
          shared.knownFilms = hasFilmDatabase(body);
          if (!disposed) films.set(shared.knownFilms);
        },
        () => {
          asked = false;
        },
      );
    },
    licences: shared.licences !== undefined,
    openLicences() {
      if (shared.licences !== undefined) ctx.navigation.navigate(LICENCES_PATH);
    },
    back() {
      ctx.navigation.back();
    },
    dispose() {
      disposed = true;
    },
  };
}

/** `asked`: the section of the address, on its own page. */
export function createSettingsModel(
  ctx: AppContext,
  shared: SettingsShared,
  asked?: string,
): SettingsModel {
  const base = createBase(ctx, shared);
  const sections = visibleSections(shared);
  const summary = sections.some((s) => s.rows.includes('languages'))
    ? createLanguagesSummary(ctx)
    : undefined;
  const ids = new Set(sections.map((s) => s.id));
  const known = (id: string | undefined): id is SectionId => ids.has(id as SectionId);
  const opened = [asked, shared.section].find(known);
  if (opened !== undefined) shared.section = opened;
  const selected = writable<SectionId>(opened ?? sections[0]?.id ?? 'about');
  const words = () => ctx.i18n.translator.get();
  const { adult, autoplay, liveTogether, salon, start } = shared;
  const sources = shared.otherSources?.setting;
  const working: Working = (shared.working ??= writable(null));
  const { data } = shared;
  const open = (row: PageRow): void => {
    if (row === 'accounts') {
      // Accounts → Manage accounts: the Accounts manager (US-06), shown only when it is given.
      if (shared.accounts !== undefined) ctx.navigation.navigate(shared.accounts);
      return;
    }
    ctx.navigation.navigate(row === 'about' ? ABOUT_PATH : PAGE_PATHS[row]);
  };
  const actions = data === undefined ? null : createDataModel(ctx, data, working);
  const backup =
    data?.backup === undefined ? null : createBackupModel(ctx, data.backup, data.accounts, working);
  /**
   * The last toast of a row: a new one replaces it, so that quick presses (OK steps through the
   * values on the TV) leave one line.
   */
  let lastToast: (() => void) | undefined;
  const say = (text: string): void => {
    lastToast?.();
    lastToast = ctx.overlays.showToast({ text });
  };
  const sayAdult = (key: MessageKey & `settings.adult.${string}`): void => say(words().t(key));

  return {
    ...base,
    sections,
    page: known(asked),
    selected,
    select(id) {
      if (!ids.has(id)) return;
      shared.section = id;
      selected.set(id);
    },
    uiMode: ctx.ui.state,
    open,
    openSection(id) {
      shared.section = id;
      selected.set(id);
      const [row, ...more] = sections.find((section) => section.id === id)?.rows ?? [];
      if (more.length === 0 && (row === 'accounts' || row === 'diagnostics' || row === 'about')) {
        open(row);
      } else ctx.navigation.navigate(`${SETTINGS_PATH}/${id}`);
    },
    chooseLanguage(choice) {
      // In the new language once it applies: the translator has switched (05 §4.12.3). Nothing when
      // a later choice came first.
      const changed = (): boolean => {
        if (ctx.i18n.choice.get() !== choice) return false;
        const { t } = words();
        const locale = choice === 'auto' ? ctx.i18n.deviceLocale : choice;
        const name = t(LANGUAGE_NAME[locale]);
        say(
          t(
            'settings.language.changed',
            choice === 'auto' ? t('settings.language.auto', name) : name,
          ),
        );
        return true;
      };
      ctx.i18n.choose(choice).then(changed, (caught: unknown) => {
        // Applied, but this device didn't keep it (UI-09): it lasts until the page is reloaded.
        if (caught instanceof AppFailure && caught.error.op === 'save-settings') {
          if (changed()) say(words().t('settings.language.unsaved'));
        } else say(words().t('settings.language.failed'));
      });
    },
    chooseMode(choice) {
      // The mode applies within `choose`, keeping this screen (US-15 AC4); storing it may still
      // fail, and the mode then holds for this page only.
      const saved = ctx.ui.choose(choice);
      const { t } = words();
      const state = ctx.ui.state.get();
      const name = t(MODE_NAME[state.mode]);
      say(t('settings.mode.changed', choice === 'auto' ? t('settings.mode.auto', name) : name));
      saved.catch(() => say(words().t('settings.mode.unsaved')));
    },
    showAdult: adult?.showAdult ?? OFF,
    setShowAdult(on) {
      if (adult === undefined || adult.showAdult.get() === on) return;
      // The switch flips at once (the service applies the change before writing it); the toast
      // confirms once it is stored. A failed write has put the old value back: say so.
      adult.setShowAdult(on).then(
        () => sayAdult(on ? 'settings.adult.on' : 'settings.adult.off'),
        () => sayAdult('settings.adult.failed'),
      );
    },
    liveTogether: liveTogether?.setting.setting ?? OFF,
    accountsView: liveTogether?.view.view ?? ALL,
    setLiveTogether(on) {
      const setting = liveTogether?.setting;
      if (setting === undefined || setting.setting.get() === on) return;
      // As the other switches: at once, then the toast once it is stored or put back.
      setting.setSetting(on).then(
        () => say(words().t(on ? 'settings.live.on' : 'settings.live.off')),
        () => say(words().t('settings.live.failed')),
      );
    },
    salonHidden: salon === undefined ? NONE_HIDDEN : derived([salon.value], () => hiddenOf(shared)),
    showSalon({ id }, name) {
      salon?.show(id).then(
        () => say(words().t('settings.salon.shown', name)),
        () => say(words().t('settings.live.failed')),
      );
    },
    start: start?.value ?? AT_HOME,
    chooseStart(next) {
      if (start === undefined || start.value.get() === next) return;
      start.set(next).then(
        () => {
          const { t } = words();
          say(t('settings.start.changed', t(START_NAME[next])));
        },
        () => say(words().t('settings.live.failed')),
      );
    },
    autoplay: autoplay?.on ?? OFF,
    setAutoplay(on) {
      if (autoplay === undefined || autoplay.on.get() === on) return;
      // As the adult switch: at once, then the toast once it is stored or put back.
      autoplay.set(on).then(
        () => say(words().t(on ? 'settings.autoplay.on' : 'settings.autoplay.off')),
        () => say(words().t('settings.autoplay.failed')),
      );
    },
    otherSources: sources?.mode ?? ASK,
    chooseOtherSources(mode) {
      if (sources === undefined || sources.mode.get() === mode) return;
      // The circle moves at once (the policy applies the choice before writing it); the toast
      // confirms once it is stored, in the words of the choice. A failed write has put the old
      // choice back: say so.
      sources.setMode(mode).then(
        () => {
          const { t } = words();
          say(t('settings.sources.changed', t(OTHER_SOURCES_WORDS[mode].name)));
        },
        () => say(words().t('settings.sources.failed')),
      );
    },
    languagesSummary: summary?.summary ?? NO_SUMMARY,
    data: actions,
    dataScope: actions?.scope ?? NOBODY,
    backup,
    ...(import.meta.env.SALON_ANDROID && { serverAddress: shared.serverAddress }),
    snapshot: () => selected.get(),
    restore(saved) {
      if (typeof saved === 'string' && ids.has(saved as SectionId)) {
        selected.set(saved as SectionId);
      }
    },
    dispose() {
      summary?.dispose();
      backup?.dispose();
      base.dispose();
    },
  };
}

/** About (S19) on its own screen: the phone's, and Welcome's (US-54). */
export function createAboutModel(ctx: AppContext, shared: SettingsShared): SettingsBaseModel {
  return createBase(ctx, shared);
}
