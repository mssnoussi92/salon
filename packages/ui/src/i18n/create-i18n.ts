// The interface-language service (UI-03, UI-09; PRD US-61 AC2, I18N-02; 04 §3.1; 05 §4.12.3):
// picks the language from the device unless the user chose one, loads only that language's
// catalogue (a lazy chunk), switches language at once, without a reload, and stores the choice on
// this device through the root's `save` (UI-09; the web root keeps a `Setting` record, apps/web).
import { AppFailure, appError, toAppError } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import type { Messages } from './en.ts';
import { deviceLocale, resolveLocale, type LanguageChoice, type Locale } from './locale.ts';
import { createTranslator } from './translator.ts';
import type { I18n, Translator } from './types.ts';

export interface I18nOptions {
  /** `navigator.language`: French when it starts with `fr`, English otherwise (US-61 AC2). */
  readonly deviceLanguage: string | undefined;
  /** The choice known before the library opens (`salon.boot`'s copy, UI-09); `auto` by default. */
  readonly choice?: LanguageChoice;
  /** Each language's catalogue; by default its own lazy chunk (04 §3.1). Tests pass their own. */
  readonly load?: (locale: Locale) => Promise<Messages>;
  /**
   * `pseudoCatalogue` in a test-mode build opened with `?lang=pseudo` (US-61 AC1, 04 §3.1): every
   * catalogue goes through it as it loads. The composition root passes it; nothing else does.
   */
  readonly pseudo?: (messages: Messages) => Messages;
}

/** The service plus what the root does once `salon-library` is open (UI-09). */
export interface I18nHandle extends I18n {
  /**
   * The library opened (the root's step 4): its stored choice replaces `salon.boot`'s copy, its
   * language loaded if it isn't the one in use, and `save` stores the next choices. Until then, or
   * when the library doesn't open, a choice holds for the page only and `choose` rejects with
   * `save-settings`. Rejects when the stored language doesn't load; the language in use stays.
   */
  connect(choice: LanguageChoice, save: (choice: LanguageChoice) => Promise<void>): Promise<void>;
}

/**
 * Only the active language's chunk is downloaded. One function per language: with both imports in
 * one expression, the build preloaded the English chunk for a French device too.
 */
const CATALOGUES: Readonly<Record<Locale, () => Promise<Messages>>> = {
  en: () => import('./en.ts').then((m) => m.en),
  fr: () => import('./fr.ts').then((m) => m.fr),
};

const loadCatalogue = (locale: Locale): Promise<Messages> => CATALOGUES[locale]();

/**
 * The service, once the start language's catalogue is in. If a French catalogue fails to load,
 * the app starts in English; if English fails too, this rejects.
 */
export async function createI18n(options: I18nOptions): Promise<I18nHandle> {
  const device = deviceLocale(options.deviceLanguage);
  const load = options.load ?? loadCatalogue;
  const loaded = new Map<Locale, Translator>();
  const translatorFor = async (locale: Locale): Promise<Translator> => {
    const known = loaded.get(locale);
    if (known !== undefined) return known;
    const messages = await load(locale);
    const translator = createTranslator(
      locale,
      options.pseudo === undefined ? messages : options.pseudo(messages),
    );
    loaded.set(locale, translator);
    return translator;
  };

  const startChoice = options.choice ?? 'auto';
  const startLocale = resolveLocale(startChoice, device);
  let first: Translator;
  try {
    first = await translatorFor(startLocale);
  } catch (error) {
    if (startLocale === 'en') throw error;
    first = await translatorFor('en');
  }

  const translator = writable(first);
  const choice = writable(startChoice);
  let save: ((choice: LanguageChoice) => Promise<void>) | undefined;
  let latest = 0;
  /** Loads the choice's language, then applies both; false when a later call came first. */
  const apply = async (next: LanguageChoice): Promise<boolean> => {
    latest += 1;
    const mine = latest;
    const chosen = await translatorFor(resolveLocale(next, device));
    if (mine !== latest) return false;
    choice.set(next);
    translator.set(chosen);
    return true;
  };
  return {
    translator,
    choice,
    deviceLocale: device,
    async choose(next) {
      if (!(await apply(next))) return;
      if (save === undefined) {
        throw new AppFailure(appError('UNKNOWN', 'save-settings', { details: 'no library' }));
      }
      try {
        await save(next);
      } catch (caught) {
        throw new AppFailure({ ...toAppError(caught, 'save-settings'), op: 'save-settings' });
      }
    },
    async connect(stored, saveChoice) {
      save = saveChoice;
      await apply(stored);
    },
  };
}
