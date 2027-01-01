// What the app's copy of the library holds (AND-03b; ADR-0021 §2; docs/briefs/AND-03b.md §3): the file of
// Export library (US-41), so a build that knows nothing of this copy can import it, with two things more:
// - every device setting, not only those a person takes to another device: this copy never leaves its own;
// - `appAccounts`: the accounts' records without their logins, status and search index. A login in the
//   Keystore is found by its account's id, so without them the logins would be there and lost.
// NO LOGIN. A picture's address or a setting that holds one is left out, as in the exported file, and when
// a login can't be read, so that nothing can be checked against it, every picture's address is.
import {
  LIBRARY_STORES,
  createBackupService,
  createLibraryRepository,
  createRedactor,
  identityOf,
  type BackupService,
} from '@salon/core/app';
import {
  splitSourceKey,
  type AccountId,
  type SourceKey,
  type SourceSecrets,
} from '@salon/core/domain';
import type { Clock, Db, Logger, SecretStore } from '@salon/core/ports';

const S = LIBRARY_STORES;
const ACCOUNTS = 'appAccounts';

/** In the library's `meta`: this library and the app's copy have met, and from then on it is the newer. */
export const MET = { key: 'appCopy', value: 1 } as const;

export interface CopyParts {
  readonly db: Db;
  readonly secrets: SecretStore;
  readonly clock: Clock;
  readonly log: Logger;
  readonly buildId: string;
}

type Row = Readonly<Record<string, unknown>>;
const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const rowsOf = async (db: Db, store: string): Promise<readonly Row[]> =>
  (await db.query<unknown>(store)).filter(isRow);

/** Core's Export and Import, over the database alone: no service of the app exists yet. */
function exchange(
  parts: CopyParts,
  settings: readonly string[],
  read: (value: unknown) => unknown,
  logins: ReadonlyMap<AccountId, SourceSecrets>,
): BackupService {
  const { db, clock, log, buildId } = parts;
  return createBackupService({
    db,
    clock,
    log,
    buildId,
    library: createLibraryRepository({ db, clock, log }),
    settings: settings.map((key) => ({ key, read, changed: () => Promise.resolve() })),
    session: { accounts: { get: () => [...logins.keys()].map((id) => ({ id, order: 0 })) } },
    secrets: { ...parts.secrets, get: (id) => Promise.resolve(logins.get(id)) },
    account: () => undefined,
    flush: () => Promise.resolve(),
    randomBytes: () => new Uint8Array(16),
    // The file's own accounts come with their passwords, and this one has none of them.
    accounts: {
      draft: () => ({ ok: false, error: [] }),
      join: async (write) => ({
        result: (await write()).result,
        opened: null,
        openError: null,
      }),
    },
  });
}

const PICTURES = ['image', 'backdrop'];
const withoutPictures = (text: string): string =>
  JSON.stringify(JSON.parse(text), (key, value: unknown) =>
    PICTURES.includes(key) ? undefined : value,
  );

/** The copy, as text. Rejects when the library can't be read. */
export async function makeCopy(parts: CopyParts): Promise<string> {
  const { db, secrets } = parts;
  const accounts = await rowsOf(db, S.accounts);
  const logins = new Map<AccountId, SourceSecrets>();
  for (const { id } of accounts) {
    const login = await secrets.get(id as AccountId).catch(() => undefined);
    if (login !== undefined) logins.set(id as AccountId, login);
  }
  const allRead = logins.size === accounts.length;
  const redactor = createRedactor();
  redactor.setSecrets([...logins.values()].flatMap((login) => Object.values(login) as string[]));
  const isSafe = (value: unknown): boolean => {
    // "undefined" when there is none.
    const text = String(JSON.stringify(value));
    return redactor.redact(text) === text && (allRead || !text.includes('://'));
  };

  const keys = (await rowsOf(db, S.settings)).map(({ key }) => String(key));
  const safe = (value: unknown): unknown => (isSafe(value) ? value : undefined);
  const { text } = await exchange(parts, keys, safe, logins).exportFile();

  const records = accounts.map((account) => {
    const { id, sourceType, config, sourceKey, libraryKey, order, isActive } = account;
    const { nickname, createdAt, updatedAt } = account;
    return {
      ...{ id, sourceType, config, sourceKey, libraryKey, order, isActive, createdAt, updatedAt },
      // A person may have named the account after its user name.
      nickname:
        allRead && isSafe(nickname) ? nickname : (splitSourceKey(String(sourceKey))?.host ?? ''),
    };
  });
  const whole = `${text.slice(0, -1)},"${ACCOUNTS}":${JSON.stringify(records)}}`;
  return allRead ? whole : withoutPictures(whole);
}

/** The same server and user name is the same account (CORE-17); null when nobody can tell. */
const whose = (account: Row, login: SourceSecrets | undefined): string | null =>
  identityOf(account.sourceKey as SourceKey, login?.username);

/**
 * The accounts of the copy that aren't here. Each keeps its id, by which its login is found. Not one that
 * the person removed since (its login is gone), nor one that was typed again meanwhile, whose older login
 * nobody needs any more: `again`. One whose login can't be read comes back, to be typed again.
 */
async function accountsToBring(
  { db, secrets }: CopyParts,
  kept: readonly Row[],
): Promise<{ readonly back: readonly Row[]; readonly again: readonly AccountId[] }> {
  const here = await rowsOf(db, S.accounts);
  const known = new Set<string | null>();
  for (const account of here) {
    const login = await secrets.get(account.id as AccountId).catch(() => undefined);
    known.add(account.id as string).add(whose(account, login));
  }
  known.delete(null);
  const back: Row[] = [];
  const again: AccountId[] = [];
  for (const account of kept) {
    const id = account.id as AccountId;
    if (known.has(id)) continue;
    const login = await secrets.get(id).catch(() => 'unreadable' as const);
    if (login === undefined) continue;
    if (login !== 'unreadable' && known.has(whose(account, login))) again.push(id);
    else back.push(account);
  }
  if (here.length === 0) return { back, again };
  // After those that are here, and the one in use stays the one in use.
  const last = Math.max(...here.map(({ order }) => Number(order)));
  return {
    back: back.map((account, i) => ({ ...account, order: last + 1 + i, isActive: false })),
    again,
  };
}

/**
 * The copy put into a library that hasn't met it, and the mark that it now has. It is merged as an import
 * is: a gap is filled, the newer of two records wins, nothing is removed. Returns how many accounts came
 * back. Rejects when it can't be read or written: then the mark isn't there, and the next start tries again.
 */
export async function restoreCopy(parts: CopyParts, text: string): Promise<number> {
  const { db, secrets } = parts;
  const { [ACCOUNTS]: kept, ...file } = Object(JSON.parse(text)) as Row;
  const settings = isRow(file.settings) ? Object.keys(file.settings) : [];
  const body = JSON.stringify(file);
  const outcome = await exchange(parts, settings, (value) => value, new Map()).importFile({
    size: body.length,
    text: () => Promise.resolve(body),
  });
  if (outcome.kind !== 'imported') throw new Error(`the copy was ${outcome.kind}`);

  const accounts = Array.isArray(kept) ? kept.filter(isRow) : [];
  const { back, again } = await accountsToBring(parts, accounts);
  await db.tx([S.accounts, S.meta], 'readwrite', async (t) => {
    for (const account of back) await t.put(S.accounts, account);
    await t.put(S.meta, MET);
  });
  for (const id of again) await secrets.delete(id).catch(() => undefined);
  return back.length;
}
