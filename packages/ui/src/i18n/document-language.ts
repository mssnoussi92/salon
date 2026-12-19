// The page's own language and direction follow the interface (UI-03): `<html lang>` tells screen
// readers how to pronounce it (PRD §5.7), `<html dir>` is what the logical CSS and the
// `[dir='auto']` isolation in base.css work from (UI-02a, US-61 AC4–AC5).
import type { Unsubscribe } from '@salon/core/ports';
import type { I18n, Translator } from './types.ts';

/** Sets `lang` and `dir` on `root` (the `<html>` element) now and at every change of language. */
export function bindDocumentLanguage(i18n: I18n, root: HTMLElement): Unsubscribe {
  const apply = (translator: Translator): void => {
    root.setAttribute('lang', translator.locale);
    root.setAttribute('dir', translator.dir);
  };
  apply(i18n.translator.get());
  return i18n.translator.subscribe(apply);
}
