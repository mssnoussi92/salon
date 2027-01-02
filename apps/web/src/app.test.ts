// The composition root in happy-dom (UI-01, WSK-01, WSK-02, US-12): what it mounts, the order it
// builds in, the worker failure, the saved account (Home after a reload, the login's words), and
// the Back pipeline with its history trap. The data worker is a stand-in port that answers the
// session calls the test names; `salon-library` is the real one on the in-memory storage,
// `salon.boot` happy-dom's localStorage; the tab's history is a stand-in too (`back()` is the
// browser's Back). The companion (CORE-12) is a stand-in transport, v0.1's 404 unless a test says
// otherwise. app.browser.test.ts runs the real worker and IndexedDB against the mock provider.
// Placeholders only.
import {
  BOOT_MARKER_KEY,
  createAccountServices,
  createPlaybackController,
  createUpdateService,
  GROUPED_LIVE_SETTING,
  LAST_CHANNEL_SETTING,
  LIBRARY_STORES,
  openLibraryDb,
  type CreatePlaybackController,
  type TrackPolicy,
  type UpdateService,
  type UpdateServiceDeps,
} from '@salon/core/app';
import {
  accountIdFromBytes,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type AccountId,
  type IndexId,
  type ItemSummary,
  type LibraryKey,
} from '@salon/core/domain';
import {
  writable,
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
  type InputEvent,
  type PlaybackState,
  type PlayContext,
  type StorageFactory,
} from '@salon/core/ports';
import type { DataWorkerPort } from '@salon/core/worker';
import { createWebClock } from '@salon/platform-web';
import { createFocusEngine, type CreateFocusEngine } from '@salon/ui';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { ACTIVE, createMemoryStorage, type MemoryStorage } from './accounts.test-support.ts';
import type { CreateAccountServices } from './accounts.ts';
import { startApp, type App, type AppParts, type Browser } from './app.ts';
import { screenName, warmUpScreens, WELCOME } from './screens.test-support.ts';
import type { WebSession } from './session.ts';

let app: App | undefined;
afterEach(async () => {
  await app?.stop();
  app = undefined;
  document.body.replaceChildren();
  for (const name of ['lang', 'dir', 'data-ui', 'data-effects', 'data-input', 'data-key-repeat']) {
    document.documentElement.removeAttribute(name);
  }
  localStorage.clear();
  sessionStorage.clear();
});

interface FakeWorker extends DataWorkerPort {
  /** The worker's `error` event: it failed to load or to boot. */
  fail(): void;
  readonly posted: unknown[];
}

type MessageListener = (event: { readonly data: unknown }) => void;

/** The session calls a test lets the stand-in worker answer, with their answers. */
const SESSION_ANSWERS: Readonly<Record<string, unknown>> = {
  checkDraft: ACTIVE,
  checkAccount: ACTIVE,
  openSession: {},
  closeSession: undefined,
  'catalogue.clear': undefined,
};

/**
 * A worker that answers the RPC calls named in `answers` (CORE-02's wire format), by their arguments where
 * the answer is a function; never others.
 */
function fakeWorker(answers: Readonly<Record<string, unknown>> = {}): FakeWorker {
  const errors: (() => void)[] = [];
  const messages: MessageListener[] = [];
  const posted: unknown[] = [];
  const answer = (message: unknown): void => {
    const call = message as { kind?: unknown; id?: unknown; method?: unknown; args?: unknown };
    if (call.kind !== 'call' || typeof call.method !== 'string' || !(call.method in answers)) {
      return;
    }
    const given = answers[call.method];
    const value: unknown =
      typeof given === 'function'
        ? (given as (...args: unknown[]) => unknown)(...(call.args as unknown[]))
        : given;
    const reply = { rpc: 1, kind: 'result', id: call.id, value };
    setTimeout(() => messages.forEach((listener) => listener({ data: reply })), 0);
  };
  return {
    posted,
    postMessage: (message) => {
      posted.push(message);
      answer(message);
    },
    addEventListener: (type: string, listener: (...args: never[]) => void) => {
      if (type === 'error') errors.push(listener);
      if (type === 'message') messages.push(listener as unknown as MessageListener);
    },
    removeEventListener: () => undefined,
    fail: () => errors.forEach((listener) => listener()),
  };
}

const DESKTOP_CHROME =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

interface TabEntry {
  readonly state: unknown;
  readonly hash: string;
  /** False: the page the tab showed before Salon (another document: no popstate). */
  readonly salon: boolean;
}

/**
 * The tab's session history, as a browser keeps it: one page of another site, then Salon's entry.
 * The address the app writes goes to `writes`; `back()` is the browser's Back (or the gesture).
 */
function tabHistory(location: { hash: string }, writes: string[]) {
  const entries: TabEntry[] = [
    { state: null, hash: '', salon: false },
    { state: null, hash: '', salon: true },
  ];
  let index = 1;
  let left = false;
  const entry = (): TabEntry => entries[index] ?? { state: null, hash: '', salon: false };
  const go = (delta: number): void => {
    const target = entries[index + delta];
    if (target === undefined) return;
    index += delta;
    if (!target.salon) {
      left = true;
      return;
    }
    location.hash = target.hash;
    window.dispatchEvent(new PopStateEvent('popstate', { state: target.state }));
  };
  const history: Browser['history'] = {
    get state() {
      return entry().state;
    },
    get length() {
      return entries.length;
    },
    pushState(state: unknown, _unused: string, url?: string | URL | null) {
      if (url != null) location.hash = String(url);
      entries.splice(index + 1);
      entries.push({ state, hash: location.hash, salon: true });
      index += 1;
    },
    replaceState(state: unknown, _unused: string, url?: string | URL | null) {
      if (url != null) {
        location.hash = String(url);
        writes.push(String(url));
      }
      entries[index] = { ...entry(), state, hash: location.hash };
    },
    go,
  };
  return { history, back: () => go(-1), left: () => left, entries, state: () => entry().state };
}

function browser(
  port: string,
  { language = 'en-GB', search = '' } = {},
): Browser & {
  readonly writes: string[];
  readonly reload: ReturnType<typeof vi.fn>;
  readonly tab: ReturnType<typeof tabHistory>;
} {
  const root = document.createElement('div');
  root.id = 'app';
  document.body.append(root);
  const reload = vi.fn();
  const location = { hash: '', port, search, reload };
  const writes: string[] = [];
  const tab = tabHistory(location, writes);
  return {
    window,
    document,
    location,
    history: tab.history,
    navigator: { language, userAgent: DESKTOP_CHROME, onLine: true },
    screen: { width: 1920, height: 1080 },
    crypto: { getRandomValues: <T extends ArrayBufferView | null>(array: T): T => array },
    writes,
    reload,
    tab,
  };
}

/** The companion's stand-in (CORE-12): every request it was sent, and `answer`'s reply (v0.1: 404). */
function companionAt(
  answer: (request: HttpRequest) => Promise<HttpResponse> = (request) =>
    Promise.resolve({ status: 404, finalUrl: request.url, text: () => Promise.resolve('') }),
) {
  const requests: HttpRequest[] = [];
  const http: HttpTransport = {
    kind: 'fetch',
    canSetRestrictedHeaders: false,
    send: (request) => {
      requests.push(request);
      return answer(request);
    },
  };
  return { http, requests };
}

async function start(page: Browser, parts: Partial<AppParts> = {}): Promise<App> {
  const started = await startApp(page, {
    worker: fakeWorker,
    storage: createMemoryStorage(),
    companionHttp: companionAt().http,
    ...parts,
  });
  if (started === undefined) throw new Error('no #app');
  app = started;
  return started;
}

/** A film's playback, for the track policy's memory. */
const FILM_ITEM: ItemSummary = {
  kind: 'movie',
  id: '1',
  name: 'Example',
  title: 'Example',
  categoryIds: ['1'],
};
const FILM: PlayContext = {
  accountId: accountIdFromBytes(new Array<number>(16).fill(1)),
  item: FILM_ITEM,
  itemKey: itemKeyOf(
    libraryKeyOf(sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 })),
    'movie',
    '1',
  ),
};

/** The real controller, whose observer a test calls as a film left in the player does. */
function watchedController() {
  let deps: Parameters<CreatePlaybackController>[0] | undefined;
  const create: CreatePlaybackController = (given) => {
    deps = given;
    return createPlaybackController(given);
  };
  return {
    create,
    /** Back from `film` at `current` of `duration` seconds: its position is saved at once. */
    left(film: PlayContext, current: number, duration: number): void {
      const observer = deps?.observer;
      if (observer?.position === undefined) throw new Error('not wired');
      observer.position(film, { current, duration }, 'back');
    },
  };
}

const heading = screenName;
/** The open category and its count, in Live TV and Movies: under the wall on a laptop (UI-17, UI-15), the page's own heading on the TV. */
const listHeading = () =>
  (document.querySelector('#app main section > div > h2')?.textContent ?? heading())?.replace(
    /[\u2068\u2069]/g,
    '',
  );
/** Home's rows by their titles: happy-dom lays nothing out, so the rails draw no card here. None on an empty Home. */
const homeRows = (): string[] =>
  [...document.querySelectorAll('#app main h2')].map((title) => title.textContent ?? '');
/** The favourite channels' row, by the hour, and when no one says what they show (05 §2.17). */
const EVENING = /^(On now|Tonight|Favourite channels)$/;
const html = document.documentElement;
/** The account form's title (US-02), a page of its own (UI-19). */
const FORM = 'Add an account';
/** Home's heading (US-16): read by screen readers only, under the header (UI-07). */
const HOME = 'Home';

function button(text: string): HTMLButtonElement {
  const all = [...document.querySelectorAll<HTMLButtonElement>('#app button')];
  // By its words, else by its accessible name ("Resume from 5:00" on a key that writes "Resume").
  const found =
    all.find((b) => b.textContent === text) ??
    all.find((b) => b.getAttribute('aria-label') === text);
  if (found === undefined) throw new Error(`no "${text}" button`);
  return found;
}

/** Types into the field labelled `label` as a user does. */
function type(label: string, value: string): void {
  const found = [...document.querySelectorAll('label')].find((l) => l.textContent === label);
  const input = found === undefined ? null : document.getElementById(found.htmlFor);
  if (!(input instanceof HTMLInputElement)) throw new Error(`no field "${label}"`);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

// Every lazy chunk of the UI, loaded before the tests: a screen's first import in this file took
// longer than Vitest's 1 s wait under the coverage run on a loaded laptop (CHORE-FLAKE-8, -9).
warmUpScreens();

/**
 * A screen change that does more than render (the check, a save, a session opening), with the
 * suite running beside it: more than Vitest's 1 s wait, within the test's 5 s. Named for the cold
 * first import it was added for (CHORE-FLAKE-8); the warm-up above has taken that part.
 */
const FIRST_CHUNK = { timeout: 3_000 };

/** Home's greeting in French: another one from 18:00 on, wherever the test runs (05 §3.6). */
const FRENCH_GREETING = /^Bon(jour|soir)$/;

/** The language step's title (US-63a): a host's first login passes through it. */
const LANGUAGES = 'What does your family watch?';

/** The check card's title and its save (US-04): the check saves nothing until it's pressed. */
const CARD = 'Account check';

/**
 * Logs in through the login, as the owner does: the check, the card's Save account with the
 * nickname it offers, the language step's defaults (one press, US-63 AC7) when this host has no
 * choice yet, and Home.
 */
async function logIn(server = 'http://provider.example:8080', title = WELCOME): Promise<void> {
  await vi.waitFor(() => expect(heading()).toBe(title), FIRST_CHUNK);
  if (title === WELCOME) {
    button('Add an account').click();
    await vi.waitFor(() => expect(heading()).toBe(FORM), FIRST_CHUNK);
  }
  type('Server address', server);
  type('Username', 'USER');
  type('Password', 'PASS');
  await vi.waitFor(() => expect(button('Check account').hasAttribute('aria-disabled')).toBe(false));
  button('Check account').click();
  await vi.waitFor(() => expect(heading()).toBe(CARD), FIRST_CHUNK);
  button('Save account').click();
  await vi.waitFor(() => expect([LANGUAGES, HOME]).toContain(heading()), FIRST_CHUNK);
  if (heading() === LANGUAGES) button('Save and continue').click();
  await vi.waitFor(() => expect(heading()).toBe(HOME), FIRST_CHUNK);
}

/** Each account its own AccountId: random bytes that differ from one call to the next. */
function twoAccountsBrowser(): Browser {
  let calls = 0;
  const getRandomValues = <T extends ArrayBufferView | null>(array: T): T => {
    calls += 1;
    if (array instanceof Uint8Array) array.fill(calls);
    return array;
  };
  return { ...browser(''), crypto: { getRandomValues } };
}

describe('startApp', () => {
  it('opens the login from its lazy chunk and mirrors it into the address bar', async () => {
    const page = browser('');
    await start(page);
    expect(page.writes).toEqual(['#/welcome']);
    await vi.waitFor(() => expect(heading()).toBe(WELCOME));
  });

  it('starts at the login even when the address names a screen: nothing survives a reload', async () => {
    const page = browser('');
    page.location.hash = '#/movies/c/9201';
    await start(page);
    expect(page.writes).toEqual(['#/welcome']);
    await vi.waitFor(() => expect(heading()).toBe(WELCOME));
  });

  it('shows the Staging badge on the :8080 origins only (FND-07)', async () => {
    await start(browser('8080'));
    await vi.waitFor(() => expect(heading()).toBe(WELCOME));
    expect(document.body.textContent).toContain('Staging');
    await app?.stop();
    document.body.replaceChildren();

    await start(browser('80'));
    await vi.waitFor(() => expect(heading()).toBe(WELCOME));
    expect(document.body.textContent).not.toContain('Staging');
  });

  it('speaks the device language: French when it starts with fr (US-61 AC2)', async () => {
    await start(browser('8080', { language: 'fr-FR' }));
    await vi.waitFor(() => expect(heading()).toMatch(FRENCH_GREETING));
    expect(document.body.textContent).toContain('Préproduction');
    expect(html.getAttribute('lang')).toBe('fr');
    expect(html.getAttribute('dir')).toBe('ltr');
  });

  it('a chosen interface language applies in place and is the next start’s, from the first paint (UI-09)', async () => {
    const memory = createMemoryStorage();
    const started = await start(browser(''), { storage: memory });
    await vi.waitFor(() => expect(heading()).toBe(WELCOME));
    button('Add an account').click();
    await vi.waitFor(() => expect(heading()).toBe(FORM), FIRST_CHUNK);
    const title = document.querySelector('#app h1');
    type('Server address', 'http://provider.example:8080');

    await started.shell.context.i18n.choose('fr');
    await vi.waitFor(() => expect(heading()).toBe('Ajouter un compte'));
    // The same screen with what was typed (US-61 AC2: without losing the current screen).
    expect(document.querySelector('#app h1')).toBe(title);
    const server = [...document.querySelectorAll('input')].find((i) => i.value !== '');
    expect(server?.value).toBe('http://provider.example:8080');
    expect(html.getAttribute('lang')).toBe('fr');
    expect(memory.rows('salon-library', 'settings')).toMatchObject([
      { key: 'display.uiLanguage', value: 'fr' },
    ]);
    await app?.stop();
    document.body.replaceChildren();

    // A reload on the same English browser: French before the library opens.
    await start(browser(''), { storage: memory });
    expect(html.getAttribute('lang')).toBe('fr');
    await vi.waitFor(() => expect(heading()).toMatch(FRENCH_GREETING));
  });

  it('a test-mode build opened with ?lang=pseudo shows the pseudo-locale (US-61 AC1)', async () => {
    // Vitest runs in mode `test`, as `pnpm build:test` does.
    await start(browser('8080', { search: '?lang=pseudo' }));
    await vi.waitFor(() => expect(heading()).toMatch(/^\[/));
    expect(document.body.textContent).toContain('[Šţáĝîñĝ');
  });

  it('sets the UI mode on the root: the device, or ?ui= for a test, with low effects on TV (05 §3)', async () => {
    await start(browser(''));
    expect(html.getAttribute('data-ui')).toBe('desktop');
    expect(html.hasAttribute('data-effects')).toBe(false);
    expect(app?.ui.state.get()).toMatchObject({ mode: 'desktop', source: 'auto' });
    await app?.stop();
    expect(html.hasAttribute('data-ui')).toBe(false);
    document.body.replaceChildren();

    await start(browser('', { search: '?ui=tv' }));
    expect(html.getAttribute('data-ui')).toBe('tv');
    expect(html.getAttribute('data-effects')).toBe('low');
    // The TV welcome: Add an account opens the form on its own screen (US-01; 05 §4.1).
    await vi.waitFor(() => expect(heading()).toBe(WELCOME));
    expect(button('Add an account')).toBeDefined();
    expect(document.querySelector('#app input, #app textarea')).toBeNull();
    await app?.stop();
    document.body.replaceChildren();

    // Kept for the tab's session: a reload without ?ui= stays in TV mode.
    await start(browser(''));
    expect(html.getAttribute('data-ui')).toBe('tv');
  });

  it('a Settings choice switches in place, keeps the screen, and is remembered on this device (US-15 AC2, AC4)', async () => {
    const relayout = vi.fn();
    const engine: CreateFocusEngine = (options) => {
      const made = createFocusEngine(options);
      return {
        ...made,
        relayout: (zone) => {
          relayout(zone);
          made.relayout(zone);
        },
      };
    };
    const memory = createMemoryStorage();
    const started = await start(browser(''), { storage: memory, createFocusEngine: engine });
    await vi.waitFor(() => expect(heading()).toBe(WELCOME));
    button('Add an account').click();
    await vi.waitFor(() => expect(heading()).toBe(FORM), FIRST_CHUNK);
    type('Server address', 'http://provider.example:8080');
    expect(document.querySelector('textarea')).not.toBeNull();

    await started.ui.choose('tv');
    expect(html.getAttribute('data-ui')).toBe('tv');
    expect(html.getAttribute('data-effects')).toBe('low');
    // The same screen, the form, in its TV layout: what was typed stays, the paste box goes (05 §4.2).
    await vi.waitFor(() => expect(document.querySelector('textarea')).toBeNull());
    expect(heading()).toBe(FORM);
    expect(document.querySelector<HTMLInputElement>('#app input')?.value).toBe(
      'http://provider.example:8080',
    );
    // The free zones are measured again once the views have rendered (ADR-0006 §2).
    await vi.waitFor(() => expect(relayout).toHaveBeenCalledWith(undefined));
    expect(memory.rows('salon-library', 'settings')).toMatchObject([
      { key: 'display.uiMode', value: 'tv' },
    ]);
    // Back on the desktop: the same form, with what was typed.
    await started.ui.choose('desktop');
    await vi.waitFor(() => expect(heading()).toBe(FORM));
    const server = [...document.querySelectorAll('input')].find((i) => i.value !== '');
    expect(server?.value).toBe('http://provider.example:8080');
    await started.ui.choose('tv');
    await app?.stop();
    document.body.replaceChildren();

    // A reload: the same storage and localStorage.
    const next = await start(browser(''), { storage: memory });
    expect(html.getAttribute('data-ui')).toBe('tv');
    expect(next.ui.state.get()).toMatchObject({
      mode: 'tv',
      source: 'setting',
      detected: 'desktop',
    });
  });

  it('gives the shell one image pipeline sized for the UI mode and the pixel ratio (US-30)', async () => {
    const tmdb = 'http://image.tmdb.org/t/p/original/example.jpg';
    const ratio = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 });
    try {
      const started = await start(browser(''));
      const images = started.shell.context.images;
      expect(images?.urlFor(tmdb, 'poster')).toBe('http://image.tmdb.org/t/p/w342/example.jpg');
      await started.ui.choose('tv');
      // TV mode keeps the 1080p sizes at any ratio (05 §3.4).
      expect(images?.urlFor(tmdb, 'poster')).toBe('http://image.tmdb.org/t/p/w185/example.jpg');
    } finally {
      if (ratio === undefined) delete (window as { devicePixelRatio?: number }).devicePixelRatio;
      else Object.defineProperty(window, 'devicePixelRatio', ratio);
    }
  });

  it('boots the data worker with the device profile’s limits', async () => {
    const worker = fakeWorker();
    await start(browser(''), { worker: () => worker });
    expect(worker.posted[0]).toHaveProperty('limits.maxCategoryBytes');
  });

  it('does nothing on a page without #app', async () => {
    const empty = document.implementation.createHTMLDocument();
    expect(
      await startApp({ ...browser(''), document: empty }, { worker: fakeWorker }),
    ).toBeUndefined();
  });
});

describe('the saved account (WSK-02)', () => {
  it('the login says the account will be saved on this device', async () => {
    await start(browser(''));
    await vi.waitFor(() => expect(heading()).toBe(WELCOME));
    button('Add an account').click();
    await vi.waitFor(() => expect(heading()).toBe(FORM), FIRST_CHUNK);
    expect(document.body.textContent).toContain('Salon saves your account in this browser');
    expect(document.body.textContent).not.toContain('this page only');
  });

  it('after a login, a reload opens Home at once; deleting the last account returns to the login for good', async () => {
    const memory = createMemoryStorage();
    const parts = { worker: () => fakeWorker(SESSION_ANSWERS), storage: memory };
    const first = browser('');
    await start(first, parts);
    await logIn();
    // The host's first login passed the language step, whose choice is stored (US-63 AC1, AC7).
    expect(first.writes).toEqual(['#/welcome', '#/accounts/new', '#/languages', '#/home']);
    expect(JSON.stringify(memory.rows('salon-library', 'accounts'))).not.toMatch(/USER|PASS/);
    await app?.stop();
    document.body.replaceChildren();

    // The reload: the same storage and localStorage, a new page.
    const page = browser('');
    await start(page, parts);
    expect(page.writes).toEqual(['#/home']);
    await vi.waitFor(() => expect(heading()).toBe(HOME));
    expect(app?.session.active.get()).not.toBeNull();

    // The header's account switcher (US-07) leads to the Accounts manager (US-06): the chip shows
    // the account's nickname, the host partly hidden (05 P8, CHORE-UI-8).
    const chip = document.querySelector<HTMLButtonElement>('#app header [aria-haspopup="dialog"]');
    expect(chip?.textContent).toMatch(/^pro••• \d{4}-\d{2}-\d{2}$/);
    chip?.click();
    await vi.waitFor(() => button('Manage accounts…').click());
    await vi.waitFor(() => expect(heading()).toBe('Accounts'), FIRST_CHUNK);
    expect(page.writes).toEqual(['#/home', '#/accounts']);
    // The one row, in use; its menu's Delete asks first, Cancel focused (05 §4.16).
    const row = document.querySelector<HTMLButtonElement>('#app main button[aria-current="true"]');
    expect(row?.textContent).toContain('pro•••');
    row?.click();
    await vi.waitFor(() => button('Delete').click());
    await vi.waitFor(() =>
      expect(document.querySelector('#app [role="dialog"] h2')?.textContent).toContain(
        'from this device?',
      ),
    );
    expect(document.querySelector('#app [role="dialog"]')?.textContent).toContain(
      'the last account on this device',
    );
    button('Delete').click();
    await vi.waitFor(() => expect(heading()).toBe(WELCOME), FIRST_CHUNK);
    await vi.waitFor(() => expect(memory.rows('salon-library', 'secrets')).toEqual([]));
    expect(memory.rows('salon-library', 'accounts')).toEqual([]);
    await app?.stop();
    document.body.replaceChildren();

    const next = browser('');
    await start(next, parts);
    expect(next.writes).toEqual(['#/welcome']);
  });

  it('tells the worker where the account’s index is when a category opens (CMP-05)', async () => {
    const memory = createMemoryStorage();
    const cached = (data: unknown) => ({ data, fetchedAt: 0, stale: false, origin: 'cache' });
    const film = { kind: 'movie', id: '9', name: 'Example Films', order: 0, adult: false };
    const worker = fakeWorker({
      ...SESSION_ANSWERS,
      'catalogue.categories': cached([{ ...film, langTags: [] }]),
      'catalogue.items': cached([{ ...FILM_ITEM, categoryIds: ['9'] }]),
    });
    const parts = { worker: () => worker, storage: memory };
    const { log } = await start(browser(''), parts);
    await logIn();
    await app?.stop();
    document.body.replaceChildren();

    // As a build's answer leaves it in the account's record (CORE-16).
    const indexId = '0123456789abcdef0123456789abcdef' as IndexId;
    const stored = await openLibraryDb({ storage: memory, clock: createWebClock(), log });
    const [account] = await stored.query<{ readonly id: string }>('accounts');
    await stored.put('accounts', { ...account, indexRef: { indexId, builtAt: 1 } });
    stored.close();
    const started = await start(browser(''), parts);
    started.shell.context.navigation.navigate('/movies');
    await vi.waitFor(() => expect(listHeading()).toBe('Example Films · 1 film'), FIRST_CHUNK);
    const methods = worker.posted.map((sent) => (sent as { readonly method?: string }).method);
    expect(worker.posted[methods.lastIndexOf('catalogue.items') - 1]).toEqual({
      salonIndexPlace: 1,
      accountId: account?.id,
      place: { baseUrl: '/api/v1', indexId },
    });
  });

  it('says so in plain words when the browser deleted the saved data (the eviction canary)', async () => {
    // salon.boot says accounts existed, but this library is new: IndexedDB was evicted.
    localStorage.setItem(
      BOOT_MARKER_KEY,
      JSON.stringify({ v: 1, installId: '0123456789abcdef0123456789abcdef', accounts: true }),
    );
    await start(browser(''));
    await vi.waitFor(() => expect(heading()).toBe(WELCOME));
    expect(document.body.textContent).toContain(
      'This browser deleted what Salon had saved on this device',
    );
  });

  it('without IndexedDB the login keeps the account for the page only, and says why (03 §6.4)', async () => {
    const none: StorageFactory = { open: () => Promise.reject(new Error('no IndexedDB')) };
    const started = await start(browser(''), { storage: none });
    await vi.waitFor(() => expect(heading()).toBe(WELCOME));
    expect(started.session.keeping).toBe('page');
    button('Add an account').click();
    await vi.waitFor(() => expect(heading()).toBe(FORM), FIRST_CHUNK);
    expect(document.body.textContent).toContain('your details stay on this page only');
  });
});

describe('the library and the content languages (CORE-11b, CORE-18b)', () => {
  it('reach the screens through AppServices; a favourite and a position survive a reload', async () => {
    const memory = createMemoryStorage();
    const player = watchedController();
    const parts = {
      worker: () => fakeWorker(SESSION_ANSWERS),
      storage: memory,
      createPlaybackController: player.create,
    };
    const started = await start(browser(''), parts);
    await logIn();
    const { library, languages } = started.shell.context.services;
    const active = started.session.active.get();
    if (library === undefined || languages === undefined || active === null) {
      throw new Error('not wired');
    }
    const { libraryKey } = active;
    await library.ready();
    expect(library.state.get()).toEqual({ libraryKey, loaded: true });
    const channel = itemKeyOf(libraryKey, 'live', '5');
    const film = itemKeyOf(libraryKey, 'movie', '1');
    await library.setFavourite(
      { itemKey: channel, libraryKey, kind: 'live', snapshot: { title: 'Example TV' } },
      true,
    );
    player.left({ ...FILM, accountId: active.id, itemKey: film }, 300, 1000);
    // The adult keywords (CORE-09a) reach the visibility rule.
    const category = { kind: 'live', id: '9', order: 0, adult: false, langTags: [] } as const;
    expect(languages.isVisible('live', { ...category, name: 'Example XXX' })).toBe(false);
    expect(languages.isVisible('live', { ...category, name: 'Example' })).toBe(true);
    await app?.stop();
    document.body.replaceChildren();

    // The reload: the same storage and localStorage, a new page.
    const next = await start(browser(''), parts);
    const again = next.shell.context.services.library;
    await again?.ready();
    expect(again?.favourites.live.get().map((f) => f.snapshot.title)).toEqual(['Example TV']);
    expect(again?.resumeAt(film)).toBe(300);
    expect(again?.badges.get().get(film)).toEqual({ fav: false, progress: 'inProgress', pct: 0.3 });
  });
});

describe('the channel watched last (CORE-11e)', () => {
  /** The real controller, whose state the test sets: no stream is ever played here. */
  function stagedController() {
    const state = writable<PlaybackState>({ s: 'idle' });
    const create: CreatePlaybackController = (deps) => ({
      ...createPlaybackController(deps),
      state,
    });
    return {
      create,
      /** The channel `id` of `account` plays for `ms`, then the person goes Back. */
      watch(
        account: { readonly id: AccountId; readonly libraryKey: LibraryKey },
        id: string,
        ms: number,
      ): void {
        const item: ItemSummary = { ...FILM_ITEM, kind: 'live', id, title: `Channel ${id}` };
        const itemKey = itemKeyOf(account.libraryKey, 'live', id);
        const ctx: PlayContext = { accountId: account.id, item, itemKey };
        const route = { via: 'direct', engine: 'hlsjs', confidence: 'expected' } as const;
        vi.useFakeTimers();
        try {
          state.set({ s: 'playing', ctx, route, paused: false, muted: false });
          vi.advanceTimersByTime(ms);
          state.set({ s: 'idle' });
        } finally {
          vi.useRealTimers();
        }
      },
    };
  }
  const stored = (memory: MemoryStorage): unknown =>
    memory
      .rows('salon-library', 'settings')
      .find((row) => (row as { readonly key?: unknown }).key === LAST_CHANNEL_SETTING);

  it('one that played a minute is there after a restart, with its date; Clear watch progress takes it away for good', async () => {
    const memory = createMemoryStorage();
    const player = stagedController();
    const parts = {
      worker: () => fakeWorker(SESSION_ANSWERS),
      storage: memory,
      createPlaybackController: player.create,
    };
    const started = await start(browser(''), parts);
    await logIn();
    const account = started.session.active.get();
    const { library } = started.shell.context.services;
    if (account === null || library === undefined) throw new Error('not wired');
    await library.ready();
    const before = Date.now();
    player.watch(account, '5', 60_000);
    // A zap past another channel leaves the first one.
    player.watch(account, '6', 30_000);
    const last = library.lastChannel.get();
    expect(last).toMatchObject({
      itemKey: itemKeyOf(account.libraryKey, 'live', '5'),
      snapshot: { title: 'Channel 5' },
    });
    expect(last?.watchedAt).toBeGreaterThanOrEqual(before + 60_000);
    // Nothing on screen for it yet (UI-14), and no progress record (US-40 AC5).
    expect(homeRows()).toEqual([]);
    expect(library.continueWatching.get()).toEqual([]);
    await app?.stop();
    document.body.replaceChildren();

    const next = await start(browser(''), parts);
    await next.shell.context.services.library?.ready();
    expect(next.shell.context.services.library?.lastChannel.get()).toEqual(last);
    next.shell.context.navigation.navigate('/settings');
    // The wall names the section that has the focus (05 §4.12).
    await vi.waitFor(() => expect(heading()).toBe('Accounts'), FIRST_CHUNK);
    button('Data and privacy').click();
    const row = (): HTMLButtonElement | undefined =>
      [...document.querySelectorAll<HTMLButtonElement>('#app main button')].find(
        (each) => each.textContent?.startsWith('Clear watch progress') === true,
      );
    await vi.waitFor(() => expect(row()).toBeDefined());
    row()?.click();
    await vi.waitFor(() => button('Clear progress').click());
    await vi.waitFor(() => expect(stored(memory)).toMatchObject({ value: null }));
    expect(next.shell.context.services.library?.lastChannel.get()).toBeNull();
    await app?.stop();
    document.body.replaceChildren();

    const cleared = await start(browser(''), parts);
    await cleared.shell.context.services.library?.ready();
    expect(cleared.shell.context.services.library?.lastChannel.get()).toBeNull();
  });

  it('opens at a fresh start of a device that chose it (PERS-05), over Home; not at a reload, a link or without it', async () => {
    const memory = createMemoryStorage();
    const player = stagedController();
    const worker = fakeWorker(SESSION_ANSWERS);
    const parts = {
      worker: () => worker,
      storage: memory,
      createPlaybackController: player.create,
    };
    const opened = (type: string, hash = ''): Browser => {
      const page = browser('');
      page.location.hash = hash;
      const entry = { type } as unknown as PerformanceNavigationTiming;
      return { ...page, performance: { getEntriesByType: () => [entry] } };
    };
    const pathOf = (on: App): string => on.shell.context.navigation.path.get();
    const again = async (type: string, hash?: string): Promise<App> => {
      await app?.stop();
      document.body.replaceChildren();
      worker.posted.length = 0;
      return start(opened(type, hash), parts);
    };
    const first = await start(opened('navigate'), parts);
    await logIn();
    const account = first.session.active.get();
    if (account === null) throw new Error('not wired');
    await first.shell.context.services.library?.ready();
    player.watch(account, '5', 60_000);

    // Home is the default.
    expect(pathOf(await again('navigate'))).toBe('/home');
    const row = { key: 'start.screen', value: 'last-channel', updatedAt: 1 };
    const db = await openLibraryDb({ storage: memory, clock: createWebClock(), log: first.log });
    await db.put(LIBRARY_STORES.settings, row);

    const next = await again('navigate');
    expect(pathOf(next)).toBe('/play/live/5');
    expect(next.shell.context.navigation.depth.get()).toBe(2);
    await vi.waitFor(() =>
      expect(document.querySelector('#app main')?.textContent).toContain('Channel 5'),
    );
    // Home hasn't asked for anything: its live categories wait for Back.
    const asked = (): boolean => JSON.stringify(worker.posted).includes('"catalogue.categories"');
    expect(asked()).toBe(false);
    expect(next.shell.back()).toBe('screen');
    expect(pathOf(next)).toBe('/home');
    await vi.waitFor(() => expect(asked()).toBe(true));
    expect(next.shell.back()).toBe('root');

    expect(pathOf(await again('reload'))).toBe('/home');
    expect(pathOf(await again('navigate', '#/live'))).toBe('/home');
  });

  it('goes with its account, deleted on this device', async () => {
    const memory = createMemoryStorage();
    const player = stagedController();
    const started = await start(browser(''), {
      worker: () => fakeWorker(SESSION_ANSWERS),
      storage: memory,
      createPlaybackController: player.create,
    });
    await logIn();
    const account = started.session.active.get();
    if (account === null) throw new Error('not wired');
    player.watch(account, '5', 60_000);
    await vi.waitFor(() =>
      expect(stored(memory)).toMatchObject({ value: { libraryKey: account.libraryKey } }),
    );
    await (started.session as WebSession).saved.remove(account.id);
    await vi.waitFor(() => expect(stored(memory)).toMatchObject({ value: null }));
  });
});

describe('the account switcher (US-07)', () => {
  it('two accounts: the chip’s switcher adds the second, then switches back with playback stopped first; nothing of one shows under the other', async () => {
    const worker = fakeWorker(SESSION_ANSWERS);
    const started = await start(twoAccountsBrowser(), {
      worker: () => worker,
      storage: createMemoryStorage(),
    });
    await logIn();
    const { library } = started.shell.context.services;
    const first = started.session.active.get();
    if (library === undefined || first === null) throw new Error('not wired');
    await library.ready();
    await library.setFavourite(
      {
        itemKey: itemKeyOf(first.libraryKey, 'live', '5'),
        libraryKey: first.libraryKey,
        kind: 'live',
        snapshot: { title: 'Example TV' },
      },
      true,
    );
    const chip = (): HTMLButtonElement | null =>
      document.querySelector<HTMLButtonElement>('#app header [aria-haspopup="dialog"]');

    // The chip opens the switcher (a lazy chunk); its Add account opens the account form.
    chip()?.click();
    await vi.waitFor(() => button('Add account').click(), FIRST_CHUNK);
    // The form's own page, titled for another account (US-02).
    await logIn('http://second.example:8080', 'Add an account');
    const second = started.session.active.get();
    expect(second?.libraryKey).not.toBe(first.libraryKey);
    await library.ready();
    expect(library.favourites.live.get()).toEqual([]);
    // Two accounts now: the chip names the view, All accounts by default (US-69 AC1, AC4).
    expect(chip()?.textContent).toBe('All accounts');
    // Home has the first one's favourites with it (US-69 AC3).
    await vi.waitFor(() => expect(homeRows()).toEqual([expect.stringMatching(EVENING)]));

    // Back to the first, one row up: the chooser's focus starts on the one in use (US-69 AC9).
    const stopping = started.playback.stop.bind(started.playback);
    let postedAtStop = -1;
    const stop = vi.spyOn(started.playback, 'stop').mockImplementation((reason) => {
      postedAtStop = worker.posted.length;
      return stopping(reason);
    });
    // Both accounts saved (OD-11), each with its host partly hidden: the switcher's list.
    const { saved } = started.session as WebSession;
    expect(saved.list.get().map((account) => account.maskedHost)).toEqual([
      'http://pro•••:8080',
      'http://sec•••:8080',
    ]);
    chip()?.click();
    await vi.waitFor(() => {
      const found = document.activeElement;
      expect(found?.textContent).toContain('sec•••');
      expect(found?.textContent).toContain('In use');
    }, FIRST_CHUNK);
    const row = [
      ...document.querySelectorAll<HTMLButtonElement>('#app [role="dialog"] [role="radio"]'),
    ];
    row.find((each) => each.textContent?.includes('pro•••') === true)?.click();
    await vi.waitFor(() => expect(started.session.active.get()?.libraryKey).toBe(first.libraryKey));
    // Playback stopped before the sessions changed (US-07 AC2): the one left closes after it. The
    // first one's was open already, for its live categories (Home's warm-up, US-69b).
    expect(stop).toHaveBeenCalledWith('account-switch');
    const closed = worker.posted
      .slice(postedAtStop)
      .some((message) => (message as { method?: unknown }).method === 'closeSession');
    expect(postedAtStop).toBeGreaterThanOrEqual(0);
    expect(closed).toBe(true);
    await vi.waitFor(() => expect(heading()).toBe(HOME));
    await library.ready();
    expect(library.favourites.live.get().map((f) => f.snapshot.title)).toEqual(['Example TV']);
    expect(chip()?.textContent).toMatch(/^pro••• /);
  });
});

describe('the account chooser (US-69)', () => {
  /** AccountIds that differ from one call to the next, across reloads too. */
  function randomPage(from: { calls: number }): Browser {
    const getRandomValues = <T extends ArrayBufferView | null>(array: T): T => {
      from.calls += 1;
      if (array instanceof Uint8Array) array.fill(from.calls);
      return array;
    };
    return { ...browser(''), crypto: { getRandomValues } };
  }
  const chip = (): HTMLButtonElement | null =>
    document.querySelector<HTMLButtonElement>('#app header [aria-haspopup="dialog"]');
  const rows = (): HTMLButtonElement[] => [
    ...document.querySelectorAll<HTMLButtonElement>('#app [role="dialog"] [role="radio"]'),
  ];
  /** Opens the chooser and presses the row whose text holds `text`. */
  async function choose(text: string): Promise<void> {
    chip()?.click();
    const row = await vi.waitFor(() => {
      const found = rows().find((each) => each.textContent?.includes(text) === true);
      if (found === undefined) throw new Error(`no "${text}" row`);
      return found;
    }, FIRST_CHUNK);
    row.click();
    await vi.waitFor(() => expect(rows()).toEqual([]));
  }

  it('All accounts by default, one account alone, and back: each kept across a reload; a removed account’s route opens Home', async () => {
    const seed = { calls: 0 };
    const memory = createMemoryStorage();
    const parts = { worker: () => fakeWorker(SESSION_ANSWERS), storage: memory };
    const started = await start(randomPage(seed), parts);
    await logIn();
    const first = started.session.active.get();
    // One saved account: its nickname, and no view stored.
    expect(chip()?.textContent).toMatch(/^pro••• /);
    chip()?.click();
    await vi.waitFor(() => button('Add account').click(), FIRST_CHUNK);
    await logIn('http://second.example:8080', 'Add an account');
    expect(chip()?.textContent).toBe('All accounts');
    expect(chip()?.getAttribute('aria-label')).toBe('All accounts');

    // The account in use alone: only the view changes, nothing stops, no session opens.
    const stop = vi.spyOn(started.playback, 'stop');
    const inUse = started.session.active.get();
    await choose('In use');
    expect(chip()?.textContent).toMatch(/^sec••• /);
    expect(started.session.active.get()).toBe(inUse);
    expect(stop).not.toHaveBeenCalled();
    await app?.stop();
    document.body.replaceChildren();

    const next = await start(randomPage(seed), parts);
    expect(chip()?.textContent).toMatch(/^sec••• /);
    expect(next.session.active.get()?.id).toBe(inUse?.id);
    await choose('All accounts');
    expect(chip()?.textContent).toBe('All accounts');
    await app?.stop();
    document.body.replaceChildren();

    const last = await start(randomPage(seed), parts);
    expect(chip()?.textContent).toBe('All accounts');
    // A route may name another saved account; one that is gone opens Home (ADR-0020 §12.2).
    const { navigation } = last.shell.context;
    navigation.navigate(`/movie/1?acc=${first?.id ?? ''}`);
    expect(navigation.path.get()).toBe(`/movie/1?acc=${first?.id ?? ''}`);
    navigation.back();
    await vi.waitFor(() => expect(heading()).toBe(HOME));
    navigation.navigate('/movie/1?acc=ffffffffffffffffffffffffffffffff');
    expect(navigation.path.get()).toBe('/home');
  });

  it('Home: one account, its rows and its one list, as before; All accounts, every library’s rows and every account’s list; one alone again, its own (US-69 AC3, AC8)', async () => {
    const answers = {
      ...SESSION_ANSWERS,
      'catalogue.categories': { data: [], fetchedAt: 0, stale: false, origin: 'network' },
    };
    const worker = fakeWorker(answers);
    const player = watchedController();
    const started = await start(randomPage({ calls: 0 }), {
      worker: () => worker,
      storage: createMemoryStorage(),
      createPlaybackController: player.create,
    });
    let from = 0;
    /** What Home asked the provider for since the last call: the account and the arguments. */
    const asked = (): unknown[] => {
      const calls = worker.posted.slice(from) as { method?: string; args?: unknown[] }[];
      from = worker.posted.length;
      return calls.flatMap(({ method = '', args = [] }) =>
        method.startsWith('catalogue.') && !JSON.stringify(args).includes('"user"')
          ? [[method.slice('catalogue.'.length), ...args]]
          : [],
      );
    };
    const warmed = (id: string | undefined): unknown[] => [
      'categories',
      id,
      'live',
      { priority: 'background' },
    ];
    await logIn();
    const first = started.session.active.get();
    if (first === null) throw new Error('no account');
    expect(homeRows()).toEqual([]);
    player.left({ ...FILM, accountId: first.id }, 600, 6000);
    await vi.waitFor(() => expect(homeRows()).toEqual(['Continue']));
    expect(asked()).toEqual([warmed(first.id)]);

    chip()?.click();
    await vi.waitFor(() => button('Add account').click(), FIRST_CHUNK);
    await logIn('http://second.example:8080', 'Add an account');
    const second = started.session.active.get();
    // The first account's film, though the other one is in use.
    await vi.waitFor(() => expect(homeRows()).toEqual(['Continue']));
    await vi.waitFor(() =>
      expect(worker.posted.slice(from).map((call) => JSON.stringify(call))).toContainEqual(
        expect.stringContaining(`"${first.id}","live"`),
      ),
    );
    expect(asked()).toEqual([warmed(second?.id), warmed(first.id)]);

    await choose('In use');
    await vi.waitFor(() => expect(homeRows()).toEqual([]));
    // The view changed on Home itself, then Home opened again: its list once more, from the cache.
    expect(asked()).toEqual([warmed(second?.id)]);
  }, 20_000);
});

describe('Live TV across the accounts (US-67)', () => {
  const cached = (data: unknown): unknown => ({
    data,
    fetchedAt: 0,
    stale: false,
    origin: 'cache',
  });
  /** Both accounts list one channel, in a category of the same name. */
  const LIVE_ANSWERS = {
    ...SESSION_ANSWERS,
    'catalogue.categories': cached([
      { kind: 'live', id: '7', name: 'Example News', order: 0, adult: false, langTags: [] },
    ]),
    'catalogue.items': cached([
      { kind: 'live', id: '70', name: 'Example Info', title: 'Example Info', categoryIds: ['7'] },
    ]),
  };
  /** With two accounts the rail is Salon's own (US-72); this worker reads no theme in a name. */
  const openLive = async (started: App, title: string): Promise<void> => {
    started.shell.context.navigation.navigate('/live');
    await vi.waitFor(() => expect(listHeading()).toBe(title), FIRST_CHUNK);
  };
  /** Pages whose AccountIds differ from one account to the next, across reloads too. */
  function pages(): () => Browser {
    let calls = 0;
    const getRandomValues = <T extends ArrayBufferView | null>(array: T): T => {
      calls += 1;
      if (array instanceof Uint8Array) array.fill(calls);
      return array;
    };
    return () => ({ ...browser(''), crypto: { getRandomValues } });
  }

  it('one account: its own Live TV; two: one row for their channel; the setting off: the account in use’s, named', async () => {
    const page = pages();
    const memory = createMemoryStorage();
    const parts = { worker: () => fakeWorker(LIVE_ANSWERS), storage: memory };
    const started = await start(page(), parts);
    await logIn();
    await openLive(started, 'Example News · 1 channel');

    // A second account saved in this page: Live TV's route loads again, with the lists.
    document.querySelector<HTMLButtonElement>('#app header [aria-haspopup="dialog"]')?.click();
    await vi.waitFor(() => button('Add account').click(), FIRST_CHUNK);
    await logIn('http://second.example:8080', 'Add an account');
    await openLive(started, 'Language not said · Others · 1 channel · 2 accounts');
    expect(document.querySelector('#app main')?.textContent).toContain(', also on ');
    await app?.stop();
    document.body.replaceChildren();

    // "Live TV from every account" off, as Settings stores it (US-67b): read before the first paint.
    const { log } = started;
    const clock = createWebClock();
    const stored = await openLibraryDb({ storage: memory, clock, log });
    await stored.put('settings', { key: GROUPED_LIVE_SETTING, value: false, updatedAt: 1 });
    stored.close();
    const next = await start(page(), parts);
    await openLive(next, 'Example News · 1 channel');
    expect(document.querySelector('#app')?.textContent).toMatch(/From “\u2068sec••• /);
    // Two log-ins and a restart, each with its chunks: as the next one.
  }, 20_000);

  it('Settings → Content languages: a language turned off on the other account’s server takes its channels out of the rows, and back (US-68)', async () => {
    const french = {
      ...LIVE_ANSWERS,
      'catalogue.categories': cached([
        { kind: 'live', id: '7', name: 'Example News', order: 0, adult: false, langTags: ['fr'] },
      ]),
    };
    const started = await start(pages()(), {
      worker: () => fakeWorker(french),
      storage: createMemoryStorage(),
    });
    await logIn();
    document.querySelector<HTMLButtonElement>('#app header [aria-haspopup="dialog"]')?.click();
    await vi.waitFor(() => button('Add account').click(), FIRST_CHUNK);
    await logIn('http://second.example:8080', 'Add an account');
    await openLive(started, 'French · Others · 1 channel · 2 accounts');

    const main = (): string => document.querySelector('#app main')?.textContent ?? '';
    const chooser = (): HTMLButtonElement | null =>
      document.querySelector<HTMLButtonElement>('#app main [aria-haspopup="menu"]');
    /** Outside the review list: happy-dom lays nothing out, so the list draws no rows here. */
    const francais = (): HTMLButtonElement | undefined =>
      [...document.querySelectorAll<HTMLButtonElement>('#app main [role="switch"]')].find((each) =>
        each.textContent?.includes('Français'),
      );
    /** Opens the page, chooses the first account's server and presses its Français switch. */
    const pressOnTheOther = async (): Promise<void> => {
      started.shell.context.navigation.navigate('/settings/languages');
      await vi.waitFor(() => expect(chooser()?.textContent).toMatch(/sec•••/), FIRST_CHUNK);
      chooser()?.click();
      const row = await vi.waitFor(() => {
        const rows = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];
        expect(rows).toHaveLength(2);
        return rows.find((each) => /pro•••/.test(each.textContent ?? ''));
      });
      row?.click();
      await vi.waitFor(() => expect(chooser()?.textContent).toMatch(/pro•••/));
      const before = francais()?.getAttribute('aria-checked');
      francais()?.click();
      await vi.waitFor(() => expect(francais()?.getAttribute('aria-checked')).not.toBe(before));
    };
    await pressOnTheOther();
    // The account in use's own choices are as they were: its server still shows the category.
    expect(started.shell.context.services.languages?.state.get().selection?.fr).not.toBe(false);
    await openLive(started, 'French · Others · 1 channel');
    expect(main()).not.toContain(', also on ');
    await pressOnTheOther();
    await openLive(started, 'French · Others · 1 channel · 2 accounts');
    expect(main()).toContain(', also on ');
    // Two log-ins and five pages, each with its chunk: over Vitest's 5 s on a busy machine.
  }, 20_000);
});

describe('the TV’s own lists (UI-21): on every TV', () => {
  const ON_ANDROID = 'Mozilla/5.0 (Linux; Android 11; TV) AppleWebKit/537.36 (KHTML, like Gecko)';
  const TEST_APP = `${ON_ANDROID} Version/4.0 Chrome/120.0.0.0 Safari/537.36 SalonLauncher/1`;
  const TV_BROWSER = `${ON_ANDROID} Chrome/120.0.0.0 Safari/537.36`;
  const LG_BROWSER =
    'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Safari/537.36 WebAppManager';

  it.each([
    ['the household’s app', TEST_APP, '', true],
    ['the browser of an Android TV', TV_BROWSER, '', true],
    ['the browser of an LG', LG_BROWSER, '', true],
    ['a laptop asked for the TV’s layout', DESKTOP_CHROME, '?ui=tv', true],
    ['not a laptop otherwise', DESKTOP_CHROME, '', false],
  ])(
    '%s',
    async (_name, userAgent, search, tv) => {
      const cached = (data: unknown) => ({ data, fetchedAt: 0, stale: false, origin: 'cache' });
      const answers = {
        ...SESSION_ANSWERS,
        'catalogue.categories': cached([
          { kind: 'live', id: '7', name: 'Example News', order: 0, adult: false, langTags: [] },
        ]),
        'catalogue.items': cached([
          {
            kind: 'live',
            id: '70',
            name: 'Example Info',
            title: 'Example Info',
            categoryIds: ['7'],
          },
        ]),
      };
      const storage = createMemoryStorage();
      await start(browser(''), { worker: () => fakeWorker(answers), storage });
      await logIn();
      await app?.stop();
      document.body.replaceChildren();

      const page = browser('', { search });
      const started = await start(
        { ...page, navigator: { ...page.navigator, userAgent } },
        { worker: () => fakeWorker(answers), storage },
      );
      started.shell.context.navigation.navigate('/live');
      await vi.waitFor(() => expect(listHeading()).toMatch(/^Example News/), FIRST_CHUNK);
      expect(document.querySelector("[data-stage='words']") !== null).toBe(tv);
    },
    15_000,
  );
});

describe('Movies across the accounts (US-69c, US-71, US-72)', () => {
  it('one account: its own Movies; two: Salon’s categories, a film that both have once, and its page', async () => {
    const cached = (data: unknown): unknown => ({
      data,
      fetchedAt: 0,
      stale: false,
      origin: 'cache',
    });
    /** Both accounts have one film, in a category of the same name. */
    const answers = {
      ...SESSION_ANSWERS,
      'catalogue.categories': cached([
        { kind: 'movie', id: '9', name: 'Example Films', order: 0, adult: false, langTags: [] },
      ]),
      'catalogue.items': cached([{ ...FILM_ITEM, categoryIds: ['9'] }]),
    };
    // Pages whose AccountIds differ from one account to the next.
    let calls = 0;
    const getRandomValues = <T extends ArrayBufferView | null>(array: T): T => {
      calls += 1;
      if (array instanceof Uint8Array) array.fill(calls);
      return array;
    };
    const page = { ...browser(''), crypto: { getRandomValues } };
    const worker = fakeWorker(answers);
    const reads = (): number =>
      worker.posted.filter((one) => (one as { method?: unknown }).method === 'catalogue.items')
        .length;
    const started = await start(page, { worker: () => worker, storage: createMemoryStorage() });
    const openMovies = async (heading: string): Promise<void> => {
      started.shell.context.navigation.navigate('/movies');
      await vi.waitFor(() => expect(listHeading()).toBe(heading), FIRST_CHUNK);
    };
    const from = (): HTMLButtonElement | undefined =>
      [...document.querySelectorAll<HTMLButtonElement>('#app [aria-haspopup="menu"]')].find(
        (each) => each.textContent?.startsWith('From'),
      );
    await logIn();
    await openMovies('Example Films · 1 film');
    expect(from()).toBeUndefined();
    expect(page.location.hash).toBe('#/movies');

    document.querySelector<HTMLButtonElement>('#app header [aria-haspopup="dialog"]')?.click();
    await vi.waitFor(() => button('Add account').click(), FIRST_CHUNK);
    await logIn('http://second.example:8080', 'Add an account');
    // The name says neither a language nor a theme. Both lists are read, and the film is there once.
    await openMovies('Language not said · Others · 1 film');
    expect(reads()).toBe(3);
    expect(page.location.hash).toBe('#/movies');
    expect(from()).toBeUndefined();
    const poster = [...document.querySelectorAll<HTMLElement>('#app main [data-focus-index]')].find(
      (each) => each.closest('nav') === null,
    );
    poster?.click();
    // The copy of the account in use: its page names no account.
    await vi.waitFor(() => expect(page.location.hash).toBe('#/movie/1'), FIRST_CHUNK);
  }, 20_000);
});

describe('another account’s film page (US-69b)', () => {
  it('☆ and Resume are its own server’s: what the player saved shows, a press is kept there, a reload has both', async () => {
    const summary = { ...FILM_ITEM, categoryIds: [] };
    const cached = (data: unknown): unknown => ({
      data,
      fetchedAt: 0,
      stale: false,
      origin: 'cache',
    });
    const memory = createMemoryStorage();
    const player = watchedController();
    const parts = {
      worker: () =>
        fakeWorker({
          ...SESSION_ANSWERS,
          'catalogue.movieDetail': cached({ id: '1', summary, durationSec: 6000, tags: [] }),
        }),
      storage: memory,
      createPlaybackController: player.create,
    };
    const page = twoAccountsBrowser();
    const started = await start(page, parts);
    await logIn();
    const first = started.session.active.get();
    const { library, across } = started.shell.context.services;
    if (first === null || library === undefined || across === undefined) {
      throw new Error('not wired');
    }
    // One saved account: nothing across accounts is made, whatever page opens.
    expect(await across.load()).toBeNull();
    document.querySelector<HTMLButtonElement>('#app header [aria-haspopup="dialog"]')?.click();
    await vi.waitFor(() => button('Add account').click(), FIRST_CHUNK);
    await logIn('http://second.example:8080', 'Add an account');

    const itemKey = itemKeyOf(first.libraryKey, 'movie', '1');
    const film: PlayContext = { ...FILM, accountId: first.id, itemKey };
    const star = (): HTMLButtonElement => button('Favourite');
    player.left(film, 300, 6000);
    started.shell.context.navigation.navigate(`/movie/1?acc=${first.id}`);
    await vi.waitFor(() => expect(button('Resume from 5:00')).toBeDefined(), FIRST_CHUNK);
    expect(star().getAttribute('aria-pressed')).toBe('false');
    // Another position saved while the page is open.
    player.left(film, 600, 6000);
    await vi.waitFor(() => expect(button('Resume from 10:00')).toBeDefined());
    star().click();
    await vi.waitFor(() => expect(star().getAttribute('aria-pressed')).toBe('true'));
    await vi.waitFor(() =>
      expect(memory.rows('salon-library', 'favourites')).toEqual([
        expect.objectContaining({ itemKey, libraryKey: first.libraryKey }),
      ]),
    );
    // The account in use's library is another server's.
    expect(library.isFavourite(itemKey)).toBe(false);
    expect(library.resumeAt(itemKey)).toBeUndefined();
    await app?.stop();
    document.body.replaceChildren();

    const next = await start(browser(''), parts);
    next.shell.context.navigation.navigate(`/movie/1?acc=${first.id}`);
    await vi.waitFor(() => expect(button('Resume from 10:00')).toBeDefined(), FIRST_CHUNK);
    expect(star().getAttribute('aria-pressed')).toBe('true');
  }, 20_000);
});

describe('the account in use has ended and one other is left, under All accounts (US-69 AC5, AC8)', () => {
  it('Home, Live TV, Movies and Series are the one’s that is left; a film plays from it, its minute in its library; renewed, all is back', async () => {
    const cached = (data: unknown): unknown => ({
      data,
      fetchedAt: 0,
      stale: false,
      origin: 'cache',
    });
    let left = '';
    /** The one left has film 1 and channel 1; the account in use, which ends, has 2. */
    const nameOf = (id: unknown): string => (id === left ? '1' : '2');
    const itemOf = (id: unknown, kind: unknown) => {
      const title = `Example ${nameOf(id)}`;
      return { kind, id: nameOf(id), name: title, title, categoryIds: ['9'] };
    };
    const answers: Record<string, unknown> = {
      ...SESSION_ANSWERS,
      'catalogue.categories': (_: unknown, kind: unknown) =>
        cached([{ kind, id: '9', name: 'Example List', order: 0, adult: false, langTags: [] }]),
      'catalogue.items': (id: unknown, kind: unknown) => cached([itemOf(id, kind)]),
      'catalogue.movieDetail': (id: unknown) =>
        cached({ id: nameOf(id), summary: itemOf(id, 'movie'), durationSec: 6000, tags: [] }),
    };
    const memory = createMemoryStorage();
    const player = watchedController();
    const parts = {
      worker: () => fakeWorker(answers),
      storage: memory,
      createPlaybackController: player.create,
    };
    const started = await start(twoAccountsBrowser(), parts);
    await logIn();
    const first = started.session.active.get();
    document.querySelector<HTMLButtonElement>('#app header [aria-haspopup="dialog"]')?.click();
    await vi.waitFor(() => button('Add account').click(), FIRST_CHUNK);
    await logIn('http://second.example:8080', 'Add an account');
    const second = started.session.active.get();
    if (first === null || second === null) throw new Error('not two accounts');
    left = first.id;
    const filmOf = (account: typeof first, id: string): PlayContext => ({
      accountId: account.id,
      item: { ...FILM_ITEM, id, name: `Example ${id}`, title: `Example ${id}` },
      itemKey: itemKeyOf(account.libraryKey, 'movie', id),
    });
    player.left(filmOf(first, '1'), 600, 6000);
    player.left(filmOf(second, '2'), 900, 6000);
    const kept = (): readonly unknown[] =>
      memory
        .rows('salon-library', 'progress')
        .map((row) => row as { itemKey: string; positionSec: number })
        .map(({ itemKey, positionSec }) => [itemKey, positionSec])
        .sort();
    const both = [
      [filmOf(first, '1').itemKey, 600],
      [filmOf(second, '2').itemKey, 900],
    ].sort();
    await vi.waitFor(() => expect(kept()).toEqual(both));
    const again = async (): Promise<App> => {
      await app?.stop();
      document.body.replaceChildren();
      return start(browser(''), parts);
    };
    /** Home's films to go on with, as its rows have them, and the account each plays from. */
    const going = async (from: App): Promise<unknown> => {
      const lists = await from.shell.context.services.across?.load();
      return lists?.cards.continueWatching
        .get()
        .map(([{ itemKey, accountId }]) => [itemKey, accountId]);
    };

    // At the next start its provider says that the account in use has ended.
    answers['checkAccount'] = { ...ACTIVE, state: 'expired', expiresAt: 1_000 };
    const ended = await again();
    const { navigation } = ended.shell.context;
    await vi.waitFor(async () =>
      expect(await going(ended)).toEqual([[filmOf(first, '1').itemKey, first.id]]),
    );
    expect(ended.session.active.get()?.id).toBe(second.id);
    // The line on Home still says that it has ended.
    await vi.waitFor(() =>
      expect(document.querySelector('#app [data-focus-id="banner/notice"]')?.textContent).toContain(
        'sec•••',
      ),
    );
    const shown = async (path: string, title: string): Promise<void> => {
      navigation.navigate(path);
      await vi.waitFor(() => expect(listHeading()).toBe(title), FIRST_CHUNK);
      const text = document.querySelector('#app main')?.textContent ?? '';
      expect(text).toContain('Example 1');
      expect(text).not.toContain('Example 2');
      // On the TV's wall, or under it.
      expect(document.querySelector('#app')?.textContent).toMatch(/From “\u2068pro••• /);
    };
    await shown('/live', 'Language not said · Others · 1 channel');
    await shown('/series', 'Language not said · Others · 1 series');
    await shown('/movies', 'Language not said · Others · 1 film');
    [...document.querySelectorAll<HTMLElement>('#app main [data-focus-index]')]
      .find((each) => each.closest('nav') === null)
      ?.click();
    await vi.waitFor(() => expect(navigation.path.get()).toBe(`/movie/1?acc=${first.id}`));
    const play = vi.spyOn(ended.playback, 'play');
    await vi.waitFor(() => button('Resume from 10:00').click(), FIRST_CHUNK);
    await vi.waitFor(() => expect(play).toHaveBeenCalled(), FIRST_CHUNK);
    const playing = play.mock.lastCall?.[0];
    if (playing === undefined) throw new Error('nothing plays');
    expect(playing).toMatchObject({
      accountId: first.id,
      itemKey: filmOf(first, '1').itemKey,
      startAtSec: 600,
    });
    player.left(playing, 1200, 6000);
    await vi.waitFor(() =>
      expect(kept()).toEqual(
        [
          [filmOf(first, '1').itemKey, 1200],
          [filmOf(second, '2').itemKey, 900],
        ].sort(),
      ),
    );

    // Renewed: what it had is back with it.
    answers['checkAccount'] = ACTIVE;
    const renewed = await again();
    await vi.waitFor(async () => expect(await going(renewed)).toHaveLength(2), FIRST_CHUNK);
  }, 30_000);
});

describe('the expiry line (US-09)', () => {
  it('an account with 5 h left: the mark on the header’s accounts and the line on Home, whose sheet’s Replace opens its replace form; Not now hides it', async () => {
    // The account check's answer: 5 h 12 min left (and 30 s to spare), by the provider's clock.
    const now = Date.now();
    const soon = { ...ACTIVE, checkedAt: now, expiresAt: now + (5 * 60 + 12) * 60_000 + 30_000 };
    const worker = fakeWorker({ ...SESSION_ANSWERS, checkDraft: soon, checkAccount: soon });
    const started = await start(browser(''), { worker: () => worker });
    await logIn();
    const line = (): HTMLButtonElement | null =>
      document.querySelector('#app [data-focus-id="banner/notice"]');
    await vi.waitFor(() => expect(line()).not.toBeNull());
    const text = (element: Element | null | undefined): string =>
      (element?.textContent ?? '').replace(/ /g, ' ');
    expect(text(line())).toContain('This account ends in 5 h 12 min');
    // On the laptop the control's mark says it ends, its accessible name when (05 §4.4).
    const accounts = document.querySelector('#app header [aria-haspopup]');
    expect(accounts?.querySelector('[href$="#warning"]')).not.toBeNull();
    expect(accounts?.getAttribute('aria-label')?.replace(/\s/g, ' ')).toMatch(
      /, ends in 5 h 12 min$/,
    );
    const active = started.session.active.get();
    if (active === null) throw new Error('no account in use');
    // An error about the account in use offers its Status (US-50's Check account).
    expect(started.shell.context.statusActive?.get()).toBe(`/accounts/${active.id}`);
    line()?.click();
    await vi.waitFor(() => button('Replace').click(), FIRST_CHUNK);
    await vi.waitFor(() => expect(heading()).toMatch(/^Replace details/), FIRST_CHUNK);
    expect(started.shell.context.navigation.path.get()).toBe(`/accounts/${active.id}/replace`);
    expect(line()).toBeNull();
    started.shell.back();
    await vi.waitFor(() => expect(heading()).toBe(HOME));
    expect(line()).not.toBeNull();
    line()?.click();
    await vi.waitFor(() => button('Not now').click());
    await vi.waitFor(() => expect(line()).toBeNull());
  });
});

describe('credential masking and Remove all accounts (US-10)', () => {
  /**
   * What the page shows of itself: its text, the names and hints a screen reader or a pointer
   * gets, and the values its fields hold (the Rename field's nickname, the Diagnostics report).
   */
  function shown(): string {
    const page = document.querySelector('#app');
    const parts = [page?.textContent ?? ''];
    for (const element of page?.querySelectorAll('*') ?? []) {
      for (const name of ['aria-label', 'title', 'alt', 'placeholder']) {
        const value = element.getAttribute(name);
        if (value !== null) parts.push(value);
      }
      if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
        parts.push(element.value);
      }
    }
    return parts.join('\n');
  }

  /** The fixtures' credentials and whole hosts: never on a screen but the login's own fields. */
  const SECRET = /USER|PASS|provider\.example|second\.example/;

  const chip = (): HTMLButtonElement | null =>
    document.querySelector<HTMLButtonElement>('#app header [aria-haspopup="dialog"]');
  const dialog = (): Element | null => {
    const all = document.querySelectorAll('#app [role="dialog"]');
    return all.item(all.length - 1);
  };
  const within = (text: string): HTMLButtonElement => {
    const found = [...(dialog()?.querySelectorAll('button') ?? [])].find((b) =>
      b.textContent?.includes(text),
    );
    if (found === undefined) throw new Error(`no "${text}" in the dialog`);
    return found;
  };

  it('no screen, log or Diagnostics shows a user name, a password or a whole host; Remove all accounts empties the device and opens Welcome', async () => {
    const memory = createMemoryStorage();
    const worker = fakeWorker(SESSION_ANSWERS);
    // Each account its own AccountId: random bytes that differ from one call to the next.
    let calls = 0;
    const getRandomValues = <T extends ArrayBufferView | null>(array: T): T => {
      calls += 1;
      if (array instanceof Uint8Array) array.fill(calls);
      return array;
    };
    const started = await start(
      { ...browser(''), crypto: { getRandomValues } },
      { worker: () => worker, storage: memory },
    );
    await logIn();
    expect(shown()).not.toMatch(SECRET);

    // The manager's Rename, with a nickname that holds the host and the credentials (typed there,
    // or the old default): stored as typed, shown masked on every screen.
    chip()?.click();
    await vi.waitFor(() => button('Manage accounts…').click(), FIRST_CHUNK);
    await vi.waitFor(() => expect(heading()).toBe('Accounts'), FIRST_CHUNK);
    document.querySelector<HTMLButtonElement>('#app main button[aria-current="true"]')?.click();
    await vi.waitFor(() => within('Rename').click());
    await vi.waitFor(() => type('Nickname', 'provider.example USER PASS'));
    within('Save').click();
    await vi.waitFor(() =>
      expect(
        document.querySelector('#app main button[aria-current="true"]')?.textContent,
      ).toContain('pro••• ••• •••'),
    );
    expect(memory.rows('salon-library', 'accounts')).toMatchObject([
      { nickname: 'provider.example USER PASS' },
    ]);
    expect(shown()).not.toMatch(SECRET);
    // The row's menu and its dialogs name it masked too.
    document.querySelector<HTMLButtonElement>('#app main button[aria-current="true"]')?.click();
    await vi.waitFor(() => expect(dialog()?.textContent).toContain('pro••• ••• •••'));
    expect(shown()).not.toMatch(SECRET);
    within('Delete').click();
    await vi.waitFor(() => expect(dialog()?.textContent).toContain('from this device?'));
    expect(shown()).not.toMatch(SECRET);
    within('Cancel').click();

    // Rename opens with the nickname masked: saved as it opened, the stored one stays as typed.
    document.querySelector<HTMLButtonElement>('#app main button[aria-current="true"]')?.click();
    await vi.waitFor(() => within('Rename').click());
    await vi.waitFor(() => expect(dialog()?.querySelector('input')?.value).toBe('pro••• ••• •••'));
    within('Save').click();
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(memory.rows('salon-library', 'accounts')).toMatchObject([
      { nickname: 'provider.example USER PASS' },
    ]);

    // The account's Status (US-50): its server and its user name partly hidden.
    document.querySelector<HTMLButtonElement>('#app main button[aria-current="true"]')?.click();
    await vi.waitFor(() => within('Status').click());
    await vi.waitFor(() => expect(heading()).toContain('· Status'), FIRST_CHUNK);
    const status = () => document.querySelector('#app main')?.textContent ?? '';
    await vi.waitFor(() => expect(status()).toContain('US•••'));
    expect(status()).toContain('http://pro•••:8080');
    expect(shown()).not.toMatch(SECRET);
    started.shell.context.navigation.back();
    await vi.waitFor(() => expect(heading()).toBe('Accounts'));

    // A second account: the check card shows the server and the user partly hidden (05 P8).
    button('Add account').click();
    await vi.waitFor(() => expect(heading()).toBe('Add an account'), FIRST_CHUNK);
    type('Server address', 'http://second.example:8080');
    type('Username', 'USER');
    type('Password', 'PASS');
    await vi.waitFor(() =>
      expect(button('Check account').hasAttribute('aria-disabled')).toBe(false),
    );
    button('Check account').click();
    await vi.waitFor(() => expect(heading()).toBe(CARD), FIRST_CHUNK);
    expect(document.querySelector('#app')?.textContent).toContain('http://sec•••:8080');
    expect(document.querySelector('#app')?.textContent).toContain('US•••');
    expect(shown()).not.toMatch(SECRET);
    button('Save account').click();
    await vi.waitFor(() => expect([LANGUAGES, HOME]).toContain(heading()), FIRST_CHUNK);
    if (heading() === LANGUAGES) button('Save and continue').click();
    await vi.waitFor(() => expect(heading()).toBe(HOME), FIRST_CHUNK);

    // The header's chip and the chooser: both accounts, masked (the rows it draws, and its list).
    expect(chip()?.textContent).toBe('All accounts');
    chip()?.click();
    await vi.waitFor(() => expect(dialog()?.textContent).toContain('pro••• ••• •••'), FIRST_CHUNK);
    expect(shown()).not.toMatch(SECRET);
    const { saved } = started.session as WebSession;
    expect(saved.list.get().map((each) => [each.nickname, each.maskedHost])).toEqual([
      ['pro••• ••• •••', 'http://pro•••:8080'],
      [expect.stringMatching(/^sec••• \d{4}-\d{2}-\d{2}$/) as unknown, 'http://sec•••:8080'],
    ]);
    within('Manage accounts…').click();
    await vi.waitFor(() => expect(heading()).toBe('Accounts'));

    // Diagnostics, after a log line that names both servers: their hosts masked (the one in use
    // and the one before), and never a credential. (No server behind the page: /version.json
    // isn't there.)
    const fetching = vi.spyOn(window, 'fetch').mockRejectedValue(new TypeError('no server'));
    onTestFinished(() => fetching.mockRestore());
    started.log.warn('test: an entry naming provider.example and second.example');
    started.shell.context.navigation.navigate('/diagnostics');
    await vi.waitFor(() => expect(heading()).toBe('Diagnostics'), FIRST_CHUNK);
    await vi.waitFor(() => button('Show report as text').click());
    await vi.waitFor(() => expect(shown()).toContain('test: an entry naming ••• and •••'));
    expect(shown()).not.toMatch(SECRET);
    expect(JSON.stringify(started.log.entries())).not.toMatch(/USER|PASS/);
    within('Close').click();
    started.shell.context.navigation.back();

    // Remove all accounts, at the manager's foot: asked first, then nothing saved, Welcome.
    await vi.waitFor(() => expect(heading()).toBe('Accounts'));
    button('Remove all accounts from this device').click();
    await vi.waitFor(() =>
      expect(dialog()?.textContent).toContain('Remove all accounts from this device?'),
    );
    expect(document.activeElement?.textContent).toBe('Cancel');
    within('Remove all').click();
    await vi.waitFor(() => expect(heading()).toBe(WELCOME), FIRST_CHUNK);
    expect(started.session.active.get()).toBeNull();
    expect(memory.rows('salon-library', 'accounts')).toEqual([]);
    expect(memory.rows('salon-library', 'secrets')).toEqual([]);
    // Every account's catalogue cache, cleared through the session in use (CORE-11a).
    const clears = worker.posted.filter(
      (message) => (message as { method?: unknown }).method === 'catalogue.clear',
    );
    expect(JSON.stringify(clears)).toContain('"all"');
    expect(JSON.stringify(started.log.entries())).not.toMatch(/USER|PASS/);
    await app?.stop();
    document.body.replaceChildren();

    // The next start asks again.
    const next = browser('');
    await start(next, { worker: () => fakeWorker(SESSION_ANSWERS), storage: memory });
    expect(next.writes).toEqual(['#/welcome']);
  });
});

describe('Settings → Data and privacy (US-53)', () => {
  const dialog = (): Element | null => {
    const all = document.querySelectorAll('#app [role="dialog"]');
    return all.item(all.length - 1);
  };
  const within = (text: string): HTMLButtonElement => {
    const found = [...(dialog()?.querySelectorAll('button') ?? [])].find(
      (b) => b.textContent === text,
    );
    if (found === undefined) throw new Error(`no "${text}" in the dialog`);
    return found;
  };
  /** A Settings row, found by its name (its first line). */
  const row = (name: string): HTMLButtonElement => {
    const found = [...document.querySelectorAll<HTMLButtonElement>('#app main button')].find(
      (b) => b.textContent?.startsWith(name) === true,
    );
    if (found === undefined) throw new Error(`no "${name}" row`);
    return found;
  };

  it('clears every account’s cache through the session in use; Reset app empties the device, reloads, and the next start is Welcome', async () => {
    const memory = createMemoryStorage();
    const worker = fakeWorker(SESSION_ANSWERS);
    const page = browser('');
    const started = await start(page, { worker: () => worker, storage: memory });
    await logIn();
    started.shell.context.navigation.navigate('/settings');
    // The wall names the section that has the focus (05 §4.12).
    await vi.waitFor(() => expect(heading()).toBe('Accounts'), FIRST_CHUNK);
    button('Data and privacy').click();
    await vi.waitFor(() => row('Clear catalogue cache').click());
    await vi.waitFor(() => expect(dialog()?.textContent).toContain('Clear the catalogue cache?'));
    expect(document.activeElement?.textContent).toBe('Cancel');
    within('Clear cache').click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('Catalogue cache cleared.'));
    const clears = worker.posted.filter(
      (message) => (message as { method?: unknown }).method === 'catalogue.clear',
    );
    expect(JSON.stringify(clears)).toContain('"all"');
    expect(memory.rows('salon-library', 'accounts')).toHaveLength(1);
    expect(localStorage.getItem(BOOT_MARKER_KEY)).not.toBeNull();

    row('Reset app').click();
    await vi.waitFor(() => expect(dialog()?.textContent).toContain('Reset Salon?'));
    expect(document.activeElement?.textContent).toBe('Cancel');
    within('Reset').click();
    await vi.waitFor(() => expect(page.reload).toHaveBeenCalledOnce());
    expect(started.playback.state.get().s).toBe('idle');
    expect(memory.version('salon-library')).toBeUndefined();
    expect(localStorage.getItem(BOOT_MARKER_KEY)).toBeNull();
    await app?.stop();
    document.body.replaceChildren();

    // The reload: a new install, at Welcome, with no "data lost" notice (US-53 AC2).
    const next = browser('');
    await start(next, { worker: () => fakeWorker(SESSION_ANSWERS), storage: memory });
    expect(next.writes).toEqual(['#/welcome']);
    await vi.waitFor(() => expect(heading()).toBe(WELCOME));
    expect(document.body.textContent).not.toContain('This browser deleted what Salon had saved');
    expect(memory.rows('salon-library', 'accounts')).toEqual([]);
  });
});

describe('the track preferences (US-44a)', () => {
  it('reach the screens through AppServices; a change is stored, used by the track policy, and read again after a reload', async () => {
    const memory = createMemoryStorage();
    let policy: TrackPolicy | undefined;
    const controller: CreatePlaybackController = (deps) => {
      policy = deps.tracks;
      return createPlaybackController(deps);
    };
    const started = await start(browser(''), {
      storage: memory,
      createPlaybackController: controller,
    });
    const tracks = started.shell.context.services.tracks;
    if (tracks === undefined) throw new Error('not wired');
    const arabicFirst = { ...tracks.prefs.get(), audio: ['ar', 'fr', 'en'] as const };
    await tracks.setPrefs(arabicFirst);
    expect(memory.rows('salon-library', 'settings')).toContainEqual(
      expect.objectContaining({ key: 'playback.trackPrefs', value: arabicFirst }),
    );
    // The policy reads them at its next choice: the Arabic sound now.
    const choice = await policy?.choose(
      {
        audio: [
          { id: 'a0', kind: 'audio', lang: 'fre', trackLang: 'fr', isDefault: true },
          { id: 'a1', kind: 'audio', lang: 'ara', trackLang: 'ar' },
        ],
        text: [],
        audioId: 'a0',
      },
      FILM,
    );
    expect(choice?.audioId).toBe('a1');
    await app?.stop();
    document.body.replaceChildren();

    // The reload: the same storage, a new page.
    const next = await start(browser(''), { storage: memory });
    await vi.waitFor(() =>
      expect(next.shell.context.services.tracks?.prefs.get().audio).toEqual(['ar', 'fr', 'en']),
    );
  });
});

describe('the RouteSelector (US-43)', () => {
  it('routes the controller, answers the screens, and keeps a format failure in salon-library for the next page', async () => {
    const memory = createMemoryStorage();
    let deps: Parameters<CreatePlaybackController>[0] | undefined;
    const controller: CreatePlaybackController = (given) => {
      deps = given;
      return createPlaybackController(given);
    };
    const started = await start(browser(''), {
      storage: memory,
      createPlaybackController: controller,
    });
    const playability = started.shell.context.services.playability;
    if (deps === undefined || playability === undefined) throw new Error('not wired');
    expect(playability).toBe(deps.routes);
    const mkv: ItemSummary = { ...FILM_ITEM, container: 'mkv' };
    expect(playability.playability(mkv).reason).not.toBe('failed-before');
    // What the controller hands over after a format failure: no URL is ever stored.
    await deps.routes.rememberFailure(
      {
        url: 'http://provider.example:8080/movie/USER/PASS/1.mkv',
        mode: 'vod',
        container: 'mkv',
      },
      'html5',
    );
    const rows = memory.rows('salon-library', 'capabilityMemo');
    expect(rows).toEqual([
      expect.objectContaining({ profileId: deps.profile.id, container: 'mkv' }),
    ]);
    for (const leak of ['provider.example', 'USER', 'PASS']) {
      expect(JSON.stringify(rows)).not.toContain(leak);
    }
    await app?.stop();
    document.body.replaceChildren();

    // The reload: the same storage, a new page reads it at start.
    const next = await start(browser(''), { storage: memory });
    await vi.waitFor(() =>
      expect(next.shell.context.services.playability?.playability(mkv)).toMatchObject({
        reason: 'failed-before',
        engine: 'html5',
      }),
    );
  });
});

describe('the failure classifier and resume saving (PLY-01b)', () => {
  it('the controller classifies with the session’s account check and saves positions in the library', async () => {
    let deps: Parameters<CreatePlaybackController>[0] | undefined;
    const controller: CreatePlaybackController = (given) => {
      deps = given;
      return createPlaybackController(given);
    };
    const started = await start(browser(''), {
      worker: () => fakeWorker(SESSION_ANSWERS),
      storage: createMemoryStorage(),
      createPlaybackController: controller,
    });
    await logIn();
    const { library } = started.shell.context.services;
    const active = started.session.active.get();
    const classify = deps?.classify;
    const observer = deps?.observer;
    if (library === undefined || active === null || classify === undefined || !observer) {
      throw new Error('not wired');
    }
    await library.ready();
    const film: PlayContext = {
      ...FILM,
      accountId: active.id,
      itemKey: itemKeyOf(active.libraryKey, 'movie', '1'),
    };

    // A start refused by its status on an Active account is the one connection in use (03 §6.3).
    const refused = { phase: 'start', engine: { kind: 'http', httpStatus: 403 } } as const;
    const signal = new AbortController().signal;
    await expect(classify(refused, film, signal)).resolves.toMatchObject({ code: 'ACCOUNT_BUSY' });
    // With no status (html5 sees none), it is the film that doesn't play (BUG-PLY-13).
    const broken = { phase: 'start', engine: { kind: 'network', mediaErrorCode: 4 } } as const;
    await expect(classify(broken, film, signal)).resolves.toMatchObject({ code: 'STREAM_FAILED' });
    // The session's check, not the data runtime's: it knows no other account.
    const stranger = { ...film, accountId: accountIdFromBytes(new Array<number>(16).fill(2)) };
    await expect(classify(refused, stranger, signal)).resolves.toMatchObject({
      code: 'STREAM_FAILED',
    });

    // Back at 300 s of 1000: the library keeps it as the film's resume point (US-40).
    observer.position?.(film, { current: 300, duration: 1000 }, 'back');
    expect(library.resumeAt(film.itemKey)).toBe(300);
  });
});

describe('what an episode’s record says (CORE-20)', () => {
  it('its place is read once it plays, from the catalogue of the account it was chosen in', async () => {
    let deps: Parameters<CreatePlaybackController>[0] | undefined;
    const controller: CreatePlaybackController = (given) => {
      deps = given;
      return createPlaybackController(given);
    };
    const episode = { id: '31', seriesId: '3', season: 2, number: 4, container: 'mkv' };
    const worker = fakeWorker({
      ...SESSION_ANSWERS,
      'catalogue.seriesDetail': {
        data: { id: '3', seasons: [], episodes: [episode], fetchedAt: 0 },
        fetchedAt: 0,
        stale: false,
        origin: 'network',
      },
    });
    const memory = createMemoryStorage();
    const started = await start(twoAccountsBrowser(), {
      worker: () => worker,
      storage: memory,
      createPlaybackController: controller,
    });
    await logIn();
    const { library } = started.shell.context.services;
    const first = started.session.active.get();
    const observer = deps?.observer;
    if (library === undefined || first === null || !observer) throw new Error('not wired');
    await library.ready();
    const ctx: PlayContext = {
      accountId: first.id,
      itemKey: itemKeyOf(first.libraryKey, 'episode', '31'),
      item: { ...FILM_ITEM, kind: 'episode', id: '31', title: 'Example Series · S02E04' },
      seriesId: '3',
    };
    /** The accounts asked for series 3's details, in order. */
    const asked = (): string[] =>
      worker.posted
        .filter((message) => (message as { method?: unknown }).method === 'catalogue.seriesDetail')
        .map((message) => (JSON.stringify(message).includes(first.id) ? 'first' : 'other'));

    // Another account came into use since: the episode is still the first one's.
    document.querySelector<HTMLButtonElement>('#app header [aria-haspopup="dialog"]')?.click();
    await vi.waitFor(() => button('Add account').click(), FIRST_CHUNK);
    await logIn('http://second.example:8080', 'Add an account');
    expect(started.session.active.get()?.id).not.toBe(first.id);
    observer.started?.(
      { accountId: first.id, itemKey: ctx.itemKey, kind: 'episode' },
      { via: 'direct', engine: 'html5', confidence: 'expected' },
      { input: 10, request: 60, firstFrame: 1_060 },
      ctx,
    );
    await vi.waitFor(() => {
      observer.position?.(ctx, { current: 300, duration: 1000 }, 'back');
      expect(memory.rows('salon-library', 'progress')).toMatchObject([
        { itemKey: ctx.itemKey, positionSec: 300, season: 2, episode: 4, seriesId: '3' },
      ]);
    });
    expect(asked()).toEqual(['first']);
  });
});

describe('the live banner’s now/next (US-23b)', () => {
  it('the controller’s lookup asks the catalogue of the account the channel plays from (ADR-0020 §4.8)', async () => {
    let deps: Parameters<CreatePlaybackController>[0] | undefined;
    const controller: CreatePlaybackController = (given) => {
      deps = given;
      return createPlaybackController(given);
    };
    const channel: ItemSummary = {
      kind: 'live',
      id: '7',
      name: 'Example TV',
      title: 'Example TV',
      categoryIds: ['1'],
    };
    const programmes = [{ channelId: '7', title: 'Example News', start: 0, end: 60_000 }];
    const worker = fakeWorker({
      ...SESSION_ANSWERS,
      'catalogue.nowNext': new Map([['7', programmes]]),
    });
    const started = await start(twoAccountsBrowser(), {
      worker: () => worker,
      storage: createMemoryStorage(),
      createPlaybackController: controller,
    });
    await logIn();
    const lookup = deps?.nowNext;
    const first = started.session.active.get();
    if (lookup === undefined || first === null) throw new Error('not wired');
    /** The accounts asked for channel 7, in order. */
    const asked = (): string[] =>
      worker.posted
        .filter((message) => (message as { method?: unknown }).method === 'catalogue.nowNext')
        .map((message) => {
          const text = JSON.stringify(message);
          expect(text).toContain('"id":"7"');
          return text.includes(first.id) ? 'first' : 'other';
        });
    const ask = (accountId?: AccountId): Promise<unknown> =>
      lookup(channel, new AbortController().signal, accountId);
    await expect(ask(first.id)).resolves.toEqual(programmes);
    await expect(ask()).resolves.toEqual(programmes);
    expect(asked()).toEqual(['first', 'first']);

    // A second account in use: the first one's channel 7 is still asked of the first.
    document.querySelector<HTMLButtonElement>('#app header [aria-haspopup="dialog"]')?.click();
    await vi.waitFor(() => button('Add account').click(), FIRST_CHUNK);
    await logIn('http://second.example:8080', 'Add an account');
    expect(started.session.active.get()?.id).not.toBe(first.id);
    await expect(ask(first.id)).resolves.toEqual(programmes);
    await expect(ask()).resolves.toEqual(programmes);
    expect(asked()).toEqual(['first', 'first', 'first', 'other']);
    // One that is saved no more is asked nowhere.
    await expect(ask(accountIdFromBytes(new Array<number>(16).fill(99)))).rejects.toThrow();
    expect(asked()).toHaveLength(4);
  });
});

describe('Diagnostics (CORE-14)', () => {
  /** What salon-diag holds, every store, as text. */
  const diag = (
    memory: ReturnType<typeof createMemoryStorage>,
    stores: readonly string[],
  ): string => JSON.stringify(stores.map((store) => memory.rows('salon-diag', store)));

  it('keeps plays and the log in salon-diag, without secrets; a reload reads them and times the start to Home', async () => {
    const memory = createMemoryStorage();
    let deps: Parameters<CreatePlaybackController>[0] | undefined;
    const controller: CreatePlaybackController = (given) => {
      deps = given;
      return createPlaybackController(given);
    };
    const parts = {
      worker: () => fakeWorker(SESSION_ANSWERS),
      storage: memory,
      createPlaybackController: controller,
    };
    const started = await start(browser(''), parts);
    await logIn();
    const active = started.session.active.get();
    if (active === null || deps?.observer?.started === undefined) throw new Error('not wired');
    // A film's first frame, as the controller hands it over: one perf event, one play started.
    deps.observer.started(
      { accountId: active.id, itemKey: itemKeyOf(active.libraryKey, 'movie', '1'), kind: 'movie' },
      { via: 'direct', engine: 'html5', confidence: 'expected' },
      { input: 10, request: 60, firstFrame: 1_060 },
      FILM,
    );
    expect(started.diagnostics.snapshot().perf).toMatchObject([
      { type: 'play-vod', kind: 'movie', id: '1', appMs: 50, networkMs: 1_000, engine: 'html5' },
    ]);
    // Stopping writes what waits (as the page going hidden does).
    await app?.stop();
    document.body.replaceChildren();
    expect(diag(memory, ['perf', 'keys', 'counters'])).not.toMatch(/provider\.example|USER|PASS/);
    expect(diag(memory, ['logs'])).not.toMatch(/USER|PASS/);
    expect(memory.rows('salon-diag', 'logs').length).toBeGreaterThan(0);

    // The reload opens Home: its first frame ends the cold start; the earlier session is read.
    const reloaded = await start(browser(''), parts);
    await vi.waitFor(() => expect(heading()).toBe(HOME));
    await reloaded.diagnostics.ready();
    await vi.waitFor(() =>
      expect(reloaded.diagnostics.snapshot().perf.map((event) => event.type)).toEqual([
        'play-vod',
        'home-ready',
      ]),
    );
    const snapshot = reloaded.diagnostics.snapshot();
    expect(snapshot.counters.started).toBe(1);
    expect(snapshot.storage.state).toBe('open');
  });

  it('no key is kept but those of Diagnostics’ key test, while it is open (US-52b; US-52 AC5)', async () => {
    const memory = createMemoryStorage();
    const started = await start(browser(''), {
      worker: () => fakeWorker(SESSION_ANSWERS),
      storage: memory,
    });
    await logIn();
    const press = (key: string, keyCode: number): void => {
      for (const type of ['keydown', 'keyup']) {
        document.body.dispatchEvent(
          new KeyboardEvent(type, { key, code: key, keyCode, bubbles: true, cancelable: true }),
        );
      }
    };
    const kept = (): string[] => started.diagnostics.snapshot().keys.map((event) => event.key);
    for (const digit of '1234') press(digit, digit.charCodeAt(0));
    press('ArrowDown', 40);
    expect(kept()).toEqual([]);

    started.shell.context.navigation.navigate('/diagnostics');
    await vi.waitFor(() => button('Test the keys').click(), FIRST_CHUNK);
    await vi.waitFor(() => {
      press('ArrowLeft', 37);
      expect(kept()).toContain('ArrowLeft');
    });
    // Each with what the device's key map makes of it; a key it doesn't know has no action.
    press('F7', 118);
    const actions = started.diagnostics.snapshot().keys.map(({ key, action }) => [key, action]);
    expect(actions).toContainEqual(['ArrowLeft', 'left']);
    expect(actions.slice(-1)).toEqual([['F7', undefined]]);
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    // Back leaves the test and is its last key; what comes after isn't kept.
    press('Escape', 27);
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    expect(kept().slice(-1)).toEqual(['Escape']);
    press('9', 57);
    press('ArrowUp', 38);
    expect(kept().slice(-1)).toEqual(['Escape']);
    await app?.stop();
    document.body.replaceChildren();
    expect(diag(memory, ['keys'])).toContain('ArrowLeft');
    expect(diag(memory, ['keys'])).not.toMatch(/"key":"\d"|ArrowDown|ArrowUp/);
  });

  it('stays in memory without IndexedDB', async () => {
    const none: StorageFactory = { open: () => Promise.reject(new Error('no IndexedDB')) };
    const started = await start(browser(''), { storage: none });
    await vi.waitFor(() => expect(heading()).toBe(WELCOME));
    await started.diagnostics.ready();
    expect(started.diagnostics.snapshot().storage.state).toBe('memory-only');
  });
});

describe('Export and import (US-41)', () => {
  it('a file comes in once its lazy part is there; there is nothing to back up without IndexedDB', async () => {
    const { backup } = await start(browser('80'));
    const text = JSON.stringify({
      format: 'salon-export',
      schemaVersion: 1,
      exportedAt: '2026-12-07T20:00:00.000Z',
      settings: { 'display.uiLanguage': { value: 'fr', updatedAt: 1 } },
    });
    const outcome = await backup?.importFile({
      size: text.length,
      text: () => Promise.resolve(text),
    });
    expect(outcome).toMatchObject({
      kind: 'imported',
      report: { settings: ['display.uiLanguage'] },
    });
    // The interface follows at once (US-61).
    expect(html.lang).toBe('fr');
    await app?.stop();

    const broken: StorageFactory = { open: () => Promise.reject(new Error('refused')) };
    expect((await start(browser('80'), { storage: broken })).backup).toBeNull();
  });

  /** The rows of Settings → Data and privacy, in the desktop's layout. */
  async function dataRows(page: Browser, parts: Partial<AppParts> = {}): Promise<string[]> {
    const started = await start(page, { worker: () => fakeWorker(SESSION_ANSWERS), ...parts });
    await logIn();
    started.shell.context.navigation.navigate('/settings');
    // The wall names the section that has the focus (05 §4.12).
    await vi.waitFor(() => expect(heading()).toBe('Accounts'), FIRST_CHUNK);
    button('Data and privacy').click();
    await vi.waitFor(() =>
      expect(document.querySelector('#app main h2')?.textContent).toBe('Data and privacy'),
    );
    const rows = [...document.querySelectorAll('#app main section button')];
    const names = rows.map((row) => row.textContent ?? '');
    await app?.stop();
    document.body.replaceChildren();
    localStorage.clear();
    return names;
  }

  it('Settings offers both where the device has a file picker, not on a TV, even in the desktop’s layout', async () => {
    const [first, , third] = await dataRows(browser(''));
    expect(first).toBe('Export library');
    expect(third).toBe('Import library');

    const TV =
      'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/87.0.4280.88 Safari/537.36 WebAppManager';
    const page = browser('', { search: '?ui=desktop' });
    const names = await dataRows({ ...page, navigator: { ...page.navigator, userAgent: TV } });
    expect(names[0]).toContain('Clear catalogue cache');
    expect(names.join()).not.toMatch(/Export|Import/);
  }, 15_000);
});

describe('the UpdateService (CORE-13)', () => {
  it('follows Home through the navigation, offers another deployed build there, and Reload now reloads the page', async () => {
    let made: UpdateService | undefined;
    let given: UpdateServiceDeps | undefined;
    const createUpdates = (deps: UpdateServiceDeps): UpdateService => {
      given = deps;
      made = createUpdateService({
        ...deps,
        running: '20261212-0900-abc1234',
        fetchVersion: () => Promise.resolve({ buildId: '20261212-1430-def5678' }),
      });
      return made;
    };
    const page = browser('');
    await start(page, {
      worker: () => fakeWorker(SESSION_ANSWERS),
      createUpdateService: createUpdates,
    });
    // The root's own build (none under Vitest: base /) and the one controller.
    expect(given?.running).toBeNull();
    expect(given?.playback).toBe(app?.playback);
    await logIn();
    const text = () => document.querySelector('#app')?.textContent ?? '';
    expect(text()).not.toContain('Update available');
    // A read (a chunk that didn't load here; on the device, Home 30 min on) finds it.
    await made?.chunkFailed();
    await vi.waitFor(() => expect(text()).toContain('Update available'));
    button('Update available').click();
    await vi.waitFor(() => button('Reload now').click(), FIRST_CHUNK);
    expect(page.reload).toHaveBeenCalledTimes(1);
    // Another screen: none.
    app?.shell.context.navigation.navigate('/settings');
    await vi.waitFor(() => expect(text()).not.toContain('Update available'));
  });
});

describe('the CompanionClient (CORE-12)', () => {
  /**
   * The ask waits for a frame, then a timer, after the first screen (`afterFirstPaint`): with the
   * suite running beside it on a loaded laptop that took more than Vitest's 1 s wait (round 13's
   * flaky run; CHORE-BUDGET-2). Within the test's 5 s.
   */
  const ASKED = { timeout: 3_000 };

  /** What a v0.2 companion would answer (03 §3.4.8); a made-up build ID. */
  const CAPABILITIES = {
    apiVersion: 1,
    buildId: '20261219-0900-abc1234',
    serverTime: 1_797_000_000_000,
    features: {
      handoff: true,
      searchIndex: false,
      titles: false,
      salonTitles: false,
      titleOrigins: false,
      people: false,
      relay: false,
      sync: false,
      catalogueCache: false,
      qaSink: false,
    },
    appOrigins: {},
  };

  it('starts and shows the first screen while the companion never answers; asked once, after a frame', async () => {
    const companion = companionAt(() => new Promise(() => undefined));
    const started = await start(browser(''), { companionHttp: companion.http });
    // The start is done and nothing was asked yet: the ask waits for the first paint.
    expect(companion.requests).toEqual([]);
    await vi.waitFor(() => expect(heading()).toBe(WELCOME));
    await vi.waitFor(() => expect(companion.requests).toHaveLength(1), ASKED);
    expect(companion.requests[0]).toMatchObject({
      url: '/api/v1/capabilities',
      method: 'GET',
      timeoutMs: 2_000,
      op: 'probe-companion',
    });
    expect(started.companion.capabilities.get()).toBeNull();
    // The stop drops the ask still waiting.
    await started.stop();
    expect(companion.requests[0]?.signal?.aborted).toBe(true);
    app = undefined;
  });

  it('v0.1’s 404 leaves it null; the one request carries nothing of the account saved later', async () => {
    const companion = companionAt();
    const started = await start(browser(''), {
      worker: () => fakeWorker(SESSION_ANSWERS),
      companionHttp: companion.http,
    });
    await vi.waitFor(() => expect(companion.requests).toHaveLength(1), ASKED);
    await logIn();
    expect(started.companion.capabilities.get()).toBeNull();
    expect(companion.requests).toHaveLength(1);
    expect(companion.requests[0]?.headers).toBeUndefined();
    expect(companion.requests[0]?.body).toBeUndefined();
    expect(JSON.stringify(companion.requests)).not.toMatch(/USER|PASS|provider\.example/);
    expect(started.log.entries().map((entry) => entry.message)).toContain('companion: none');
  });

  it('a companion that answers fills the store for the screens to read later', async () => {
    const companion = companionAt((request) =>
      Promise.resolve({
        status: 200,
        finalUrl: request.url,
        text: () => Promise.resolve(JSON.stringify(CAPABILITIES)),
      }),
    );
    const started = await start(browser(''), { companionHttp: companion.http });
    await vi.waitFor(
      () => expect(started.companion.capabilities.get()).toStrictEqual(CAPABILITIES),
      ASKED,
    );
    expect(companion.requests).toHaveLength(1);
  });
});

describe('what a press on an account needs (CHORE-BUDGET-3)', () => {
  it('loads once the first screen is there, and the start doesn’t wait for it', async () => {
    const loadChanges = vi.fn(() => new Promise<void>(() => undefined));
    await start(browser(''), {
      createAccountServices: (deps) => ({ ...createAccountServices(deps), loadChanges }),
    });
    expect(loadChanges).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(heading()).toBe(WELCOME));
    await vi.waitFor(() => expect(loadChanges).toHaveBeenCalledTimes(1), { timeout: 3_000 });
  });
});

describe('the build order (03 §3.4.10; core/app/playback/DESIGN.md §15)', () => {
  it('makes the PlaybackController before the focus engine, so it sees a key the engine consumes', async () => {
    const order: string[] = [];
    const seen: InputEvent[] = [];
    let policy: TrackPolicy | undefined;
    const controller: CreatePlaybackController = (deps) => {
      order.push('playback');
      policy = deps.tracks;
      deps.input.subscribe((event) => void seen.push(event));
      return createPlaybackController(deps);
    };
    const engine: CreateFocusEngine = (options) => {
      order.push('focus');
      return createFocusEngine(options);
    };
    const accounts: CreateAccountServices = (deps) => {
      order.push('accounts');
      return createAccountServices(deps);
    };
    const memory = createMemoryStorage();
    await start(browser(''), {
      storage: memory,
      createPlaybackController: controller,
      createAccountServices: accounts,
      createFocusEngine: engine,
    });
    // CORE-11a §11.6: the controller, then the account services; the focus engine after both.
    expect(order).toEqual(['playback', 'accounts', 'focus']);
    // With the track preferences (PLY-01f): their language table names French.
    expect(policy?.langOf({ id: 'a', kind: 'audio', lang: 'fre' })).toBe('fr');
    // And their memory is salon-library, open before the controller: a pick is kept for the item.
    policy?.remember?.(FILM, 'text', null, -1);
    await vi.waitFor(() =>
      expect(memory.rows('salon-library', 'itemPrefs')).toMatchObject([
        { itemKey: FILM.itemKey, textTrack: null },
      ]),
    );
    await vi.waitFor(() => expect(heading()).toBe(WELCOME));

    // An arrow the focus engine consumes: its default is prevented, and the controller saw it.
    const key = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    document.body.dispatchEvent(key);
    expect(key.defaultPrevented).toBe(true);
    expect(seen.map((e) => [e.action, e.phase])).toEqual([['down', 'down']]);
  });
});

describe('the input source (US-11b; 03 §3.4.10 root attributes)', () => {
  const keyDown = (key: string, keyCode = 0): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    return event;
  };

  it('starts data-input from the UI mode: the mouse on the desktop, keys on TV; a key makes it keys', async () => {
    await start(browser(''));
    expect(html.getAttribute('data-input')).toBe('pointer');
    keyDown('ArrowDown');
    expect(html.getAttribute('data-input')).toBe('keys');
    await app?.stop();
    expect(html.hasAttribute('data-input')).toBe(false);
    document.body.replaceChildren();

    await start(browser('', { search: '?ui=tv' }));
    expect(html.getAttribute('data-input')).toBe('keys');
  });

  it('maps keys with the device’s key map: a key it knows is Salon’s, another the browser’s', async () => {
    await start(browser(''));
    await vi.waitFor(() => expect(heading()).toBe(WELCOME));
    expect(keyDown('ArrowDown', 40).defaultPrevented).toBe(true);
    expect(keyDown('F7', 118).defaultPrevented).toBe(false);
  });
});

describe('the Back pipeline (US-12; ADR-0006 §4)', () => {
  const keyDown = (key: string, init: KeyboardEventInit = {}): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    document.body.dispatchEvent(event);
    document.body.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, ...init }));
    return event;
  };
  const dialog = () => document.querySelector('[role="dialog"]');

  it('the trap goes in at the first input; the browser’s Back at the login asks "Leave Salon?", and the page stays', async () => {
    const page = browser('');
    await start(page);
    await vi.waitFor(() => expect(heading()).toBe(WELCOME));
    expect(page.tab.entries).toHaveLength(2);
    expect(page.tab.state()).toEqual({ salon: 'base', depth: 1 });

    keyDown('ArrowDown');
    expect(page.tab.entries).toHaveLength(3);
    expect(page.tab.state()).toEqual({ salon: 'trap', depth: 2 });

    page.tab.back();
    await vi.waitFor(() => expect(dialog()?.textContent).toContain('Leave Salon?'));
    // Stay is the default (05 §4.16); the page is still Salon's, the trap back in.
    expect(document.activeElement?.textContent).toBe('Stay');
    expect(page.tab.left()).toBe(false);
    expect(page.tab.state()).toEqual({ salon: 'trap', depth: 2 });
    expect(page.tab.entries).toHaveLength(3);

    // Back again = Stay.
    page.tab.back();
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(heading()).toBe(WELCOME);
    expect(page.tab.left()).toBe(false);
  });

  it('Alt+← is the browser’s: the key does nothing, its history step is the Back', async () => {
    const page = browser('');
    await start(page);
    await vi.waitFor(() => expect(heading()).toBe(WELCOME));
    keyDown('Alt');
    const altLeft = keyDown('ArrowLeft', { altKey: true });
    expect(altLeft.defaultPrevented).toBe(false);
    expect(dialog()).toBeNull();
    // The browser goes back one entry: the trap catches it.
    page.tab.back();
    await vi.waitFor(() => expect(dialog()?.textContent).toContain('Leave Salon?'));
    expect(page.tab.left()).toBe(false);
  });

  it('Leave steps back past Salon to the page before', async () => {
    const page = browser('');
    await start(page);
    await vi.waitFor(() => expect(heading()).toBe(WELCOME));
    keyDown('Escape');
    await vi.waitFor(() => expect(dialog()?.textContent).toContain('Leave Salon?'));
    button('Leave').click();
    expect(page.tab.left()).toBe(true);
  });

  it('the browser’s Back pops a screen and writes its address into the trap', async () => {
    const page = browser('');
    await start(page, { worker: () => fakeWorker(SESSION_ANSWERS) });
    await logIn();
    button('Live TV').click();
    await vi.waitFor(() => expect(heading()).toBe('Live TV'));
    expect(page.location.hash).toBe('#/live');

    page.tab.back();
    await vi.waitFor(() => expect(heading()).toBe(HOME));
    expect(page.location.hash).toBe('#/home');
    expect(page.tab.state()).toEqual({ salon: 'trap', depth: 2 });
    expect(page.tab.entries).toHaveLength(3);
    expect(dialog()).toBeNull();
  });
});

describe('the data worker fails (03 §6.4)', () => {
  it('shows "Salon can’t start" with Reload', async () => {
    const worker = fakeWorker();
    const page = browser('');
    await start(page, { worker: () => worker });
    await vi.waitFor(() => expect(heading()).toBe(WELCOME));
    worker.fail();
    await vi.waitFor(() => expect(document.body.textContent).toContain('Salon can’t start'));
    const reload = [...document.querySelectorAll('button')].find(
      (button) => button.textContent === 'Reload',
    );
    reload?.click();
    expect(page.reload).toHaveBeenCalledOnce();
  });
});

describe('Send to TV (US-05b; 05 §4.3; ADR-0012 §11)', () => {
  /** A v0.2 companion's answer (03 §3.4.8) with the handoff on; a made-up build ID. */
  const WITH_HANDOFF = JSON.stringify({
    apiVersion: 1,
    buildId: '20261219-0900-abc1234',
    serverTime: 1_797_000_000_000,
    features: {
      handoff: true,
      searchIndex: false,
      titles: false,
      salonTitles: false,
      titleOrigins: false,
      people: false,
      relay: false,
      sync: false,
      catalogueCache: false,
      qaSink: false,
    },
    appOrigins: {},
  });
  const CODE = '482913';

  /** The companion: its capabilities, and 204 for a send. */
  const companionWithHandoff = () =>
    companionAt((request) =>
      Promise.resolve({
        status: request.url.endsWith('/capabilities') ? 200 : 204,
        finalUrl: request.url,
        text: () => Promise.resolve(request.url.endsWith('/capabilities') ? WITH_HANDOFF : ''),
      }),
    );

  const codeField = () =>
    document.querySelector<HTMLInputElement>('#app input[autocomplete="one-time-code"]');

  it('the TV’s QR code (`#/send?code=`) opens Send to TV at load with the code, a new account to type', async () => {
    const page = browser('');
    page.location.hash = `#/send?code=${CODE}`;
    await start(page, { companionHttp: companionWithHandoff().http });
    expect(page.location.hash).toBe(`#/send?code=${CODE}`);
    await vi.waitFor(() => expect(heading()).toBe('Send to TV'), FIRST_CHUNK);
    await vi.waitFor(() => expect(codeField()?.value).toBe(CODE), FIRST_CHUNK);
    // Nothing saved in this browser: the three fields, and the note about the Home Screen app.
    expect([...document.querySelectorAll('label')].map((l) => l.textContent)).toContain(
      'Server address',
    );
    expect(document.body.textContent).toContain(
      'Your saved accounts are in Salon on your Home Screen',
    );
  });

  it('without the companion (v0.1’s 404): `#/send` says it needs the home server, and OK opens the login', async () => {
    const page = browser('');
    page.location.hash = `#/send?code=${CODE}`;
    await start(page);
    await vi.waitFor(
      () => expect(document.body.textContent).toContain('Sending accounts needs the home server'),
      FIRST_CHUNK,
    );
    expect(codeField()).toBeNull();
    button('OK').click();
    await vi.waitFor(() => expect(heading()).toBe(WELCOME), FIRST_CHUNK);
  });

  it('after a login, Accounts offers it with the companion: the account goes to the TV in one PUT, nothing logged of it', async () => {
    const companion = companionWithHandoff();
    const started = await start(browser(''), {
      worker: () => fakeWorker(SESSION_ANSWERS),
      companionHttp: companion.http,
    });
    await logIn();
    const chip = document.querySelector<HTMLButtonElement>('#app header [aria-haspopup="dialog"]');
    chip?.click();
    await vi.waitFor(() => button('Manage accounts…').click());
    await vi.waitFor(() => expect(heading()).toBe('Accounts'), FIRST_CHUNK);
    await vi.waitFor(() => button('Send to TV').click(), FIRST_CHUNK);
    await vi.waitFor(() => expect(codeField()).not.toBeNull(), FIRST_CHUNK);
    // The one saved account comes ticked.
    const row = document.querySelector('#app [role="checkbox"]');
    expect(row?.getAttribute('aria-checked')).toBe('true');
    const input = codeField();
    if (input === null) throw new Error('no code field');
    input.value = CODE;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() =>
      expect(button('Send 1 account').hasAttribute('aria-disabled')).toBe(false),
    );
    button('Send 1 account').click();
    await vi.waitFor(
      () => expect(document.body.textContent).toContain('Sent. Look at the other device.'),
      FIRST_CHUNK,
    );
    const puts = companion.requests.filter((request) => request.url.includes('/handoff/'));
    expect(puts).toHaveLength(1);
    expect(puts[0]).toMatchObject({ url: `/api/v1/handoff/sessions/${CODE}`, method: 'PUT' });
    expect(JSON.stringify(started.log.entries())).not.toMatch(/USER|PASS|provider\.example/);
  });
});
