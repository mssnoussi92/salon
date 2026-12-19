// The i18n service's public types (UI-03; 04 §2.3, §3.1). FE-1's own, not a CORE-01 contract.
import type { ReadableStore } from '@salon/core/ports';
import type { WritingDirection } from '@salon/focus';
import type { Messages } from './en.ts';
import type { Formats } from './format.ts';
import type { LanguageChoice, Locale } from './locale.ts';

export type MessageKey = Extract<keyof Messages, string>;

/** A message's parameters: none for a string, the function's own for a function. */
export type MessageArgs<K extends MessageKey> = Messages[K] extends (...args: infer A) => string
  ? A
  : [];

/** The interface in one language: what views render with (`useTranslator()`). */
export interface Translator {
  readonly locale: Locale;
  /** The interface's writing direction (`ui.dir`, 03 §3.5), on `<html dir>`. */
  readonly dir: WritingDirection;
  /**
   * The message `key` in this language: `t('shell.screen.retry')`, `t('movies.count', 3)`. Keys
   * and parameters are checked at compile time. Provider text inside a message goes through
   * `isolate()` in the catalogue; on its own, it is rendered with `ProviderText` (US-61 AC4).
   */
  readonly t: <K extends MessageKey>(key: K, ...args: MessageArgs<K>) => string;
  readonly format: Formats;
}

/**
 * The interface language for the whole app, carried by `AppContext.i18n` (04 §2.3). Screen
 * models keep codes and parameters, never translated text; views translate when they render, so
 * a change of language redraws the current screen in place (US-61 AC2).
 */
export interface I18n {
  /** The language now; `choose` replaces it at once, without a reload. */
  readonly translator: ReadableStore<Translator>;
  /** What the user picked, stored as a device setting (UI-09); `auto` follows the device. */
  readonly choice: ReadableStore<LanguageChoice>;
  /** What `auto` gives on this device, for "Automatic (‹English›)" (05 §4.12.3). */
  readonly deviceLocale: Locale;
  /**
   * Loads the language's catalogue if it isn't loaded yet (a lazy chunk), switches to it, then
   * stores the choice on this device (UI-09). The last call wins when two overlap. A failed load
   * changes nothing and rejects with the load's error. A choice that applied but wasn't stored
   * (the library didn't open, or the write failed) rejects with an AppFailure, op
   * `save-settings`: the language holds for this page only.
   */
  choose(choice: LanguageChoice): Promise<void>;
}
