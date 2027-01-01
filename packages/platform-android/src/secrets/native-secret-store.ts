// The SecretStore of the Android app (AND-03b; ports/secrets.ts; ADR-0021 §10): the app keeps each
// account's login, encrypted with a key of Android's Keystore, and the page's own database holds only the
// `accountId`.
//
// - Nothing kept is `undefined`. Something kept that Android can't read (its key is gone, a Keystore error)
//   REJECTS, STORAGE_LOST: the two aren't the same, because that login may come back at the next start,
//   and the person who types it again replaces it.
// - A build from before this one wrote the logins in `salon-library`, plain. `moveLogins` takes them over
//   at the start. Until it has, the plain one is the one in use: only an older build writes it, so it is
//   the newer of the two.
// - Nothing is ever written there again, whatever the app answers.
import {
  LIBRARY_STORES,
  createLibrarySecretStore,
  type LibrarySecretStoreDeps,
} from '@salon/core/app';
import {
  fail,
  type AccountId,
  type ErrorCode,
  type OperationId,
  type SourceSecrets,
} from '@salon/core/domain';
import type { Db, Logger, SecretStore } from '@salon/core/ports';
import { NativeRefused, type NativeBridge } from '../bridge/index.ts';

/** `db` is `salon-library`, where an older build left logins. */
export interface NativeSecretStoreDeps extends LibrarySecretStoreDeps {
  readonly bridge: Pick<NativeBridge, 'ask'>;
}

/** A refusal of the app's, as the error of `op`: its code is no secret. */
async function asked<T>(answer: Promise<T>, code: ErrorCode, op: OperationId): Promise<T> {
  try {
    return await answer;
  } catch (caught) {
    throw fail(code, op, caught instanceof NativeRefused ? { details: caught.message } : {});
  }
}

/** The app's alone. */
function keystore(bridge: Pick<NativeBridge, 'ask'>): SecretStore {
  return {
    protection: 'os-keystore',
    async get(account) {
      const answer = bridge.ask({ type: 'secrets.get', account });
      return (await asked(answer, 'STORAGE_LOST', 'load-library')).secrets ?? undefined;
    },
    async set(account, secrets) {
      await asked(bridge.ask({ type: 'secrets.set', account, secrets }), 'UNKNOWN', 'save-library');
    },
    async delete(account) {
      await asked(bridge.ask({ type: 'secrets.delete', account }), 'UNKNOWN', 'save-library');
    },
    async clear() {
      await asked(bridge.ask({ type: 'secrets.clear' }), 'UNKNOWN', 'save-library');
    },
  };
}

export function createNativeSecretStore(deps: NativeSecretStoreDeps): SecretStore {
  const app = keystore(deps.bridge);
  const plain = createLibrarySecretStore({ db: deps.db });
  return {
    protection: 'os-keystore',
    get: async (id) => (await plain.get(id)) ?? (await app.get(id)),
    async set(id, secrets) {
      await app.set(id, secrets);
      await plain.delete(id);
    },
    async delete(id) {
      await app.delete(id);
      await plain.delete(id);
    },
    async clear() {
      await app.clear();
      await plain.clear();
    },
  };
}

const FIELDS = ['username', 'password', 'mac', 'token'] as const;
const same = (a: SourceSecrets, b: SourceSecrets | undefined): boolean =>
  b !== undefined && FIELDS.every((field) => a[field] === b[field]);

/**
 * The logins an older build left in `salon-library`, moved one by one: written in the Keystore, read back
 * and compared, and only then removed from the database. Before the page reads any. Never rejects: one that
 * didn't move stays where it was, is used from there, and is tried again at the next start.
 */
export async function moveLogins(
  deps: NativeSecretStoreDeps & { readonly db: Db; readonly log: Logger },
): Promise<void> {
  const { bridge, db, log } = deps;
  const app = keystore(bridge);
  const plain = createLibrarySecretStore({ db });
  let moved = 0;
  let left = 0;
  try {
    const rows = await db.query<{ readonly accountId: AccountId }>(LIBRARY_STORES.secrets);
    for (const { accountId } of rows) {
      try {
        const login = (await plain.get(accountId)) ?? {};
        await app.set(accountId, login);
        if (!same(login, await app.get(accountId))) throw new Error('not the same');
        await plain.delete(accountId);
        moved += 1;
      } catch {
        left += 1;
      }
    }
  } catch {
    log.warn('logins: the library could not be read');
  }
  if (moved + left > 0) log.info('logins: moved to the Keystore', { moved, left });
}
