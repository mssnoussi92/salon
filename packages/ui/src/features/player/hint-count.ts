// How many zaps carried the live banner's key hint on this device (US-23a; 05 §0.2 item 2,
// §4.11.3: "On each device's first 10 zaps it carries a one-line key hint", for P3 and M12). The
// count is a `Setting` record in salon-library (03 §5.2: a device setting, beside the warning
// dismissals; localStorage holds only `salon.boot`, §5.3), read once as the app starts
// (./hint-read.ts). Until the answer comes, and when the library didn't open or refuses, it counts
// in memory: the hint then shows a little longer, never less. A number only: nothing about the user
// or the provider.
import { LIBRARY_STORES } from '@salon/core/app';
import {
  KEY_HINT_SETTING,
  readKeyHint,
  type SettingRecord,
  type SettingsStore,
  type StoredHint,
} from './hint-read.ts';

/** The zaps that carry the hint on a device (05 §4.11.3). */
export const KEY_HINT_ZAPS = 10;

export interface KeyHintCount {
  /** Fewer than 10 zaps carried the hint: a banner shown now carries it too. */
  due(): boolean;
  /** A zap at `now` (epoch ms): true when it carries the hint, which then counts it and stores it. */
  zap(now: number): boolean;
}

/** What the feature keeps for the player from one opening to the next. */
export interface HintMemory {
  readonly stored: StoredHint | undefined;
  /** Made with the player's first screen. */
  count?: KeyHintCount;
}

const ignore = (): void => undefined;

/** A stored count, or 0 for anything else. */
const countOf = (record: SettingRecord | undefined): number => {
  const value = record?.value;
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
};

export function createKeyHintCount(
  settings?: SettingsStore,
  /** The record, when it was asked for already (./hint-read.ts). */
  stored: StoredHint | undefined = readKeyHint(settings),
): KeyHintCount {
  let count = 0;
  // A zap before the answer counted from 0: the larger count wins.
  stored?.then((record) => {
    count = Math.max(count, countOf(record));
  }, ignore);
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
