// Test support for the screens that show errors (US-51a): an AppError's words and an action's
// label as the panel shows them, in either language. Imported by tests only.
import { describeError, type ErrorAction, type ErrorContext } from '@salon/core/app';
import type { AppError } from '@salon/core/domain';
import { en } from '../../i18n/en.ts';
import { fr } from '../../i18n/fr.ts';
import { createTranslator } from '../../i18n/translator.ts';
import type { Translator } from '../../i18n/types.ts';
import { actionLabel, errorWords, type ErrorWords } from './words.ts';

type Language = 'en' | 'fr';

const translatorFor = (language: Language): Translator =>
  createTranslator(language, language === 'fr' ? fr : en);

/** The title and sentence of `error` (`subject`: the screen's own title for a load). */
export function wordsFor(
  error: AppError,
  context: ErrorContext = {},
  language: Language = 'en',
  subject?: string,
): ErrorWords {
  return errorWords(describeError(error, context), translatorFor(language), subject);
}

/** An action's label: "Try again", "Réessayer". */
export function labelFor(action: ErrorAction, language: Language = 'en'): string {
  return actionLabel(action, translatorFor(language));
}
