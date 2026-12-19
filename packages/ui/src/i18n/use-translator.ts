// How a view gets its words (UI-03; 04 §2.3: the one AppContext carries i18n).
import { useApp } from '../shell/context.ts';
import { useStore } from '../shell/use-store.ts';
import type { Translator } from './types.ts';

/**
 * The interface language now: `const { t, format } = useTranslator()`. The view renders again
 * when the language changes, in place: the screen, its state and the focus stay (US-61 AC2).
 */
export function useTranslator(): Translator {
  return useStore(useApp().i18n.translator);
}
