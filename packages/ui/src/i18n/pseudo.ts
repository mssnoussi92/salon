// The pseudo-locale (UI-03; PRD US-61 AC1; 04 §3.1; 05 §7.6): the catalogue with accented letters
// and text 35 % longer, in brackets, so a hard-coded string (no accents), a cut label (no closing
// bracket) or a box sized for English shows at a glance. Test-mode builds only, with `?lang=pseudo`
// (the composition root decides; a production build drops this module). It runs in the browser,
// so it lives here rather than in `tools/i18n-pseudo.ts` as 04 §3.1 first placed it.
import { FSI, PDI } from './bidi.ts';
import type { Messages } from './en.ts';

const PLAIN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ACCENTED = 'áƀçðéƒĝĥîĵķļɱñöþǫŕšţûṽŵẋýžÁƁÇÐÉƑĜĤÎĴĶĻṀÑÖÞǪŔŠŢÛṼŴẊÝŽ';

/** Words, not one long run of filler, so the padded text wraps the way a longer translation does. */
const FILLER = 'one two three four five six seven eight nine ten ';

/** US-61 AC1: "text 35 % longer than English". */
const GROWTH = 0.35;

/** Provider text a message isolated with `isolate()` stays as the provider wrote it. */
const ISOLATED = new RegExp(`(${FSI}[^${PDI}]*${PDI})`);

type Message = (...args: readonly unknown[]) => string;

/** `text` accented, in brackets, and padded to at least 135 % of its length. */
export function pseudoText(text: string): string {
  if (text === '') return text;
  const accented = text
    .split(ISOLATED)
    .map((piece) =>
      piece.startsWith(FSI)
        ? piece
        : piece.replace(/[A-Za-z]/g, (c) => ACCENTED.charAt(PLAIN.indexOf(c))),
    )
    .join('');
  // The brackets count towards the growth; a space and the filler make up the rest.
  const missing = Math.ceil(text.length * (1 + GROWTH)) - text.length - 2;
  const filler = missing > 0 ? ` ${FILLER.repeat(Math.ceil(missing / FILLER.length))}` : '';
  return `[${accented}${filler.slice(0, Math.max(0, missing))}]`;
}

/**
 * The catalogue with every interface text through `pseudoText`; a function's result is rewritten
 * after it runs. `format.*` stays as it is: those are the building blocks of dates, numbers and
 * durations, and brackets inside "21:40" would only hide what the test looks for.
 */
export function pseudoCatalogue(messages: Messages): Messages {
  const pseudo: Record<string, unknown> = {};
  for (const [key, message] of Object.entries(messages)) {
    if (key.startsWith('format.')) pseudo[key] = message;
    else if (typeof message === 'function') {
      // A catalogue holds strings and functions of the key's parameters (`MessageArgs`).
      pseudo[key] = (...args: readonly unknown[]) => pseudoText((message as Message)(...args));
    } else pseudo[key] = typeof message === 'string' ? pseudoText(message) : message;
  }
  // Same keys, and each value keeps its kind: a string stays a string, a function its parameters.
  return pseudo as Messages;
}
