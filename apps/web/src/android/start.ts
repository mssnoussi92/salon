// The start of the page in the Android app (AND-03; ADR-0021 §5), apart from main.ts so that a test can
// run it: `hello`, then the same app as on the web. What can't start says so in words, because an empty
// page on a TV looks like a broken one; Back then leaves.
import type { SalonNativePort } from '@salon/core/ports';
import type { DataWorkerPort } from '@salon/core/worker';
import { createNativeBridge, listenForAborts } from '@salon/platform-android';
import { createWebClock } from '@salon/platform-web';
import { startApp, type App, type AppParts, type Browser } from '../app.ts';
import { enterApp } from './platform.ts';

/** Here, not in packages/ui: the web's catalogues don't carry them. No design yet (L6). */
const WORDS = {
  en: {
    update: 'Update the Salon app on this device, then open it again.',
    failed: 'Salon can’t start. Close it, then open it again.',
  },
  fr: {
    update: 'Mettez à jour l’application Salon sur cet appareil, puis rouvrez-la.',
    failed: 'Salon ne peut pas démarrer. Fermez-le, puis rouvrez-le.',
  },
} as const;

export interface AndroidPage {
  readonly browser: Browser;
  readonly port: SalonNativePort | undefined;
  readonly buildId: string;
  readonly worker: () => Parameters<typeof listenForAborts>[0] & DataWorkerPort;
  /** Tests: the same database as the web's root takes. */
  readonly storage?: NonNullable<AppParts['storage']>;
}

export async function startAndroid(page: AndroidPage): Promise<App | undefined> {
  const { browser, port, buildId } = page;
  const say = (what: keyof (typeof WORDS)['en']): void => {
    const element = browser.document.getElementById('app');
    if (element === null) return;
    const language = browser.navigator.language.startsWith('fr') ? 'fr' : 'en';
    browser.document.documentElement.lang = language;
    element.textContent = WORDS[language][what];
  };
  if (port === undefined) {
    say('failed');
    return undefined;
  }
  const clock = createWebClock();
  const bridge = createNativeBridge({ port, clock, buildId });
  try {
    const { facts, protocol } = await bridge.hello();
    if (protocol === null) {
      say('update');
      return undefined;
    }
    enterApp({ bridge, facts, clock, storage: () => browser.window.localStorage });
    const app = await startApp(browser, {
      worker: () => {
        const worker = page.worker();
        listenForAborts(worker, bridge);
        return worker;
      },
      ...(page.storage === undefined ? {} : { storage: page.storage }),
    });
    if (app !== undefined) bridge.logTo(app.log);
    return app;
  } catch {
    // The error isn't shown or kept: nobody knows what is in it.
    say('failed');
    bridge.on('back', () => bridge.tell({ type: 'app.exit' }));
    return undefined;
  }
}
