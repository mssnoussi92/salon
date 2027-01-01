// The app shell (UI-01; ADR-0014; 03 §2.3 "App shell", §3.4.10, §3.6): what the composition root
// builds and mounts. It wires the navigation stack, the overlay layer and the context, and runs the
// Back pipeline (US-12; ADR-0006 §4) after the input source: the focused node's `onBack` through
// the focus engine, then the top dialog, the screen below with its focus, and "Leave Salon?".
import {
  derived,
  type Clock,
  type InputEvent,
  type Platform,
  type ReadableStore,
} from '@salon/core/ports';
import type { FocusEngine } from '@salon/focus';
import { h, render } from 'preact';
import type { ImagePipeline } from '../components/image-pipeline.ts';
import type { I18n } from '../i18n/types.ts';
import { accountRedirect } from './account-routes.ts';
import { loadAround } from './around.ts';
import { createHeaderModel, HEADER_SCOPE, type HeaderModel } from './header/header-model.ts';
import { hasSearch, sectionFallbacks } from './header/sections.ts';
import { openLeaveDialog } from './leave-dialog.tsx';
import { createNavigation, screenScope } from './navigation.ts';
import { createOverlays } from './overlays.ts';
import { ShellView } from './shell-view.tsx';
import { backClimbs } from './stage/back-climbs.ts';
import { createStage, PLAIN_STAGE } from './stage/stage-store.ts';
import { stageOfTouch } from './touch/entry.ts';
import type {
  AccountPages,
  AccountSwitcher,
  AddressBar,
  AppContext,
  AppEnv,
  AppServices,
  BackOutcome,
  FeatureModule,
  FocusKeeper,
  HeaderOptions,
  ShellUpdates,
  UiModeControl,
  VideoSlot,
} from './types.ts';
import { createUiMode } from './ui-mode.ts';

export interface ShellOptions {
  readonly env: AppEnv;
  readonly clock: Clock;
  /** The interface language, ready before the shell mounts (`createI18n`, UI-03). */
  readonly i18n: I18n;
  readonly features: readonly FeatureModule[];
  /** The first bottom entry and where Back ends: `/home` (`/welcome` with no account, US-01). */
  readonly root: string;
  /** `browserAddressBar(window)`. */
  readonly address: AddressBar;
  /**
   * The app's focus engine (US-11a): the shell provides it under AppContext (`FocusProvider`) and
   * gives each navigation entry its own `FocusScope` (WSK-01).
   */
  readonly engine: FocusEngine;
  /** `engineFocusKeeper(engine, document)`: how screens and dialogs get and give back the focus. */
  readonly focus: FocusKeeper;
  readonly platform?: Platform;
  /**
   * Back from Home in the Android app; "Leave Salon?" → Leave in a browser (ADR-0006 §4 step 4): the
   * platform's exit; on the web the input source's (back past its history trap). True: the page is going. False: it can't, so the device's next
   * Back leaves and a toast says so. Absent: Leave only closes the dialog.
   */
  readonly exit?: () => boolean;
  readonly services?: AppServices;
  /**
   * The UI mode (US-15): the root's `createUiMode`, bound to the root attributes. Default: desktop,
   * for the page only (a test's shell).
   */
  readonly ui?: UiModeControl;
  readonly video?: VideoSlot;
  /**
   * The header above the top-level screens (UI-07): the active account's chip. Each section no
   * feature registered opens a "coming soon" screen. Absent: no header (a test's shell).
   */
  readonly header?: HeaderOptions;
  /**
   * The account switcher (US-07): the header's chip opens it, and any screen's Switch account
   * through `AppContext.switcher`. Absent: the chip opens nothing (a test's shell).
   */
  readonly switcher?: AccountSwitcher;
  /**
   * The saved accounts (US-69): a route may name one with `?acc=`, and a page the one it reads.
   * Absent: the account in use alone (the browser keeps nothing; a test's shell).
   */
  readonly accounts?: AccountPages;
  /**
   * The replace form of the account in use (US-08): an error about it offers Replace details
   * through `AppContext.replaceActive`. Absent: no Replace details (a test's shell).
   */
  readonly replaceActive?: ReadableStore<string | null>;
  /**
   * The Status of the account in use (US-50): an error about it offers Check account through
   * `AppContext.statusActive`. Absent: no Check account (a test's shell).
   */
  readonly statusActive?: ReadableStore<string | null>;
  /** The image pipeline (US-30): `createImagePipeline` over the page's screen, with the Clock. */
  readonly images?: ImagePipeline;
  /**
   * The UpdateService (CORE-13): "Update available" at the top of Home, and Reload now on a screen
   * whose chunk didn't load after a deploy. Absent: neither (a test's shell).
   */
  readonly updates?: ShellUpdates;
  /** A screen's chunk or model failed (the Logger arrives with CORE-03). */
  readonly onError?: (error: unknown) => void;
}

export interface Shell {
  readonly context: AppContext;
  /**
   * Every input event, after the input source (the root subscribes it after the PlaybackController,
   * 03 §3.4.10): the focus engine handles it, and a `back` it didn't consume goes on to `back()`.
   * Returns true when consumed. A `back` always is, in every phase: a single Back never leaves the
   * app (US-12 AC3), and holding it never pops several screens (the engine acts on `down` only).
   * After a `back`'s `down` the address bar is written again, consumed or not: a history Back left
   * the browser on the entry below the trap, whose address is older (DESIGN.md §14).
   */
  handle(event: InputEvent): boolean;
  /**
   * Back, steps 2 to 4 of 03 §3.6, for a `back` the focused node didn't consume (step 1): closes
   * the top dialog (`'overlay'`), else goes to the top line of a section (`'top-line'`, the TV's Live TV,
   * Movies and Series), else pops the screen and gives its focus back (`'screen'`), else (`'root'`,
   * US-12 AC3) leaves the Android app, by Home's first card on the TV, or in a browser opens "Leave
   * Salon?" with Stay focused. The address bar is written again.
   */
  back(): BackOutcome;
  /** Renders the shell into `element` and opens the first screen. */
  mount(element: HTMLElement): void;
  /** Removes the shell and disposes the live screen model. */
  unmount(): void;
}

export function createShell(options: ShellOptions): Shell {
  const overlays = createOverlays({
    clock: options.clock,
    focus: options.focus,
    focusScreen: () => navigation.focusScreen(),
  });
  const routes = options.features.flatMap((feature) => feature.routes ?? []);
  const { updates } = options;
  const navigation = createNavigation({
    routes:
      options.header === undefined
        ? routes
        : [
            ...routes,
            ...sectionFallbacks(
              routes,
              (section) => () =>
                import('./header/coming-soon.tsx').then((m) => m.comingSoonScreen(section)),
            ),
          ],
    root: options.root,
    around: () => (header === undefined ? undefined : loadAround(ui.mode.get())),
    address: options.address,
    focus: options.focus,
    context: () => context,
    dismissDialogs: () => overlays.dismissDialogs(),
    hasDialog: () => overlays.dialogOpen.get(),
    redirect: (match) => accountRedirect(options.accounts, match),
    ...(options.onError === undefined ? {} : { onError: options.onError }),
    ...(updates === undefined ? {} : { recover: () => updates.chunkFailed() }),
  });
  const header: HeaderModel | undefined =
    options.header === undefined
      ? undefined
      : createHeaderModel({
          ...options.header,
          search: hasSearch(routes),
          clock: options.clock,
          engine: options.engine,
          navigation,
        });
  const ui = options.ui ?? createUiMode({ detected: 'desktop' });
  const stage = createStage({
    // The laptop reads the route's `stage`, over the light its `touchLight` names. The TV has its light
    // and its lamp, and the table's edge from the screen alone (`useStage`): a route names the edge for the
    // laptop before the TV's own part of that screen is drawn (stage/DESIGN.md §3).
    route: derived(
      [stageOfTouch(navigation.touchLight), navigation.stage, ui.mode],
      ([light, spec, mode]) => {
        if (mode === 'touch' || spec === null) return light;
        return { ...light, ...spec, ...(mode === 'tv' ? PLAIN_STAGE : {}) };
      },
    ),
    section: navigation.section,
  });
  const climbs = (): boolean =>
    header !== undefined &&
    backClimbs({
      mode: ui.mode.get(),
      section: navigation.section.get(),
      focused: options.engine.focused.get()?.id,
      topLine: HEADER_SCOPE,
    });
  const context: AppContext = {
    env: options.env,
    clock: options.clock,
    ...(options.platform === undefined ? {} : { platform: options.platform }),
    services: options.services ?? {},
    i18n: options.i18n,
    ui,
    video: options.video ?? { element: null },
    navigation,
    climbs,
    overlays,
    stage,
    ...(options.switcher === undefined ? {} : { switcher: options.switcher }),
    ...(options.accounts === undefined ? {} : { accounts: options.accounts }),
    ...(options.replaceActive === undefined ? {} : { replaceActive: options.replaceActive }),
    ...(options.statusActive === undefined ? {} : { statusActive: options.statusActive }),
    ...(options.images === undefined ? {} : { images: options.images }),
  };

  /**
   * The Android app's first Back on the TV's Home, from the top line or the line under it: its first card,
   * as from any other of its cards (05 §5.2 row 10). Inside the screen, Home's own Back has had the press.
   */
  const toFirstCard = (): boolean => {
    const screen = screenScope(navigation.screen.get().key);
    const inside = (): boolean =>
      options.engine.focused.get()?.id.startsWith(`${screen}/`) === true;
    if (ui.mode.get() !== 'tv' || inside()) return false;
    options.engine.focus(screen);
    // Nothing to focus there: a screen that loads is no reason to stay.
    if (!inside()) return false;
    const at = options.clock.monotonic();
    options.engine.handle({ action: 'back', phase: 'down', heldMs: 0, at, source: 'keys' });
    return true;
  };

  const back = (): BackOutcome => {
    let outcome: BackOutcome = 'root';
    const inside = stage.parts.titleLine.get()?.onBack;
    if (overlays.closeTopDialog()) outcome = 'overlay';
    else if (typeof inside === 'function') {
      // Touch: a step inside the page, as the title line's ‹ Back.
      inside();
      outcome = 'screen';
    } else if (climbs()) {
      // From a section: its top, with the top line focused; the next Back goes to Home (05 §5.2 row 7).
      options.engine.focus(HEADER_SCOPE);
      outcome = 'top-line';
    } else if (navigation.back()) outcome = 'screen';
    // Home or Welcome, and nothing under it: the Android app leaves, as Android's own do; a browser asks
    // first (05 §5.2 row 10, J5).
    else if (import.meta.env.SALON_ANDROID) {
      if (!toFirstCard()) options.exit?.();
    } else openLeaveDialog(overlays, options.i18n, options.exit);
    navigation.mirror();
    return outcome;
  };

  let mounted: HTMLElement | undefined;
  return {
    context,
    handle(event) {
      const consumed = options.engine.handle(event);
      if (event.action !== 'back') return consumed;
      if (event.phase === 'down') {
        if (consumed) navigation.mirror();
        else back();
      }
      return true;
    },
    back,
    mount(element) {
      if (mounted !== undefined) throw new Error('The shell is already mounted');
      mounted = element;
      navigation.start();
      render(
        h(ShellView, {
          context,
          engine: options.engine,
          navigation,
          overlays,
          stage,
          ...(header === undefined ? {} : { header }),
          ...(updates === undefined ? {} : { updates }),
        }),
        element,
      );
    },
    unmount() {
      if (mounted === undefined) return;
      render(null, mounted);
      mounted = undefined;
      navigation.stop();
      overlays.stop();
      header?.dispose();
    },
  };
}
