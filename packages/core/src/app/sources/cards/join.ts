// The films and series of several accounts as cards (CORE-20; DESIGN.md §2, §3; ADR-0020 §13). Two
// steps, because they cost very differently: `keyCopies` reads the names (the long part, 0.25 ms a
// name on Chromium 79 slowed 6 times), a slice at a time; `createCardJoin` puts the copies together,
// a map lookup each.
import {
  cardMatchOf,
  itemFactsOf,
  MATCHING_RULES,
  type CardMatch,
  type MatchingRules,
} from '../../../domain/index.ts';
import type { AccountItem } from '../types.ts';
import type { TitleCard } from './types.ts';

/** A copy with what it may share a card on; null when its name has no title word. */
export interface KeyedCopy {
  readonly copy: AccountItem;
  readonly match: CardMatch | null;
}

/** Reads the names of `copies`: one slice of an account's list at a time. */
export const keyCopies = (
  copies: readonly AccountItem[],
  rules: MatchingRules = MATCHING_RULES,
): KeyedCopy[] =>
  copies.map((copy) => {
    const facts = itemFactsOf(copy.item, copy.langHint, rules);
    return { copy, match: facts === null ? null : cardMatchOf(facts) };
  });

/** The key of a card that no other copy joins: its own account and ID. No match key starts with `|`. */
const ownKey = ({ accountId, item }: AccountItem): string => `|${accountId}|${item.id}`;

export interface CardJoin {
  /**
   * The next copies of the account in hand, in the order they are shown. The first account's come
   * slice by slice, so its first films are drawn at once; the others' lists are given whole.
   */
  add(copies: readonly KeyedCopy[]): void;
  /** That was all of this account's: the next copies are another's. */
  endAccount(): void;
  /**
   * The cards so far, read after a slice of the first account's or the end of another's. From one
   * read to the next a card never changes its place, its key or the copy it shows; one that got no
   * copy is the same object, so a grid draws nothing again.
   */
  cards(): readonly TitleCard[];
}

/**
 * One entry's cards, account by account, the account in use's first. A card stands where its first
 * copy does and shows that copy, so what an account adds comes after what was there.
 *
 * - Dated copies with one key are one card, the copies of one account too (HD and 4K, VF and VOSTFR).
 * - Undated ones are joined across accounts only, and only from an account that has a single one by
 *   that key: with two of them nobody can say which one another account's is.
 * - A stream that an account gives twice (in two of its categories) is one copy.
 *
 * Which copies are together never depends on the order of the accounts.
 */
export function createCardJoin(): CardJoin {
  /** In their places; null where an undated card went to another's (`endAccount`). */
  const cards: (TitleCard | null)[] = [];
  /** Where the card of a match key stands: dated ones, and undated ones of the accounts before. */
  const places = new Map<string, number>();
  /** This account's streams, and its undated cards: where, or -1 when there are two by a key. */
  let given = new Set<string>();
  let undated = new Map<string, number>();

  function join(at: number, copies: readonly AccountItem[]): void {
    const card = cards[at];
    if (card != null) cards[at] = { key: card.key, sources: [...card.sources, ...copies] };
  }

  return {
    add(copies) {
      for (const { copy, match } of copies) {
        if (given.has(copy.item.id)) continue;
        given.add(copy.item.id);
        const at = match?.dated === true ? places.get(match.key) : undefined;
        if (at !== undefined) {
          join(at, [copy]);
          continue;
        }
        if (match !== null) {
          const { key, dated } = match;
          if (dated) places.set(key, cards.length);
          else undated.set(key, undated.has(key) ? -1 : cards.length);
        }
        cards.push({ key: match?.dated === true ? match.key : ownKey(copy), sources: [copy] });
      }
    },

    endAccount() {
      for (const [key, at] of undated) {
        const card = cards[at];
        if (card == null) continue;
        const before = places.get(key);
        if (before === undefined) {
          places.set(key, at);
        } else {
          join(before, card.sources);
          cards[at] = null;
        }
      }
      given = new Set();
      undated = new Map();
    },

    cards: () => cards.filter((card): card is TitleCard => card !== null),
  };
}
