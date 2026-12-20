// Settings → Playback → When a stream fails (US-66; ADR-0020 §3.1; 03 §5.2 `Setting`): the
// other-sources policy's device setting (PLY-28, `playback.otherSources`) on its own, until US-65
// wires the policy (`createOtherSources`) in this root. Its record is read and written as the
// policy's `load` and `setMode` do (core/app/playback/other-sources.ts), with the same key, values
// and default, so the policy reads the choice made here once it is wired. US-65 then gives
// Settings the policy handle in its place (the same `mode`, `setMode` and `load`) and deletes this
// file: one store for the setting, never two. A mode only, never an account; logs carry codes.
import {
  DEFAULT_OTHER_SOURCES_MODE,
  LIBRARY_STORES,
  OTHER_SOURCES_MODES,
  OTHER_SOURCES_SETTING,
  type OtherSourcesHandle,
  type OtherSourcesMode,
} from '@salon/core/app';
import { AppFailure, toAppError } from '@salon/core/domain';
import { writable, type Clock, type Db, type Logger } from '@salon/core/ports';
import type { SettingRecord } from './device-settings.ts';

/** What Settings and the root use of the policy's handle. */
export type OtherSourcesSetting = Pick<OtherSourcesHandle, 'mode' | 'setMode' | 'load'>;

export interface OtherSourcesSettingDeps {
  /** `salon-library`; absent when it didn't open (the page session): a choice lasts for the page. */
  readonly db?: Pick<Db, 'get' | 'put'>;
  /** `now()` stamps the record's `updatedAt`. */
  readonly clock: Pick<Clock, 'now'>;
  readonly log: Logger;
}

const isMode = (value: unknown): value is OtherSourcesMode =>
  (OTHER_SOURCES_MODES as readonly unknown[]).includes(value);

/**
 * Ask me until the stored choice is read (`load`) or a choice is made. `setMode` applies at once,
 * then stores it; a failed write puts the old value back and rejects (op `save-settings`). `load`
 * never rejects; a choice made meanwhile wins over the stored one, and a stored value that isn't a
 * mode is ignored.
 */
export function createOtherSourcesSetting(deps: OtherSourcesSettingDeps): OtherSourcesSetting {
  const { db, clock, log } = deps;
  const mode = writable<OtherSourcesMode>(DEFAULT_OTHER_SOURCES_MODE);
  let chosen = false;
  return {
    mode,
    async load() {
      if (db === undefined) return;
      try {
        const record = await db.get<SettingRecord>(LIBRARY_STORES.settings, OTHER_SOURCES_SETTING);
        const value = record?.value;
        if (!chosen && isMode(value)) mode.set(value);
      } catch (caught) {
        log.warn('other sources: the setting was not read', {
          code: toAppError(caught, 'load-library').code,
        });
      }
    },
    setMode(next) {
      const before = mode.get();
      chosen = true;
      mode.set(next);
      if (db === undefined) return Promise.resolve();
      const record: SettingRecord = {
        key: OTHER_SOURCES_SETTING,
        value: next,
        updatedAt: clock.now(),
      };
      return new Promise<void>((resolve) => {
        resolve(db.put<SettingRecord>(LIBRARY_STORES.settings, record));
      }).then(
        () => undefined,
        (caught: unknown) => {
          const error = toAppError(caught, 'save-settings');
          log.warn('other sources: the setting was not saved', { code: error.code });
          if (mode.get() === next) mode.set(before);
          throw new AppFailure(error);
        },
      );
    },
  };
}
