// i18n (UI-03; 04 §3.1): typed catalogues split per area, `t()` with checked parameters, plurals,
// `Intl` formats with fallbacks, the pseudo-locale, the interface language (stored from UI-09) and
// provider text.
// The catalogues themselves (`en.ts`, `fr.ts`) load as lazy chunks through `createI18n`.
export { isolate } from './bidi.ts';
export { createI18n, type I18nHandle, type I18nOptions } from './create-i18n.ts';
export { bindDocumentLanguage } from './document-language.ts';
export type { Messages } from './en.ts';
export type { Formats } from './format.ts';
export { parseLanguageChoice, parseLocale, type LanguageChoice, type Locale } from './locale.ts';
export { plural, type PluralForms } from './plural.ts';
export { ProviderText, type ProviderTextProps } from './provider-text.tsx';
export { pseudoCatalogue } from './pseudo.ts';
export type { I18n, MessageArgs, MessageKey, Translator } from './types.ts';
export { useTranslator } from './use-translator.ts';
