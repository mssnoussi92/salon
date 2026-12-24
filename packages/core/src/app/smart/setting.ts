// The setting `smart.categories` of this device (US-64; DESIGN.md §8; 03 §5.2 `Setting`): the smart
// categories that the household made, the presets it hid, the rows of Home. Main thread; its schema
// brings Valibot, so it goes in the lazy chunks that need it, never into the first download.
//
// - One schema reads the store and a backup file (US-41), whoever wrote them: what this build can't
//   read goes alone, the rest stays. Reading writes nothing, so after a return to a newer Salon all
//   of it is there again. A change writes the setting as this build reads it.
// - What the household made is nowhere else: a change made after a failed read never replaces what
//   that read didn't show.
// - It says what a household watches: logs carry codes only.
import { fail, toAppError, type SmartCategories } from '../../domain/index.ts';
import { writable, type Clock, type Db, type Logger } from '../../ports/index.ts';
import { parseWith, SmartCategoriesSchema } from '../../schemas/index.ts';
import { failAs } from '../accounts/rules.ts';
import type { LIBRARY_STORES } from '../library/library-db.ts';
import type { SmartSetting } from './types.ts';

/** The `Setting` record's key, in the store and in a backup file. */
export const SMART_CATEGORIES_SETTING = 'smart.categories';

/** A device `Setting` record (03 §5.2). */
interface SettingRecord {
  readonly key: string;
  readonly value: unknown;
  readonly updatedAt: number;
}

/** salon-library's `settings` store, checked by its type only (as ../sources/accounts-view.ts does). */
const SETTINGS_STORE: typeof LIBRARY_STORES.settings = 'settings';

/** What this build can read of a stored value or a file's (`PortableSetting.read`). */
export function readSmartCategories(value: unknown): SmartCategories | undefined {
  const read = parseWith(SmartCategoriesSchema, value);
  return read.ok ? read.value : undefined;
}

export interface SmartSettingDeps {
  /** `salon-library`, open. */
  readonly db: Pick<Db, 'get' | 'put'>;
  /** `now()` stamps the record's `updatedAt`. */
  readonly clock: Pick<Clock, 'now'>;
  readonly log: Logger;
}

export function createSmartSetting({ db, clock, log }: SmartSettingDeps): SmartSetting {
  const value = writable<SmartCategories>({ own: [], hidden: [] });
  /** What the device keeps, as far as this page knows: a failed write goes back to it. */
  let kept = value.get();
  /** Counts the changes: a read, or an older write that fails, never replaces a newer one. */
  let changes = 0;
  /** The writes, one after another, in the order they were made. */
  let saving: Promise<void> = Promise.resolve();
  /** A read has failed: more may be stored than `kept` says, so a change is compared with it first. */
  let isUnsure = false;
  /** The changes up to this one were made from something else than what is stored: not written. */
  let outdated = 0;

  const stored = async (): Promise<SmartCategories | undefined> => {
    const record = await db.get<SettingRecord>(SETTINGS_STORE, SMART_CATEGORIES_SETTING);
    return readSmartCategories(record?.value);
  };

  async function compare(): Promise<void> {
    const found = await stored();
    if (found === undefined || JSON.stringify(found) === JSON.stringify(kept)) return;
    kept = found;
    outdated = changes;
    // At once: the next change may be made while another refused one still reads.
    value.set(found);
  }

  return {
    value,

    save(next) {
      const read = readSmartCategories(next);
      // A 21st, or a name too long: the next start would not find it.
      if (read === undefined || read.own.length < next.own.length) {
        return Promise.reject(fail('UNKNOWN', 'save-settings', { details: 'over the limits' }));
      }
      changes += 1;
      const mine = changes;
      value.set(read);
      const record: SettingRecord = {
        key: SMART_CATEGORIES_SETTING,
        value: read,
        updatedAt: clock.now(),
      };
      const write = saving.then(async () => {
        if (isUnsure) await compare();
        if (mine <= outdated) throw fail('UNKNOWN', 'save-settings', { details: 'read late' });
        await db.put<SettingRecord>(SETTINGS_STORE, record);
        kept = read;
      });
      saving = write.catch(() => undefined);
      return write.catch((caught: unknown) => {
        const failure = failAs(caught, 'save-settings');
        log.warn('smart categories: the setting was not saved', { code: failure.error.code });
        if (mine === changes) value.set(kept);
        throw failure;
      });
    },

    async load() {
      const before = changes;
      await saving;
      try {
        const read = await stored();
        if (before !== changes || read === undefined) return;
        kept = read;
        value.set(read);
      } catch (caught) {
        isUnsure = true;
        log.warn('smart categories: the setting was not read', {
          code: toAppError(caught, 'load-library').code,
        });
      }
    },
  };
}
