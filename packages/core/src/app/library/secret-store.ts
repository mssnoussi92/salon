// The web SecretStore (CORE-08; frozen in ports/secrets.ts; ADR-0007 §6; 03 §5.6; ACC-15, US-10):
// the `secrets` store of `salon-library`, for the app's origin. No in-page encryption: without
// `crypto.subtle` (AGENTS.md rule 6) the key would sit next to the data (PRD S2); the protection
// is the browser's origin isolation and the device's lock. The webOS packaged app (Later) uses it
// as is; a later APK puts a Keystore SecretStore in its Platform instead.
//
// Secrets are account scope: a record is `{ accountId, secrets }` and nothing else, never in a
// library record (US-08 AC5). Only the four SourceSecrets fields are copied, as strings. The store
// can't join a Db.tx (a Keystore never could): AccountService orders its writes (03 §4.2).
// Rejections are the Db adapter's AppFailures (`load-library`, `save-library`); the caller re-wraps
// them with its own op (`save-account`, `replace-account`, `remove-all-accounts`). It never logs.
import type { AccountId, SourceSecrets } from '../../domain/index.ts';
import type { Db, SecretStore } from '../../ports/index.ts';
import { LIBRARY_STORES } from './library-db.ts';
import { isRecord } from './records.ts';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

const FIELDS = ['username', 'password', 'mac', 'token'] as const;

interface SecretRecord {
  readonly accountId: AccountId;
  readonly secrets: SourceSecrets;
}

export interface LibrarySecretStoreDeps {
  /**
   * `salon-library`, or the promise of it: the Platform is assembled before the library opens
   * (03 §3.4.10). Calls made before it opens wait; if it fails to open, they reject as it did.
   */
  readonly db: Db | Promise<Db>;
}

/** The known fields that are strings, and nothing else. */
function copySecrets(value: unknown): SourceSecrets {
  const out: Mutable<SourceSecrets> = {};
  if (!isRecord(value)) return out;
  for (const field of FIELDS) {
    const text = value[field];
    if (typeof text === 'string') out[field] = text;
  }
  return out;
}

export function createLibrarySecretStore(deps: LibrarySecretStoreDeps): SecretStore {
  const ready = Promise.resolve(deps.db);
  // The opener reports a failed open; each call here rejects with it again.
  ready.catch(() => undefined);
  const store = LIBRARY_STORES.secrets;
  return {
    protection: 'origin-storage',
    async get(id) {
      const record = await (await ready).get<unknown>(store, id);
      return isRecord(record) ? copySecrets(record.secrets) : undefined;
    },
    async set(id, secrets) {
      await (
        await ready
      ).put<SecretRecord>(store, { accountId: id, secrets: copySecrets(secrets) });
    },
    async delete(id) {
      await (await ready).delete(store, id);
    },
    async clear() {
      await (await ready).clear(store);
    },
  };
}
