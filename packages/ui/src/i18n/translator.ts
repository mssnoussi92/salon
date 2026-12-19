// A loaded catalogue as a Translator (UI-03).
import type { Messages } from './en.ts';
import { createFormats } from './format.ts';
import { DIRECTIONS, type Locale } from './locale.ts';
import type { Translator } from './types.ts';

type Message = (...args: readonly unknown[]) => string;

export function createTranslator(locale: Locale, messages: Messages): Translator {
  const table: Readonly<Record<string, unknown>> = messages;
  return {
    locale,
    dir: DIRECTIONS[locale],
    t: (key, ...args) => {
      const message = table[key];
      // A catalogue holds strings and functions of the key's parameters (`MessageArgs`).
      if (typeof message === 'function') return (message as Message)(...args);
      // The types rule out a missing key; the key itself shows a slip at run time.
      return typeof message === 'string' ? message : key;
    },
    format: createFormats(locale, messages),
  };
}
