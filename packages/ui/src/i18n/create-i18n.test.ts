import { AppFailure, appError, type AppError } from '@salon/core/domain';
import { describe, expect, it, vi } from 'vitest';
import { createI18n, type I18nHandle } from './create-i18n.ts';
import { en, type Messages } from './en.ts';
import { fr } from './fr.ts';
import type { LanguageChoice, Locale } from './locale.ts';
import { pseudoCatalogue, pseudoText } from './pseudo.ts';

const catalogues: Record<Locale, Messages> = { en, fr };

/** A loader whose loads finish when the test says so. */
function controlledLoader() {
  const pending: { locale: Locale; resolve: () => void; reject: (error: Error) => void }[] = [];
  const load = vi.fn(
    (locale: Locale) =>
      new Promise<Messages>((resolve, reject) => {
        pending.push({ locale, resolve: () => resolve(catalogues[locale]), reject });
      }),
  );
  return { load, pending };
}

const instant = () => vi.fn((locale: Locale) => Promise.resolve(catalogues[locale]));

/** The root's store for the choice (UI-09), as a mock that keeps every choice. */
async function connected(i18n: I18nHandle, stored: LanguageChoice = 'auto') {
  const save = vi.fn<(choice: LanguageChoice) => Promise<void>>(() => Promise.resolve());
  await i18n.connect(stored, save);
  return save;
}

async function failureOf(promise: Promise<unknown>): Promise<AppError> {
  const caught: unknown = await promise.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(caught instanceof AppFailure)) throw new Error('expected an AppFailure');
  return caught.error;
}

describe('createI18n: the start language (US-61 AC2)', () => {
  it('follows the device: French when its language starts with fr, English otherwise', async () => {
    const french = await createI18n({ deviceLanguage: 'fr-FR', load: instant() });
    expect(french.translator.get().locale).toBe('fr');
    expect(french.deviceLocale).toBe('fr');
    expect(french.choice.get()).toBe('auto');

    const other = await createI18n({ deviceLanguage: 'ar-TN', load: instant() });
    expect(other.translator.get().locale).toBe('en');
    expect(other.translator.get().dir).toBe('ltr');
  });

  it("uses the user's choice over the device, and loads only that language", async () => {
    const load = instant();
    const i18n = await createI18n({ deviceLanguage: 'fr', choice: 'en', load });
    expect(i18n.translator.get().locale).toBe('en');
    expect(i18n.choice.get()).toBe('en');
    expect(i18n.deviceLocale).toBe('fr');
    expect(load.mock.calls).toEqual([['en']]);
  });

  it('starts in English when the French catalogue fails to load, and fails when English does', async () => {
    const load = vi.fn((locale: Locale) =>
      locale === 'fr' ? Promise.reject(new Error('offline')) : Promise.resolve(en),
    );
    const i18n = await createI18n({ deviceLanguage: 'fr', load });
    expect(i18n.translator.get().locale).toBe('en');

    const failing = () => Promise.reject(new Error('offline'));
    await expect(createI18n({ deviceLanguage: 'en', load: failing })).rejects.toThrow('offline');
    await expect(createI18n({ deviceLanguage: 'fr', load: failing })).rejects.toThrow('offline');
  });

  it('loads its catalogues as lazy chunks by default', async () => {
    const i18n = await createI18n({ deviceLanguage: 'fr' });
    expect(i18n.translator.get().t('shell.screen.retry')).toBe(fr['shell.screen.retry']);
    await connected(i18n);
    await i18n.choose('en');
    expect(i18n.translator.get().t('shell.screen.retry')).toBe(en['shell.screen.retry']);
  });
});

describe('createI18n: choosing a language (05 §4.12.3)', () => {
  it('switches at once, notifies, and keeps each loaded language', async () => {
    const load = instant();
    const i18n = await createI18n({ deviceLanguage: 'en', load });
    await connected(i18n);
    const seen: string[] = [];
    i18n.translator.subscribe((t) => seen.push(t.locale));

    await i18n.choose('fr');
    expect(i18n.translator.get().t('shell.staging')).toBe(fr['shell.staging']);
    expect(i18n.choice.get()).toBe('fr');
    await i18n.choose('auto');
    expect(i18n.choice.get()).toBe('auto');
    expect(i18n.translator.get().locale).toBe('en');
    await i18n.choose('fr');
    expect(seen).toEqual(['fr', 'en', 'fr']);
    expect(load.mock.calls).toEqual([['en'], ['fr']]);
  });

  it('the last choice wins when two loads overlap', async () => {
    const { load, pending } = controlledLoader();
    const starting = createI18n({ deviceLanguage: 'en', load });
    pending.shift()?.resolve();
    const i18n = await starting;
    const save = await connected(i18n);

    const toFrench = i18n.choose('fr');
    const toEnglish = i18n.choose('en');
    await toEnglish;
    expect(i18n.choice.get()).toBe('en');
    pending.shift()?.resolve();
    await toFrench;
    expect(i18n.translator.get().locale).toBe('en');
    expect(i18n.choice.get()).toBe('en');
    // Only the choice that applied is stored.
    expect(save.mock.calls).toEqual([['en']]);
  });

  it('a failed load changes nothing and rejects', async () => {
    const { load, pending } = controlledLoader();
    const starting = createI18n({ deviceLanguage: 'en', load });
    pending.shift()?.resolve();
    const i18n = await starting;
    const before = i18n.translator.get();

    const choosing = i18n.choose('fr');
    pending.shift()?.reject(new Error('offline'));
    await expect(choosing).rejects.toThrow('offline');
    expect(i18n.translator.get()).toBe(before);
    expect(i18n.choice.get()).toBe('auto');
  });
});

describe('createI18n: storing the choice on this device (UI-09; 03 §5.2)', () => {
  it('without a library, a choice applies for the page and rejects with save-settings', async () => {
    const i18n = await createI18n({ deviceLanguage: 'en', load: instant() });
    const error = await failureOf(i18n.choose('fr'));
    expect(error).toMatchObject({ code: 'UNKNOWN', op: 'save-settings' });
    expect(i18n.translator.get().locale).toBe('fr');
    expect(i18n.choice.get()).toBe('fr');
  });

  it('connect: the stored choice replaces the start’s, its language loaded; the next are stored', async () => {
    const load = instant();
    // salon.boot's copy said English; the library holds French.
    const i18n = await createI18n({ deviceLanguage: 'en', choice: 'en', load });
    const seen: string[] = [];
    i18n.choice.subscribe((c) => seen.push(c));
    const save = await connected(i18n, 'fr');
    expect(i18n.choice.get()).toBe('fr');
    expect(i18n.translator.get().locale).toBe('fr');
    expect(save).not.toHaveBeenCalled();

    await i18n.choose('auto');
    expect(i18n.translator.get().locale).toBe('en');
    await i18n.choose('en');
    expect(save.mock.calls).toEqual([['auto'], ['en']]);
    expect(seen).toEqual(['fr', 'auto', 'en']);
    expect(load.mock.calls).toEqual([['en'], ['fr']]);
  });

  it('choose resolves once the choice is stored', async () => {
    const i18n = await createI18n({ deviceLanguage: 'en', load: instant() });
    let store = (): void => undefined;
    await i18n.connect(
      'auto',
      () =>
        new Promise<void>((resolve) => {
          store = resolve;
        }),
    );
    let done = false;
    const choosing = i18n.choose('fr').then(() => {
      done = true;
    });
    await vi.waitFor(() => expect(i18n.translator.get().locale).toBe('fr'));
    expect(done).toBe(false);
    store();
    await choosing;
    expect(done).toBe(true);
  });

  it('a failed write keeps the language for the page and rejects with save-settings and its code', async () => {
    const i18n = await createI18n({ deviceLanguage: 'en', load: instant() });
    await i18n.connect('auto', () =>
      Promise.reject(new AppFailure(appError('STORAGE_FULL', 'save-settings'))),
    );
    const error = await failureOf(i18n.choose('fr'));
    expect(error).toEqual({ code: 'STORAGE_FULL', op: 'save-settings' });
    expect(i18n.translator.get().locale).toBe('fr');

    await i18n.connect('fr', () => Promise.reject(new Error('quota')));
    expect(await failureOf(i18n.choose('en'))).toEqual({ code: 'UNKNOWN', op: 'save-settings' });
  });

  it('connect rejects when the stored language doesn’t load; the next choices are still stored', async () => {
    const load = vi.fn((locale: Locale) =>
      locale === 'fr' ? Promise.reject(new Error('offline')) : Promise.resolve(en),
    );
    const i18n = await createI18n({ deviceLanguage: 'en', load });
    const save = vi.fn<(choice: LanguageChoice) => Promise<void>>(() => Promise.resolve());
    await expect(i18n.connect('fr', save)).rejects.toThrow('offline');
    expect(i18n.translator.get().locale).toBe('en');
    expect(i18n.choice.get()).toBe('auto');

    await i18n.choose('en');
    expect(save.mock.calls).toEqual([['en']]);
  });
});

describe('the translator', () => {
  it('passes parameters to message functions; a slip shows the key', async () => {
    const i18n = await createI18n({ deviceLanguage: 'en', load: instant() });
    const { t } = i18n.translator.get();
    expect(t('format.time', '21', '40')).toBe('21:40');
    expect(t('shell.app.name')).toBe('Salon');
    expect((t as (key: string) => string)('no.such.key')).toBe('no.such.key');
  });

  it('runs every catalogue through the pseudo-locale when asked (US-61 AC1)', async () => {
    const i18n = await createI18n({
      deviceLanguage: 'en',
      load: instant(),
      pseudo: pseudoCatalogue,
    });
    expect(i18n.translator.get().t('shell.screen.retry')).toBe(
      pseudoText(en['shell.screen.retry']),
    );
    expect(i18n.translator.get().t('format.time', '21', '40')).toBe('21:40');
  });
});
