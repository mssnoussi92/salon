// Test support for Settings → Playback → Audio and subtitles (US-44a): the real shell, focus
// engine, kit and UI mode, Settings (UI-08) with this page behind its Playback row, on top of a
// stand-in Home, and a TrackService whose store and writes the test controls. Imported by tests
// only.
import type { TrackService } from '@salon/core/app';
import { DEFAULT_TRACK_PREFERENCES, type TrackPreferences } from '@salon/core/domain';
import { writable, type InputAction, type UiMode, type WritableStore } from '@salon/core/ports';
import { createFocusEngine, type FocusEngine } from '@salon/focus';
import { vi, type Mock } from 'vitest';
import { createI18n } from '../../i18n/create-i18n.ts';
import { createShell, type Shell } from '../../shell/create-shell.ts';
import { engineFocusKeeper } from '../../shell/focus-keeper.ts';
import { defineScreen } from '../../shell/screen.ts';
import { warmUp } from '../../shell/test-support.tsx';
import type { FeatureModule } from '../../shell/types.ts';
import { createUiMode } from '../../shell/ui-mode.ts';
import { settingsFeature } from '../settings/index.ts';
import { settle, sync } from '../settings/test-support.tsx';
import { trackSettingsPage } from './index.ts';

export { settle };

// The page's chunk, with Settings' (registered by its support), before the tests (CHORE-FLAKE-9).
warmUp(() => import('./page-screen.tsx'));

/** A TrackService as the root's: the store changes at once; the write fails when told to. */
export interface FakeTrackService extends TrackService {
  readonly prefs: WritableStore<TrackPreferences>;
  readonly setPrefs: Mock<TrackService['setPrefs']>;
}

export function fakeTrackService(options: { readonly fail?: boolean } = {}): FakeTrackService {
  const prefs = writable<TrackPreferences>(DEFAULT_TRACK_PREFERENCES);
  return {
    prefs,
    setPrefs: vi.fn<TrackService['setPrefs']>((next) => {
      prefs.set(next);
      return options.fail === true ? Promise.reject(new Error('not kept')) : Promise.resolve();
    }),
    subtitlesMayNotShow: () => false,
  };
}

/** The stand-in Home's heading. */
const HOME_TITLE = 'Home';

const home = defineScreen({
  createModel: () => ({ dispose: () => undefined }),
  View: () => <h1>{HOME_TITLE}</h1>,
});

const HOME: FeatureModule = {
  id: 'home',
  routes: [{ pattern: '/home', topLevel: true, load: () => Promise.resolve(home) }],
};

export interface TracksPage {
  readonly shell: Shell;
  readonly engine: FocusEngine;
  readonly host: HTMLElement;
  readonly tracks: FakeTrackService;
  press(action: InputAction): void;
  /** Clicks (or taps) the element and lets what follows settle. */
  click(element: Element): Promise<void>;
  /** The buttons whose words are `text` (the kit keeps the words on touch, for screen readers). */
  buttons(text: string): HTMLButtonElement[];
  heading(): string | undefined;
  /** A list's rows as they read: "1 Français". */
  rows(list: 'audio' | 'subtitles'): string[];
  /** The focused element's local focus ID (without the screen's scope). */
  focused(): string | undefined;
  /** What the page last announced. */
  announced(): string;
  toasts(): string[];
  stop(): void;
}

const running: TracksPage[] = [];

/** Unmounts every page the test started: `afterEach(stopTracksPages)`. */
export function stopTracksPages(): void {
  for (const page of running.splice(0)) page.stop();
  document.body.replaceChildren();
  document.documentElement.removeAttribute('data-ui');
}

export interface TracksPageOptions {
  readonly uiMode?: UiMode;
  readonly locale?: 'en-GB' | 'fr-FR';
  readonly tracks?: FakeTrackService;
}

/** Home, then Settings, then Playback → Audio and subtitles, by the mouse, as the user gets there. */
export async function startTracksPage(options: TracksPageOptions = {}): Promise<TracksPage> {
  const i18n = await createI18n({ deviceLanguage: options.locale ?? 'en-GB' });
  const engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
  const ui = createUiMode({ detected: options.uiMode ?? 'desktop' });
  document.documentElement.setAttribute('data-ui', ui.mode.get());
  const tracks = options.tracks ?? fakeTrackService();
  const host = document.createElement('div');
  document.body.append(host);
  const shell = createShell({
    env: { staging: false },
    clock: { now: () => 0, monotonic: () => 0, after: () => () => undefined },
    i18n,
    ui,
    features: [HOME, settingsFeature({ pages: { tracks: trackSettingsPage } })],
    root: '/home',
    address: { read: () => '', write: () => undefined },
    engine,
    focus: engineFocusKeeper(engine, document),
    services: { tracks },
  });
  sync(() => shell.mount(host));
  await settle();
  const t = i18n.translator.get().t;
  const page: TracksPage = {
    shell,
    engine,
    host,
    tracks,
    press(action) {
      sync(() => {
        shell.handle({ action, phase: 'down', heldMs: 0, at: 0, source: 'keys' });
      });
    },
    async click(element) {
      sync(() => (element as HTMLElement).click());
      await settle();
    },
    buttons: (text) =>
      [...host.querySelectorAll('button')].filter((b) => b.textContent?.trim() === text),
    heading: () => host.querySelector('h1')?.textContent ?? undefined,
    rows: (list) =>
      [
        ...host.querySelectorAll(
          `[data-focus-id$="/${list}.0.row"], [data-focus-id$="/${list}.1.row"], [data-focus-id$="/${list}.2.row"]`,
        ),
      ].map((row) => row.textContent?.replace(/^(\d)/, '$1 ') ?? ''),
    focused() {
      const id = engine.focused.get()?.id;
      return id?.slice(id.indexOf('/') + 1);
    },
    announced: () => host.querySelector('p[role="status"]')?.textContent ?? '',
    toasts: () =>
      [...document.querySelectorAll('[role="status"][aria-live="polite"] p')].map(
        (p) => p.textContent ?? '',
      ),
    stop() {
      sync(() => shell.unmount());
      host.remove();
    },
  };
  running.push(page);
  sync(() => void shell.context.navigation.navigate('/settings'));
  await settle();
  const section = [...host.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === t('settings.section.playback'),
  );
  if (section !== undefined) await page.click(section);
  const row = [...host.querySelectorAll('button')].find((b) =>
    b.textContent?.includes(t('settings.tracks')),
  );
  if (row === undefined) throw new Error('no Audio and subtitles row in Settings');
  await page.click(row);
  return page;
}
