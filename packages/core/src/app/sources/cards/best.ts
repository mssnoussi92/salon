// Which copy a card opens, the order of the others, and which one follows a copy that doesn't start
// (CORE-20; DESIGN.md §6, §7; OD-25 item 2, OD-26), pure. A person must be able to guess it: the one
// they had begun, else the one in their first language, else the one of the account in use; and of
// that account's, the one named 4K first.
import { copyLanguagesOf, foldWords, type LangTag } from '../../../domain/index.ts';
import type { AccountItem } from '../types.ts';
import type { CopyChoice, TitleCard } from './types.ts';

/**
 * How a name says 4K. DATA, folded. Tried first (OD-26): the household's providers write it on files
 * that aren't, so it says nothing against a copy, and the next one follows when it doesn't start. The
 * other quality words (HEVC, H.265, HDR, 8K, FHD) change no order.
 */
const FOUR_K_WORDS = ['4k', 'uhd', 'ultra hd', 'ultrahd', '2160p'];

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

export function isNamed4K({ item }: Pick<AccountItem, 'item'>): boolean {
  const name = ` ${foldWords(item.name).join(' ')} `;
  return FOUR_K_WORDS.some((words) => name.includes(` ${words} `));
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
 * order; the accounts' order; then among one account's: the one named 4K, the order the provider gives.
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
      isNamed4K(copy) ? 0 : 1,
    ];
    return { copy, columns };
  });
  ranked.sort((a, b) => compareColumns(a.columns, b.columns));
  // As many as there were, so at least one.
  return ranked.map(({ copy }) => copy) as [AccountItem, ...AccountItem[]];
}

const languagesOf = ({ item, langHint }: AccountItem): string =>
  copyLanguagesOf(item, langHint).join(',');

/** The other copies of `failed`'s own account, in the order above, but one known not to play here. */
const ownOthers = (
  card: TitleCard,
  failed: AccountItem,
  choice: CopyChoice,
): readonly AccountItem[] =>
  copiesInOrder(card, choice).filter(
    ({ accountId, itemKey, item }) =>
      accountId === failed.accountId &&
      itemKey !== failed.itemKey &&
      choice.cannotPlay?.(item) !== true,
  );

/**
 * The copies that may follow `failed` when it doesn't start or stops (OD-26; DESIGN.md §7): its own
 * account's, in its language, in the order above. They come before any other account, and need no
 * lookup. Not one known not to play here: it stays in Sources, for whoever wants to try it.
 *
 * Which failures lead here is the player's rule: never one of the whole account, which would refuse
 * the next copy too.
 */
export function nextCopies(
  card: TitleCard,
  failed: AccountItem,
  choice: CopyChoice,
): readonly AccountItem[] {
  const languages = languagesOf(failed);
  return ownOthers(card, failed, choice).filter((copy) => languagesOf(copy) === languages);
}

/**
 * Those that only a person may choose instead (Ask me, after the ones above): one of the two says its
 * language and the other says none, so nobody knows that it is the same. "Language not stated".
 */
export function unstatedCopies(
  card: TitleCard,
  failed: AccountItem,
  choice: CopyChoice,
): readonly AccountItem[] {
  const unstated = languagesOf(failed) === '';
  return ownOthers(card, failed, choice).filter((copy) => (languagesOf(copy) === '') !== unstated);
}
