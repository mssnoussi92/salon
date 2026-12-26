// The Android composition in happy-dom, against the fake app (AND-03): app.ts with android/platform.ts
// in the place that vite.android.config.ts gives it. The data worker is a stand-in that answers nothing.
// The built page is tried in a real Chromium, with the app's CSP, by hand (docs/briefs/AND-03.md §7).
import { BOOT_MARKER_KEY } from '@salon/core/app';
import { NATIVE_PROTOCOL } from '@salon/core/ports';
import {
  createFakeSalonNative,
  type FakeSalonNativeOptions,
} from '@salon/test-fixtures/salon-native';
import { afterEach, expect, it, vi } from 'vitest';
import { createMemoryStorage } from '../accounts.test-support.ts';
import type { App } from '../app.ts';
import type * as Web from '../platform/index.ts';
import { screenName, warmUpScreens, WELCOME } from '../screens.test-support.ts';
import * as android from './platform.ts';
import { startAndroid } from './start.ts';

vi.mock('../platform/index.ts', () => import('./platform.ts'));
vi.mock('../platform/companion-base.ts', () => import('./platform.ts'));
warmUpScreens();

let app: App | undefined;
afterEach(async () => {
  await app?.stop();
  app = undefined;
  document.body.replaceChildren();
  localStorage.clear();
  vi.unstubAllGlobals();
});

type Listener = (event: { readonly data: unknown }) => void;

async function start(options: FakeSalonNativeOptions = {}, language = 'en-GB') {
  const root = document.createElement('div');
  root.id = 'app';
  document.body.append(root);
  const native = createFakeSalonNative(options);
  const requests: string[] = [];
  vi.stubGlobal('fetch', (input: string) => {
    requests.push(input);
    return Promise.resolve(new Response('', { status: 404 }));
  });
  const history = {
    state: null,
    length: 1,
    pushState: vi.fn(),
    replaceState: vi.fn(),
    go: vi.fn(),
  };
  const said: Listener[] = [];
  app = await startAndroid({
    browser: {
      window,
      document,
      location: { hash: '', port: '', search: '', reload: vi.fn() },
      history,
      navigator: { language, userAgent: 'Chrome/120.0.0.0', onLine: true },
      screen: { width: 1920, height: 1080 },
      crypto,
    },
    port: native.connect(),
    buildId: 'test',
    storage: createMemoryStorage(),
    worker: () => ({
      postMessage: () => undefined,
      addEventListener: (type: string, listener: (...args: never[]) => void) => {
        if (type === 'message') said.push(listener as unknown as Listener);
      },
      removeEventListener: () => undefined,
    }),
  });
  const worker = (data: unknown): void => said.forEach((listener) => listener({ data }));
  return { native, history, requests, worker, root };
}

it('has every piece that the web has, of the same type', async () => {
  const same: typeof Web = android;
  const web = await vi.importActual<typeof Web>('../platform/index.ts');
  for (const name of Object.keys(web)) expect(Object.keys(same)).toContain(name);
});

it.each(['tv', 'touch'] as const)('opens the web’s screens on a %s, by the app', async (ui) => {
  const { native, history, requests, worker } = await start({ ui });
  await vi.waitFor(() => expect(screenName()).toBe(WELCOME));
  expect(app?.ui.mode.get()).toBe(ui);
  expect(native.heard[0]).toMatchObject({ type: 'hello', protocol: NATIVE_PROTOCOL });
  // The app gives Back: no history trap.
  expect(history.pushState).not.toHaveBeenCalled();
  // No home server: nothing is asked, by either way.
  expect(app?.companion.capabilities.get()).toBeNull();
  expect(requests).toEqual([]);
  worker({ salonNativeAbort: '01ab-1' });
  expect(native.heard[native.heard.length - 1]).toMatchObject({ type: 'http.abort' });
  expect(native.refused).toEqual([]);
});

it('asks before it leaves, then says so to the app', async () => {
  const { native } = await start();
  await vi.waitFor(() => expect(screenName()).toBe(WELCOME));
  native.back();
  const leave = await vi.waitFor(() => {
    const found = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Leave');
    if (found === undefined) throw new Error('no dialog');
    return found;
  });
  expect(native.left).toBe(false);
  leave.click();
  await vi.waitFor(() => expect(native.left).toBe(true));
});

it('asks the home server that this device keeps, through the app, at every start', async () => {
  localStorage.setItem(BOOT_MARKER_KEY, JSON.stringify({ v: 1, installId: 'x' }));
  localStorage.setItem(android.SERVER_KEY, 'http://salon.example:8080');
  for (let turn = 0; turn < 2; turn += 1) {
    const { requests } = await start();
    expect(android.WEB_COMPANION_BASE_URL).toBe('http://salon.example:8080/api/v1');
    await vi.waitFor(() => expect(requests).toEqual(['/native/']));
    await app?.stop();
    app = undefined;
    document.body.replaceChildren();
  }
});

it('forgets the home server with the rest, after Reset app', async () => {
  localStorage.setItem(android.SERVER_KEY, 'http://salon.example:8080');
  const { requests } = await start();
  expect(android.WEB_COMPANION_BASE_URL).toBe('');
  expect(localStorage.getItem(android.SERVER_KEY)).toBeNull();
  await vi.waitFor(() => expect(screenName()).toBe(WELCOME));
  expect(requests).toEqual([]);
});

it('says that the app must be updated, in the device’s language; Back leaves', async () => {
  const { oldest, newest } = NATIVE_PROTOCOL;
  const old = { protocol: { oldest: newest + 1, newest: newest + 1 + oldest } };
  const { native, root } = await start(old, 'fr-FR');
  expect(app).toBeUndefined();
  expect(root.textContent).toContain('Mettez à jour');
  native.back();
  await vi.waitFor(() => expect(native.left).toBe(true));
});

it('says that it cannot start, when it is not in the app', async () => {
  const root = document.createElement('div');
  root.id = 'app';
  document.body.append(root);
  const nowhere = await startAndroid({
    browser: {
      window,
      document,
      location: { hash: '', port: '', search: '', reload: vi.fn() },
      history,
      navigator: { language: 'en', userAgent: '', onLine: true },
      screen: { width: 1, height: 1 },
      crypto,
    },
    port: undefined,
    buildId: 'test',
    worker: () => {
      throw new Error('not reached');
    },
  });
  expect(nowhere).toBeUndefined();
  expect(root.textContent).toContain('can’t start');
});
