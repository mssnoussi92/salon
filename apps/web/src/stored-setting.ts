// One device setting held by the root (03 §5.2 `Setting`): a store the screens follow, read from
// `salon-library` once and written at each choice. When a stream fails (US-66,
// ./other-sources-setting.ts) and Autoplay next episode (US-35) are such settings; the UI mode and
// the interface language keep a copy for the first paint too (./device-settings.ts). A value only,
// never an account; logs carry codes. The channel watched last (CORE-11e) is kept the same way.
import { isLastChannel, LAST_CHANNEL_SETTING, LIBRARY_STORES } from '@salon/core/app';
import { AppFailure, toAppError, type LastChannel } from '@salon/core/domain';
import { writable, type Clock, type Db, type Logger, type ReadableStore } from '@salon/core/ports';
import type { StartScreen } from '@salon/ui';
import type { SettingRecord } from './device-settings.ts';
import { AUTOPLAY_SETTING } from './setting-keys.ts';

export interface StoredSettingDeps {
  /** `salon-library`; absent when it didn't open (the page session): a choice lasts for the page. */
  readonly db?: Pick<Db, 'get' | 'put'>;
  /** `now()` stamps the record's `updatedAt`. */
  readonly clock: Pick<Clock, 'now'>;
  readonly log: Logger;
}

export interface StoredSetting<T> {
  readonly value: ReadableStore<T>;
  /**
   * Reads the stored value: at start, and again after an import (US-41). Never rejects. A choice
   * made meanwhile wins over it, and a stored value that isn't one of the setting's is ignored.
   */
  readonly load: () => Promise<void>;
  /**
   * Applies at once, then stores it; a failed write puts the old value back and rejects (op
   * `save-settings`).
   */
  readonly set: (next: T) => Promise<void>;
}

/** `name` is the log's: "other sources". The value is `initial` until the stored one is read. */
export function createStoredSetting<T>(
  { db, clock, log }: StoredSettingDeps,
  spec: {
    readonly key: string;
    readonly name: string;
    readonly initial: T;
    readonly is: (value: unknown) => value is T;
  },
): StoredSetting<T> {
  const { key, name } = spec;
  const value = writable<T>(spec.initial);
  /** Counts the choices: a read that one of them overtook sets nothing. */
  let choices = 0;
  return {
    value,
    async load() {
      if (db === undefined) return;
      const before = choices;
      try {
        const record = await db.get<SettingRecord>(LIBRARY_STORES.settings, key);
        const stored = record?.value;
        if (before === choices && spec.is(stored)) value.set(stored);
      } catch (caught) {
        log.warn(`${name}: the setting was not read`, {
          code: toAppError(caught, 'load-library').code,
        });
      }
    },
    set(next) {
      const before = value.get();
      choices += 1;
      value.set(next);
      if (db === undefined) return Promise.resolve();
      const record: SettingRecord = { key, value: next, updatedAt: clock.now() };
      return new Promise<void>((resolve) => {
        resolve(db.put<SettingRecord>(LIBRARY_STORES.settings, record));
      }).then(
        () => undefined,
        (caught: unknown) => {
          const error = toAppError(caught, 'save-settings');
          log.warn(`${name}: the setting was not saved`, { code: error.code });
          if (value.get() === next) value.set(before);
          throw new AppFailure(error);
        },
      );
    },
  };
}

/** Settings → Playback → Autoplay next episode (US-35 AC2): on by default. */
export const createAutoplaySetting = (deps: StoredSettingDeps): StoredSetting<boolean> =>
  createStoredSetting(deps, {
    key: AUTOPLAY_SETTING,
    name: 'autoplay',
    initial: true,
    is: (value): value is boolean => typeof value === 'boolean',
  });

/** Settings → Playback → When Salon opens (PERS-05, J14): Home by default. */
export const createStartSetting = (deps: StoredSettingDeps): StoredSetting<StartScreen> =>
  createStoredSetting<StartScreen>(deps, {
    key: 'start.screen',
    name: 'start',
    initial: 'home',
    is: (value): value is StartScreen => value === 'home' || value === 'last-channel',
  });

/** The channel watched last on this device (CORE-11e): null for none, and once it is cleared. */
export const createLastChannelSetting = (
  deps: StoredSettingDeps,
): StoredSetting<LastChannel | null> =>
  createStoredSetting<LastChannel | null>(deps, {
    key: LAST_CHANNEL_SETTING,
    name: 'last channel',
    initial: null,
    is: isLastChannel,
  });
