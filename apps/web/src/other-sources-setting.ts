// Settings → Playback → When a stream fails (US-66; ADR-0020 §3.1; 03 §5.2 `Setting`): the
// other-sources policy's device setting (PLY-28, `playback.otherSources`), held here from the
// start, because the policy is made later, in the player's lazy parts, and only with two saved
// accounts or more (US-65, ./other-sources-parts.ts). Its record is read and written as the
// policy's `load` and `setMode` do (core/app/playback/other-sources.ts), with the same key, values
// and default; the policy reads it at its load, then follows this store's `mode`. A mode only,
// never an account; logs carry codes.
import {
  DEFAULT_OTHER_SOURCES_MODE,
  OTHER_SOURCES_MODES,
  OTHER_SOURCES_SETTING,
  type OtherSourcesHandle,
  type OtherSourcesMode,
} from '@salon/core/app';
import { createStoredSetting, type StoredSettingDeps } from './stored-setting.ts';

/** What Settings and the root use of the policy's handle. */
export type OtherSourcesSetting = Pick<OtherSourcesHandle, 'mode' | 'setMode' | 'load'>;

export type OtherSourcesSettingDeps = StoredSettingDeps;

/**
 * Switch automatically until the stored choice is read (`load`) or a choice is made. `setMode` applies at once,
 * then stores it; a failed write puts the old value back and rejects (op `save-settings`). `load`
 * never rejects; a choice made meanwhile wins over the stored one, and a stored value that isn't a
 * mode is ignored (./stored-setting.ts).
 */
export function createOtherSourcesSetting(deps: OtherSourcesSettingDeps): OtherSourcesSetting {
  const setting = createStoredSetting<OtherSourcesMode>(deps, {
    key: OTHER_SOURCES_SETTING,
    name: 'other sources',
    initial: DEFAULT_OTHER_SOURCES_MODE,
    is: (value): value is OtherSourcesMode =>
      (OTHER_SOURCES_MODES as readonly unknown[]).includes(value),
  });
  return { mode: setting.value, setMode: setting.set, load: setting.load };
}
