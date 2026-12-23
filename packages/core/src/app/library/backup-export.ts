// The export file, written (US-41 AC1; 03 §5.4). Everything is read in one transaction, and each
// record goes through the schema its import uses, so a file written here is never refused there: a
// stored record that doesn't pass is left out, and the log says how many.
// - No user name or password without `accounts`: the keys name the provider's server only, and a
//   picture whose address holds a credential of any saved account stays out (backup-pictures.ts).
//   Credentials that can't be read stop the export: the pictures could not be checked.
// - At most 5 MB, the size an import takes. What goes in first is what costs most to lose: accounts,
//   choices, favourites, then the positions from the newest; pictures last, with the room left.
import type { AccountId, ItemSnapshot, SourceSecrets } from '../../domain/index.ts';
import {
  BACKUP_FORMAT,
  BACKUP_MAX_ACCOUNTS,
  BACKUP_MAX_BYTES,
  BACKUP_MAX_RECORDS,
  BACKUP_ROWS,
  BACKUP_VERSION,
  BackupSettingSchema,
  parseWith,
} from '../../schemas/index.ts';
import { draftFrom } from '../handoff/same-account.ts';
import { pictureCheck, withoutPictures } from './backup-pictures.ts';
import { inSlices, readRows, type EachRow } from './backup-rows.ts';
import type { BackupExport, BackupServiceDeps } from './backup-types.ts';
import { LIBRARY_STORES } from './library-db.ts';
import { isRecord } from './records.ts';

const S = LIBRARY_STORES;

/** The bytes of `text` in UTF-8 (the core has no TextEncoder). */
export function utf8Length(text: string): number {
  let bytes = text.length;
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    if (unit < 0x80) continue;
    // Each half of a pair is two of its four bytes.
    bytes += unit < 0x800 || (unit >= 0xd800 && unit <= 0xdfff) ? 1 : 2;
  }
  return bytes;
}

/** What `value` takes in the file, its comma included. */
const sizeOf = (value: unknown): number => utf8Length(JSON.stringify(value)) + 1;

/** The room left in the file. */
interface Room {
  /** The first of `rows` that fit, and how many don't. */
  take<T>(rows: readonly T[]): Promise<{ readonly kept: readonly T[]; readonly left: number }>;
  /** Whether `bytes` more fit; they are taken when they do. */
  fits(bytes: number): boolean;
}

function roomOf(bytes: number, each: EachRow): Room {
  let left = bytes;
  const fits = (size: number): boolean => {
    if (size > left) return false;
    left -= size;
    return true;
  };
  return {
    fits,
    async take(rows) {
      let count = 0;
      await each(rows, (row, index) => {
        if (count === index && count < BACKUP_MAX_RECORDS && fits(sizeOf(row))) count += 1;
      });
      return { kept: rows.slice(0, count), left: rows.length - count };
    },
  };
}

/** The saved accounts' secrets, in the household's order. */
async function savedSecrets(
  deps: BackupServiceDeps,
): Promise<ReadonlyMap<AccountId, SourceSecrets>> {
  const found = new Map<AccountId, SourceSecrets>();
  for (const { id } of deps.session.accounts.get()) {
    const secrets = await deps.secrets.get(id);
    if (secrets !== undefined) found.set(id, secrets);
  }
  return found;
}

/** The accounts as the file has them; one without its login has nothing to bring. */
function accountsOf(deps: BackupServiceDeps, secrets: ReadonlyMap<AccountId, SourceSecrets>) {
  const { accounts, log } = deps;
  const found = [...secrets].flatMap(([id, own]) => {
    const saved = deps.account(id);
    if (saved === undefined) return [];
    const { sourceType, nickname, libraryKey } = saved;
    const draft = draftFrom(accounts, { sourceType, config: saved.config, secrets: own });
    if (draft === null) return [];
    return [{ sourceType, nickname, config: draft.config, secrets: draft.secrets, libraryKey }];
  });
  if (found.length < deps.session.accounts.get().length || found.length > BACKUP_MAX_ACCOUNTS) {
    log.warn('export: an account was left out', { written: found.length });
  }
  return found.slice(0, BACKUP_MAX_ACCOUNTS);
}

export async function exportBackup(
  deps: BackupServiceDeps,
  withAccounts: boolean,
): Promise<BackupExport> {
  const { clock, log } = deps;
  await deps.flush();
  const secrets = await savedSecrets(deps);
  const check = pictureCheck([...secrets.values()]);
  const stores = [
    S.favourites,
    S.progress,
    S.categoryPrefs,
    S.sourcePrefs,
    S.itemPrefs,
    S.settings,
  ];
  const [favouriteRows, progressRows, tickRows, sourceRows, itemRows, settingRows] =
    await deps.db.tx(stores, 'readonly', (t) =>
      Promise.all([
        t.query<unknown>(S.favourites),
        t.query<unknown>(S.progress),
        t.query<unknown>(S.categoryPrefs),
        t.query<unknown>(S.sourcePrefs),
        t.query<unknown>(S.itemPrefs),
        t.query<unknown>(S.settings),
      ]),
    );

  const each = inSlices(clock);
  let skipped = 0;
  const skip = (): void => {
    skipped += 1;
  };

  const stored = new Map(settingRows.filter(isRecord).map((row) => [row.key, row]));
  const settings: Record<string, unknown> = {};
  for (const { key, read } of deps.settings) {
    const parsed = parseWith(BackupSettingSchema, stored.get(key));
    const value = parsed.ok ? read(parsed.value.value) : undefined;
    if (parsed.ok && value !== undefined) {
      settings[key] = { value, updatedAt: parsed.value.updatedAt };
    }
  }

  const head = {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_VERSION,
    exportedAt: new Date(clock.now()).toISOString(),
    ...(deps.buildId === null ? {} : { app: { buildId: deps.buildId } }),
    settings,
    ...(withAccounts ? { accounts: accountsOf(deps, secrets) } : {}),
  };
  const lists = {
    sourcePrefs: [],
    categoryPrefs: [],
    itemPrefs: [],
    favourites: [],
    progress: [],
  };
  const room = roomOf(BACKUP_MAX_BYTES - sizeOf({ ...head, ...lists }), each);

  const sourcePrefs = await room.take(
    await readRows(each, BACKUP_ROWS.sourcePrefs, sourceRows, skip),
  );
  // What every record says, or says twice, stays out: JSON has no undefined field.
  const ticks = await readRows(each, BACKUP_ROWS.categoryPrefs, tickRows, skip);
  const categoryPrefs = await room.take(ticks.map((tick) => ({ ...tick, reason: undefined })));
  const itemPrefs = await room.take(await readRows(each, BACKUP_ROWS.itemPrefs, itemRows, skip));

  // The pictures wait for the room the records leave.
  const pictures: { readonly into: { snapshot: ItemSnapshot }; readonly from: ItemSnapshot }[] = [];
  async function takeItems<T extends { snapshot: ItemSnapshot }>(rows: readonly T[]) {
    const bare = rows.map((row) => ({ ...row, snapshot: withoutPictures(row.snapshot) }));
    const taken = await room.take(bare);
    await each(taken.kept, (into, i) => {
      const from = rows[i]?.snapshot;
      if (from !== undefined) pictures.push({ into, from: check(from) });
    });
    return taken;
  }
  const starred = await readRows(each, BACKUP_ROWS.favourites, favouriteRows, skip);
  const favourites = await takeItems(
    starred
      .sort((a, b) => a.addedAt - b.addedAt)
      .map((favourite) => ({ ...favourite, libraryKey: undefined })),
  );
  const positions = await readRows(each, BACKUP_ROWS.progress, progressRows, skip);
  const progress = await takeItems(
    positions
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((position) => ({ ...position, libraryKey: undefined })),
  );
  let picturesLeft = 0;
  for (const picture of ['image', 'backdrop'] as const) {
    await each(pictures, ({ into, from }) => {
      const address = from[picture];
      if (address === undefined) return;
      if (room.fits(sizeOf(picture) + sizeOf(address))) {
        into.snapshot = { ...into.snapshot, [picture]: address };
      } else {
        picturesLeft += 1;
      }
    });
  }

  const text = JSON.stringify({
    ...head,
    sourcePrefs: sourcePrefs.kept,
    categoryPrefs: categoryPrefs.kept,
    itemPrefs: itemPrefs.kept,
    favourites: favourites.kept,
    progress: progress.kept,
  });
  const choicesLeft = sourcePrefs.left + categoryPrefs.left + itemPrefs.left;
  const result: BackupExport = {
    text,
    bytes: utf8Length(text),
    favourites: favourites.kept.length,
    progress: progress.kept.length,
    accounts: head.accounts?.length ?? 0,
    leftOut: { favourites: favourites.left, progress: progress.left, pictures: picturesLeft },
  };
  if (skipped > 0 || choicesLeft > 0) {
    log.warn('export: records left out', { unreadable: skipped, choices: choicesLeft });
  }
  log.info('export: a file was made', {
    bytes: result.bytes,
    favourites: result.favourites,
    progress: result.progress,
    accounts: result.accounts,
  });
  return result;
}
