// The import file, taken in (US-41 AC2; 03 §5.4, §4.2). All of it or nothing:
// 1. The file is read and checked whole before anything is written: its size, its format and
//    version, every record against the schema (core/schemas/backup.ts), every account by the login
//    form's own checks (the server's address, the user name, the password).
// 2. What is slow or can't join a transaction comes next, in the queue of account changes: which
//    accounts are here already, then the new ones' secrets in the SecretStore.
// 3. One transaction reads what is here, merges (backup-merge.ts) and writes. IndexedDB closes a
//    transaction as soon as nothing is pending, so nothing else is awaited inside. When it fails,
//    the new secrets are taken out again: every store is as it was.
// Then the open screens hear of it: the library's own signal, and each changed setting's owner.
// Logs carry codes, counts and field paths, never a value of the file.
import type * as v from 'valibot';
import {
  accountIdFromBytes,
  type Account,
  type AccountId,
  type CategoryPref,
  type Favourite,
  type ItemPrefs,
  type ItemSnapshot,
  type LibraryKey,
  type Progress,
  type SourcePrefs,
} from '../../domain/index.ts';
import type { DbTx } from '../../ports/index.ts';
import {
  BACKUP_FORMAT,
  BACKUP_MAX_BYTES,
  BACKUP_ROWS,
  BACKUP_VERSION,
  BackupFileSchema,
  BackupSettingSchema,
  parseWith,
  type BackupAccount,
  type BackupFile,
} from '../../schemas/index.ts';
import { UNCHECKED, cleanAccount } from '../accounts/records.ts';
import { cleanNickname, failAs } from '../accounts/rules.ts';
import { ACCOUNT_SOURCES } from '../accounts/sources.ts';
import type { AccountDraft, JoinedAccount } from '../accounts/types.ts';
import { draftFrom, identityOf, serverOf } from '../handoff/same-account.ts';
import {
  fileDates,
  mergeCategoryPref,
  mergeFavourite,
  mergeItemPrefs,
  mergeProgress,
  mergeSourcePrefs,
  sameValue,
  type FileDates,
} from './backup-merge.ts';
import { pictureCheck } from './backup-pictures.ts';
import { inSlices, readRows, type EachRow } from './backup-rows.ts';
import type {
  BackupInput,
  BackupServiceDeps,
  ImportOutcome,
  ImportRefusal,
  ImportReport,
} from './backup-types.ts';
import { LIBRARY_STORES } from './library-db.ts';
import type { ImportedRecords } from './library-repository.ts';
import { isRecord } from './records.ts';

const S = LIBRARY_STORES;
const WRITES_AT_ONCE = 100;
const noop = (): void => undefined;

/** An account of the file that passed the login form's checks. */
interface FileAccount {
  readonly draft: AccountDraft;
  readonly nickname: string;
  readonly identity: string;
  readonly libraryKey: LibraryKey | undefined;
}

/** A setting of the file this build knows, its value one its owner takes. */
interface FileSetting {
  readonly key: string;
  readonly value: unknown;
  readonly updatedAt: number;
}

class Refused extends Error {
  readonly why: ImportRefusal;
  /** The paths of the fields that are wrong, for the log. */
  readonly fields: readonly string[];
  constructor(why: ImportRefusal, fields: readonly string[] = []) {
    super(why);
    this.why = why;
    this.fields = fields;
  }
}

/** The text as a version 1 file, every record read; throws {@link Refused}. */
async function readFile(text: string, each: EachRow): Promise<BackupFile> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    // Cut short on its way, or not JSON at all: its first words say which.
    throw new Refused(text.startsWith(`{"format":"${BACKUP_FORMAT}"`) ? 'damaged' : 'not-salon');
  }
  if (!isRecord(raw) || raw.format !== BACKUP_FORMAT) throw new Refused('not-salon');
  if (typeof raw.schemaVersion === 'number' && raw.schemaVersion > BACKUP_VERSION) {
    throw new Refused('newer');
  }
  const parsed = parseWith(BackupFileSchema, raw);
  if (!parsed.ok) throw new Refused('damaged', parsed.error);
  const file = parsed.value;
  const read = <T>(
    list: keyof typeof BACKUP_ROWS,
    schema: v.GenericSchema<unknown, T | null>,
  ): Promise<T[]> =>
    readRows(each, schema, file[list], (index, fields) => {
      throw new Refused(
        'damaged',
        fields.map((field) => `${list}.${String(index)}.${field}`),
      );
    });
  return {
    ...file,
    favourites: await read('favourites', BACKUP_ROWS.favourites),
    progress: await read('progress', BACKUP_ROWS.progress),
    categoryPrefs: await read('categoryPrefs', BACKUP_ROWS.categoryPrefs),
    sourcePrefs: await read('sourcePrefs', BACKUP_ROWS.sourcePrefs),
    itemPrefs: await read('itemPrefs', BACKUP_ROWS.itemPrefs),
  };
}

/** `rows` without the pictures that hold one of the household's credentials. */
async function withSafePictures<T extends { readonly snapshot: ItemSnapshot }>(
  each: EachRow,
  rows: readonly T[],
  check: (snapshot: ItemSnapshot) => ItemSnapshot,
): Promise<T[]> {
  const out: T[] = [];
  await each(rows, (row) => out.push({ ...row, snapshot: check(row.snapshot) }));
  return out;
}

function readAccount(account: BackupAccount, deps: BackupServiceDeps): FileAccount {
  const draft = draftFrom(deps.accounts, account);
  const nickname = cleanNickname(account.nickname);
  const server = draft === null ? null : serverOf(draft);
  const identity = server === null ? null : identityOf(server, draft?.secrets.username);
  if (draft === null || nickname === null || identity === null) {
    throw new Refused('damaged', ['accounts']);
  }
  return { draft, nickname, identity, libraryKey: account.libraryKey };
}

/** The file's settings, looked up by the names this build knows, never by the file's. */
function readSettings(file: BackupFile, deps: BackupServiceDeps): readonly FileSetting[] {
  return deps.settings.flatMap(({ key, read }) => {
    if (!Object.prototype.hasOwnProperty.call(file.settings, key)) return [];
    const parsed = parseWith(BackupSettingSchema, file.settings[key]);
    const value = parsed.ok ? read(parsed.value.value) : undefined;
    return parsed.ok && value !== undefined
      ? [{ key, value, updatedAt: parsed.value.updatedAt }]
      : [];
  });
}

/** What the file's accounts are to the ones here. */
interface AccountPlan {
  readonly added: readonly JoinedAccount[];
  readonly same: number;
  readonly otherPassword: readonly AccountId[];
}

/** In the queue of account changes, so the list doesn't move meanwhile. */
async function planAccounts(
  wanted: readonly FileAccount[],
  deps: BackupServiceDeps,
): Promise<AccountPlan> {
  const views = wanted.length === 0 ? [] : deps.session.accounts.get();
  const here = new Map<string, { readonly id: AccountId; readonly password?: string }>();
  for (const { id } of views) {
    const saved = deps.account(id);
    const { username, password } = (await deps.secrets.get(id)) ?? {};
    const identity = saved === undefined ? null : identityOf(saved.sourceKey, username);
    if (identity === null || here.has(identity)) continue;
    here.set(identity, password === undefined ? { id } : { id, password });
  }
  const added: JoinedAccount[] = [];
  const otherPassword: AccountId[] = [];
  let same = 0;
  let order = Math.max(-1, ...views.map((view) => view.order));
  const now = deps.clock.now();
  for (const { draft, nickname, identity, libraryKey } of wanted) {
    const known = here.get(identity);
    if (known !== undefined) {
      if (known.password === draft.secrets.password) same += 1;
      else otherPassword.push(known.id);
      continue;
    }
    order += 1;
    const id = accountIdFromBytes(deps.randomBytes());
    const account = cleanAccount(
      {
        id,
        sourceType: draft.sourceType,
        nickname,
        config: draft.config,
        libraryKey,
        order,
        isActive: false,
        // Nobody has asked the provider yet: checked at its first use, as after "Save anyway".
        status: UNCHECKED,
        createdAt: now,
        updatedAt: now,
      },
      ACCOUNT_SOURCES,
    );
    // The draft passed the same parser: a record that doesn't read back is a bug.
    if (account === null) throw new TypeError('not an account record');
    added.push({ account, secrets: draft.secrets });
    here.set(identity, { id, password: draft.secrets.password ?? '' });
  }
  return { added, same, otherPassword };
}

type Counts = Pick<ImportReport, 'favourites' | 'progress' | 'choices' | 'settings'>;

/**
 * The transaction's body: every read, then the merge, then every write. It may run a second time
 * (a full disk, once the cache made room), so it starts from zero.
 */
async function writeAll(
  t: DbTx,
  file: BackupFile,
  settings: readonly FileSetting[],
  accounts: readonly Account[],
  dates: FileDates,
): Promise<{ readonly result: Counts; readonly stored: readonly ImportedRecords[] }> {
  const [favourites, progress, ticks, sources, items, kept] = await Promise.all([
    t.query<Favourite>(S.favourites),
    t.query<Progress>(S.progress),
    t.query<CategoryPref>(S.categoryPrefs),
    t.query<SourcePrefs>(S.sourcePrefs),
    t.query<ItemPrefs>(S.itemPrefs),
    t.query<FileSetting>(S.settings),
  ]);

  const writes: { readonly store: string; readonly value: unknown }[] = [];
  /** Merges each of the file's records with the one of its key, a second one of the file's too. */
  function merge<T, F>(
    store: string,
    here: readonly T[],
    keyOf: (record: T | F) => string,
    records: readonly F[],
    rule: (here: T | undefined, record: F, dates: FileDates) => T | null,
    wrote: (record: T, before: T | undefined) => void = noop,
  ): number {
    const byKey = new Map(here.map((record) => [keyOf(record), record]));
    const changed = new Map<string, T>();
    for (const record of records) {
      const key = keyOf(record);
      const next = rule(changed.get(key) ?? byKey.get(key), record, dates);
      if (next !== null) changed.set(key, next);
    }
    for (const [key, value] of changed) {
      writes.push({ store, value });
      wrote(value, byKey.get(key));
    }
    return changed.size;
  }

  const stored = new Map<LibraryKey, { favourites: Favourite[]; progress: Progress[] }>();
  const of = (libraryKey: LibraryKey) => {
    const known = stored.get(libraryKey) ?? { favourites: [], progress: [] };
    stored.set(libraryKey, known);
    return known;
  };
  const byItem = ({ itemKey }: { readonly itemKey: string }): string => itemKey;

  const starred = merge(
    S.favourites,
    favourites,
    byItem,
    file.favourites,
    mergeFavourite,
    (favourite) => of(favourite.libraryKey).favourites.push(favourite),
  );
  let updated = 0;
  let watched = 0;
  const positions = merge(
    S.progress,
    progress,
    byItem,
    file.progress,
    mergeProgress,
    (position, before) => {
      of(position.libraryKey).progress.push(position);
      if (before !== undefined && before.deletedAt === undefined) updated += 1;
      if (position.watched) watched += 1;
    },
  );
  const choices =
    merge(
      S.categoryPrefs,
      ticks,
      ({ libraryKey, kind, categoryId }) => `${libraryKey}|${kind}|${categoryId}`,
      file.categoryPrefs,
      mergeCategoryPref,
      (tick) => of(tick.libraryKey),
    ) +
    merge(
      S.sourcePrefs,
      sources,
      ({ libraryKey }) => libraryKey,
      file.sourcePrefs,
      mergeSourcePrefs,
      (prefs) => of(prefs.libraryKey),
    ) +
    merge(S.itemPrefs, items, byItem, file.itemPrefs, mergeItemPrefs);
  const changedSettings: string[] = [];
  merge(
    S.settings,
    kept,
    ({ key }) => key,
    settings,
    (here, setting, { at, beats }) => {
      if (here === undefined) return { ...setting, updatedAt: at(setting.updatedAt) };
      if (sameValue(here.value, setting.value)) return null;
      return beats(setting.updatedAt, here.updatedAt) ? setting : null;
    },
    ({ key }) => changedSettings.push(key),
  );
  for (const value of accounts) writes.push({ store: S.accounts, value });

  // A few at a time, so that the page draws between them; the transaction stays open all along.
  for (let from = 0; from < writes.length; from += WRITES_AT_ONCE) {
    const some = writes.slice(from, from + WRITES_AT_ONCE);
    await Promise.all(some.map(({ store, value }) => t.put(store, value)));
  }
  return {
    result: {
      favourites: starred,
      progress: { added: positions - updated, updated, watched },
      choices,
      settings: changedSettings,
    },
    stored: [...stored].map(([libraryKey, records]) => ({ libraryKey, ...records })),
  };
}

/** The file's records on servers no saved account is on. */
function waitingIn(file: BackupFile, here: ReadonlySet<LibraryKey>): ImportReport['waiting'] {
  const isAway = ({ libraryKey }: { readonly libraryKey: LibraryKey }): boolean =>
    !here.has(libraryKey);
  const favourites = file.favourites.filter(isAway);
  const progress = file.progress.filter(isAway);
  const servers = new Set([...favourites, ...progress].map(({ libraryKey }) => libraryKey));
  return { servers: servers.size, favourites: favourites.length, progress: progress.length };
}

/** Everything but the reading: the accounts, the transaction, and who hears of it. */
async function commit(
  file: BackupFile,
  wanted: readonly FileAccount[],
  each: EachRow,
  deps: BackupServiceDeps,
): Promise<ImportReport> {
  const { clock, log, secrets } = deps;
  const settings = readSettings(file, deps);
  await deps.flush();
  const dates = fileDates(file.exportedAt, clock.now());

  const { result, opened, openError } = await deps.accounts.join(async () => {
    const { added, same, otherPassword } = await planAccounts(wanted, deps);
    const here = deps.session.accounts.get().map(({ id }) => id);
    const known = await Promise.all(here.map((id) => secrets.get(id)));
    const check = pictureCheck([...known, ...wanted.map(({ draft }) => draft.secrets)]);
    const checked: BackupFile = {
      ...file,
      favourites: await withSafePictures(each, file.favourites, check),
      progress: await withSafePictures(each, file.progress, check),
    };
    const accounts = added.map(({ account }) => account);
    let counts: Counts;
    try {
      for (const { account, secrets: own } of added) await secrets.set(account.id, own);
      counts = await deps.library.runImport((t) => writeAll(t, checked, settings, accounts, dates));
    } catch (caught) {
      for (const { id } of accounts) await secrets.delete(id).catch(noop);
      throw caught;
    }
    const libraries = new Set(
      [...here.map(deps.account), ...accounts].flatMap((one) => (one ? [one.libraryKey] : [])),
    );
    return {
      added,
      result: {
        ...counts,
        waiting: waitingIn(file, libraries),
        accounts: { added: accounts.map(({ id }) => id), same, otherPassword },
      },
    };
  });

  const changed = deps.settings.filter(({ key }) => result.settings.includes(key));
  await Promise.all(changed.map((setting) => setting.changed())).catch((caught: unknown) => {
    // Stored all the same: the next start reads it.
    log.warn('import: a setting was not read again', { code: failAs(caught, 'import').error.code });
  });
  return {
    ...result,
    accounts: { ...result.accounts, opened, openError },
    clocksApart: dates.apart,
  };
}

async function take(input: BackupInput, deps: BackupServiceDeps): Promise<ImportReport> {
  if (input.size > BACKUP_MAX_BYTES) throw new Refused('too-large');
  const text = await input.text();
  // UTF-8 never has fewer bytes than the text has characters.
  if (text.length > BACKUP_MAX_BYTES) throw new Refused('too-large');
  const each = inSlices(deps.clock);
  const file = await readFile(text, each);
  const wanted = file.accounts.map((account) => readAccount(account, deps));
  return commit(file, wanted, each, deps);
}

export async function importBackup(
  input: BackupInput,
  deps: BackupServiceDeps,
): Promise<ImportOutcome> {
  const { log } = deps;
  try {
    const report = await take(input, deps);
    log.info('import: done', {
      favourites: report.favourites,
      added: report.progress.added,
      updated: report.progress.updated,
      choices: report.choices,
      settings: report.settings.length,
      accounts: report.accounts.added.length,
      clocksApart: report.clocksApart,
    });
    return { kind: 'imported', report };
  } catch (caught) {
    if (caught instanceof Refused) {
      const { why, fields } = caught;
      log.warn('import: the file was refused', { why, fields: fields.slice(0, 5).join(', ') });
      return { kind: 'refused', why };
    }
    const { error } = failAs(caught, 'import');
    log.warn('import: failed, nothing changed', { code: error.code });
    return { kind: 'failed', error };
  }
}
