// The household's libraries by title for the screens' tests (US-71): core's real cards over the
// LibraryServices that a test gives, one for each account. Imported by tests only.
import {
  cardOfRecords,
  copiesInOrder,
  createCardLibrary,
  createCardMemory,
  minuteFor,
  type CardLibraryDeps,
  type LibraryService,
  type OnAccount,
} from '@salon/core/app';
import type { AccountId, ItemKey, LibraryKey, Progress } from '@salon/core/domain';
import { derived, writable, type ReadableStore } from '@salon/core/ports';
import type { TogetherLists } from './types.ts';

export interface TitleMember {
  readonly id: AccountId;
  readonly libraryKey: LibraryKey;
  readonly service: LibraryService;
}

const nothing = (): void => undefined;

/** What `TogetherLists` has by title; `library` has what the pages and Home's rows read of it. */
export function listsByTitle(
  members: readonly TitleMember[],
  takingPart: ReadableStore<readonly AccountId[]> = writable(members.map(({ id }) => id)),
  byTitle: ReadableStore<boolean> = writable(true),
) {
  const serviceOf = (libraryKey: LibraryKey): LibraryService => {
    const member = members.find((each) => each.libraryKey === libraryKey);
    if (member === undefined) throw new Error('not a saved server');
    return member.service;
  };
  const isIn = (id: AccountId): boolean => takingPart.get().includes(id);
  /** The records of every member, or of those that take part. */
  const all = <T extends object>(
    pick: (service: LibraryService) => ReadableStore<readonly T[]>,
    order: (a: T, b: T) => number,
    everyone = false,
  ): ReadableStore<readonly (T & { readonly accountId: AccountId })[]> => {
    const known = new WeakMap<T, T & { readonly accountId: AccountId }>();
    return derived(
      [
        takingPart,
        ...members.map(({ service }) => pick(service)),
      ] as readonly ReadableStore<unknown>[],
      () =>
        members
          .filter(({ id }) => everyone || isIn(id))
          .flatMap(({ id, service }) =>
            pick(service)
              .get()
              .map((record) => {
                const one = known.get(record) ?? { ...record, accountId: id };
                known.set(record, one);
                return one;
              }),
          )
          .sort(order),
    );
  };
  const newest = (a: Progress, b: Progress): number => b.updatedAt - a.updatedAt;
  const added = (a: { addedAt: number }, b: { addedAt: number }): number => a.addedAt - b.addedAt;
  const records = (everyone: boolean) => ({
    progress: all((service) => service.progress, newest, everyone),
    favourites: {
      movie: all((service) => service.favourites.movie, added, everyone),
      series: all((service) => service.favourites.series, added, everyone),
    },
  });
  const library = {
    ...records(false),
    state: derived(
      members.map(({ service }) => service.state),
      (states) => ({ loaded: states.every(({ loaded }) => loaded) }),
    ),
    lastEpisodes: all((service) => service.lastEpisodes, newest),
    badges: derived(
      members.map(({ service }) => service.badges),
      (indexes) => ({
        size: 0,
        get: (key: ItemKey) =>
          indexes
            .map((index) => index.get(key))
            .find(({ fav, progress }) => fav || progress !== 'none') ?? {
            fav: false,
            progress: 'none' as const,
          },
      }),
    ),
    saved: {
      ...records(true),
      ready: () => Promise.all(members.map(({ service }) => service.ready())).then(nothing),
    },
    whole: derived(
      members.flatMap(({ service }) => [
        service.records,
        service.state,
      ]) as ReadableStore<unknown>[],
      () =>
        members.map(({ id, libraryKey, service }) => ({
          libraryKey,
          accountId: id,
          loaded: service.state.get().loaded,
          showAdult: false,
          records: service.records.get(),
        })),
    ),
    progressOf: (key: ItemKey) =>
      members.map(({ service }) => service.progressOf(key)).find((record) => record !== undefined),
    of: serviceOf,
  } as unknown as CardLibraryDeps['library'];
  const cardMemory = createCardMemory({ byTitle: () => byTitle.get() });
  const cards = createCardLibrary({
    library,
    positions: {
      recordProgress: (input, o) => serviceOf(input.libraryKey).recordProgress(input, o),
      flush: () => Promise.all(members.map(({ service }) => service.flush())).then(nothing),
    },
    records: { runImport: () => Promise.reject(new Error('no import here')) },
    memory: cardMemory,
    episodes: { list: () => Promise.resolve(null), same: () => Promise.resolve(null) },
    view: {
      together: derived([takingPart], ([ids]) => ids.length >= 2),
      takingPart,
      playsFrom: (key) =>
        members.find(({ id, libraryKey }) => libraryKey === key && isIn(id))?.id ?? null,
    },
    byTitle,
    clock: {
      after(_ms, fn) {
        queueMicrotask(fn);
        return nothing;
      },
    },
    log: { debug: nothing, info: nothing, warn: nothing, error: nothing },
  });
  return {
    library,
    byTitle,
    cards,
    cardMemory,
    copyOf(card) {
      const begun = cards.begun(card)?.copy ?? null;
      const choice = { accounts: takingPart.get(), languages: [] };
      return copiesInOrder(card, begun === null ? choice : { ...choice, begun })[0];
    },
    cardOf(records: readonly OnAccount<Progress>[]) {
      const card = cardOfRecords(records);
      if (card !== null) cardMemory.note(card);
      return card;
    },
    minuteOf: (card, key, durationSec) => minuteFor(cards.begun(card)?.record, key, durationSec),
  } as Pick<
    TogetherLists,
    'library' | 'byTitle' | 'cards' | 'cardMemory' | 'copyOf' | 'cardOf' | 'minuteOf'
  >;
}
