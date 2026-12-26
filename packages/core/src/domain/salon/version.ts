// The versions of the rules that a category's name is read by (US-72 PR 2a). They are apart from the
// rules because the data worker's first script needs the number, and that script is in the first
// download; the rules load with the first category list (CORE-18c).
import { LANGUAGE_RULES_VERSION } from '../language/words.ts';

/**
 * Raised by every change of themes.ts or read.ts, and of what they read with: the genres' words, the
 * quality marks, the adult words. tagger.test.ts fails until it is, with the versions of what is borrowed
 * and a hash of what each version stores.
 */
export const THEME_RULES_VERSION = 3;

/**
 * One number for the two, kept with the stored list (`rulesVersion`): the languages' version in the
 * thousands, the themes' in the rest. 4003 is languages 4 and themes 3. Whichever changes, the list is
 * read again, whole, from the names that are stored: the provider is asked for nothing. A list stored
 * before the themes has the languages' version alone, so it is read again too.
 */
export const CATEGORY_RULES_VERSION = LANGUAGE_RULES_VERSION * 1000 + THEME_RULES_VERSION;
