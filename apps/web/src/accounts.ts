// The saved accounts at start-up (WSK-02; CORE-08, CORE-11a; 03 §3.4.10, §4.1, §6.4, §6.5): what
// the root runs between the data worker and the shell, in two steps around the PlaybackController
// (CORE-11a §11.6):
// 1. `openAccountStorage`: `salon-library`, the eviction canary's check (before any account is
//    read), the platform's SecretStore and the LibraryRepository (the track policy's memory, PLY-01f).
//    Undefined when the library doesn't open (IndexedDB missing or refused, or a store of this
//    build missing in it): the root then keeps the account for the page only.
// 2. `startAccounts`: CORE-11a's services over the library and the controller (the canary told of
//    every save and removal), the library's quota relief that clears the active account's
//    catalogue cache, the saved active account opened (`SessionService.start`, its status checked
//    in the background), and the old tombstones pruned behind the first screen.
// What the start couldn't open becomes the welcome's and the form's `WelcomeProblem`. Logs carry
// codes only (03 §6.6).
import {
  createAccountServices,
  createInstallCanary,
  createLibraryRepository,
  openLibraryDb,
  type AccountServices,
  type AccountServicesDeps,
  type BootStorage,
  type InstallCanary,
  type InstallCheck,
  type LibraryStore,
} from '@salon/core/app';
import { toAppError, type OperationId } from '@salon/core/domain';
import type { Clock, Db, Logger, SecretStore, StorageFactory } from '@salon/core/ports';
import type { WelcomeProblem } from '@salon/ui';
import { createLibrarySecretStore } from './platform/index.ts';

/** What a failure's code is, for a log line: never its details (03 §6.6). */
const codeOf = (caught: unknown, op: OperationId) => ({ code: toAppError(caught, op).code });

export interface AccountStorageDeps {
  /** The main thread's StorageFactory: IndexedDB on the web (CORE-07a). */
  readonly storage: StorageFactory;
  /** `window.localStorage`, for the canary's `salon.boot` marker. */
  readonly boot: BootStorage;
  readonly clock: Clock;
  readonly log: Logger;
  /** 16 bytes from `crypto.getRandomValues` (rule 6: no `randomUUID`). */
  readonly randomBytes: () => Uint8Array;
}

export interface AccountStorage {
  readonly db: Db;
  /** CORE-08's web SecretStore, or the Android app's (./platform, AND-03b). */
  readonly secrets: SecretStore;
  readonly canary: InstallCanary;
  /** The canary's verdict; undefined when it couldn't read the library. */
  readonly check: InstallCheck | undefined;
  /**
   * CORE-08's LibraryRepository, made before the PlaybackController: its track policy remembers an
   * item's choices here (PLY-01f `memory`). CORE-11b's LibraryService takes it too.
   */
  readonly library: LibraryStore;
  /**
   * Gives the library its quota relief (03 §6.5) once the SessionService exists (`startAccounts`).
   * Before that no catalogue session is open, so a write past the quota simply fails.
   */
  relieveQuotaBy(evictCache: () => Promise<void>): void;
}

export async function openAccountStorage(
  deps: AccountStorageDeps,
): Promise<AccountStorage | undefined> {
  const { storage, boot, clock, log, randomBytes } = deps;
  let db: Db;
  try {
    db = await openLibraryDb({ storage, clock, log });
  } catch (caught) {
    log.warn('start: salon-library did not open', codeOf(caught, 'start'));
    return undefined;
  }
  const canary = createInstallCanary({ db, boot, randomBytes, clock, log });
  let check: InstallCheck | undefined;
  try {
    check = await canary.check();
  } catch (caught) {
    log.warn('start: the install check failed', codeOf(caught, 'start'));
  }
  let relief: (() => Promise<void>) | undefined;
  const library = createLibraryRepository({
    db,
    clock,
    log,
    evictCache: () => (relief === undefined ? Promise.resolve() : relief()),
  });
  return {
    db,
    secrets: createLibrarySecretStore({ db }),
    canary,
    check,
    library,
    relieveQuotaBy(evictCache) {
      relief = evictCache;
    },
  };
}

/** `createAccountServices` (CORE-11a), or a test's stand-in that watches the build order. */
export type CreateAccountServices = (deps: AccountServicesDeps) => AccountServices;

export interface StartAccountsDeps {
  readonly data: AccountServicesDeps['data'];
  /** Built before the services: a switch or a removal stops it first (US-07 AC2). */
  readonly playback: AccountServicesDeps['playback'];
  readonly clock: Clock;
  readonly log: Logger;
  readonly randomBytes: () => Uint8Array;
  /** The logger's `setSecrets`, merged with what the login reads itself (session.ts). */
  readonly setSecrets: (values: readonly string[]) => void;
  readonly createAccountServices?: CreateAccountServices;
}

export interface StartedAccounts {
  readonly services: AccountServices;
  /** Why no saved account opened; null when one did, or none was expected. */
  readonly problem: WelcomeProblem | null;
  /** The root's stop: the services' timers, then the library's connection. */
  dispose(): void;
}

/**
 * Data the canary says went missing, and it matters: `salon.boot` gone alone (localStorage
 * cleared, library intact) is repaired silently (CORE-08 §11.3).
 */
const dataLost = (check: InstallCheck | undefined): boolean =>
  check?.state === 'lost' && check.reason !== 'marker-missing';

/**
 * No saved account has its login any more: the browser deleted them, and the next account saved takes the
 * place of what is left (session.ts). One that can't be read now still counts: in the Android app each has
 * a key of its own (AND-03b), and the loss of one must never take the others away.
 */
async function everyLoginGone({ secrets }: AccountStorage, services: AccountServices) {
  const logins = services.session.accounts.get().map(({ id }) => secrets.get(id));
  const read = await Promise.all(logins.map((login) => login.catch(() => null)));
  return read.every((login) => login === undefined);
}

export async function startAccounts(
  stored: AccountStorage,
  deps: StartAccountsDeps,
): Promise<StartedAccounts> {
  const { data, playback, clock, log, randomBytes, setSecrets } = deps;
  const services = (deps.createAccountServices ?? createAccountServices)({
    data,
    db: stored.db,
    secrets: stored.secrets,
    playback,
    clock,
    log,
    randomBytes,
    canary: stored.canary,
    setSecrets,
  });
  const { session } = services;
  // 03 §6.5: a library write past the quota frees the catalogue cache, then tries again. The data
  // runtime clears only through an open session (CORE-07c): the active account's.
  stored.relieveQuotaBy(() => {
    const active = session.active.get();
    return active === null ? Promise.resolve() : data.catalogue(active.id).clear('all');
  });

  let problem: WelcomeProblem | null = null;
  try {
    const opened = await session.start();
    if (opened === null && dataLost(stored.check)) problem = 'storage-lost';
  } catch (caught) {
    const { code } = codeOf(caught, 'start');
    log.warn('start: the saved account did not open', { code });
    const lost = code === 'STORAGE_LOST' && (await everyLoginGone(stored, services));
    problem = lost ? 'storage-lost' : 'not-opened';
  }
  // Once per start, behind the first screen (CORE-08).
  stored.library.pruneTombstones().catch((caught: unknown) => {
    log.warn('start: old tombstones not pruned', codeOf(caught, 'save-library'));
  });

  return {
    services,
    problem,
    dispose() {
      session.dispose();
      stored.db.close();
    },
  };
}
