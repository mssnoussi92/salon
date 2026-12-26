// The title of a film's or a series' page across the accounts (US-71 AC7 to AC9; ADR-0020 §13; core's
// sources/cards/DESIGN.md §8, §11): one star and one minute, whichever copy the page shows, over the
// libraries read by title. Framework-free; both pages use it.
// - The page's card is the one it was opened from (a grid, the search, Home), else one of the copy it
//   shows. It is met as the page opens: what another account of the title knew comes to this copy's
//   library (`opened`), and what plays from here is known when it is left.
// - Null with one saved account, or one chosen: the page then reads and writes its own library.
import type { AccountItem, SnapshotExtras, TitleCard, TitleRecords } from '@salon/core/app';
import {
  itemKeyOf,
  type ItemKey,
  type ItemSummary,
  type Progress,
  type SeriesDetail,
} from '@salon/core/domain';
import { derived, type ReadableStore, type Unsubscribe } from '@salon/core/ports';
import type { AppContext } from '../../shell/types.ts';
import { progressFacts } from '../browse/markers.ts';
import { resumePointOf, samePoint, type ResumePoint } from './resume.ts';
import type { DetailAccount } from './types.ts';

/** The page's copy, and the card it is on. */
export interface ShownCopy {
  readonly card: TitleCard;
  readonly copy: AccountItem;
}

export interface PageTitle {
  /** Null until the item is known. */
  readonly shown: ReadableStore<ShownCopy | null>;
  /** The title's copy begun last; null when none was, or while the libraries are read. */
  readonly begun: ReadableStore<ItemKey | null>;
  /** Any copy of the title has the star, one that isn't on the page's card too. */
  readonly starred: ReadableStore<boolean>;
  /** The star of the title, `extras` kept with this page's copy. Rejects when it wasn't saved. */
  star(on: boolean, extras: SnapshotExtras): Promise<void>;
  /** Where this copy goes on from; `durationSec`: how long it is, once the page knows. */
  resume(durationSec: ReadableStore<number | undefined>): ReadableStore<ResumePoint | null>;
  /**
   * The minutes of the title leave every library: a film's, or those of the `episodes` begun. Null
   * when there is none.
   */
  removeMinutes(episodes?: readonly ItemKey[]): Promise<void> | null;
  /** The series' episodes are read: its last one goes on here (DESIGN.md §9). */
  read(list: Pick<SeriesDetail, 'episodes'>): void;
  dispose(): void;
}

export interface PageTitleDeps {
  readonly kind: 'movie' | 'series';
  /** From the route: this copy's own star and minute are known before the item is. */
  readonly id: string;
  readonly active: ReadableStore<DetailAccount | null>;
  readonly item: ReadableStore<ItemSummary | null>;
}

export function pageTitle(
  ctx: AppContext,
  { kind, id, active, item }: PageTitleDeps,
): PageTitle | null {
  const lists = ctx.services.across?.loaded() ?? null;
  if (lists === null || !lists.byTitle.get()) return null;
  const { cards, cardMemory, library } = lists;

  const shown = derived([item, active], ([film, account]): ShownCopy | null => {
    if (film === null || account === null) return null;
    const { id: accountId, libraryKey } = account;
    const itemKey = itemKeyOf(libraryKey, kind, film.id);
    const met = cardMemory.of(itemKey);
    const known = met?.sources.find((copy) => copy.itemKey === itemKey);
    const copy: AccountItem = {
      accountId,
      libraryKey,
      itemKey,
      item: film,
      langHint: known?.langHint ?? [],
    };
    // A card of this copy alone is made again: the details may have said its year.
    const card: TitleCard =
      met !== undefined && met.sources.length > 1 ? met : { key: itemKey, sources: [copy] };
    return { card, copy };
  });

  const meet = (): void => {
    const now = shown.get();
    if (now === null) return;
    cardMemory.note(now.card);
    void cards.opened(now.card);
  };
  const stops: Unsubscribe[] = [shown.subscribe(meet)];
  meet();

  /** The page's copy in its own library, while its item isn't known. */
  const own = () => {
    const account = active.get();
    if (account === null) return null;
    const { libraryKey } = account;
    return { itemKey: itemKeyOf(libraryKey, kind, id), of: library.of(libraryKey) };
  };

  const starStores = [
    shown,
    library.badges,
    library.saved.favourites[kind],
  ] as readonly ReadableStore<unknown>[];

  return {
    shown,

    begun: derived(
      [shown, library.badges, library.saved.progress] as readonly ReadableStore<unknown>[],
      () => {
        const card = shown.get()?.card;
        return (card && cards.begun(card)?.copy?.itemKey) ?? null;
      },
    ),

    starred: derived(starStores, () => {
      const now = shown.get();
      if (now === null) {
        const copy = own();
        return copy?.of.isFavourite(copy.itemKey) === true;
      }
      return cards.starred(now.card);
    }),

    star(on, extras) {
      const now = shown.get();
      if (now === null) return Promise.reject(new Error('the page has no item yet'));
      return cards.star(now.card, now.copy, on, extras);
    },

    resume: (durationSec) =>
      derived(
        [
          shown,
          durationSec,
          library.badges,
          library.saved.progress,
        ] as readonly ReadableStore<unknown>[],
        () => {
          const now = shown.get();
          if (now === null) {
            const copy = own();
            return copy === null ? null : resumePointOf(copy.of, copy.itemKey);
          }
          const minute = lists.minuteOf(now.card, now.copy.itemKey, durationSec.get());
          return minute === null ? null : progressFacts(minute);
        },
        samePoint,
      ),

    removeMinutes(episodes) {
      const card = shown.get()?.card;
      if (card === undefined) return null;
      const newest = episodes === undefined ? cards.begun(card)?.record.itemKey : undefined;
      const keys = new Set<ItemKey | undefined>(
        episodes ?? [newest, ...card.sources.map(({ itemKey }) => itemKey)],
      );
      const [first, ...others] = library.saved.progress
        .get()
        .filter(({ itemKey }) => keys.has(itemKey));
      if (first === undefined) return null;
      const records: TitleRecords<Progress> = [first, ...others];
      return cards.remove(records);
    },

    read(list) {
      const now = shown.get();
      if (now !== null) void cards.opened(now.card, { copy: now.copy, list });
    },

    dispose() {
      for (const stop of stops.splice(0)) stop();
    },
  };
}
