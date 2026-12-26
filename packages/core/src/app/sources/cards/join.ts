// The films and series of several accounts as cards (CORE-20; DESIGN.md §2, §3; ADR-0020 §13). Two
// steps, because they cost very differently: `keyCopies` reads the names (the long part, 0.25 ms a
// name with a year on Chromium 79 slowed 6 times), a slice at a time; `createCardJoin` puts the
// copies together, a map lookup each.
import {
  cardMatchOf,
  ITEM_MATCHING_RULES,
  type CardMatch,
  type ItemMatchingRules,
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
  rules: ItemMatchingRules = ITEM_MATCHING_RULES,
): KeyedCopy[] =>
  copies.map((copy) => ({ copy, match: cardMatchOf(copy.item, copy.langHint, rules) }));

/** The key of a card that no other copy joins: its own account and ID. No match key starts with `|`. */
const ownKey = ({ accountId, item }: AccountItem): string => `|${accountId}|${item.id}`;

export interface CardJoin {
  /**
   * The next copies of the account in hand, in the order they are shown. The first account's come
   * slice by slice, so its first films are drawn at once; the others' lists are given whole.
   *
   * `server`: the provider's (`sourceKey`), for whom two accounts may share a library and not a server
   * (one was replaced and kept it): the same IDs are other films then. Absent: a library is one server's.
   */
  add(copies: readonly KeyedCopy[], server?: string): void;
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
 * - One stream is on one card, whoever gives it: two accounts on one server have the same ones, and
 *   that is certain where a title isn't. An account that gives it twice (in two of its categories)
 *   gives one copy.
 * - Dated copies with one key are one card, the copies of one account too (HD and 4K, VF and VOSTFR).
 * - Undated ones are joined across servers only, and only from an account that has a single one by
 *   that key: with two of them nobody can say which one another account's is. The first account of a
 *   server says it for the server: what another one has besides is on cards of its own.
 *
 * Which copies are together never depends on the order of the accounts, but for that last point: two
 * accounts of one server whose lists differ. A card that is shown would have to go otherwise.
 */
export function createCardJoin(): CardJoin {
  /** In their places; null where an undated card went to another's (`endAccount`). */
  const cards: (TitleCard | null)[] = [];
  /** Where the card of a match key stands: dated ones, and undated ones of the accounts before. */
  const places = new Map<string, number>();
  /** Where the card of a stream stands. */
  const streams = new Map<string, number>();
  /** The undated keys that an account has had, by its server: no other account of it joins by them. */
  const settled = new Map<string, Set<string>>();
  /** This account's undated cards: where, or -1 when there are two by a key. */
  let undated = new Map<string, number>();
  let server: string | undefined;
  /** What tells a stream from every other one. */
  let streamsOf: string | undefined;
  let streamOf = ({ itemKey }: AccountItem): string => itemKey;

  function join(at: number, copies: readonly AccountItem[]): void {
    const card = cards[at];
    if (card == null) return;
    cards[at] = { key: card.key, sources: [...card.sources, ...copies] };
    for (const copy of copies) streams.set(streamOf(copy), at);
  }

  return {
    add(copies, givenBy) {
      if (givenBy !== undefined && givenBy !== streamsOf) {
        streamsOf = givenBy;
        streamOf = ({ item }) => `${givenBy}|${item.kind}|${item.id}`;
      }
      for (const { copy, match } of copies) {
        const { accountId, itemKey, libraryKey } = copy;
        server = givenBy ?? libraryKey;
        const same = streams.get(streamOf(copy));
        const at = same ?? (match?.dated ? places.get(match.key) : undefined);
        if (at !== undefined) {
          // Asked of the card, not of this turn: an account's second list may come after others'.
          const has = (one: AccountItem): boolean =>
            one.itemKey === itemKey && one.accountId === accountId;
          if (same === undefined || !cards[at]?.sources.some(has)) join(at, [copy]);
          continue;
        }
        if (match !== null) {
          const { key, dated } = match;
          if (dated) places.set(key, cards.length);
          else if (!settled.get(server)?.has(key)) {
            undated.set(key, undated.has(key) ? -1 : cards.length);
          }
        }
        streams.set(streamOf(copy), cards.length);
        cards.push({ key: match?.dated ? match.key : ownKey(copy), sources: [copy] });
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
      if (server !== undefined) {
        settled.set(server, new Set([...(settled.get(server) ?? []), ...undated.keys()]));
      }
      undated = new Map();
      server = undefined;
    },

    cards: () => cards.filter((card): card is TitleCard => card !== null),
  };
}
