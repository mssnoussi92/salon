// What the Android app keeps for its page, as start.ts and platform.ts put it together (AND-03b): the
// logins in the Keystore alone, and the library given back to a WebView that lost its storage. Against the
// fake app, like start.test.ts; the parts have their own tests (platform-android/src/{secrets,library}).
import { createLibrarySecretStore, openLibraryDb } from '@salon/core/app';
import type { SalonNativePort } from '@salon/core/ports';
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
import { startAndroid } from './start.ts';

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

let app: App | undefined;
let native: FakeSalonNative;
beforeEach(() => {
  native = createFakeSalonNative();
  vi.stubGlobal('fetch', () => Promise.resolve(new Response('', { status: 404 })));
});
afterEach(async () => {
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
        const data = { rpc: 1, kind: 'result', id, value: ANSWERS[method] };
        setTimeout(() => heard.forEach((listener) => listener({ data })));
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
