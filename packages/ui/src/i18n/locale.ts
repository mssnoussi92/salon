// The interface languages and how the app picks one (UI-03; PRD US-61 AC2, I18N-02; 05 §4.12.3,
// §7.6). Content languages are a separate setting (ADR-0019): this file never filters categories.
import type { WritingDirection } from '@salon/focus';

/** The interface languages of v0.1 (OD-02). The Arabic interface (`I18N-03`) comes Later. */
export type Locale = 'en' | 'fr';

/** Settings → Display → Interface language (05 §4.12.3): `auto` follows the device. */
export type LanguageChoice = 'auto' | Locale;

/**
 * The tag `Intl` formats each language with. English follows 05 §7.6 ("Tue 8 Dec, 21:40",
 * "1,240"): day before month, which is British English, not the US default of a bare `en`.
 */
export const INTL_TAGS: Readonly<Record<Locale, string>> = { en: 'en-GB', fr: 'fr' };

/** Both v0.1 languages run left to right; the focus engine reads it as `ui.dir` (ADR-0006). */
export const DIRECTIONS: Readonly<Record<Locale, WritingDirection>> = { en: 'ltr', fr: 'ltr' };

/**
 * The device's language as an interface language: French when the browser's language starts with
 * `fr`, English otherwise (US-61 AC2). `fr`, `fr-FR`, `fr_CA` are French; `fry` (Frisian) is not.
 */
export function deviceLocale(language: string | undefined): Locale {
  return language !== undefined && /^fr(?:[-_]|$)/i.test(language) ? 'fr' : 'en';
}

const LOCALES: readonly Locale[] = ['en', 'fr'];

/** An interface language from a stored value (`salon.boot`), or undefined when it isn't one. */
export function parseLocale(value: unknown): Locale | undefined {
  return LOCALES.find((locale) => locale === value);
}

/** A Settings choice from a stored value (UI-09): a language or `auto`; undefined otherwise. */
export function parseLanguageChoice(value: unknown): LanguageChoice | undefined {
  return value === 'auto' ? 'auto' : parseLocale(value);
}

/** The language a choice gives on this device. */
export function resolveLocale(choice: LanguageChoice, device: Locale): Locale {
  return choice === 'auto' ? device : choice;
}
