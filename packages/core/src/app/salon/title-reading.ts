// The films and the series of an entry of Salon's own list, without an index (US-72 PR 3b; ADR-0024
// §5.5): the reading of ./reading.ts, whose lists become the cards of US-71 (../sources/cards) and are
// read as the person nears the end of those that are there.
//
// - **One entry in all,** of films or of series, as for `TitleCards`: what is held is the device's.
// - **One card for each title,** by the cards' own join. A later list adds cards at the end, or copies
//   to cards that are there. Only the first list shows while its names are read: a copy without a year
//   may go on a card that is there, and nobody may have seen it on one of its own.
// - **Without a year** a copy joins another account's only when each of the two has one of that title
//   (US-71 AC2). Of an account with several lists in the entry nobody knows it before the last one is
//   read, and a card that shows can't be taken apart: its copies without a year have cards of their
//   own, as in the smart categories (US-64 AC5). The same stream is on one card all the same. When an
//   account gets a second list, or has one left, the cards are made again at the next opening.
// - **One account alone, or one chosen:** nothing is joined (US-71 AC12). A stream that two of its lists
//   have is one card. When that changes, the cards are made again.
// - **A title marked adult** shows in the entry of the adult lists and in no other, whatever the adult
//   switch says, and neither does a card with a copy marked so, another account's or not: it leaves
//   when the list with that copy is read (ADR-0024 §1). It is known from then on, in memory and for as
//   long as the entry is kept: read again, it doesn't come back until the marked copy does.
// - A list read anew, or one that leaves, makes the cards again. While the person is among them they keep
//   their order, and what is new goes to the end (`placeCards`).
import { itemKeyOf, type AccountId, type CardMatch } from '../../domain/index.ts';
import { createCardJoin, keyCopies, type CardJoin, type KeyedCopy } from '../sources/cards/join.ts';
import { placeCards } from '../sources/cards/place.ts';
import type { TitleCard } from '../sources/cards/types.ts';
import { isAdult } from '../sources/shown.ts';
import type { AccountsView, TitleKind } from '../sources/types.ts';
import { SALON_READING } from './limits.ts';
import {
  createEntryReader,
  type EntryReader,
  type Items,
  type ReadingDeps,
  type Shelf,
} from './reading.ts';
import type { SameLists } from './same-lists.ts';
import type { SalonRails, SalonTitles } from './types.ts';

const NO_CARDS: readonly TitleCard[] = [];

export interface SalonTitlesDeps extends Omit<ReadingDeps, 'rails' | 'sameLists'> {
  /** Salon's rail of each kind: which accounts have the same categories. */
  readonly rails: Readonly<Record<TitleKind, Pick<SalonRails, 'categories'>>>;
  /** Whether two accounts or more take part, under "All accounts". */
  readonly view: Pick<AccountsView, 'together'>;
  /** `maxCopiesOf` the device's byte guard. */
  readonly maxCopies: number;
  /** Of each kind (`ReadingDeps.sameLists`). */
  readonly sameListsOf?: Readonly<Record<TitleKind, SameLists>>;
}

/** The cards that are held stay in their order; without a remake `found` has them so already. */
function place(
  shown: readonly TitleCard[],
  found: readonly TitleCard[],
  held: number,
): readonly TitleCard[] {
  const isInOrder = held === 0 || shown.every(({ key }, at) => key === found[at]?.key);
  return isInOrder ? found : placeCards(shown, found, held, null).cards;
}

export function createSalonTitles(deps: SalonTitlesDeps): SalonTitles {
  const { together } = deps.view;
  /** What was read of a list's names, by the titles' IDs: the long part, done once for each list. */
  const matches = new WeakMap<Items, Map<string, CardMatch | null>>();
  /** The cards that every shelf begins with. */
  let before: readonly TitleCard[] = NO_CARDS;
  /** The entry that is open is the one of the adult lists. */
  let isAdultEntry = false;
  /** The entry that is open, or was last. */
  let opened = '';
  /** What is known to be marked adult in it: the titles, those of their cards, and the cards' keys. */
  const leftOut = new Set<string>();

  const isLeftOut = ({ key, sources }: TitleCard): boolean =>
    leftOut.size > 0 && (leftOut.has(key) || sources.some(({ itemKey }) => leftOut.has(itemKey)));

  function withoutAdult(cards: readonly TitleCard[]): readonly TitleCard[] {
    if (leftOut.size === 0) return cards;
    return cards.filter((card) => {
      if (!isLeftOut(card)) return true;
      leftOut.add(card.key);
      for (const { itemKey } of card.sources) leftOut.add(itemKey);
      return false;
    });
  }

  /** They stay as they are: their copies without a year join nothing, as those of an index. */
  function putFirst(join: CardJoin): void {
    for (const { key, sources } of before) {
      // A card's key is its match key, but for one that nothing joins (`CardJoin.cards`).
      const match = key.startsWith('|') ? null : { key, dated: true, title: '' };
      for (const copy of sources)
        join.add([{ copy, match }], deps.account(copy.accountId)?.sourceKey);
    }
  }

  function createShelf(): Shelf<TitleCard> {
    const joins = together.get();
    const join = createCardJoin();
    putFirst(join);
    let cards: readonly TitleCard[] | null = null;
    /** The first list, while its cards show and more of them come. */
    let growing: string | null = null;
    /** By list: whether its account was alone in the entry when it was added. */
    const wasOnly = new Map<string, readonly [AccountId, boolean]>();
    const rows = (): readonly TitleCard[] => (cards ??= withoutAdult(join.cards()));
    return {
      rows,
      isCurrent: () => joins === together.get(),
      isAsRead: (isOnlyNow) =>
        !joins || [...wasOnly.values()].every(([id, was]) => was === isOnlyNow(id)),
      async add({ key, member, server, given, shown, isOnly }, inSlices, draw) {
        const { accountId, libraryKey, category } = member;
        wasOnly.set(key, [accountId, isOnly]);
        const known = matches.get(given) ?? new Map<string, CardMatch | null>();
        matches.set(given, known);
        const grows = growing === key || rows().length === 0;
        if (grows) growing = key;
        const put = (copies: readonly KeyedCopy[]): void => {
          join.add(copies, server);
          cards = null;
        };
        const waiting: KeyedCopy[] = [];
        const adult = isAdultEntry ? [] : given.filter((item) => item.adult === true);
        for (const { kind, id } of adult) leftOut.add(itemKeyOf(libraryKey, kind, id));
        // They are joined too, to know their cards. First, so that no other copy of the same list shows before them.
        const all =
          adult.length === 0 ? shown : [...adult, ...shown.filter((item) => item.adult !== true)];
        const isWhole = await inSlices(
          all,
          (item) => {
            const copy = {
              accountId,
              libraryKey,
              item,
              itemKey: itemKeyOf(libraryKey, item.kind, item.id),
              langHint: category.langTags,
            };
            let match = joins ? known.get(item.id) : null;
            if (match === undefined) {
              match = keyCopies([copy])[0]?.match ?? null;
              known.set(item.id, match);
            }
            const keyed = { copy, match: match?.dated === true || isOnly ? match : null };
            if (grows) put([keyed]);
            else waiting.push(keyed);
          },
          grows ? draw : undefined,
        );
        if (!isWhole) return false;
        put(waiting);
        join.endAccount();
        growing = null;
        return true;
      },
    };
  }

  const readerOf = (kind: TitleKind): EntryReader<TitleCard> =>
    createEntryReader(
      {
        ...deps,
        rails: deps.rails[kind],
        ...(deps.sameListsOf === undefined ? {} : { sameLists: deps.sameListsOf[kind] }),
      },
      {
        kind,
        what: 'titles',
        maxItems: deps.maxCopies,
        ahead: deps.limits?.aheadCards ?? SALON_READING.aheadCards,
        createShelf,
        place,
      },
    );
  const readers = { movie: readerOf('movie'), series: readerOf('series') };

  return {
    open(kind, lists, after = NO_CARDS) {
      if (after !== before) readers[kind].forget();
      before = after;
      const entry = `${kind} ${lists.key}`;
      if (entry !== opened) leftOut.clear();
      opened = entry;
      isAdultEntry = lists.members.some(({ category }) => isAdult(category));
      readers[kind === 'movie' ? 'series' : 'movie'].forget();
      return readers[kind].open(lists);
    },
    forget() {
      readers.movie.forget();
      readers.series.forget();
      before = NO_CARDS;
      leftOut.clear();
    },
    isLeftOut,
  };
}
