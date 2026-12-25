// Test support for Diagnostics (US-52a, US-52b): the real shell, focus engine, kit and UI mode, Settings
// (UI-08) with this page behind its Diagnostics row, on top of a stand-in Home, and CORE-14's real
// DiagnosticsService over the real logger (CORE-03), memory only, on a clock the test moves.
// Placeholders only: provider.example, USER, PASS. Imported by tests only.
import {
  createDiagnosticsService,
  createLogger,
  type AppLogger,
  type DiagnosticsService,
  type KeyInput,
} from '@salon/core/app';
import {
  FORMAT_CHECKS,
  capabilityProfileFor,
  formatLines,
  type FormatAnswer,
  type FormatId,
} from '@salon/core/capabilities';
import {
  writable,
  type Clock,
  type InputAction,
  type InputEvent,
  type UiMode,
} from '@salon/core/ports';
import { createFocusEngine, type FocusEngine } from '@salon/focus';
import { vi, type Mock } from 'vitest';
import { createI18n } from '../../i18n/create-i18n.ts';
import type { I18n } from '../../i18n/types.ts';
import { createShell, type Shell } from '../../shell/create-shell.ts';
import { engineFocusKeeper } from '../../shell/focus-keeper.ts';
import { defineScreen } from '../../shell/screen.ts';
import { warmUp } from '../../shell/test-support.tsx';
import type { FeatureModule } from '../../shell/types.ts';
import { createUiMode } from '../../shell/ui-mode.ts';
import { settingsFeature } from '../settings/index.ts';
import { settle, sync, VERSION_BODY } from '../settings/test-support.tsx';
import { diagnosticsPage, type DeviceReport } from './index.ts';

export { settle };

// The page's chunk, with Settings' (registered by its support), before the tests (CHORE-FLAKE-9).
warmUp(() => import('./diagnostics-screen.tsx'));

/** Saturday 12 December 2026, 21:40:00, in the test's own time zone. */
const BASE = new Date(2026, 11, 12, 21, 40, 0).getTime();

/** The placeholders an account would hold: none may ever show. */
const SECRETS = ['USER', 'PASS'] as const;
export const HOST = 'provider.example';
/** A stream URL with its credentials, as an engine's error might carry it. */
export const STREAM_URL = `http://${HOST}:8080/live/USER/PASS/1001.ts`;

/** A Clock whose timers run when the test moves it; its wall clock starts at BASE. */
export interface ManualClock extends Clock {
  advance(ms: number): void;
}

function manualClock(): ManualClock {
  let wall = BASE;
  let mono = 0;
  const timers = new Set<{ readonly at: number; readonly fn: () => void }>();
  return {
    now: () => wall,
    monotonic: () => mono,
    after(ms, fn) {
      const timer = { at: mono + ms, fn };
      timers.add(timer);
      return () => {
        timers.delete(timer);
      };
    },
    advance(ms) {
      mono += ms;
      wall += ms;
      const due = [...timers].filter((timer) => timer.at <= mono).sort((a, b) => a.at - b.at);
      for (const timer of due) {
        if (timers.delete(timer)) timer.fn();
      }
    },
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

const DESKTOP = { family: 'desktop-chromium', engine: { name: 'chromium', major: 120 } } as const;

/** What a desktop Chromium answers: `answers` for the formats named, H.264 and nothing else else. */
export function reportOf(answers: Partial<Record<FormatId, FormatAnswer>> = {}): DeviceReport {
  const given = FORMAT_CHECKS.map(
    ({ id }): FormatAnswer =>
      answers[id] ??
      (id.startsWith('h264') || id === 'live-hlsjs'
        ? { element: 'probably', mse: true }
        : { element: '', mse: false }),
  );
  return { formats: formatLines(given, capabilityProfileFor(DESKTOP), 120), touch: false };
}

/** A desktop Chromium's user agent (no real device's). */
export const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

export interface DiagnosticsHarness {
  readonly shell: Shell;
  readonly engine: FocusEngine;
  readonly i18n: I18n;
  readonly host: HTMLElement;
  readonly clock: ManualClock;
  readonly logger: AppLogger;
  readonly service: DiagnosticsService;
  readonly version: Mock<() => Promise<unknown>>;
  /** One input event through the shell (the engine, then Back), as the root wires it. */
  press(action: InputAction, phase?: InputEvent['phase']): void;
  /**
   * One press of a key as the root wires it: the action through the shell, then the key to whoever
   * listens (the input source logs a key after what it did).
   */
  key(key: Partial<KeyInput> & Pick<KeyInput, 'key'>): void;
  /** Somebody listens to the keys now. */
  listening(): boolean;
  /** Clicks (or taps) the element and lets what follows settle. */
  click(element: Element): Promise<void>;
  /** The button whose words or label are `text`. */
  button(text: string): HTMLButtonElement;
  heading(): string | undefined;
  /** The focused element's local focus ID (without the screen's scope). */
  focused(): string | undefined;
  /** The facts as "label value" lines. */
  facts(): string[];
  /** The formats as "label: value" lines. */
  formats(): string[];
  /** The log rows the list draws now, top to bottom: "title / end / details". */
  rows(): string[];
  /** The performance table's body rows, cells joined by " | ". */
  table(): string[];
  /** The report's dialog, if open. */
  dialog(): HTMLElement | null;
  /** The report's text, if open. */
  report(): string | undefined;
  /** Moves the clock: the page reads the snapshot again after a change. */
  advance(ms: number): void;
  stop(): void;
}

/** A list's lines: each label and its value. */
export function linesOf(list: Element | null, between: string): string[] {
  return [...(list?.children ?? [])].map((line) =>
    [...line.children].map((part) => part.textContent ?? '').join(between),
  );
}

const running: DiagnosticsHarness[] = [];

/** Unmounts every page the test started: `afterEach(stopDiagnostics)`. */
export function stopDiagnostics(): void {
  for (const page of running.splice(0)) page.stop();
  document.body.replaceChildren();
  document.documentElement.removeAttribute('data-ui');
}

export interface DiagnosticsOptions {
  readonly uiMode?: UiMode;
  readonly locale?: 'en-GB' | 'fr-FR';
  /** `/version.json`'s body; a rejection: it didn't load. */
  readonly version?: () => Promise<unknown>;
  /** What the service holds before the page opens. */
  readonly before?: (service: DiagnosticsService, logger: AppLogger, clock: ManualClock) => void;
  /** What the browser answers (US-52b); default: `reportOf()`. */
  readonly report?: () => Promise<DeviceReport>;
  /** What the home server says of itself (CMP-06); absent: nobody asks it. */
  readonly health?: () => Promise<unknown>;
  /** Stop in Settings, before its Diagnostics row is used. */
  readonly stayInSettings?: boolean;
}

/** Home, then Settings, then its Diagnostics row, by the mouse, as the user gets there. */
export async function startDiagnostics(
  options: DiagnosticsOptions = {},
): Promise<DiagnosticsHarness> {
  const i18n = await createI18n({ deviceLanguage: options.locale ?? 'en-GB' });
  const engine = createFocusEngine({ dir: writable('ltr'), defer: (fn) => fn() });
  const ui = createUiMode({ detected: options.uiMode ?? 'desktop' });
  document.documentElement.setAttribute('data-ui', ui.mode.get());
  const clock = manualClock();
  const logger = createLogger({ thread: 'main', clock, level: 'debug' });
  logger.setSecrets(SECRETS);
  const service = createDiagnosticsService({ clock, logger });
  options.before?.(service, logger, clock);
  const version = vi.fn(options.version ?? (() => Promise.resolve<unknown>(VERSION_BODY)));
  let heard: ((key: KeyInput) => void) | null = null;
  const host = document.createElement('div');
  document.body.append(host);
  const shell = createShell({
    env: { staging: false },
    clock,
    i18n,
    ui,
    features: [
      HOME,
      settingsFeature({
        version,
        pages: {
          diagnostics: diagnosticsPage({
            diagnostics: service,
            device: {
              userAgent: USER_AGENT,
              screen: { w: 1920, h: 1080, dpr: 1 },
              engine: DESKTOP.engine,
            },
            report: options.report ?? (() => Promise.resolve(reportOf())),
            listenToKeys: (listener) => {
              heard = listener;
            },
            profile: 'desktop-chromium',
            viewport: () => ({ w: window.innerWidth, h: window.innerHeight }),
            rules: { formats: 1, keys: 1 },
            version,
            hosts: () => [HOST],
            ...(options.health === undefined ? {} : { health: options.health }),
          }),
        },
      }),
    ],
    root: '/home',
    address: { read: () => '', write: () => undefined },
    engine,
    focus: engineFocusKeeper(engine, document),
  });
  sync(() => shell.mount(host));
  await settle();
  const scope = (id: string): Element | null => host.querySelector(`[data-focus-id$="/${id}"]`);
  const page: DiagnosticsHarness = {
    shell,
    engine,
    i18n,
    host,
    clock,
    logger,
    service,
    version,
    press(action, phase = 'down') {
      sync(() => {
        shell.handle({ action, phase, heldMs: 0, at: 0, source: 'keys' });
      });
    },
    key(given) {
      const key: KeyInput = {
        phase: 'down',
        code: given.key,
        keyCode: 0,
        consumed: true,
        ...given,
      };
      // In one task, as the input source does: what the press opened listens from the next one.
      sync(() => {
        const { action, phase } = key;
        if (action !== undefined) {
          shell.handle({ action, phase, heldMs: 0, at: 0, source: 'keys' });
        }
        heard?.(key);
      });
    },
    listening: () => heard !== null,
    async click(element) {
      sync(() => (element as HTMLElement).click());
      await settle();
    },
    button(text) {
      const found = [...document.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === text || b.getAttribute('aria-label') === text,
      );
      if (found === undefined) throw new Error(`no "${text}" button`);
      return found;
    },
    heading: () => host.querySelector('h1')?.textContent ?? undefined,
    focused() {
      const id = engine.focused.get()?.id;
      return id?.slice(id.indexOf('/') + 1);
    },
    facts: () => linesOf(host.querySelector('dl'), ' '),
    formats: () => linesOf(host.querySelector('section dl'), ': '),
    rows: () =>
      [...host.querySelectorAll('li[role="listitem"]')]
        .sort(
          (a, b) =>
            Number(a.getAttribute('aria-posinset')) - Number(b.getAttribute('aria-posinset')),
        )
        .map((item) =>
          // The row's words: its title, its end and its details (not the icon's box or the line).
          [...item.querySelectorAll('[role="group"] span')]
            .filter((span) => span.children.length === 0 && span.textContent !== '')
            .map((span) => span.textContent ?? '')
            .join(' / '),
        ),
    table: () =>
      [...host.querySelectorAll('table tbody tr')].map((row) =>
        [...row.children].map((cell) => cell.textContent ?? '').join(' | '),
      ),
    dialog: () => document.querySelector<HTMLElement>('[role="dialog"]'),
    report: () => document.querySelector('textarea')?.value,
    advance(ms) {
      sync(() => clock.advance(ms));
    },
    stop() {
      sync(() => shell.unmount());
      host.remove();
    },
  };
  running.push(page);
  sync(() => void shell.context.navigation.navigate('/settings'));
  await settle();
  if (options.stayInSettings === true) return page;
  const section = scope('section.diagnostics');
  if (section !== null) await page.click(section);
  const row = scope('row.diagnostics');
  if (row === null) throw new Error('no Diagnostics row in Settings');
  await page.click(row);
  return page;
}
