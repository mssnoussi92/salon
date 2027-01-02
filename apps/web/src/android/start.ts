// The start of the page in the Android app (AND-03; ADR-0021 §5), apart from main.ts so that a test can
// run it: `hello`, then the same app as on the web, or the words of start-failure.ts.
//
// Nothing is asked of `/native/` before `hello.ok`, by the page or by its worker, which is made after it:
// until this page's `hello`, the app may still be ending the calls of the page before, and would end
// ours with them (AND-02).
import { createPlaybackController } from '@salon/core/app';
import { nativeFormatLines } from '@salon/core/capabilities';
import type { SalonNativePort, UiMode } from '@salon/core/ports';
import type { DataWorkerPort } from '@salon/core/worker';
import {
  MEDIA3_TIMINGS,
  createKeptStorage,
  createNativeBridge,
  listenForAborts,
} from '@salon/platform-android';
import { createIdbStorage, createWebClock } from '@salon/platform-web';
import { startApp, type App, type AppParts, type Browser } from '../app.ts';
import { enterApp, homeServer } from './platform.ts';
import { showStartFailure } from './start-failure.ts';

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
  if (port === undefined) {
    showStartFailure(browser, 'elsewhere');
    return undefined;
  }
  const clock = createWebClock();
  const bridge = createNativeBridge({ port, clock, buildId });
  const leave = (): void => void bridge.tell({ type: 'app.exit' });
  let ui: UiMode | undefined;
  try {
    const { facts, protocol } = await bridge.hello();
    ui = facts.ui;
    if (protocol === null) {
      showStartFailure(browser, 'update', { ui, onPress: leave });
      return undefined;
    }
    enterApp({ bridge, facts, clock, storage: () => browser.window.localStorage });
    // The library with its copy in the app, and the logins an older build left in it moved (AND-03b).
    const idb = page.storage ?? createIdbStorage({ clock });
    const storage = createKeptStorage({ storage: idb, bridge, clock, buildId });
    const app = await startApp(browser, {
      worker: () => {
        const worker = page.worker();
        listenForAborts(worker, bridge);
        return worker;
      },
      createPlaybackController: (deps) =>
        createPlaybackController({ ...deps, timings: MEDIA3_TIMINGS }),
      homeServer: homeServer(() => browser.location.reload()),
      // What the rules go by, too: a soundbar plugged in later counts from the next start.
      deviceReport: {
        formats: nativeFormatLines(facts),
        touch: navigator.maxTouchPoints > 0,
        native: facts,
      },
      storage,
    });
    if (app !== undefined) {
      bridge.logTo(app.log);
      storage.logTo(app.log);
    }
    return app;
  } catch {
    // The error isn't shown or kept: nobody knows what is in it.
    showStartFailure(browser, 'failed', { ui, onPress: () => browser.location.reload() });
    bridge.on('back', leave);
    return undefined;
  }
}
