// The stored count of the key hint's zaps, asked for as the app starts (US-23a), so it is known
// long before the player first opens. The rest of the count is in the player's own chunk
// (./hint-count.ts, CHORE-SIZE-18): this is all the first download has of it.
import { LIBRARY_STORES } from '@salon/core/app';
import type { Db } from '@salon/core/ports';
import type { KeyHintCount } from './hint-count.ts';

/** The `Setting` record's key; its value is the number of zaps that carried the hint. */
export const KEY_HINT_SETTING = 'live.keyHintZaps';

/** Where the count is kept: salon-library's `settings` store. */
export type SettingsStore = Pick<Db, 'get' | 'put'>;

/** A `Setting` record (03 §5.2). */
export interface SettingRecord {
  readonly key: string;
  readonly value: unknown;
  readonly updatedAt: number;
}

export type StoredHint = Promise<SettingRecord | undefined>;

/** The device's record; undefined without a library. Whoever asks for it handles its refusal. */
export const readKeyHint = (settings: SettingsStore | undefined): StoredHint | undefined =>
  settings?.get<SettingRecord>(LIBRARY_STORES.settings, KEY_HINT_SETTING);

/** What the feature keeps for the player from one opening to the next. */
export interface HintMemory {
  readonly stored: StoredHint | undefined;
  /** Made with the player's first screen. */
  count?: KeyHintCount;
}
