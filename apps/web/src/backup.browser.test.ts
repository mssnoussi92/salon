// Export and import (US-41) over a real IndexedDB, in a real Chromium: a transaction there closes
// as soon as nothing is pending and rolls back by itself, which the in-memory storage only imitates.
// 1. The lazy part over `salon-library`: a whole household's file (5,000 favourites and 10,000
//    positions) in and out, still there after the database is closed and opened; and a write that
//    fails half-way, after which every store is as it was, the new account's secrets included.
// 2. The whole app: a file with an account on a new device opens that account, the open screen shows
//    its library without a reload, a second file joins it, and a reload has it all.
// 3. Its screen (US-41b): a real file through Settings' own file input while the film just left has
//    a position waiting to be written and another comes during the import; and the download's Blob,
//    read back from its address, with the login only when the box is ticked.
// Placeholders only. No provider: the account's address is one Chromium refuses to ask.
import '@salon/ui/styles.css';
import {
  LIBRARY_STORES,
  SALON_LIBRARY_VERSION,
  upgradeSalonLibrary,
  type LibraryService,
} from '@salon/core/app';
import {
  CATALOGUE_KINDS,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type CatalogueKind,
  type Favourite,
  type LibraryKey,
  type Progress,
} from '@salon/core/domain';
import {
  writable,
  type DbName,
  type DbTx,
  type PlaybackState,
  type StorageFactory,
} from '@salon/core/ports';
import { createIdbStorage, createWebClock } from '@salon/platform-web';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openAccountStorage, startAccounts, type AccountStorage } from './accounts.ts';
import { startApp, type App } from './app.ts';
import { webBackupService } from './backup-service.ts';
import { warmUpScreens } from './screens.test-support.ts';

const WAIT = { timeout: 10_000, interval: 25 };
const MINUTE = 60_000;
/** Port 1 is on Chromium's list of ports it never opens: the check fails at once, offline or not. */
const SERVER = { scheme: 'http', host: '127.0.0.1', port: 1 } as const;
const LIBRARY = libraryKeyOf(sourceKeyOf('xtream', SERVER));

const clock = createWebClock();
const idb = createIdbStorage({ clock });
const opened: string[] = [];

/** The browser's IndexedDB, `salon-library` under a name of this file's own. */
function storageNamed(name: string): StorageFactory {
  if (!opened.includes(name)) opened.push(name);
  return {
    open: (asked, version, upgrade) =>
      idb.open(asked === 'salon-library' ? (name as DbName) : asked, version, upgrade),
  };
}

afterEach(async () => {
  for (const name of opened.splice(0)) await idb.deleteDatabase(name as DbName);
});

/** localStorage of one device, apart from the other test files' (they share the origin). */
function memoryBoot() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

const randomBytes = (): Uint8Array => crypto.getRandomValues(new Uint8Array(16));
const logger = () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() });

const picture = (kind: string, n: number): string =>
  `http://img.example/t/p/w600/${kind}${String(n).padStart(24, '0')}.jpg`;

function favourite(kind: CatalogueKind, n: number, libraryKey: LibraryKey = LIBRARY): Favourite {
  const id = String(100_000 + n);
  const at = Date.now() - (50_000 - n) * MINUTE;
  return {
    itemKey: itemKeyOf(libraryKey, kind, id),
    libraryKey,
    kind,
    addedAt: at,
    updatedAt: at,
    snapshot: {
      title: `Example Film ${String(n)}`,
      image: picture('f', n),
      categoryIds: ['1'],
      langTags: [],
    },
  };
}

function position(n: number, libraryKey: LibraryKey = LIBRARY): Progress {
  const id = String(500_000 + n);
  return {
    itemKey: itemKeyOf(libraryKey, 'movie', id),
    libraryKey,
    kind: 'movie',
    positionSec: 1_200,
    durationSec: 6_000,
    watched: false,
    updatedAt: Date.now() - (50_000 - n) * MINUTE,
    snapshot: {
      title: `Example Night ${String(n)}`,
      image: picture('p', n),
      container: 'mp4',
      categoryIds: ['1'],
      langTags: [],
    },
  };
}

const from = <T>(count: number, make: (n: number) => T): T[] =>
  Array.from({ length: count }, (_, n) => make(n));

function fileOf(parts: Readonly<Record<string, unknown>>): Blob {
  return new Blob([
    JSON.stringify({
      format: 'salon-export',
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      ...parts,
    }),
  ]);
}

const ACCOUNT = {
  sourceType: 'xtream',
  nickname: 'Trial Monday',
  config: { baseUrl: 'http://127.0.0.1:1' },
  secrets: { username: 'USER', password: 'PASS' },
};

/** Every row of every store, read through a connection of its own. */
async function rowsOf(storage: StorageFactory): Promise<Record<string, unknown[]>> {
  const db = await storage.open('salon-library', SALON_LIBRARY_VERSION, upgradeSalonLibrary);
  try {
    const rows: Record<string, unknown[]> = {};
    for (const store of Object.values(LIBRARY_STORES)) rows[store] = await db.query(store);
    return rows;
  } finally {
    db.close();
  }
}

/** The lazy part over a device's storage, with no session: its accounts are only written. */
async function device(
  name: string,
  change: (stored: AccountStorage) => Partial<AccountStorage> = () => ({}),
) {
  const storage = storageNamed(name);
  const log = logger();
  const stored = await openAccountStorage({
    storage,
    boot: memoryBoot(),
    clock,
    log,
    randomBytes,
  });
  if (stored === undefined) throw new Error('salon-library did not open');
  const none = () => Promise.reject(new Error('no provider in this test'));
  const started = await startAccounts(stored, {
    data: {
      openSession: none,
      closeSession: none,
      checkDraft: none,
      checkAccount: none,
      catalogue: () => {
        throw new Error('no session is open in this test');
      },
    },
    playback: { state: writable<PlaybackState>({ s: 'idle' }), stop: () => Promise.resolve() },
    clock,
    log,
    randomBytes,
    setSecrets: () => undefined,
  });
  const nothing = () => Promise.resolve();
  const backup = webBackupService({
    stored: { ...stored, ...change(stored) },
    services: started.services,
    flush: nothing,
    reload: {
      tracks: nothing,
      autoplay: nothing,
      otherSources: nothing,
      groupedLive: nothing,
      language: nothing,
      salonCategories: nothing,
    },
    parseLanguage: () => undefined,
    buildId: null,
    randomBytes,
    clock,
    log,
  });
  return { storage, backup, close: () => started.dispose() };
}

describe('the lazy part over IndexedDB', () => {
  it('a whole library in one transaction, there after a restart, and out again', async () => {
    const file = fileOf({
      favourites: from(5_000, (n) => favourite(CATALOGUE_KINDS[n % 3] ?? 'movie', n)),
      progress: from(10_000, (n) => position(n)),
    });
    const first = await device('salon-test-us41-full');
    expect(await first.backup.importFile(file)).toMatchObject({
      kind: 'imported',
      report: { favourites: 5_000, progress: { added: 10_000, updated: 0, watched: 0 } },
    });
    first.close();

    const again = await device('salon-test-us41-full');
    const made = await again.backup.exportFile();
    expect(made).toMatchObject({ favourites: 5_000, progress: 10_000, accounts: 0 });
    expect(made.bytes).toBe(new Blob([made.text]).size);
    // US-41 AC2: the file it came from, or its own, changes nothing.
    expect(await again.backup.importFile(new Blob([made.text]))).toMatchObject({
      report: { favourites: 0, progress: { added: 0, updated: 0 }, choices: 0 },
    });
    again.close();
  }, 60_000);

  it('a write that fails half-way leaves every store as it was, the secrets too', async () => {
    const favourites = from(400, (n) => favourite('movie', n));
    const start = await device('salon-test-us41-half');
    await start.backup.importFile(fileOf({ favourites: favourites.slice(0, 1) }));
    start.close();
    const before = await rowsOf(start.storage);

    let puts = 0;
    /** IndexedDB itself refuses the 300th record: a function can't be stored. */
    const spoil = (t: DbTx): DbTx => ({
      get: (store, key) => t.get(store, key),
      query: (store, query) => t.query(store, query),
      delete: (store, key) => t.delete(store, key),
      clear: (store) => t.clear(store),
      put: (store, value) => {
        puts += 1;
        return t.put(store, puts === 300 ? { ...value, bad: () => undefined } : value);
      },
    });
    const failing = await device('salon-test-us41-half', ({ library }) => ({
      library: { ...library, runImport: (fn) => library.runImport((t) => fn(spoil(t))) },
    }));
    const outcome = await failing.backup.importFile(fileOf({ favourites, accounts: [ACCOUNT] }));
    expect(outcome).toMatchObject({ kind: 'failed', error: { op: 'import' } });
    expect(puts).toBeGreaterThanOrEqual(300);
    failing.close();
    expect(await rowsOf(failing.storage)).toEqual(before);
  });
});

describe('the whole app', () => {
  warmUpScreens();
  const STORAGE_NAME = 'salon-test-us41-app';
  const boot = memoryBoot();
  let app: App | undefined;
  let worker: Worker | undefined;

  /** Starts the app as a page load does; its screens in English whatever the machine's language. */
  async function launch(): Promise<App> {
    const root = document.createElement('div');
    root.id = 'app';
    document.body.replaceChildren(root);
    const location = { hash: '', port: '', search: '', reload: () => undefined };
    const own = new Proxy(window, {
      get(target, name) {
        if (name === 'localStorage') return boot;
        const value: unknown = Reflect.get(target, name, target);
        return typeof value === 'function' ? (value.bind(target) as unknown) : value;
      },
    });
    const started = await startApp(
      {
        window: own,
        document,
        location,
        history: {
          state: null,
          length: 1,
          pushState: () => undefined,
          replaceState: (_state, _unused, url) => {
            if (url != null) location.hash = String(url);
          },
          go: () => undefined,
        },
        navigator: { language: 'en-GB', userAgent: navigator.userAgent, onLine: true },
        screen,
        crypto,
      },
      {
        worker: () => {
          worker = new Worker(new URL('./data-worker.ts', import.meta.url), { type: 'module' });
          return worker;
        },
        storage: storageNamed(STORAGE_NAME),
      },
    );
    if (started === undefined) throw new Error('the app did not start');
    app = started;
    return started;
  }

  async function unload(): Promise<void> {
    await app?.stop();
    app = undefined;
    worker?.terminate();
    worker = undefined;
    document.body.replaceChildren();
  }
  afterEach(unload);

  const page = (): string => document.querySelector('#app main')?.textContent ?? '';
  /** The title on Home's wall, above the page: the film begun last (05 §4.5), without its marks of direction. */
  const wall = (): string | undefined =>
    document.querySelector('#app h1')?.textContent?.replace(/[\u2066-\u2069]/g, '');

  it('a file with an account opens it, its library shows without a reload, and a reload has it all', async () => {
    const first = await launch();
    const { backup, shell, session } = first;
    if (backup === null) throw new Error('no backup service');
    expect(session.active.get()).toBeNull();

    const outcome = await backup.importFile(
      fileOf({
        accounts: [ACCOUNT],
        favourites: [favourite('movie', 1)],
        progress: [position(1)],
        sourcePrefs: [
          {
            libraryKey: LIBRARY,
            contentLanguages: { fr: true, ar: false, en: false, sub: false },
            sort: { movie: 'a-z' },
            updatedAt: Date.now() - MINUTE,
          },
        ],
        settings: { 'display.uiLanguage': { value: 'fr', updatedAt: Date.now() - MINUTE } },
      }),
    );
    expect(outcome).toMatchObject({
      kind: 'imported',
      report: {
        favourites: 1,
        progress: { added: 1 },
        choices: 1,
        settings: ['display.uiLanguage'],
        accounts: { same: 0, openError: null },
        waiting: { servers: 0 },
      },
    });
    expect(session.active.get()).toMatchObject({ nickname: 'Trial Monday', libraryKey: LIBRARY });
    // The household's languages came with the file, so this server's first step has nothing to ask
    // (US-63 AC13); the interface is in the file's language at once (US-61).
    const { services } = shell.context;
    await vi.waitFor(
      () =>
        expect(services.languages?.selection.get()).toEqual({
          fr: true,
          ar: false,
          en: false,
          sub: false,
        }),
      WAIT,
    );
    shell.context.navigation.navigate('/home');
    await vi.waitFor(() => {
      expect(page()).toContain('Example Film 1');
      expect(wall()).toBe('Example Night 1');
    }, WAIT);
    expect(document.documentElement.lang).toBe('fr');

    // Another file, with Home open: its rows follow, and the film begun after the first takes the
    // wall, which leaves the first to the row "Continue".
    const more = await backup.importFile(
      fileOf({
        favourites: [favourite('movie', 1), favourite('movie', 2)],
        progress: [position(1), position(2)],
      }),
    );
    expect(more).toMatchObject({ report: { favourites: 1, progress: { added: 1 } } });
    await vi.waitFor(() => {
      expect(page()).toContain('Example Film 2');
      expect(wall()).toBe('Example Night 2');
      expect(page()).toContain('Example Night 1');
    }, WAIT);
    // With no reload and no second start: the app is the one that was open.
    expect(services.library?.favourites.movie.get()).toHaveLength(2);

    await unload();
    const { shell: next } = await launch();
    next.context.navigation.navigate('/home');
    await vi.waitFor(() => {
      expect(page()).toContain('Example Film 2');
      expect(wall()).toBe('Example Night 2');
      expect(page()).toContain('Example Night 1');
    }, WAIT);
    // And out: without the option, nothing of the account is in the text.
    const made = await app?.backup?.exportFile();
    expect(made).toMatchObject({ favourites: 2, progress: 2, accounts: 0 });
    expect(made?.text).not.toMatch(/USER|PASS|Trial Monday/);
  }, 30_000);

  const button = (text: string): HTMLButtonElement => {
    const found = [...document.querySelectorAll<HTMLButtonElement>('#app main button')].find(
      (b) => b.textContent?.startsWith(text) === true,
    );
    if (found === undefined) throw new Error(`no "${text}" button`);
    return found;
  };

  /** Settings on Data and privacy, whatever the window's width. */
  async function openSettings({ shell }: App): Promise<void> {
    shell.context.navigation.navigate('/settings');
    await vi.waitFor(() => button('About'), WAIT);
    const section = [...document.querySelectorAll('#app main button')].find(
      (b) => b.textContent === 'Data and privacy',
    );
    if (section instanceof HTMLButtonElement) section.click();
    await vi.waitFor(() => button('Export library'), WAIT);
  }

  /** The system's window closed with `file`: the input gets it as the browser gives it. */
  function choose(file: Blob, name = 'salon-backup.json'): void {
    const input = document.querySelector<HTMLInputElement>('#app input[type="file"]');
    if (input === null) throw new Error('no file input');
    const given = new DataTransfer();
    given.items.add(new File([file], name, { type: file.type }));
    input.files = given.files;
    expect(input.value).toContain(name);
    input.dispatchEvent(new Event('change', { bubbles: true }));
    // Emptied, or the browser would not say `change` for the same file again.
    expect(input.value).toBe('');
  }

  it('Settings: a file comes in while a film’s position is being written: the newest stays, after a reload too', async () => {
    const first = await launch();
    await first.backup?.importFile(fileOf({ accounts: [ACCOUNT] }));
    // The app's own service, which the controller records positions with; the screens' type is less.
    const library = first.shell.context.services.library as LibraryService | undefined;
    if (library === undefined) throw new Error('no library');
    await library.ready();
    const film = position(1);
    const { itemKey } = film;
    const watch = (positionSec: number): void =>
      library.recordProgress({ ...film, positionSec, durationSec: 6_000 });
    // The film just left: its first position is written at once, the next waits for its turn (5 s).
    watch(60);
    watch(4_200);
    await openSettings(first);

    choose(fileOf({ favourites: [favourite('movie', 1)], progress: [film, position(2)] }));
    // And one more while the file is read, checked and written.
    watch(4_260);
    await vi.waitFor(() => expect(page()).toContain('Added 1 favourite and 1 resume point.'), WAIT);
    expect(library.progressOf(itemKey)?.positionSec).toBe(4_260);
    // The file's own position, a minute old, took nobody's place; what waited was stored first.
    const rows = (await rowsOf(storageNamed(STORAGE_NAME)))[LIBRARY_STORES.progress];
    const stored = (rows as Progress[]).find((row) => row.itemKey === itemKey);
    expect(stored?.positionSec).toBeGreaterThanOrEqual(4_200);

    // A picture, then the same file again: nothing changes, and each is said.
    choose(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' }), 'a.jpg');
    await vi.waitFor(() => expect(page()).toContain('This file isn’t a Salon backup.'), WAIT);
    choose(fileOf({ favourites: [favourite('movie', 1)], progress: [film, position(2)] }));
    await vi.waitFor(() => expect(page()).toContain('Nothing new in this file.'), WAIT);

    await library.flush();
    await unload();
    const next = await launch();
    const kept = next.shell.context.services.library;
    await kept?.ready();
    expect(kept?.progressOf(itemKey)?.positionSec).toBe(4_260);
    expect(kept?.favourites.movie.get()).toHaveLength(1);
  }, 30_000);

  it('Settings: the download holds the library, and the login only when the box is ticked', async () => {
    const files: { readonly name: string; readonly text: Promise<string> }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      // The Blob, through the address the link was given: what the browser would save.
      files.push({ name: this.download, text: fetch(this.href).then((r) => r.text()) });
    });
    try {
      const started = await launch();
      await started.backup?.importFile(
        fileOf({ accounts: [ACCOUNT], favourites: [favourite('movie', 1)] }),
      );
      await openSettings(started);
      button('Export library').click();
      await vi.waitFor(() => expect(page()).toContain('is ready, with 1 favourite.'), WAIT);
      button('Include accounts').click();
      await vi.waitFor(() => expect(page()).toContain('can read your passwords'), WAIT);
      expect(page()).not.toContain('is ready');
      button('Export library').click();
      await vi.waitFor(() => expect(page()).toContain('with 1 favourite and 1 account.'), WAIT);
      const [without, along] = await Promise.all(files.map((file) => file.text));
      expect(files.map((file) => file.name.replace(/\d/g, '0'))).toEqual([
        'salon-backup-0000-00-00.json',
        'salon-backup-with-passwords-0000-00-00.json',
      ]);
      expect(without).toContain('Example Film 1');
      expect(without).not.toMatch(/USER|PASS|Trial Monday/);
      expect(along).toContain('"password":"PASS"');
    } finally {
      vi.restoreAllMocks();
    }
  }, 30_000);
});
