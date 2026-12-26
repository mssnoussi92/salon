// Home's rows by title (US-71 AC7, AC8; 05 §4.5; core's sources/cards/DESIGN.md §8, §11): what the
// household's libraries hold, each film, episode and series once, whichever accounts have it. Each card
// is a title's first record, the newest minute or the first star, so Home draws it as any record.
import type { AccountItem, BadgeIndex, OnAccount, TitleRecords } from '@salon/core/app';
import type { AccountId, Favourite, ItemKey, Progress } from '@salon/core/domain';
import { derived, type ReadableStore } from '@salon/core/ports';
import type { TogetherLists } from '../../shell/types.ts';
import type { HomeRecord } from './types.ts';

type Saved = Favourite | Progress;
type Row<T extends Saved> = ReadableStore<readonly HomeRecord<T>[]>;

const sameItems = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length === b.length && a.every((item, i) => item === b[i]);

export interface TitleRows {
  readonly state: ReadableStore<{ readonly loaded: boolean }>;
  readonly continueWatching: Row<Progress>;
  readonly favourites: Readonly<Record<'movie' | 'series', Row<Favourite>>>;
  /** The badges, a favourite film's of the copy watched last. */
  readonly badges: ReadableStore<BadgeIndex>;
  /** What Up next reads: every copy of what Continue watching shows is there, not only its card's. */
  readonly upNext: Pick<TogetherLists['library'], 'badges' | 'progressOf'> & {
    readonly [Name in 'continueWatching' | 'lastEpisodes']: Row<Progress>;
  };
  /**
   * A card is opened or played: its title is met, so that its minute and its star go to each account
   * that has it (AC9). Gives the copy that a favourite's card opens (AC5); null for a damaged record.
   */
  open(record: HomeRecord<Saved>): AccountItem | null;
  /** "Remove from Continue watching": the title, in every library. */
  remove(record: HomeRecord<Progress>): Promise<void>;
}

/** `named`: several accounts are shown, so a card says its own; one alone is named nowhere. */
export function rowsByTitle(lists: TogetherLists, named: boolean): TitleRows {
  const { cards, library } = lists;
  /** Each card's title: the records that it stands for. */
  const titles = new WeakMap<Saved, TitleRecords<Saved>>();
  const unnamed = new WeakMap<Saved, Saved>();
  const cardOf = <T extends Saved>(record: OnAccount<T>): HomeRecord<T> => {
    if (named) return record;
    const known = unnamed.get(record);
    if (known !== undefined) return known as T;
    const card: { accountId?: AccountId } & Saved = { ...record };
    delete card.accountId;
    unnamed.set(record, card);
    return card as T;
  };
  const firsts = <T extends Saved>(of: ReadableStore<readonly TitleRecords<T>[]>): Row<T> =>
    derived(
      [of],
      ([all]) =>
        all.map((records) => {
          const card = cardOf(records[0]);
          titles.set(card, records as unknown as TitleRecords<Saved>);
          return card;
        }),
      sameItems,
    );
  const recordsOf = <T extends Saved>(record: HomeRecord<T>): TitleRecords<T> =>
    (titles.get(record) ?? [record]) as unknown as TitleRecords<T>;
  const films = cards.favourites.movie;

  return {
    state: cards.state,
    continueWatching: firsts(cards.continueWatching),
    favourites: { movie: firsts(films), series: firsts(cards.favourites.series) },
    badges: derived([library.badges, films], ([badges, all]) => {
      const newest = new Map<ItemKey, ItemKey>();
      for (const [first, ...others] of all) {
        let last = library.progressOf(first.itemKey);
        for (const { itemKey } of others) {
          const one = library.progressOf(itemKey);
          if (one !== undefined && one.updatedAt > (last?.updatedAt ?? 0)) last = one;
        }
        if (last !== undefined && last.itemKey !== first.itemKey) {
          newest.set(first.itemKey, last.itemKey);
        }
      }
      return newest.size === 0
        ? badges
        : { size: badges.size, get: (key) => badges.get(newest.get(key) ?? key) };
    }),
    upNext: {
      badges: library.badges,
      progressOf: (itemKey) => library.progressOf(itemKey),
      continueWatching: derived([cards.continueWatching], ([all]) => all.flat(), sameItems),
      lastEpisodes: firsts(cards.lastEpisodes),
    },
    open(record) {
      const card = lists.cardOf(recordsOf(record));
      if (card === null) return null;
      void cards.opened(card);
      return lists.copyOf(card);
    },
    remove: (record) => cards.remove(recordsOf(record)),
  };
}
