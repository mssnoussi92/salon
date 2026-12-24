// Copies of films and series in several accounts, for the tests of the cards (CORE-20). Placeholders
// only (AGENTS.md rule 2): provider1.example, invented titles. Imported by tests only.
import {
  itemKeyOf,
  itemTitleOf,
  libraryKeyOf,
  sourceKeyOf,
  type AccountId,
  type ItemSummary,
  type LangTag,
  type LibraryKey,
} from '../../../domain/index.ts';
import { accountOf } from '../sources.test-support.ts';
import type { AccountItem, TitleKind } from '../types.ts';
import { createCardJoin, keyCopies } from './join.ts';
import type { TitleCard } from './types.ts';

/** Accounts 1 to 3, in the accounts' order, each on a server of its own. */
export const [A, B, C] = [1, 2, 3].map((n) => accountOf(n).id) as [AccountId, AccountId, AccountId];

const libraryOf = (n: number): LibraryKey =>
  libraryKeyOf(
    sourceKeyOf('xtream', {
      scheme: 'http',
      host: `provider${String(n)}.example`,
      port: 8080,
    }),
  );

interface CopyOptions extends Partial<Omit<ItemSummary, 'kind' | 'name'>> {
  readonly kind?: TitleKind;
  /** The tags of its category. */
  readonly tags?: readonly LangTag[];
  /** The server's number, when it isn't the account's: two accounts on one server. */
  readonly server?: number;
}

/** The IDs count up, so two copies are never one stream by accident. */
let lastId = 0;

/** Account `n`'s copy of a film (or of a series), as its list gives it: with its clean title. */
export function copy(n: number, name: string, o: CopyOptions = {}): AccountItem {
  const { kind = 'movie', tags = [], id = String(++lastId), server = n, year, ...rest } = o;
  const libraryKey = libraryOf(server);
  return {
    accountId: accountOf(n).id,
    libraryKey,
    itemKey: itemKeyOf(libraryKey, kind, id),
    langHint: tags,
    item: { kind, id, name, ...itemTitleOf(name, year), categoryIds: ['7'], ...rest },
  };
}

/** The cards of the accounts' lists, each given whole. */
export function cardsOf(...lists: readonly (readonly AccountItem[])[]): readonly TitleCard[] {
  const join = createCardJoin();
  for (const list of lists) {
    join.add(keyCopies(list));
    join.endAccount();
  }
  return join.cards();
}

/** Each card by the raw names of its copies. */
export const namesOf = (cards: readonly TitleCard[]): string[][] =>
  cards.map(({ sources }) => sources.map(({ item }) => item.name));

/** The one card of `copies`, all of one title. */
export function cardOf(first: AccountItem, ...others: readonly AccountItem[]): TitleCard {
  return { key: 'card', sources: [first, ...others] };
}
