// The AppErrorPanel on a page of its own for the error tests (US-51a, US-51b): the real kit, focus
// engine and words, a stand-in AppContext with a fixed clock, and the two stores the root passes
// (`Lifecycle.online`, the active account's status), and the account in use's replace form (US-08)
// and Status (US-50). Imported by tests only.
import type { AccountStatus } from '@salon/core/domain';
import { writable, type UiMode } from '@salon/core/ports';
import { createFocusEngine } from '@salon/focus';
import { render } from 'preact';
import { sync } from '../../components/test-support.tsx';
import { en } from '../../i18n/en.ts';
import { fr } from '../../i18n/fr.ts';
import { createTranslator } from '../../i18n/translator.ts';
import { AppContextProvider } from '../../shell/context.ts';
import { FocusProvider, FocusScope, FocusZone } from '../../shell/focus/index.ts';
import type { AppContext } from '../../shell/types.ts';
import { AppErrorPanel, type AppErrorPanelProps } from './app-error-panel.tsx';

/** 21:40:13 on the device's clock. */
const AT = new Date(2026, 11, 12, 21, 40, 13).getTime();

export interface PanelPage {
  readonly host: HTMLElement;
  show(props: Omit<AppErrorPanelProps, 'id'>): void;
  focus(id: string): void;
  focused(): string | undefined;
  press(action: 'ok' | 'right' | 'left'): void;
  buttons(): string[];
  mode: ReturnType<typeof writable<UiMode>>;
  /** `Lifecycle.online`, as the root passes it (US-51b). */
  online: ReturnType<typeof writable<boolean>>;
  /** The active account's last status, as the header has it (US-51b). */
  status: ReturnType<typeof writable<AccountStatus | null>>;
  /** The account in use's replace form, as the root passes it (US-08); none at first. */
  replaceActive: ReturnType<typeof writable<string | null>>;
  /** The account in use's Status, as the root passes it (US-50); none at first. */
  statusActive: ReturnType<typeof writable<string | null>>;
  /** Every path the panel opened. */
  opened: string[];
}

const pages: (() => void)[] = [];

/** Unmounts every page a test made: `afterEach(closePanelPages)`. */
export function closePanelPages(): void {
  for (const close of pages.splice(0)) close();
}

/** A page showing one AppErrorPanel (`show` renders it again with new props). */
export function panelPage(mode: UiMode = 'desktop', language: 'en' | 'fr' = 'en'): PanelPage {
  const engine = createFocusEngine({ dir: writable('ltr'), defer: () => undefined });
  const modeStore = writable<UiMode>(mode);
  const translator = writable(createTranslator(language, language === 'fr' ? fr : en));
  const clock = { now: () => AT, monotonic: () => 0, after: () => () => undefined };
  const online = writable(true);
  const status = writable<AccountStatus | null>(null);
  const replaceActive = writable<string | null>(null);
  const statusActive = writable<string | null>(null);
  const opened: string[] = [];
  const app = {
    clock,
    i18n: { translator },
    ui: { mode: modeStore },
    services: { online, accountStatus: status },
    navigation: { navigate: (path: string) => void opened.push(path) },
    replaceActive,
    statusActive,
  } as unknown as AppContext;
  const host = document.createElement('div');
  document.body.append(host);
  pages.push(() => {
    sync(() => render(null, host));
    host.remove();
  });
  return {
    host,
    mode: modeStore,
    online,
    status,
    replaceActive,
    statusActive,
    opened,
    show(props) {
      sync(() =>
        render(
          <AppContextProvider value={app}>
            <FocusProvider engine={engine}>
              <FocusScope scope="p">
                <FocusZone id="page" layout="column">
                  <AppErrorPanel id="panel" {...props} />
                </FocusZone>
              </FocusScope>
            </FocusProvider>
          </AppContextProvider>,
          host,
        ),
      );
    },
    focus(id) {
      sync(() => engine.focus(`p/${id}`));
    },
    focused() {
      return engine.focused.get()?.id.replace(/^p\//, '');
    },
    press(action) {
      sync(() => void engine.handle({ action, phase: 'down', heldMs: 0, at: 0, source: 'keys' }));
      sync(() => void engine.handle({ action, phase: 'up', heldMs: 0, at: 0, source: 'keys' }));
    },
    buttons() {
      return Array.from(host.querySelectorAll('button'), (b) => b.textContent ?? '');
    },
  };
}
