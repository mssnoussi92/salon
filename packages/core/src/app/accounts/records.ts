// The `accounts` store of `salon-library` (CORE-11a; 03 §5.2, §5.3; CORE-08 built the store and
// its `by_order` index). The frozen LibraryRepository has no account methods, so the services
// read and write the records over the Db port here. An Account record is account scope: deleted
// outright, no tombstone (ADR-0007 §5 tombstones library records).
//
// Every record is stored and read back as a fresh copy built field by field from the frozen
// `Account` shape, so a field it doesn't know (a credential a caller passed by mistake) never
// reaches storage, and a damaged record is skipped instead of breaking the list. The config goes
// through its source's own parser and the SourceKey is computed again from it. The status keeps
// the provider's words (`rawState`, `message`): the source already dropped any that quoted a
// credential (CORE-04b). Rejections are the Db adapter's AppFailures (`load-library`,
// `save-library`); the services re-wrap them with their own op. Nothing here logs.
import {
  ACCOUNT_STATES,
  SOURCE_TYPES,
  libraryKeyOf,
  parseAccountId,
  parseIndexId,
  parseLibraryKey,
  type Account,
  type AccountStatus,
} from '../../domain/index.ts';
import type { Db } from '../../ports/index.ts';
import { LIBRARY_INDEXES, LIBRARY_STORES } from '../library/library-db.ts';
import { isFiniteNumber, isOneOf, isRecord, isText } from '../library/records.ts';
import { sourceOf } from './sources.ts';
import type { AccountSource } from './types.ts';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

const STORE = LIBRARY_STORES.accounts;

/** A copy of an account status with only its known fields; null without a state and a time. */
export function cleanStatus(value: unknown): AccountStatus | null {
  if (!isRecord(value) || !isOneOf(ACCOUNT_STATES, value.state)) return null;
  if (!isFiniteNumber(value.checkedAt)) return null;
  const out: Mutable<AccountStatus> = { state: value.state, checkedAt: value.checkedAt };
  const { rawState, expiresAt, isTrial, maxConnections, activeConnections, allowedFormats } = value;
  const { createdAt, serverTimezone, clockOffsetMs, message } = value;
  if (isText(rawState)) out.rawState = rawState;
  if (expiresAt === null || isFiniteNumber(expiresAt)) out.expiresAt = expiresAt;
  if (typeof isTrial === 'boolean') out.isTrial = isTrial;
  if (isFiniteNumber(maxConnections)) out.maxConnections = maxConnections;
  if (isFiniteNumber(activeConnections)) out.activeConnections = activeConnections;
  if (Array.isArray(allowedFormats)) out.allowedFormats = allowedFormats.filter(isText);
  if (isFiniteNumber(createdAt)) out.createdAt = createdAt;
  if (isText(serverTimezone)) out.serverTimezone = serverTimezone;
  if (isFiniteNumber(clockOffsetMs)) out.clockOffsetMs = clockOffsetMs;
  if (isText(message)) out.message = message;
  return out;
}

/** A status no check has given yet: shown as unknown, checked at the account's next use. */
export const UNCHECKED: AccountStatus = { state: 'unknown', checkedAt: 0 };

/** A copy of an account record with only its known fields; null when it isn't one. */
export function cleanAccount(value: unknown, sources: readonly AccountSource[]): Account | null {
  if (!isRecord(value) || !isText(value.id) || !isOneOf(SOURCE_TYPES, value.sourceType)) {
    return null;
  }
  const id = parseAccountId(value.id);
  const read = sourceOf(sources, value.sourceType)?.read(value.config) ?? null;
  const { nickname, order, isActive, createdAt, updatedAt, indexRef } = value;
  if (id === null || read === null || !isText(nickname) || !isFiniteNumber(order)) return null;
  // The library key a replacement kept (LIB-05); a record without one gets its own host's.
  const kept = isText(value.libraryKey) ? parseLibraryKey(value.libraryKey) : null;
  const out: Mutable<Account> = {
    id,
    sourceType: value.sourceType,
    nickname,
    config: read.config,
    sourceKey: read.sourceKey,
    libraryKey: kept ?? libraryKeyOf(read.sourceKey),
    order,
    isActive: isActive === true,
    status: cleanStatus(value.status) ?? UNCHECKED,
    createdAt: isFiniteNumber(createdAt) ? createdAt : 0,
    updatedAt: isFiniteNumber(updatedAt) ? updatedAt : 0,
  };
  if (isRecord(indexRef) && isText(indexRef.indexId) && isFiniteNumber(indexRef.builtAt)) {
    const indexId = parseIndexId(indexRef.indexId);
    if (indexId !== null) out.indexRef = { indexId, builtAt: indexRef.builtAt };
  }
  return out;
}

export interface AccountRecords {
  /** Every readable record in `order`; `skipped` counts the ones that aren't accounts any more. */
  list(): Promise<{ readonly accounts: Account[]; readonly skipped: number }>;
  /** Writes them in one transaction, each as a clean copy. */
  put(...accounts: readonly Account[]): Promise<void>;
  delete(id: Account['id']): Promise<void>;
  clear(): Promise<void>;
}

export function createAccountRecords(db: Db, sources: readonly AccountSource[]): AccountRecords {
  const copy = (account: Account): Account => {
    const clean = cleanAccount(account, sources);
    // The services build every record from a parsed config: a record that doesn't read back is a bug.
    if (clean === null) throw new TypeError('not an account record');
    return clean;
  };
  return {
    async list() {
      const rows = await db.query<unknown>(STORE, { index: LIBRARY_INDEXES.byOrder });
      const accounts: Account[] = [];
      for (const row of rows) {
        const account = cleanAccount(row, sources);
        if (account !== null) accounts.push(account);
      }
      return { accounts, skipped: rows.length - accounts.length };
    },
    async put(...accounts) {
      const clean = accounts.map(copy);
      await db.tx([STORE], 'readwrite', async (t) => {
        for (const account of clean) await t.put(STORE, account);
      });
    },
    delete: (id) => db.delete(STORE, id),
    clear: () => db.clear(STORE),
  };
}
