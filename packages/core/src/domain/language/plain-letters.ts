// A category's name with its styled letters made plain (CORE-18c): small capitals (`ᴛʀ`), raised
// letters (`ᴴᴰ`), the mathematical, full-width, circled and boxed ones. Providers write codes and
// qualities so. The text normaliser leaves them alone (ADR-0019 §7), as titles and the search do.
// Engine floor (03 §1.3): no Unicode property escapes.

/** A to Z but X, which has no small capital, and Q, which is too rare; the last is Cyrillic. */
const SMALL_CAPITALS = 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘʀꜱᴛᴜᴠᴡʏᴢғ';
const THEIR_LETTERS = 'ABCDEFGHIJKLMNOPRSTUVWYZF';

const SMALL_CAPITAL = new RegExp(`[${SMALL_CAPITALS}]`, 'g');
const RAISED = /[\u02B0-\u02B8\u02E0-\u02E4\u1D2C-\u1D6A\u1D9B-\u1DBF\u2071\u207F\u2C7D]+/g;
/** With the raised digits and `⁺`. */
const RAISED_MARKS =
  /[\u00B2\u00B3\u00B9\u02B0-\u02B8\u02E0-\u02E4\u1D2C-\u1D6A\u1D9B-\u1DBF\u2070-\u207F\u2C7D]+/g;
/** Those that Unicode says are the letter in another style. */
const COMPATIBLE =
  /(?:\uD835[\uDC00-\uDFFF]|[\u24B6-\u24E9\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A])+/g;
/** Letters in a box or a disc, two at least: one alone is a sign (parking, a blood group). */
const BOXED = /(?:\uD83C[\uDD30-\uDD49\uDD50-\uDD69\uDD70-\uDD89]\uFE0F?){2,}/g;
/** The three alphabets above start 32 code points apart. */
const BOXED_A = 0xdd30;

/** Most names have none: the longer look is for the others. */
const NON_ASCII = /[^\u0000-\u007F]/;
const isStyled = new RegExp(
  [SMALL_CAPITAL, RAISED, COMPATIBLE, BOXED].map(({ source }) => source).join('|'),
);

const plain = (text: string): string => text.normalize('NFKC');

/** Small capitals and raised letters become capitals: those that Unicode lacks are written small. */
export function withPlainLetters(name: string): string {
  if (!NON_ASCII.test(name) || !isStyled.test(name)) return name;
  return (
    name
      .replace(SMALL_CAPITAL, (letter) => THEIR_LETTERS.charAt(SMALL_CAPITALS.indexOf(letter)))
      // A word of its own, even when nothing parts it from the last one: `Exampleᴴᴰ`.
      .replace(RAISED, (letters) => ` ${plain(letters).toUpperCase()} `)
      .replace(COMPATIBLE, plain)
      .replace(BOXED, (letters) =>
        letters.replace(/\uD83C([\uDD30-\uDD89])\uFE0F?/g, (_, low: string) =>
          String.fromCharCode(65 + ((low.charCodeAt(0) - BOXED_A) % 32)),
        ),
      )
  );
}

/**
 * The same with the raised digits, which `withPlainLetters` leaves: with those, `⁴ᴷ` is one word. Each
 * raised run is a word of its own (`Example⁴ᴷ` is `Example 4K`). Raised ones first: some of them are
 * small capitals once plain (`ⱽᶦˢᶦᵒⁿ`).
 */
export const withPlainMarks = (name: string): string =>
  NON_ASCII.test(name)
    ? withPlainLetters(name.replace(RAISED_MARKS, (run) => ` ${plain(run)} `))
    : name;
