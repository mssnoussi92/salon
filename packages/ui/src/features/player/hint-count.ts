// How many zaps carried the live banner's key hint on this device (US-23a; 05 §0.2 item 2,
// §4.11.3: "On each device's first 10 zaps it carries a one-line key hint", for P3 and M12). The
// count is a `Setting` record in salon-library (03 §5.2: a device setting, beside the warning
// dismissals; localStorage holds only `salon.boot`, §5.3), read once when the player first opens.
// Until the answer comes, and when the library didn't open or refuses, it counts in memory: the
// hint then shows a little longer, never less. A number only: nothing about the user or the
// provider.
import { LIBRARY_STORES } from '@salon/core/app';
import type { Db } from '@salon/core/ports';

/** The zaps that carry the hint on a device (05 §4.11.3). */
export const KEY_HINT_ZAPS = 10;

/** The `Setting` record's key; its value is the number of zaps that carried the hint. */
export const KEY_HINT_SETTING = 'live.keyHintZaps';

/** Where the count is kept: salon-library's `settings` store. */
export type SettingsStore = Pick<Db, 'get' | 'put'>;

/** A `Setting` record (03 §5.2). */
interface SettingRecord {
  readonly key: string;
  readonly value: unknown;
  readonly updatedAt: number;
}

export interface KeyHintCount {
  /** Fewer than 10 zaps carried the hint: a banner shown now carries it too. */
  due(): boolean;
  /** A zap at `now` (epoch ms): true when it carries the hint, which then counts it and stores it. */
  zap(now: number): boolean;
}

const ignore = (): void => undefined;

/** A stored count, or 0 for anything else. */
const countOf = (record: SettingRecord | undefined): number => {
  const value = record?.value;
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
};

export function createKeyHintCount(settings?: SettingsStore): KeyHintCount {
  let count = 0;
  if (settings !== undefined) {
    // A zap before the answer counted from 0: the larger count wins.
    settings.get<SettingRecord>(LIBRARY_STORES.settings, KEY_HINT_SETTING).then((record) => {
      count = Math.max(count, countOf(record));
    }, ignore);
  }
  return {
    due: () => count < KEY_HINT_ZAPS,
    zap(now) {
      if (count >= KEY_HINT_ZAPS) return false;
      count += 1;
      const record: SettingRecord = { key: KEY_HINT_SETTING, value: count, updatedAt: now };
      // A write that fails only shows the hint again after a restart.
      settings?.put<SettingRecord>(LIBRARY_STORES.settings, record).catch(ignore);
      return true;
    },
  };
}
