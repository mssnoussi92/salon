// What the Android app keeps for its page, as start.ts and platform.ts put it together (AND-03b): the
// logins in the Keystore alone, the library given back to a WebView that lost its storage, and the accounts
// that this phone's browser sends while the app is hidden (AND-03e). Against the fake app, like
// start.test.ts; the parts have their own tests (platform-android/src/{secrets,library}, core/app/handoff).
import { BOOT_MARKER_KEY, createLibrarySecretStore, openLibraryDb } from '@salon/core/app';
import type { HandoffEnvelope, NativeHttpResult, SalonNativePort } from '@salon/core/ports';
import { createFakeSalonNative, type FakeSalonNative } from '@salon/test-fixtures/salon-native';
import { createWebClock } from '@salon/platform-web';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  ACTIVE,
  createMemoryStorage,
  FIELDS,
  type MemoryStorage,
} from '../accounts.test-support.ts';
import type { App } from '../app.ts';
import { screenName, warmUpScreens, WELCOME } from '../screens.test-support.ts';
import type { WebSession } from '../session.ts';
import { SERVER_KEY } from './platform.ts';
import { startAndroid } from './start.ts';

// The Android app's words and entries: read as the modules load, so before them (ui/src/assets.d.ts).
vi.hoisted(() => void vi.stubEnv('SALON_ANDROID', '1'));
vi.mock('../platform/index.ts', () => import('./platform.ts'));
vi.mock('../platform/companion-base.ts', () => import('./platform.ts'));
warmUpScreens();

const LOGIN = { username: FIELDS.username, password: FIELDS.password };
/** The data worker, which finds every account good (CORE-02's wire format). */
const ANSWERS: Readonly<Record<string, unknown>> = {
  checkDraft: ACTIVE,
  checkAccount: ACTIVE,
  openSession: {},
  closeSession: undefined,
};

/** Checks that wait, as with a slow provider: each fails once called, as Android cuts a hidden app's. */
let waiting: (() => void)[] | null = null;

let app: App | undefined;
let native: FakeSalonNative;
beforeEach(() => {
  native = createFakeSalonNative();
  vi.stubGlobal('fetch', () => Promise.resolve(new Response('', { status: 404 })));
});
afterEach(async () => {
  vi.useRealTimers();
  waiting = null;
  await stop();
  native.dispose();
  localStorage.clear();
  vi.unstubAllGlobals();
});

async function stop(): Promise<void> {
  await app?.stop();
  app = undefined;
  document.body.replaceChildren();
}

/** The app's page over `storage`, the WebView's IndexedDB. */
async function start(
  storage: MemoryStorage,
  between: (app: SalonNativePort) => SalonNativePort = (same) => same,
): Promise<App> {
  await stop();
  const root = document.createElement('div');
  root.id = 'app';
  document.body.append(root);
  const history = {
    state: null,
    length: 1,
    pushState: vi.fn(),
    replaceState: vi.fn(),
    go: vi.fn(),
  };
  const heard: ((event: { readonly data: unknown }) => void)[] = [];
  app = await startAndroid({
    browser: {
      window,
      document,
      location: { hash: '', port: '', search: '', reload: vi.fn() },
      history,
      navigator: { language: 'en-GB', userAgent: 'Chrome/120.0.0.0', onLine: true },
      screen: { width: 1920, height: 1080 },
      crypto,
    },
    port: between(native.connect()),
    buildId: 'test',
    storage,
    worker: () => ({
      postMessage: (message: unknown) => {
        const { kind, id, method } = message as { kind?: unknown; id?: unknown; method?: unknown };
        if (kind !== 'call' || typeof method !== 'string' || !(method in ANSWERS)) return;
        const answer = (data: unknown) => heard.forEach((listener) => listener({ data }));
        if (waiting !== null && method === 'checkDraft') {
          waiting.push(() => answer({ rpc: 1, kind: 'error', id, error: null }));
          return;
        }
        setTimeout(() => answer({ rpc: 1, kind: 'result', id, value: ANSWERS[method] }));
      },
      addEventListener: (type: string, listener: (...args: never[]) => void) => {
        if (type === 'message') heard.push(listener as never);
      },
      removeEventListener: () => undefined,
    }),
  });
  if (app === undefined) throw new Error('the page did not start');
  return app;
}

async function addAccount({ session }: App, username: string = FIELDS.username): Promise<void> {
  const checked = await session.check({ ...FIELDS, username }, new AbortController().signal);
  if (checked.kind !== 'checked') throw new Error(checked.kind);
  await checked.account.save('Example');
}

const logins = (): unknown[] => [...native.secrets.values()];
const inDatabase = (storage: MemoryStorage, store: string): unknown[] =>
  storage.rows('salon-library', store);

it('keeps a saved login in the Keystore alone, and the account opens at the next start', async () => {
  const storage = createMemoryStorage();
  await addAccount(await start(storage));
  expect(logins()).toEqual([LOGIN]);
  expect(inDatabase(storage, 'secrets')).toEqual([]);
  expect(inDatabase(storage, 'accounts')).toMatchObject([{ id: [...native.secrets.keys()][0] }]);
  expect(JSON.stringify(inDatabase(storage, 'accounts'))).not.toMatch(/USER|PASS/);

  const { session } = await start(storage);
  expect(session.active.get()).not.toBeNull();
  expect(session.problem.get()).toBeNull();
});

it('gives the account back to a WebView that lost its storage', async () => {
  await addAccount(await start(createMemoryStorage()));
  native.home();
  await vi.waitFor(() => expect(native.library).toContain('Example'));
  expect(native.library).not.toMatch(/USER|PASS/);

  localStorage.clear();
  const { session, log } = await start(createMemoryStorage());
  expect(session.active.get()).not.toBeNull();
  expect(session.problem.get()).toBeNull();
  // The lines from before the page's log existed are in it.
  expect(JSON.stringify(log.entries())).toContain('library copy: given back');
});

it('moves the login that an older build left in the database', async () => {
  const storage = createMemoryStorage();
  await addAccount(await start(storage));
  const [[id, login] = []] = [...native.secrets];
  if (id === undefined || login === undefined) throw new Error('no login');
  await stop();
  const clock = createWebClock();
  const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const db = await openLibraryDb({ storage, clock, log });
  await createLibrarySecretStore({ db }).set(id, login);
  db.close();
  native.dispose();
  native = createFakeSalonNative();

  const { session } = await start(storage);
  expect(session.active.get()).not.toBeNull();
  expect(logins()).toEqual([LOGIN]);
  expect(inDatabase(storage, 'secrets')).toEqual([]);
});

it('one login that Android can’t read closes that account alone, and nobody else’s takes its place', async () => {
  const storage = createMemoryStorage();
  const first = await start(storage);
  await addAccount(first);
  const good = first.session.active.get()?.id;
  await addAccount(first, 'USER2');
  const lost = first.session.active.get()?.id;
  const between = (port: SalonNativePort): SalonNativePort => {
    const page: SalonNativePort = {
      onmessage: null,
      postMessage: (text) => port.postMessage(text),
    };
    // As the app answers for a file whose key is gone, or that the Keystore refuses for now.
    port.onmessage = ({ data }) =>
      page.onmessage?.({
        data: data.replace(
          /^(.*)"type":"secrets\.value"(.*)"secrets":\{"username":"USER2"[^}]*\}/,
          '$1"type":"error"$2"code":"failed"',
        ),
      });
    return page;
  };
  const second = await start(storage, between);
  expect(second.session.active.get()?.id).toBe(good);
  expect(second.session.problem.get()).toBeNull();
  // A third person's account on that server: the card asks, and it is saved beside the lost one.
  const checked = await second.session.check(
    { ...FIELDS, username: 'USER3' },
    new AbortController().signal,
  );
  if (checked.kind !== 'checked') throw new Error(checked.kind);
  expect(checked.replace).toMatchObject({ id: lost, lost: true });
  await checked.account.save('Nour');

  // The Keystore answers again: nothing was lost.
  const { session } = await start(storage);
  expect(inDatabase(storage, 'accounts')).toHaveLength(3);
  expect(logins().map((login) => (login as { username?: unknown }).username)).toEqual([
    'USER',
    'USER2',
    'USER3',
  ]);
  if (lost === undefined) throw new Error('no account');
  expect(await (session as WebSession).saved.activate(lost)).toEqual({ kind: 'done' });
  expect(session.active.get()?.id).toBe(lost);
});

it('the only login that Android lost: the account stays, and Salon says so without a loop', async () => {
  const storage = createMemoryStorage();
  await addAccount(await start(storage));
  native.dispose();
  native = createFakeSalonNative();

  const { session } = await start(storage);
  await vi.waitFor(() => expect(screenName()).toBe(WELCOME));
  expect(session.active.get()).toBeNull();
  expect(session.problem.get()).not.toBeNull();
  expect(inDatabase(storage, 'accounts')).toHaveLength(1);
});

/** The home server of these tests: one code at a time, whose accounts are read once (ADR-0012). */
function homeServer() {
  const features = {
    handoff: true,
    searchIndex: false,
    relay: false,
    sync: false,
    catalogueCache: false,
    qaSink: false,
  };
  const capabilities = { apiVersion: 1, buildId: 'test', serverTime: 0, features, appOrigins: {} };
  const server = {
    code: 'none',
    polls: 0,
    sent: null as HandoffEnvelope | null,
    http(): NativeHttpResult {
      server.code = server.code === 'none' ? '482913' : '135790';
      const session = { code: server.code, pollToken: 'token', expiresAt: Date.now() + 600_000 };
      return {
        ok: true,
        status: 200,
        finalUrl: 'http://salon.example/',
        body: JSON.stringify(session),
      };
    },
    fetch(_path: string, init: RequestInit): Promise<Response> {
      const url = new Headers(init.headers).get('X-Salon-Url') ?? '';
      let [status, body]: [number, unknown] = [200, capabilities];
      if (url.includes('/handoff/')) {
        server.polls += 1;
        [status, body] = [204, ''];
        if (!url.endsWith(server.code)) [status, body] = [404, { error: 'unknown-code' }];
        else if (server.sent !== null) [status, body] = [200, server.sent];
        if (status === 200) server.sent = null;
      }
      const headers = { 'X-Salon-Status': String(status), 'X-Salon-Final-Url': url };
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers }));
    },
  };
  return server;
}

const text = (): string => document.body.textContent ?? '';
const press = (label: string): void => {
  const found = [...document.querySelectorAll('button')].find((b) =>
    b.textContent?.includes(label),
  );
  if (found === undefined) throw new Error(`no "${label}" in: ${text()}`);
  found.click();
};

/** S04 with its code, on a phone that knows its home server; the test moves the clock from here. */
async function receiving() {
  const server = homeServer();
  native = createFakeSalonNative({ ui: 'touch', http: () => server.http() });
  localStorage.setItem(BOOT_MARKER_KEY, JSON.stringify({ v: 1, installId: 'x' }));
  localStorage.setItem(SERVER_KEY, 'http://salon.example');
  vi.stubGlobal('fetch', (path: string, init: RequestInit) => server.fetch(path, init));
  vi.useFakeTimers({ now: Date.now() });
  const starting = start(createMemoryStorage());
  await vi.advanceTimersByTimeAsync(100);
  const { log } = await starting;
  await vi.waitFor(() => press('Receive from another device'));
  await vi.waitFor(() => expect(text()).toContain('482 913'));
  return { server, log };
}

/** What the browser sends. */
const sent = (): HandoffEnvelope => ({
  v: 2,
  enc: 'none',
  accounts: [
    {
      sourceType: 'xtream',
      config: { baseUrl: FIELDS.server },
      secrets: LOGIN,
      nickname: 'Example',
    },
  ],
});

it('keeps what this phone’s browser sent while the app was hidden, asked for as it comes back', async () => {
  const { server, log } = await receiving();
  // The code is typed in the browser. Android freezes the hidden page: no timer of its runs.
  native.home();
  await vi.advanceTimersByTimeAsync(0);
  const asked = server.polls;
  server.sent = sent();

  native.comeBack();
  await vi.advanceTimersByTimeAsync(0);
  expect(server.polls).toBe(asked + 1);
  expect(text()).toContain('1 account received');
  await vi.waitFor(() => press('Keep 1 account'));
  await vi.waitFor(() => expect(logins()).toEqual([LOGIN]));
  expect(JSON.stringify(log.entries())).not.toMatch(/USER|PASS|482913|token/);
  expect(native.refused).toEqual([]);
});

it('checks again by itself an account whose check was cut while the app was hidden', async () => {
  const { server } = await receiving();
  waiting = [];
  server.sent = sent();
  await vi.advanceTimersByTimeAsync(2_000);
  expect(waiting).toHaveLength(1);
  native.home();
  await vi.advanceTimersByTimeAsync(0);
  waiting.forEach((cut) => cut());
  waiting = null;
  await vi.advanceTimersByTimeAsync(0);
  expect(text()).toContain('Checking… 0 of 1');

  native.comeBack();
  await vi.advanceTimersByTimeAsync(0);
  await vi.waitFor(() => press('Keep 1 account'));
  await vi.waitFor(() => expect(logins()).toEqual([LOGIN]));
});

it('a code that expired while the app was hidden gives a new one by itself', async () => {
  const { server } = await receiving();
  native.home();
  await vi.advanceTimersByTimeAsync(0);
  // Eleven minutes in the browser, the page frozen: the home server has forgotten the code.
  vi.setSystemTime(Date.now() + 11 * 60_000);
  server.code = 'forgotten';
  native.comeBack();
  await vi.advanceTimersByTimeAsync(0);
  expect(text()).toContain('135 790');
  expect(text()).toContain('This is a new code: nothing arrived with the last one.');
  expect(text()).not.toContain('This code has expired');
});
