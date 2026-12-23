// The interface language on the web, in happy-dom (UI-09; PRD US-61 AC2; 05 §4.12.3; 03 §5.2,
// §5.3): the Settings choice stored as a `Setting` record in salon-library, its copy in
// `salon.boot` read before the library opens, and the record replacing the copy at each start. The
// library is the real one on the in-memory storage, opened as the root opens it (the eviction
// canary rewrites `salon.boot` first). The catalogues are the real lazy chunks.
import { BOOT_MARKER_KEY, createLogger } from '@salon/core/app';
import { AppFailure, type AppError } from '@salon/core/domain';
import { createI18n } from '@salon/ui';
import { describe, expect, it } from 'vitest';
import { device, NOW, type Device } from './accounts.test-support.ts';
import { openAccountStorage } from './accounts.ts';
import { bootLanguage, connectLanguageSetting } from './interface-language.ts';
import { LANGUAGE_SETTING } from './setting-keys.ts';
import { connectUiModeSetting, startUiMode } from './ui-mode.ts';

/**
 * One start of the root's steps 2 and 4 on `on`, with the device's language: the interface
 * language from salon.boot's copy, then the library (the canary first), then its record. `opened`
 * runs between the library's opening and the language's read of it.
 */
async function startOn(on: Device, language = 'en-GB', opened = (): void => undefined) {
  const log = createLogger({ thread: 'main', clock: on.clock });
  const i18n = await createI18n({ deviceLanguage: language, choice: bootLanguage(on.boot) });
  const before = i18n.translator.get().locale;
  const stored = await openAccountStorage({
    storage: on.memory,
    boot: on.boot,
    clock: on.clock,
    log,
    randomBytes: () => new Uint8Array(16).fill(7),
  });
  if (stored === undefined) throw new Error('the library did not open');
  opened();
  await connectLanguageSetting(i18n, { db: stored.db, boot: on.boot, clock: on.clock, log });
  return { i18n, before, log, db: stored.db };
}

const marker = (on: Device): Record<string, unknown> =>
  JSON.parse(on.boot.items.get(BOOT_MARKER_KEY) ?? 'null') as Record<string, unknown>;

const settings = (on: Device) => on.memory.rows('salon-library', 'settings');

async function failureOf(promise: Promise<unknown>): Promise<AppError> {
  const caught: unknown = await promise.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(caught instanceof AppFailure)) throw new Error('expected an AppFailure');
  return caught.error;
}

describe('the interface language: a Setting record, copied into salon.boot (03 §5.2, §5.3)', () => {
  it('is stored in both; the next start loads it first, before the library opens (US-61 AC2)', async () => {
    const on = device();
    const first = await startOn(on);
    expect(first.i18n.choice.get()).toBe('auto');
    expect(first.i18n.translator.get().locale).toBe('en');

    await first.i18n.choose('fr');
    expect(settings(on)).toEqual([{ key: LANGUAGE_SETTING, value: 'fr', updatedAt: NOW }]);
    expect(marker(on)).toEqual({
      v: 1,
      installId: expect.any(String) as unknown,
      accounts: false,
      uiLanguage: 'fr',
    });

    const next = await startOn(on);
    expect(next.before).toBe('fr');
    expect(next.i18n.choice.get()).toBe('fr');
    expect(next.i18n.translator.get().t('settings.title')).toBe('Réglages');

    await next.i18n.choose('auto');
    expect(settings(on)).toEqual([{ key: LANGUAGE_SETTING, value: 'auto', updatedAt: NOW }]);
    expect(marker(on)).not.toHaveProperty('uiLanguage');
    expect(marker(on)).toHaveProperty('accounts', false);
    expect((await startOn(on)).before).toBe('en');
    // Automatic follows the device: French on a French one.
    expect((await startOn(on, 'fr-FR')).i18n.translator.get().locale).toBe('fr');
  });

  it('English chosen on a French device stays English', async () => {
    const on = device();
    await (await startOn(on, 'fr-FR')).i18n.choose('en');
    const next = await startOn(on, 'fr-FR');
    expect(next.before).toBe('en');
    expect(next.i18n.choice.get()).toBe('en');
    expect(next.i18n.deviceLocale).toBe('fr');
  });

  it('the canary rewrites salon.boot without the copy; the record puts it back, beside the UI mode’s', async () => {
    const on = device();
    const log = createLogger({ thread: 'main', clock: on.clock });
    const first = await startOn(on);
    await first.i18n.choose('fr');
    const ui = startUiMode(
      { search: '', session: () => sessionStorage, boot: on.boot },
      { uiModeHint: 'desktop' },
    );
    await connectUiModeSetting(ui, { db: first.db, boot: on.boot, clock: on.clock, log });
    await ui.choose('tv');
    expect(marker(on)).toMatchObject({ uiMode: 'tv', uiLanguage: 'fr' });

    let rewritten: Record<string, unknown> = {};
    await startOn(on, 'en-GB', () => {
      rewritten = marker(on);
    });
    expect(rewritten).not.toHaveProperty('uiLanguage');
    expect(marker(on)).toMatchObject({ uiMode: 'tv', uiLanguage: 'fr', accounts: false });
  });

  it('the library holds the record: it replaces a stale copy, which is mended', async () => {
    const on = device();
    await (await startOn(on)).i18n.choose('fr');
    on.boot.items.set(BOOT_MARKER_KEY, JSON.stringify({ ...marker(on), uiLanguage: 'en' }));
    // The canary keeps only what it knows: this start's copy is read before it runs.
    const next = await startOn(on);
    expect(next.before).toBe('en');
    expect(next.i18n.choice.get()).toBe('fr');
    expect(next.i18n.translator.get().locale).toBe('fr');
    expect(marker(on)).toHaveProperty('uiLanguage', 'fr');

    // No record: automatic, and the copy goes.
    await next.db.delete('settings', LANGUAGE_SETTING);
    const after = await startOn(on);
    expect(after.i18n.choice.get()).toBe('auto');
    expect(after.i18n.translator.get().locale).toBe('en');
    expect(marker(on)).not.toHaveProperty('uiLanguage');
  });

  it('a copy that isn’t a language, or no salon.boot, starts automatic', () => {
    const on = device();
    expect(bootLanguage(on.boot)).toBe('auto');
    on.boot.items.set(BOOT_MARKER_KEY, JSON.stringify({ v: 1, installId: 'a', uiLanguage: 'de' }));
    expect(bootLanguage(on.boot)).toBe('auto');
    on.boot.items.set(BOOT_MARKER_KEY, JSON.stringify({ v: 1, uiLanguage: 'fr' }));
    expect(bootLanguage(on.boot)).toBe('auto');
    on.boot.items.set(BOOT_MARKER_KEY, JSON.stringify({ v: 1, installId: 'a', uiLanguage: 'fr' }));
    expect(bootLanguage(on.boot)).toBe('fr');
    on.boot.broken = true;
    expect(bootLanguage(on.boot)).toBe('auto');
  });

  it('without salon.boot (localStorage cleared or off), the record alone: no marker is made', async () => {
    const on = device();
    const { i18n } = await startOn(on);
    on.boot.items.clear();
    await i18n.choose('fr');
    expect(settings(on)).toEqual([{ key: LANGUAGE_SETTING, value: 'fr', updatedAt: NOW }]);
    expect(on.boot.items.size).toBe(0);

    on.boot.broken = true;
    await i18n.choose('en');
    expect(settings(on)).toEqual([{ key: LANGUAGE_SETTING, value: 'en', updatedAt: NOW }]);
  });

  it('a failed write keeps the language for the page and the copy as it was; the log has the code only', async () => {
    const on = device();
    const { i18n, log } = await startOn(on);
    await i18n.choose('fr');
    on.memory.quotaBytes = 0;

    const error = await failureOf(i18n.choose('en'));
    expect(error).toMatchObject({ code: 'STORAGE_FULL', op: 'save-settings' });
    expect(i18n.translator.get().locale).toBe('en');
    expect(marker(on)).toHaveProperty('uiLanguage', 'fr');
    const entry = log
      .entries()
      .find((e) => e.message === 'interface language: the setting was not saved');
    expect(entry?.fields).toEqual({ code: 'STORAGE_FULL' });
  });

  it('a record that can’t be read: salon.boot’s copy stays in use, and choices are still stored', async () => {
    const on = device();
    await (await startOn(on)).i18n.choose('fr');
    const next = await startOn(on, 'en-GB', () => {
      on.memory.failReads = true;
    });
    expect(next.i18n.choice.get()).toBe('fr');
    expect(next.log.entries().map((e) => e.message)).toContain(
      'interface language: the setting was not read',
    );
    on.memory.failReads = false;
    await next.i18n.choose('en');
    expect(settings(on)).toEqual([{ key: LANGUAGE_SETTING, value: 'en', updatedAt: NOW }]);
  });
});
