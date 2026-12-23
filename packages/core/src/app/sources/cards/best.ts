// Which copy a card opens, and the order of the others (CORE-20; DESIGN.md §6; OD-25 item 2), pure. A
// person must be able to guess it: the one they had begun, else the one in their first language, else
// the one of the account in use, and never a 4K one by itself when that account has another.
import { copyLanguagesOf, foldWords, type LangTag } from '../../../domain/index.ts';
import type { AccountItem } from '../types.ts';
import type { CopyChoice, TitleCard } from './types.ts';

/**
 * Words of a name that ask more of the device and of the line than the usual copy. DATA, folded.
 * Whether the device plays them is known only once its details name the codecs, on some panels.
 */
const HEAVY_WORDS = [
  '4k',
  '8k',
  'uhd',
  'ultra hd',
  '2160p',
  'hdr',
  'hdr10',
  'hevc',
  'h265',
  'h 265',
  'x265',
];

/** Whether a copy is in a wanted language: one dubbed into Arabic is Arabic, a subtitled one isn't. */
const speaks = (tags: readonly LangTag[], wanted: LangTag | undefined): boolean =>
  wanted !== undefined &&
  !tags.includes('sub') &&
  (tags.includes(wanted) || (wanted === 'ar' && tags.includes('dub-ar')));

/**
 * How well a copy's languages suit, the smaller the better: a wanted one, in the household's order;
 * not known (it may be); subtitled (its sound is in another language); another language.
 */
function languageRank(tags: readonly LangTag[], wanted: readonly LangTag[]): number {
  if (tags.length === 0) return wanted.length;
  if (tags.includes('sub')) return wanted.length + 1;
  const at = wanted.findIndex((tag) => speaks(tags, tag));
  return at === -1 ? wanted.length + 2 : at;
}

function isHeavy({ item }: AccountItem): boolean {
  const name = ` ${foldWords(item.name).join(' ')} `;
  return HEAVY_WORDS.some((words) => name.includes(` ${words} `));
}

/** Smaller first, column after column. */
function compareColumns(a: readonly number[], b: readonly number[]): number {
  for (const [i, value] of a.entries()) {
    const other = b[i] ?? 0;
    if (value !== other) return value - other;
  }
  return 0;
}

/**
 * The card's copies, the one it opens first, the others in the order to offer them: can be played now;
 * the one begun last; the household's first language; the account in use; its other languages in their
 * order; the accounts' order; then among one account's: not 4K, the order the provider gives.
 */
export function copiesInOrder(
  { sources }: TitleCard,
  { accounts, languages, begun, out, cannotPlay }: CopyChoice,
): readonly [AccountItem, ...AccountItem[]] {
  const ranked = sources.map((copy) => {
    const at = accounts.indexOf(copy.accountId);
    const tags = copyLanguagesOf(copy.item, copy.langHint);
    const columns = [
      out?.(copy.accountId) === true || cannotPlay?.(copy.item) === true ? 1 : 0,
      copy.itemKey === begun?.itemKey ? 0 : 1,
      speaks(tags, languages[0]) ? 0 : 1,
      at === 0 ? 0 : 1,
      languageRank(tags, languages),
      at === -1 ? accounts.length : at,
      isHeavy(copy) ? 1 : 0,
    ];
    return { copy, columns };
  });
  ranked.sort((a, b) => compareColumns(a.columns, b.columns));
  // As many as there were, so at least one.
  return ranked.map(({ copy }) => copy) as [AccountItem, ...AccountItem[]];
}
