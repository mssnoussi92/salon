// Which copy a card opens, and the order of the others (CORE-20; DESIGN.md §6), pure. A person must be
// able to guess it: the one they had begun, else the one in their language, else the one of the
// account in use, and never a 4K one by itself when there is another.
import { foldWords, type ItemSummary, type LangTag } from '../../../domain/index.ts';
import type { AccountItem } from '../types.ts';
import { languagesOf } from './languages.ts';
import type { CopyChoice, TitleCard } from './types.ts';

/**
 * Words of a name that ask more of the device and of the line than the usual copy. DATA, folded.
 * Whether the device plays them is known only once its details name the codecs, on some panels.
 */
const HEAVY_WORDS = ['4k', '8k', 'uhd', '2160p', 'hdr', 'hevc', 'h265', 'x265'];

/**
 * How well a copy's languages suit, the smaller the better: a wanted one, in the household's order;
 * not known (it may be); subtitled (its sound is in another language); another language.
 */
function languageRank(tags: readonly LangTag[], wanted: readonly LangTag[]): number {
  if (tags.length === 0) return wanted.length;
  if (tags.includes('sub')) return wanted.length + 1;
  const at = wanted.findIndex(
    (tag) => tags.includes(tag) || (tag === 'ar' && tags.includes('dub-ar')),
  );
  return at === -1 ? wanted.length + 2 : at;
}

const isHeavy = (item: ItemSummary): boolean =>
  foldWords(item.name).some((word) => HEAVY_WORDS.includes(word));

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
 * the one begun last; the language; the account; not 4K; the order the provider gives.
 */
export function copiesInOrder(
  { sources }: TitleCard,
  { accounts, languages, begun, out, cannotPlay }: CopyChoice,
): readonly [AccountItem, ...AccountItem[]] {
  const ranked = sources.map((copy) => {
    const at = accounts.indexOf(copy.accountId);
    const columns = [
      out?.(copy.accountId) === true || cannotPlay?.(copy.item) === true ? 1 : 0,
      copy.itemKey === begun?.itemKey ? 0 : 1,
      languageRank(languagesOf(copy), languages),
      at === -1 ? accounts.length : at,
      isHeavy(copy.item) ? 1 : 0,
    ];
    return { copy, columns };
  });
  ranked.sort((a, b) => compareColumns(a.columns, b.columns));
  // As many as there were, so at least one.
  return ranked.map(({ copy }) => copy) as [AccountItem, ...AccountItem[]];
}
