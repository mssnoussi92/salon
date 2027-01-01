// The page's storage in the Android app (AND-03b; ADR-0021 §2): IndexedDB, and a copy of `salon-library`
// in the app's own files, so that a WebView that loses its storage doesn't lose the household's favourites,
// places, settings and accounts. It wraps the StorageFactory, so nothing above it knows.
//
// WHEN THE COPY IS READ: only for a library without the mark `meta.appCopy`, that is one that has never met
// the copy: new, or begun again after a loss. It is merged into it (copy-file.ts) before the page reads
// anything, then the mark is written. A library with the mark is the page's own, whatever it holds, even
// nothing: the copy never comes back over it.
// WHEN IT IS WRITTEN: LIBRARY_COPY_QUIET_MS after the last change, so not in the middle of a film, whose
// place is written every few seconds; soon after the app is hidden, if something changed; once after each
// start. Never before the library has met the copy: a start that couldn't read it would write over it.
// So a copy that can't be read is left alone until the person has added an account again.
// "Reset app" deletes the library: the copy and the logins go with it.
import { LIBRARY_STORES } from '@salon/core/app';
import type { Clock, Db, DbName, Logger, StorageFactory, Unsubscribe } from '@salon/core/ports';
import { NativeRefused, type NativeBridge } from '../bridge/index.ts';
import { createNativeSecretStore, moveLogins } from '../secrets/index.ts';
import { MET, makeCopy, restoreCopy, type CopyParts } from './copy-file.ts';
import { lateLog } from './late-log.ts';

export const LIBRARY_COPY_QUIET_MS = 30_000;
/** Hidden, the app has two seconds: enough for the place the player leaves to be written first. */
const HIDDEN_QUIET_MS = 300;

const LIBRARY: DbName = 'salon-library';
const S = LIBRARY_STORES;
/** What the copy holds. Not `meta`, `secrets` and `capabilityMemo`. */
const COPIED: ReadonlySet<string> = new Set([
  S.accounts,
  S.favourites,
  S.progress,
  S.categoryPrefs,
  S.sourcePrefs,
  S.itemPrefs,
  S.settings,
]);

type Storage = StorageFactory & {
  readonly deleteDatabase?: ((name: DbName) => Promise<void>) | undefined;
};

export interface KeptStorageDeps {
  /** The web's IndexedDB. */
  readonly storage: Storage;
  readonly bridge: Pick<NativeBridge, 'ask' | 'on'>;
  readonly clock: Clock;
  readonly buildId: string;
}

export interface KeptStorage extends StorageFactory {
  deleteDatabase(name: DbName): Promise<void>;
  /** The page's Logger, which exists only once it has started: the lines before it have waited. */
  logTo(log: Logger): void;
}

/** `db`, and `changed` after each write to what the copy holds. */
function heard(db: Db, changed: () => void, closed: () => void): Db {
  const note = (...stores: readonly string[]): void => {
    if (stores.some((store) => COPIED.has(store))) changed();
  };
  return {
    get: (store, key) => db.get(store, key),
    query: (store, query) => db.query(store, query),
    async put(store, value) {
      await db.put(store, value);
      note(store);
    },
    async delete(store, key) {
      await db.delete(store, key);
      note(store);
    },
    async clear(store) {
      await db.clear(store);
      note(store);
    },
    async tx(stores, mode, fn) {
      const result = await db.tx(stores, mode, fn);
      if (mode === 'readwrite') note(...stores);
      return result;
    },
    close() {
      closed();
      db.close();
    },
  };
}

export function createKeptStorage(deps: KeptStorageDeps): KeptStorage {
  const { storage, bridge, clock, buildId } = deps;
  const { log, logTo } = lateLog();
  /** The open library, once it has met the copy. */
  let parts: CopyParts | null = null;
  let hidden = false;
  let changes = false;
  let timer: Unsubscribe | undefined;
  let saving: Promise<void> | undefined;

  const wait = (): void => {
    timer?.();
    timer = clock.after(hidden ? HIDDEN_QUIET_MS : LIBRARY_COPY_QUIET_MS, () => {
      saving ??= save().finally(() => {
        saving = undefined;
        if (changes) wait();
      });
    });
  };
  const changed = (): void => {
    if (parts === null) return;
    changes = true;
    wait();
  };
  const stop = (): void => {
    parts = null;
    changes = false;
    timer?.();
  };

  async function save(): Promise<void> {
    if (parts === null) return;
    changes = false;
    try {
      const copy = await makeCopy(parts);
      // The library was deleted or closed meanwhile.
      if ((parts as CopyParts | null) === null) return;
      await bridge.ask({ type: 'library.save', copy });
      log.info('library copy: kept', { chars: copy.length });
    } catch (caught) {
      // The one before it is still there, and the next change tries again.
      log.warn('library copy: not kept', { code: codeOf(caught) });
    }
  }

  /** The library has never met the copy: what the copy has goes into it, then the mark. */
  async function takeCopy(library: CopyParts): Promise<void> {
    const { db } = library;
    try {
      const { copy } = await bridge.ask({ type: 'library.load' });
      // An empty one is none: what "Reset app" leaves.
      if (copy !== null && copy !== '') {
        log.info('library copy: given back', { accounts: await restoreCopy(library, copy) });
        return;
      }
    } catch (caught) {
      // Another start may read it, so this one leaves it as it is. But once the person has added an
      // account again the library has begun anew, and a copy nobody can read mustn't stop every later one.
      if ((await db.query(S.accounts, { limit: 1 })).length === 0) throw caught;
      log.warn('library copy: given up', { code: codeOf(caught) });
    }
    await db.put(S.meta, MET);
  }

  /** Before the page reads anything. Never rejects: without the copy, the library is what it is. */
  async function meet(db: Db): Promise<void> {
    const secrets = createNativeSecretStore({ bridge, db });
    const library: CopyParts = { db, secrets, clock, log, buildId };
    try {
      await moveLogins({ bridge, db, log });
      if ((await db.get(S.meta, MET.key)) === undefined) await takeCopy(library);
      parts = library;
      changed();
    } catch (caught) {
      // Not met, so nothing is written over the copy either: the next start tries again.
      log.error('library copy: not read', { code: codeOf(caught) });
    }
  }

  bridge.on('lifecycle', ({ state, playsOn }) => {
    hidden = state === 'hidden' && !playsOn;
    if (hidden && changes) wait();
  });

  return {
    logTo,
    async open(name, version, upgrade) {
      const db = await storage.open(name, version, upgrade);
      if (name !== LIBRARY) return db;
      stop();
      await meet(db);
      return heard(db, changed, stop);
    },
    async deleteDatabase(name) {
      if (name === LIBRARY) {
        stop();
        // A copy on its way would come after the empty one.
        await saving;
        // First, or the next start would bring back what the person has just removed.
        await bridge.ask({ type: 'library.save', copy: '' });
      }
      await storage.deleteDatabase?.(name);
      if (name === LIBRARY) await bridge.ask({ type: 'secrets.clear' });
    },
  };
}

/** A code for the log: a message of an error could hold anything. */
const codeOf = (caught: unknown): string =>
  caught instanceof NativeRefused ? caught.code : 'page';
