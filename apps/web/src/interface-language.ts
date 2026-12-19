// The interface language on the web (UI-09; PRD US-61 AC2, I18N-02; 05 §4.12.3; 03 §5.2, §5.3):
// where Settings → Display → Interface language is kept. The i18n service (packages/ui) decides
// and loads; this file reads and stores.
// - The device: `navigator.language` (French when it starts with `fr`), read by `createI18n`.
// - The Settings choice: a `Setting` record `{ key: 'display.uiLanguage', value, updatedAt }` in
//   salon-library (03 §5.2 "UI language"), copied into `salon.boot.uiLanguage` so the start loads
//   that language's catalogue first, before IndexedDB opens (device-settings.ts). The library holds
//   the record: at start its value replaces the copy, which is mended when they differ.
// The eviction canary rewrites `salon.boot` when the library opens and keeps only the fields it
// knows (`uiMode`, not `uiLanguage`), so the copy is written back right after it, at each start.
import { LIBRARY_STORES, type BootStorage } from '@salon/core/app';
import { toAppError } from '@salon/core/domain';
import type { Clock, Db, Logger } from '@salon/core/ports';
import { parseLanguageChoice, parseLocale, type I18nHandle, type LanguageChoice } from '@salon/ui';
import { readBootCopy, writeBootCopy, type SettingRecord } from './device-settings.ts';

/** The `Setting` record's key (03 §5.2 "UI language"; 05 §4.12.3). */
export const LANGUAGE_SETTING = 'display.uiLanguage';

/**
 * The copy of the Settings choice in `salon.boot`: a chosen language, or `auto` when it holds none.
 * What `createI18n` starts with (the root's step 2).
 */
export function bootLanguage(boot: BootStorage): LanguageChoice {
  return parseLocale(readBootCopy(boot, 'uiLanguage')) ?? 'auto';
}

function writeBootLanguage(boot: BootStorage, choice: LanguageChoice, log: Logger): void {
  if (!writeBootCopy(boot, 'uiLanguage', choice === 'auto' ? undefined : choice)) {
    log.warn('interface language: localStorage unwritable');
  }
}

export interface LanguageSettingDeps {
  /** `salon-library`, open. */
  readonly db: Db;
  readonly boot: BootStorage;
  /** `now()` stamps the record's `updatedAt`. */
  readonly clock: Pick<Clock, 'now'>;
  readonly log: Logger;
}

/**
 * The library is open (the root's step 4, after the canary): its Settings choice replaces
 * `salon.boot`'s copy, which is mended when it differs, and the language switches to it before the
 * shell mounts; the next choices are stored in both, the library first. When the record can't be
 * read, the copy stays in use and choices are still stored. When the stored language doesn't load,
 * the language in use stays (the log says so) and choices are still stored.
 */
export async function connectLanguageSetting(
  i18n: I18nHandle,
  deps: LanguageSettingDeps,
): Promise<void> {
  const { db, boot, clock, log } = deps;
  let stored: LanguageChoice | undefined;
  try {
    const record = await db.get<SettingRecord>(LIBRARY_STORES.settings, LANGUAGE_SETTING);
    stored = parseLanguageChoice(record?.value) ?? 'auto';
  } catch (caught) {
    log.warn('interface language: the setting was not read', {
      code: toAppError(caught, 'load-library').code,
    });
  }
  if (stored !== undefined && stored !== bootLanguage(boot)) writeBootLanguage(boot, stored, log);
  try {
    await i18n.connect(stored ?? i18n.choice.get(), async (choice) => {
      try {
        await db.put<SettingRecord>(LIBRARY_STORES.settings, {
          key: LANGUAGE_SETTING,
          value: choice,
          updatedAt: clock.now(),
        });
      } catch (caught) {
        log.warn('interface language: the setting was not saved', {
          code: toAppError(caught, 'save-settings').code,
        });
        throw caught;
      }
      writeBootLanguage(boot, choice, log);
    });
  } catch {
    log.warn('interface language: the stored language did not load');
  }
}
