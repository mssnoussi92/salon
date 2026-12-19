// The eviction canary (CORE-08; ADR-0007 §7; 03 §5.3, §6.5; PRD §5.5 "Storage evicted or full").
// Without a secure context there is no `navigator.storage.persist()` (AGENTS.md rule 6), so the
// browser may throw the origin's data away. Two markers tell: `meta.installId` in `salon-library`
// and `salon.boot.installId` in localStorage, written together at the first start. At each start
// `check()` compares them:
// - neither exists: a new install (or everything was evicted at once, which looks the same and
//   leads to the same first-launch screen);
// - both exist and agree, and the library still has accounts if `salon.boot` says it had: kept;
// - otherwise `lost`, with the reason and AppError STORAGE_LOST, op `start` (03 §6.1): the root
//   shows the first-launch screen, plus "Import a backup" from v0.2.
// Then both markers agree again: the library's installId is the one kept, and `salon.boot` is
// rewritten with it. Nothing in the library is deleted.
//
// `salon.boot` = `{ v: 1, installId, uiMode?, accounts? }` (03 §5.3; `accounts` is 03 §6.5's
// "salon.boot says accounts existed"). The canary keeps `uiMode` (FE-1's, read before the first
// paint); whoever writes `uiMode` keeps `installId` and `accounts`.
import { appError, AppFailure, deviceIdFromBytes, toAppError } from '../../domain/index.ts';
import type { AppError } from '../../domain/index.ts';
import type { Clock, Db, Logger } from '../../ports/index.ts';
import { LIBRARY_STORES } from './library-db.ts';
import { isRecord, isText } from './records.ts';

export const BOOT_MARKER_KEY = 'salon.boot';

/**
 * What the canary uses of `window.localStorage`, which the web root passes as it is. Any call may
 * throw (storage switched off, a full quota): the canary then logs and carries on.
 */
export interface BootStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * - `library-missing`: `salon.boot` exists, the library's marker doesn't (IndexedDB evicted).
 * - `marker-missing`: the library's marker exists, `salon.boot` doesn't (localStorage cleared).
 * - `mismatch`: both exist and differ (one of them restored or reset alone).
 * - `accounts-missing`: they agree, but the accounts `salon.boot` says existed are gone.
 */
export type StorageLossReason =
  'library-missing' | 'marker-missing' | 'mismatch' | 'accounts-missing';

export type InstallCheck =
  | { readonly state: 'new'; readonly installId: string }
  | { readonly state: 'kept'; readonly installId: string }
  | {
      readonly state: 'lost';
      readonly installId: string;
      readonly reason: StorageLossReason;
      /** STORAGE_LOST, op `start`. */
      readonly error: AppError;
    };

export interface InstallCanary {
  /** At start, once `salon-library` is open. Rejects with an AppFailure, op `start`. */
  check(): Promise<InstallCheck>;
  /** AccountService (CORE-11a) after saving or removing accounts: whether any is left. */
  noteAccounts(present: boolean): void;
  /** "Reset app" (US-53), after the databases are deleted: the next start is a new install. */
  forget(): void;
}

export interface InstallCanaryDeps {
  /** `salon-library`, opened by `openLibraryDb`. */
  readonly db: Db;
  /** `window.localStorage` on the web. */
  readonly boot: BootStorage;
  /** 16 random bytes: `crypto.getRandomValues(new Uint8Array(16))` (rule 6: no `randomUUID`). */
  readonly randomBytes: () => ArrayLike<number>;
  /** `now()` stamps `meta.createdAt`. */
  readonly clock: Clock;
  readonly log: Logger;
}

interface BootMarker {
  readonly v: 1;
  readonly installId: string;
  readonly uiMode?: string;
  readonly accounts?: boolean;
}

interface MetaRecord {
  readonly key: string;
  readonly value: unknown;
}

/** `salon.boot` as read: absent, or unusable (localStorage threw). */
type MarkerRead = { readonly ok: true; readonly marker?: BootMarker } | { readonly ok: false };

/** A stored `salon.boot`, or undefined when it is absent or isn't one. */
function parseMarker(text: string | null): BootMarker | undefined {
  if (text === null) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(value) || value.v !== 1 || !isText(value.installId) || value.installId === '') {
    return undefined;
  }
  const { installId, uiMode, accounts } = value;
  return {
    v: 1,
    installId,
    ...(isText(uiMode) ? { uiMode } : {}),
    ...(typeof accounts === 'boolean' ? { accounts } : {}),
  };
}

export function createInstallCanary(deps: InstallCanaryDeps): InstallCanary {
  const { db, boot, randomBytes, clock, log } = deps;
  const S = LIBRARY_STORES;

  function readMarker(): MarkerRead {
    try {
      const marker = parseMarker(boot.getItem(BOOT_MARKER_KEY));
      return marker === undefined ? { ok: true } : { ok: true, marker };
    } catch {
      log.warn('install canary: localStorage unreadable');
      return { ok: false };
    }
  }

  function writeMarker(marker: BootMarker): void {
    try {
      boot.setItem(BOOT_MARKER_KEY, JSON.stringify(marker));
    } catch {
      log.warn('install canary: localStorage unwritable');
    }
  }

  /** The library's installId before this start, the one kept, and whether accounts exist. */
  function readLibrary(): Promise<{ before?: string; installId: string; hasAccounts: boolean }> {
    // One read-write transaction, so two tabs starting a new install at once agree on one ID.
    return db.tx([S.meta, S.accounts], 'readwrite', async (t) => {
      const stored = await t.get<MetaRecord>(S.meta, 'installId');
      const before = isText(stored?.value) && stored.value !== '' ? stored.value : undefined;
      const hasAccounts = (await t.query(S.accounts, { limit: 1 })).length > 0;
      if (before !== undefined) return { before, installId: before, hasAccounts };
      // The same 32-hex shape as a DeviceId.
      const installId: string = deviceIdFromBytes(randomBytes());
      await t.put<MetaRecord>(S.meta, { key: 'installId', value: installId });
      if ((await t.get(S.meta, 'deviceId')) === undefined) {
        await t.put<MetaRecord>(S.meta, {
          key: 'deviceId',
          value: deviceIdFromBytes(randomBytes()),
        });
      }
      if ((await t.get(S.meta, 'createdAt')) === undefined) {
        await t.put<MetaRecord>(S.meta, { key: 'createdAt', value: clock.now() });
      }
      return { installId, hasAccounts };
    });
  }

  function verdict(
    read: MarkerRead,
    before: string | undefined,
    hasAccounts: boolean,
  ): StorageLossReason | 'new' | 'kept' {
    // Without localStorage the canary can't compare: the library alone decides.
    if (!read.ok) return before === undefined ? 'new' : 'kept';
    const { marker } = read;
    if (marker === undefined) return before === undefined ? 'new' : 'marker-missing';
    if (before === undefined) return 'library-missing';
    if (marker.installId !== before) return 'mismatch';
    return marker.accounts === true && !hasAccounts ? 'accounts-missing' : 'kept';
  }

  return {
    async check() {
      const read = readMarker();
      let library: Awaited<ReturnType<typeof readLibrary>>;
      try {
        library = await readLibrary();
      } catch (caught) {
        throw new AppFailure({ ...toAppError(caught, 'start'), op: 'start' });
      }
      const { before, installId, hasAccounts } = library;
      const state = verdict(read, before, hasAccounts);
      if (read.ok) {
        const uiMode = read.marker?.uiMode;
        writeMarker({
          v: 1,
          installId,
          ...(uiMode === undefined ? {} : { uiMode }),
          accounts: hasAccounts,
        });
      }
      if (state === 'new' || state === 'kept') return { state, installId };
      log.warn('install canary: stored data went missing', { reason: state });
      return { state: 'lost', installId, reason: state, error: appError('STORAGE_LOST', 'start') };
    },

    noteAccounts(present) {
      const read = readMarker();
      // Before the first check there is nothing to update: check() writes the marker.
      if (!read.ok || read.marker === undefined) return;
      writeMarker({ ...read.marker, accounts: present });
    },

    forget() {
      try {
        boot.removeItem(BOOT_MARKER_KEY);
      } catch {
        log.warn('install canary: localStorage unwritable');
      }
    },
  };
}
