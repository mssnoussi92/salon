// The UI mode on the web (US-15; NAV-13, PERF-11; 05 §3.1; 03 §5.2, §5.3): what the page says and
// where the overrides are kept. The shell's ui-mode.ts decides; this file reads and stores.
// - The device: PLT-03's user-agent hint (`webDevice`) and the main pointer, `(pointer: coarse)`.
// - `?ui=tv|touch|desktop`: kept in sessionStorage (`salon.ui`) for the tab's session, so a reload
//   or a link without it keeps the mode; `?ui=auto` forgets it; any other value is ignored.
// - The Settings choice: a `Setting` record `{ key: 'display.uiMode', value, updatedAt }` in
//   salon-library (03 §5.2), copied into `salon.boot.uiMode` (03 §5.3) so the first paint has it,
//   read synchronously while IndexedDB opens (device-settings.ts). The library holds the record: at
//   start its value replaces the copy.
import { LIBRARY_STORES, type BootStorage } from '@salon/core/app';
import { toAppError } from '@salon/core/domain';
import type { Clock, Db, DeviceInfo, Logger, UiMode } from '@salon/core/ports';
import {
  createUiMode,
  detectUiMode,
  parseUiMode,
  parseUiModeChoice,
  type UiModeChoice,
  type UiModeHandle,
} from '@salon/ui';
import { readBootCopy, writeBootCopy, type SettingRecord } from './device-settings.ts';

/** The `Setting` record's key (03 §5.2, "UI mode override"; 05 §4.12 Display → Interface mode). */
export const UI_MODE_SETTING = 'display.uiMode';

/** sessionStorage: the `?ui=` this tab keeps. */
export const SESSION_UI_MODE_KEY = 'salon.ui';

type SessionStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** What the UI mode reads of the page. */
export interface UiModePage {
  /** `location.search`: `?ui=`. */
  readonly search: string;
  /** `window.matchMedia`. Absent: the user-agent table's hint decides alone. */
  readonly matchMedia?: (query: string) => { readonly matches: boolean };
  /** `window.sessionStorage`, looked up at each call: the lookup throws where storage is off. */
  readonly session: () => SessionStorage;
  /** `window.localStorage`, for `salon.boot`. */
  readonly boot: BootStorage;
}

/** The main pointer is a finger (05 §3.1, "Main pointer is coarse (finger)?"). */
function coarsePointer(page: UiModePage): boolean {
  try {
    return page.matchMedia?.('(pointer: coarse)').matches === true;
  } catch {
    return false;
  }
}

/** The `?ui=` for this tab: this load's, else the one the session kept. */
function sessionMode(page: UiModePage): UiMode | undefined {
  const asked = new URLSearchParams(page.search).get('ui');
  const mode = parseUiMode(asked);
  try {
    const storage = page.session();
    if (mode !== undefined) storage.setItem(SESSION_UI_MODE_KEY, mode);
    else if (asked === 'auto') storage.removeItem(SESSION_UI_MODE_KEY);
    else return parseUiMode(storage.getItem(SESSION_UI_MODE_KEY));
  } catch {
    // No sessionStorage: this load's `?ui=` still applies, for this load only.
  }
  return mode;
}

function forgetSession(page: UiModePage): void {
  try {
    page.session().removeItem(SESSION_UI_MODE_KEY);
  } catch {
    // Nothing kept, then.
  }
}

/** The copy of the Settings choice in `salon.boot`: a forced mode, or `auto` when it holds none. */
function bootChoice(boot: BootStorage): UiModeChoice {
  return parseUiMode(readBootCopy(boot, 'uiMode')) ?? 'auto';
}

/** Copies the Settings choice into `salon.boot`, keeping the rest; nothing without a marker. */
function writeBootChoice(boot: BootStorage, choice: UiModeChoice, log: Logger): void {
  if (!writeBootCopy(boot, 'uiMode', choice === 'auto' ? undefined : choice)) {
    log.warn('ui mode: localStorage unwritable');
  }
}

/**
 * The UI mode at start (the root's step 2), before IndexedDB opens: the device, the session's
 * `?ui=`, and `salon.boot`'s copy of the Settings choice.
 */
export function startUiMode(
  page: UiModePage,
  device: Pick<DeviceInfo, 'uiModeHint'>,
): UiModeHandle {
  const session = sessionMode(page);
  return createUiMode({
    detected: detectUiMode(device.uiModeHint, coarsePointer(page)),
    ...(session === undefined ? {} : { session }),
    forgetSession: () => forgetSession(page),
    setting: bootChoice(page.boot),
  });
}

export interface UiModeSettingDeps {
  /** `salon-library`, open. */
  readonly db: Db;
  readonly boot: BootStorage;
  /** `now()` stamps the record's `updatedAt`. */
  readonly clock: Pick<Clock, 'now'>;
  readonly log: Logger;
}

/**
 * The library is open (the root's step 4): its Settings choice replaces `salon.boot`'s copy, which
 * is mended when it differs, and the next choices are stored in both, the library first. When the
 * record can't be read, the copy stays in use and choices are still stored.
 */
export async function connectUiModeSetting(
  ui: UiModeHandle,
  deps: UiModeSettingDeps,
): Promise<void> {
  const { db, boot, clock, log } = deps;
  let stored: UiModeChoice | undefined;
  try {
    const record = await db.get<SettingRecord>(LIBRARY_STORES.settings, UI_MODE_SETTING);
    stored = parseUiModeChoice(record?.value) ?? 'auto';
  } catch (caught) {
    log.warn('ui mode: the setting was not read', {
      code: toAppError(caught, 'load-library').code,
    });
  }
  if (stored !== undefined && stored !== bootChoice(boot)) writeBootChoice(boot, stored, log);
  ui.connect(stored ?? ui.state.get().setting, async (choice) => {
    try {
      await db.put<SettingRecord>(LIBRARY_STORES.settings, {
        key: UI_MODE_SETTING,
        value: choice,
        updatedAt: clock.now(),
      });
    } catch (caught) {
      log.warn('ui mode: the setting was not saved', {
        code: toAppError(caught, 'save-settings').code,
      });
      throw caught;
    }
    writeBootChoice(boot, choice, log);
  });
}
