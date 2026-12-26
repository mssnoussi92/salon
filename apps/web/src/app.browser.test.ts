// WSK-01's smoke test: the whole web app in a real Chromium against QA-02's mock provider (the
// `web-app` suite, started by the platform-web project's global setup). The real composition
// root, data worker, CatalogueService, PlaybackController, html5 and hls.js engines: log in with
// USER / PASS, open the 2,000-channel category within the element budget, play the MP4 film
// (Chromium refuses sound, so it starts muted), and Back; then a live channel through hls.js
// (PLY-01d), and the browser's Back (US-12: a `popstate` the history trap catches; the tab's
// history is a stand-in, so the test page itself never moves). One stream at a time throughout,
// and no stream request after the release
// (AGENTS.md rule 4). Then WSK-02's reload: the app stops and starts again over the same
// IndexedDB and localStorage, opens Home with the saved account, holds the credentials in the
// SecretStore only, and forgets them when the account is deleted (US-06). Placeholders only: the
// mock is on a loopback address with the account USER / PASS. The data worker runs as a module
// worker here; the build makes it a classic one (04 §1.5 B3). `salon-library` gets a test name, so
// the idb adapter's own tests, which open and delete that name in parallel files, can't race it.
import '@salon/ui/styles.css';
import {
  BOOT_MARKER_KEY,
  LIBRARY_STORES,
  SALON_LIBRARY_VERSION,
  upgradeSalonLibrary,
} from '@salon/core/app';
import type { DbName, StorageFactory } from '@salon/core/ports';
import { createIdbStorage, createWebClock } from '@salon/platform-web';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { startApp, type App } from './app.ts';
import { warmUpScreens } from './screens.test-support.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    /** A mock provider's base URL per suite (`http://127.0.0.1:<port>`). */
    mockProviders: Readonly<Record<string, string>>;
  }
}

const WAIT = { timeout: 10_000, interval: 25 };

function mockUrl(): string {
  const url = inject('mockProviders')['web-app'];
  if (url === undefined) throw new Error('no mock provider for the web-app suite');
  return url;
}

interface MockCounters {
  readonly streamStarts: number;
  readonly openConnections: number;
  readonly activeStreams: number;
  readonly maxActiveStreams: number;
  /** Item lists asked without `category_id` (US-55 AC1, US-32 AC1): never from a device. */
  readonly unfilteredLists: number;
}

/** One logged request, never its URL: a stream's 302 has `kind`, its media `token`. */
interface MockRequest {
  readonly seq: number;
  readonly call: string;
  readonly params: Readonly<Record<string, string>>;
}

async function mockState(): Promise<{
  readonly counters: MockCounters;
  readonly requests: readonly MockRequest[];
}> {
  const res = await fetch(`${mockUrl()}/__mock/state`);
  return (await res.json()) as { counters: MockCounters; requests: MockRequest[] };
}

const isStream = (request: MockRequest): boolean =>
  request.params['kind'] !== undefined || request.params['token'] !== undefined;

/** Home's name (US-16). */
const HOME = 'Home';
/** The screen's title. Home's is on the wall, a film's or the greeting, and its page has the name (05 §7.3). */
const heading = (): string | null | undefined =>
  document.querySelector(`#app main section[aria-label="${HOME}"]`)?.getAttribute('aria-label') ??
  // Without the marks that isolate a provider's name on the wall (i18n/bidi.ts).
  document.querySelector('#app h1')?.textContent?.replace(/[\u2068\u2069]/g, '');
/** The open category of Movies or Series and its count: the page's own heading, under the wall (UI-15). */
const listHeading = (): string | null | undefined =>
  document.querySelector('#app main section > div > h2')?.textContent;

function button(text: string): HTMLButtonElement {
  const found = [...document.querySelectorAll<HTMLButtonElement>('#app button')].find(
    (b) => b.textContent?.includes(text) === true,
  );
  if (found === undefined) throw new Error(`no "${text}" button`);
  return found;
}

/** Types into the field labelled `label` as a user does: the value, then an input event. */
function type(label: string, value: string): void {
  const found = [...document.querySelectorAll('label')].find((l) => l.textContent === label);
  const input = found === undefined ? null : document.getElementById(found.htmlFor);
  if (!(input instanceof HTMLInputElement)) throw new Error(`no field "${label}"`);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function key(name: string): void {
  document.body.dispatchEvent(
    new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
  );
  document.body.dispatchEvent(
    new KeyboardEvent('keyup', { key: name, bubbles: true, cancelable: true }),
  );
}

let app: App | undefined;
let worker: Worker | undefined;

/** Test-only widening: the adapter passes the name to IndexedDB as is. */
const TEST_LIBRARY = 'salon-test-wsk02-library' as DbName;
const idb = createIdbStorage({ clock: createWebClock() });
/** The browser's IndexedDB, `salon-library` under the test's name. */
const storage: StorageFactory = {
  open: (name, version, upgrade) =>
    idb.open(name === 'salon-library' ? TEST_LIBRARY : name, version, upgrade),
};
/** The address the app writes, as a page's `location.hash`. */
let address = '';

/**
 * The tab's session history, a stand-in (US-12): Salon's entries, whose states the input source
 * marks and pushes. `back()` is the browser's Back: a `popstate` on the test page's window.
 */
function tabHistory(location: { hash: string }) {
  const entries: { state: unknown; hash: string }[] = [{ state: null, hash: '' }];
  let index = 0;
  const go = (delta: number): void => {
    const target = entries[index + delta];
    if (target === undefined) return;
    index += delta;
    address = location.hash = target.hash;
    window.dispatchEvent(new PopStateEvent('popstate', { state: target.state }));
  };
  return {
    history: {
      get state(): unknown {
        return entries[index]?.state ?? null;
      },
      get length(): number {
        return entries.length;
      },
      pushState(state: unknown) {
        entries.splice(index + 1);
        entries.push({ state, hash: location.hash });
        index += 1;
      },
      replaceState(state: unknown, _unused: string, url?: string | URL | null) {
        if (url != null) address = location.hash = String(url);
        entries[index] = { state, hash: location.hash };
      },
      go,
    },
    back: () => go(-1),
    length: () => entries.length,
  };
}
let tab = tabHistory({ hash: '' });

/** Starts the app on a fresh `#app`, as a page load does: the same storage, a new worker. */
async function launch(): Promise<App> {
  document.body.replaceChildren();
  const root = document.createElement('div');
  root.id = 'app';
  document.body.append(root);
  const location = { hash: '', port: '', search: '', reload: () => undefined };
  tab = tabHistory(location);
  const started = await startApp(
    {
      window,
      document,
      location,
      history: tab.history,
      // English whatever the machine's language, so the test reads one set of words.
      navigator: { language: 'en-GB', userAgent: navigator.userAgent, onLine: navigator.onLine },
      screen,
      crypto,
    },
    {
      worker: () => {
        worker = new Worker(new URL('./data-worker.ts', import.meta.url), { type: 'module' });
        return worker;
      },
      storage,
    },
  );
  if (started === undefined) throw new Error('the app did not start');
  app = started;
  return started;
}

/** What a reload does to the page before the next start: the app and its worker go. */
async function unload(): Promise<void> {
  await app?.stop();
  app = undefined;
  worker?.terminate();
  worker = undefined;
}

/** Every record of every `salon-library` store, read through the idb adapter. */
async function libraryRows(): Promise<Record<string, unknown[]>> {
  const db = await storage.open('salon-library', SALON_LIBRARY_VERSION, upgradeSalonLibrary);
  try {
    const rows: Record<string, unknown[]> = {};
    for (const store of Object.values(LIBRARY_STORES)) rows[store] = await db.query(store);
    return rows;
  } finally {
    db.close();
  }
}

// Every lazy chunk of the UI, loaded before the app starts: the walking skeleton opens about ten
// screens, each a first import over Vite's dev server, within one test's limit (CHORE-FLAKE-9). The
// hls.js chunk is not one of them: the live test loads it through the engine, as the build does.
warmUpScreens();

beforeAll(async () => {
  await fetch(`${mockUrl()}/__mock/reset`, { method: 'POST', body: '{}' });
  await idb.deleteDatabase(TEST_LIBRARY);
  localStorage.removeItem(BOOT_MARKER_KEY);
  await launch();
});

afterAll(async () => {
  await unload();
  await idb.deleteDatabase(TEST_LIBRARY);
  localStorage.removeItem(BOOT_MARKER_KEY);
  document.body.replaceChildren();
});

describe('the walking skeleton against the mock provider', () => {
  it('logs in, opens 2,000 channels within the budget, plays the MP4 muted, and Back releases it', async () => {
    if (app === undefined) throw new Error('the app did not start');
    const { navigation } = app.shell.context;

    // The login (US-02): the check and its card (US-04), whose Save account saves; the language
    // step (US-63a) on this host's first login, its defaults kept with one press; Home.
    await vi.waitFor(() => expect(heading()).toBe('Add your IPTV account'), WAIT);
    type('Server address', mockUrl());
    type('Username', 'USER');
    type('Password', 'PASS');
    // Preact renders after the input events: the check is enabled once all three are in.
    await vi.waitFor(
      () => expect(button('Check account').hasAttribute('aria-disabled')).toBe(false),
      WAIT,
    );
    button('Check account').click();
    await vi.waitFor(() => expect(heading()).toBe('Account check'), WAIT);
    // The server partly hidden, the user name too (05 P8).
    expect(document.body.textContent).not.toContain(new URL(mockUrl()).host);
    expect(document.body.textContent).not.toMatch(/USER|PASS/);
    button('Save account').click();
    await vi.waitFor(() => expect(heading()).toBe('What does your family watch?'), WAIT);
    expect(address).toBe('#/languages');
    button('Save and continue').click();
    await vi.waitFor(() => expect(heading()).toBe(HOME), WAIT);
    expect(location.hash).not.toMatch(/USER|PASS/);

    // Live TV (the header's tab) lists the categories, then the 2,000-channel one (QA-04
    // FULL_SPEC, id 3).
    button('Live TV').click();
    await vi.waitFor(
      () => expect(document.querySelectorAll('[data-focus-index]').length).toBeGreaterThan(0),
      WAIT,
    );
    const categoriesScope = document.querySelector('main')?.getAttribute('data-focus-scope');
    navigation.navigate('/live/c/3');
    // The category's screen (a lazy chunk) has replaced the categories once its scope is on
    // `main`, nothing is busy, and the focus is on its first channel.
    await vi.waitFor(() => {
      const main = document.querySelector('main');
      expect(main?.getAttribute('data-focus-scope')).not.toBe(categoriesScope);
      expect(main?.getAttribute('aria-busy')).not.toBe('true');
      expect(document.querySelector('[data-focus-index="0"]')?.textContent).toMatch(/\S/);
      expect(document.activeElement?.getAttribute('data-focus-index')).toBe('0');
    }, WAIT);
    expect(document.getElementsByTagName('*').length).toBeLessThanOrEqual(1500);
    for (let i = 0; i < 40; i += 1) key('ArrowDown');
    // The DOM focus follows once the window has rendered tile 40 (an animation frame).
    await vi.waitFor(
      () => expect(document.activeElement?.getAttribute('data-focus-index')).toBe('40'),
      WAIT,
    );
    expect(document.getElementsByTagName('*').length).toBeLessThanOrEqual(1500);

    // Movies (US-26) opens on its first category, then the MP4 film (92002) of a category opened
    // by its route: its detail page (US-27), whose Play plays it through the 302, muted.
    navigation.navigate('/movies');
    await vi.waitFor(() => expect(listHeading()).toMatch(/ · \d+ films?$/), WAIT);
    const moviesScope = document.querySelector('main')?.getAttribute('data-focus-scope');
    navigation.navigate('/movies/c/9201');
    // The category's own screen (the first one shows the same films): once its scope is on `main`.
    await vi.waitFor(() => {
      expect(document.querySelector('main')?.getAttribute('data-focus-scope')).not.toBe(
        moviesScope,
      );
      button('Example Film Two');
    }, WAIT);
    button('Example Film Two').click();
    await vi.waitFor(() => {
      expect(navigation.path.get()).toBe('/movie/92002');
      expect(heading()).toBe('Example Film Two');
    }, WAIT);
    button('Play').click();
    await vi.waitFor(() => expect(app?.playback.state.get().s).toBe('playing'), WAIT);
    expect(app.playback.state.get()).toMatchObject({ s: 'playing', muted: true });
    await vi.waitFor(
      () => expect(document.body.textContent).toContain('Press Enter or click for sound'),
      WAIT,
    );
    const playing = await mockState();
    expect(playing.counters.streamStarts).toBe(1);
    expect(playing.counters.maxActiveStreams).toBeLessThanOrEqual(1);
    // US-42: one <video> in the page, the film's controls with its seek bar.
    expect(document.querySelectorAll('video').length).toBe(1);
    await vi.waitFor(() => expect(document.querySelector('[role="slider"]')).not.toBeNull(), WAIT);

    // Back: while the film's controls show, the first hides them (05 §4.11.1; they also hide by
    // themselves after 5 s, so the test looks first), then Back closes the player; the lease is
    // released, no stream request after it.
    if (document.querySelector('[data-shown]') !== null) key('Escape');
    expect(app.playback.state.get().s).toBe('playing');
    key('Escape');
    await vi.waitFor(() => expect(app?.playback.state.get().s).toBe('idle'), WAIT);
    await vi.waitFor(
      async () => expect((await mockState()).counters.openConnections).toBe(0),
      WAIT,
    );
    const released = await mockState();
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    const later = await mockState();
    expect(later.requests.filter(isStream)).toEqual(released.requests.filter(isStream));
    expect(later.counters.maxActiveStreams).toBeLessThanOrEqual(1);
    expect(heading()).not.toBe('Add your IPTV account');

    // Series (US-32) opens on its first category: the series categories, then that category's
    // series alone, never the full `get_series` list (AC1).
    navigation.navigate('/series');
    await vi.waitFor(() => expect(listHeading()).toMatch(/ · \d+ series$/), WAIT);
    const browsed = await mockState();
    const seriesLists = browsed.requests.filter((request) => request.call === 'get_series');
    expect(seriesLists.length).toBeGreaterThan(0);
    expect(seriesLists.every((request) => (request.params['category_id'] ?? '') !== '')).toBe(true);
    expect(browsed.counters.unfilteredLists).toBe(0);

    // No log line holds the account or the mock's address (AGENTS.md rule 12).
    const logged = JSON.stringify(app.log.entries());
    expect(logged).not.toMatch(/USER|PASS|127\.0\.0\.1/);
  });

  it('plays a live channel in .m3u8 through the hls.js chunk (PLY-01d), muted, and Back releases it', async () => {
    // Logged in by the test above; the film was released.
    if (app === undefined) throw new Error('the app did not start');
    const before = await mockState();
    app.shell.context.navigation.navigate('/live/c/3');
    await vi.waitFor(() => {
      expect(document.querySelector('main')?.getAttribute('aria-busy')).not.toBe('true');
      // On a channel: the page before this one has the focus in its own grid (05 §4.7).
      expect(document.activeElement?.hasAttribute('data-focus-index')).toBe(true);
      const list = document.activeElement?.closest('[data-focus-id]');
      expect(list?.getAttribute('data-focus-id')).toMatch(/\/channels-3$/);
    }, WAIT);
    key('Enter');
    await vi.waitFor(() => expect(app?.playback.state.get().s).toBe('playing'), WAIT);
    expect(app.playback.state.get()).toMatchObject({
      s: 'playing',
      muted: true,
      route: { via: 'direct', engine: 'hlsjs' },
    });
    const playing = await mockState();
    expect(playing.counters.streamStarts).toBe(before.counters.streamStarts + 1);
    expect(playing.counters.maxActiveStreams).toBeLessThanOrEqual(1);
    const live = playing.requests.filter((r) => r.params['kind'] === 'live');
    expect(live.map((r) => r.params['ext'])).toEqual(['m3u8']);

    // The browser's Back (or the Android gesture): the trap catches it, the player closes, the
    // stream stops; the page stays and the trap is back in. No stream request after the release,
    // past a live playlist reload (2 s).
    tab.back();
    await vi.waitFor(() => expect(app?.playback.state.get().s).toBe('idle'), WAIT);
    expect(tab.length()).toBe(2);
    expect(tab.history.state).toEqual({ salon: 'trap', depth: 2 });
    expect(address).toBe('#/live/c/3');
    await vi.waitFor(
      async () => expect((await mockState()).counters.openConnections).toBe(0),
      WAIT,
    );
    const released = await mockState();
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    const later = await mockState();
    expect(later.requests.filter(isStream)).toEqual(released.requests.filter(isStream));
    expect(later.counters.maxActiveStreams).toBeLessThanOrEqual(1);
    expect(JSON.stringify(app.log.entries())).not.toMatch(/USER|PASS|127\.0\.0\.1|tok\d/);
  });

  it('a reload opens Home with the saved account; deleting it forgets it (WSK-02, US-06)', async () => {
    await unload();

    // Storage inspection (US-08 AC5, M1-4): the credentials are in the SecretStore and nowhere
    // else; no record holds a stream path.
    const { secrets, ...library } = await libraryRows();
    expect(secrets).toMatchObject([{ secrets: { username: 'USER', password: 'PASS' } }]);
    expect(library['accounts']).toHaveLength(1);
    expect(JSON.stringify(library)).not.toMatch(/USER|PASS|\/(live|movie|series)\//);
    expect(localStorage.getItem(BOOT_MARKER_KEY)).not.toMatch(/USER|PASS/);

    // The reload: Home at once, no login.
    const again = await launch();
    expect(address).toBe('#/home');
    await vi.waitFor(() => expect(heading()).toBe(HOME), WAIT);
    expect(again.session.active.get()).not.toBeNull();
    // The session opened with the stored secrets: Movies lists the mock's categories (the tab)
    // and opens the first one (US-26).
    button('Movies').click();
    await vi.waitFor(() => expect(listHeading()).toMatch(/ · \d+ films?$/), WAIT);
    await vi.waitFor(
      () => expect(document.querySelectorAll('[data-focus-index]').length).toBeGreaterThan(0),
      WAIT,
    );

    // Deleting the last account (US-06): the login, and the account, its secrets and the marker's
    // note gone.
    key('Escape');
    await vi.waitFor(() => expect(heading()).toBe(HOME), WAIT);
    // The header's account switcher (US-07) leads to the Accounts manager; Delete asks first.
    document.querySelector<HTMLButtonElement>('#app header [aria-haspopup="dialog"]')?.click();
    await vi.waitFor(() => button('Manage accounts…').click(), WAIT);
    await vi.waitFor(() => expect(heading()).toBe('Accounts'), WAIT);
    // US-10: no screen shows the user name, the password or the mock's address.
    expect(document.querySelector('#app')?.textContent).not.toMatch(/USER|PASS|127\.0\.0\.1/);
    document.querySelector<HTMLButtonElement>('#app main button[aria-current="true"]')?.click();
    await vi.waitFor(() => button('Delete').click(), WAIT);
    await vi.waitFor(
      () =>
        expect(document.querySelector('#app [role="dialog"] h2')?.textContent).toContain(
          'from this device?',
        ),
      WAIT,
    );
    button('Delete').click();
    await vi.waitFor(() => expect(heading()).toBe('Add your IPTV account'), WAIT);
    await vi.waitFor(async () => {
      const rows = await libraryRows();
      expect(rows['accounts']).toEqual([]);
      expect(rows['secrets']).toEqual([]);
    }, WAIT);
    expect(JSON.parse(localStorage.getItem(BOOT_MARKER_KEY) ?? '{}')).toMatchObject({
      accounts: false,
    });
    expect(JSON.stringify(again.log.entries())).not.toMatch(/USER|PASS|127\.0\.0\.1/);

    // And the next reload asks again.
    await unload();
    await launch();
    expect(address).toBe('#/welcome');
    await vi.waitFor(() => expect(heading()).toBe('Add your IPTV account'), WAIT);
  });
});
