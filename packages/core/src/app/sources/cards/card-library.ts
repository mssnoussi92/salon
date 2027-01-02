// The household's libraries by title (CORE-20; DESIGN.md §8, §11; OD-25 item 3; PRD US-71 AC7 to AC9):
// Continue watching, Up next and the favourites once for each title, and a star or a minute in each
// library that has the title, so an account that goes away takes nothing with it. Main thread.
//
// - Records stay one per copy, in its own server's library: no store is added, nothing is migrated,
//   and joining changes nothing. The rules are ./records.ts's; the records and the writes are
//   AccountsLibrary's and the app's LibraryService's, one writer as before.
// - The rows go by `AccountsView.together`. What is asked of one card goes by `goesByTitle`: with one
//   account left, the libraries of those that ended are read all the same.
// - A library is written only through a copy on the card that says the same title and the same year
//   (`copiesToWrite`), and whose account is still there and shown.
// - One thing at a time: a star taken off waits for the one that `opened` is writing, or it would come
//   back.
// - An adult title stays hidden wherever its record goes (ADR-0020 §10.3): what is written has the mark
//   of any copy on the card, and a row judges a record by every record of its title. One judged so
//   gets the mark itself (./adult-marks.ts): the account that said it may go.
// - Logs carry codes only, never a title, a card's key, an account or a host.
import {
  AppFailure,
  toAppError,
  type Favourite,
  type ItemKey,
  type LibraryKey,
  type LibrarySnapshot,
  type Progress,
  type ProgressInput,
} from '../../../domain/index.ts';
import { derived, type Clock, type Logger, type ReadableStore } from '../../../ports/index.ts';
import type { AccountsLibrary, OnAccount, WholeLibrary } from '../../library/accounts-library.ts';
import type { LibraryStore } from '../../library/library-repository.ts';
import { CONTINUE_WATCHING_LIMIT, sameItems, stateOf } from '../../library/library-service.ts';
import type { LibraryService } from '../../library/service-types.ts';
import { librarySnapshotOf, type SnapshotExtras } from '../../library/snapshot.ts';
import { episodeCopy, type EpisodeCopy } from '../episode-item.ts';
import { joinsCopies } from '../taking-part.ts';
import type { AccountItem, AccountsView, TitleKind } from '../types.ts';
import { isMarkedAdult, markedAdult, storeAdultMarks } from './adult-marks.ts';
import {
  adultTitlesIn,
  copiesToWrite,
  joinLastEpisodes,
  joinRecords,
  lastEpisodeOf,
  newestOf,
  recordsLike,
  recordsOfTitle,
} from './records.ts';
import { sameEpisode } from './series.ts';
import type {
  CardEpisodes,
  CardLibrary,
  CardMemory,
  SeriesList,
  TitleCard,
  TitleRecords,
} from './types.ts';

export interface CardLibraryDeps {
  readonly library: Omit<AccountsLibrary, 'dispose'>;
  /** The app's LibraryService: it writes every position, whatever its library. */
  readonly positions: Pick<LibraryService, 'recordProgress' | 'flush'>;
  /** salon-library's repository: an adult title's mark, with no new date. */
  readonly records: Pick<LibraryStore, 'runImport'>;
  readonly memory: Pick<CardMemory, 'of'>;
  /** The same episode in another account: an episode's minute goes there. */
  readonly episodes: Pick<CardEpisodes, 'list' | 'same'>;
  readonly view: Pick<AccountsView, 'together' | 'takingPart' | 'playsFrom'>;
  /** `goesByTitle` of the app's view and accounts. */
  readonly byTitle: ReadableStore<boolean>;
  readonly clock: Pick<Clock, 'after'>;
  readonly log: Logger;
}

/** The own record is written this long after the others': its date is the newest on any clock. */
const LATER_MS = 10;

/** A store made at its first use: a row that no screen asks for reads no library. */
function lazily<T>(make: () => ReadableStore<T>): ReadableStore<T> {
  let made: ReadableStore<T> | undefined;
  const store = (): ReadableStore<T> => (made ??= make());
  return { get: () => store().get(), subscribe: (listener) => store().subscribe(listener) };
}

/** What the libraries hold, whether their choices show it or not. */
const everyRecordOf = (libraries: readonly WholeLibrary[]): OnAccount<Progress | Favourite>[] =>
  libraries.flatMap(({ accountId, records }) =>
    records.map((record) => ({ ...record, accountId })),
  );

const isMinute = (record: OnAccount<Progress | Favourite>): record is OnAccount<Progress> =>
  'positionSec' in record;

interface Judged {
  readonly mayShow: (record: LibrarySnapshot) => boolean;
  readonly unmarked: readonly (Progress | Favourite)[];
}

const alone = <T extends LibrarySnapshot>(record: OnAccount<T>): TitleRecords<T> => [record];

/** The same titles with the same records: a row that didn't change is the same array. */
const sameTitles = (
  a: readonly (readonly unknown[])[],
  b: readonly (readonly unknown[])[],
): boolean => a.length === b.length && a.every((title, i) => sameItems(title, b[i] ?? []));

/**
 * What a library keeps of a copy, as its pages write it: with its category's tags when it has any, and
 * the adult mark of its title, whichever account says it.
 */
const recordOf = (
  { libraryKey, item, langHint }: AccountItem,
  adult: boolean,
  durationSec?: number,
): LibrarySnapshot =>
  librarySnapshotOf(libraryKey, item, {
    adult,
    ...(langHint.length === 0 ? {} : { langTags: langHint }),
    ...(durationSec === undefined ? {} : { durationSec }),
  });

/** The star of the copy whose page is open, with what the page knows beyond the list. */
function starOn(copy: AccountItem, adult: boolean, extras: SnapshotExtras): LibrarySnapshot {
  const { libraryKey, item, langHint } = copy;
  return librarySnapshotOf(libraryKey, item, {
    ...(langHint.length === 0 ? {} : { langTags: langHint }),
    ...extras,
    adult: adult || extras.adult === true,
  });
}

/** Any copy on the card is adult, or one of the records that are passed on. */
const isAdult = ({ sources }: TitleCard, passedOn: readonly LibrarySnapshot[]): boolean =>
  sources.some(({ item }) => item.adult === true) || passedOn.some(isMarkedAdult);

/** A record as another copy's: the same point, of the length that it was saved with. */
function minuteOn(
  copy: AccountItem | EpisodeCopy,
  { positionSec, durationSec, snapshot }: Progress,
  adult: boolean,
): ProgressInput {
  const length = durationSec ?? snapshot.durationSec;
  const said = { positionSec, ...(length === undefined ? {} : { durationSec: length }) };
  const { snapshot: item, ...record } = recordOf(copy, adult, length);
  if (!('episode' in copy)) return { ...record, ...said, kind: 'movie', snapshot: item };
  const { seriesId } = copy;
  const { season, number: episode } = copy.episode;
  const place = { seriesId, season, episode, snapshot: { ...item, seriesId } };
  return { ...record, ...said, ...place, kind: 'episode' };
}

/** The minute that both say, of one film or of one episode. */
const sameMinute = (a: Progress | undefined, b: Progress): boolean =>
  a?.positionSec === b.positionSec && a.season === b.season && a.episode === b.episode;

export function createCardLibrary(deps: CardLibraryDeps): CardLibrary {
  const { library, positions, records, memory, episodes, view, byTitle, clock, log } = deps;
  const { saved } = library;
  const joins = joinsCopies(view);

  // --- The rows ---------------------------------------------------------------------------------

  /** What may say the year of a series that an older episode doesn't. */
  const known = lazily(() =>
    derived([library.progress, library.favourites.series], ([episodes, series]) => [
      ...episodes,
      ...series,
    ]),
  );

  /**
   * What a row may show of a record. An adult title is judged by all its copies: each of its records as
   * if it had the mark, under its own library's switch. So nothing is shown before every library that
   * may have the mark is read, an ended account's too. `unmarked`: those of such a title without it.
   */
  const judged = lazily(() =>
    derived([byTitle, library.whole], ([on, libraries]): Judged => {
      const isRead = !on || libraries.every(({ loaded }) => loaded);
      const any = libraries.some(({ records: all }) => all.some(isMarkedAdult));
      // Most households: no name is read.
      if (!on || !isRead || !any) return { mayShow: () => isRead, unmarked: [] };
      const hiding = new Set(
        libraries.filter(({ showAdult }) => !showAdult).map(({ libraryKey }) => libraryKey),
      );
      const isAdultTitle = adultTitlesIn(everyRecordOf(libraries));
      return {
        mayShow: (record) => !hiding.has(record.libraryKey) || !isAdultTitle(record),
        unmarked: libraries.flatMap(({ records: all }) =>
          all.filter((record) => !isMarkedAdult(record) && isAdultTitle(record)),
        ),
      };
    }),
  );

  /** From the first row that a screen asks for, those judged adult get the mark, whichever screen is on. */
  const shows = lazily(() => {
    const unmarked = derived([judged], ([one]) => one.unmarked, sameItems);
    const mark = (all: Judged['unmarked']): void => {
      if (all.length === 0) return;
      // What waits to be stored first: the services take back what is told of a record.
      void quietly(inTurn(() => positions.flush().then(() => storeAdultMarks(records, all))));
    };
    unmarked.subscribe(mark);
    mark(unmarked.get());
    return derived([judged], ([{ mayShow }]) => mayShow);
  });

  const continueWatching = lazily(() =>
    derived(
      [joins, library.progress, known, shows],
      ([isJoined, all, series, mayShow]): readonly TitleRecords<Progress>[] => {
        const own = all.filter(mayShow);
        // The newest record decides, a watched one too, so the 20 are counted once joined.
        return (isJoined ? joinRecords(own, { known: series }) : own.map(alone))
          .filter(([newest]) => stateOf(newest) === 'inProgress')
          .slice(0, CONTINUE_WATCHING_LIMIT);
      },
      sameTitles,
    ),
  );

  const lastEpisodes = lazily(() =>
    derived(
      [joins, library.lastEpisodes, known, continueWatching, shows],
      ([isJoined, all, series, going, mayShow]): readonly TitleRecords<Progress>[] => {
        const own = all.filter(mayShow);
        if (!isJoined) return own.map(alone);
        const shown = new Set(going.flat().map(({ itemKey }) => itemKey));
        return joinLastEpisodes(own, { known: series }).filter(
          ([newest]) => !shown.has(newest.itemKey),
        );
      },
      sameTitles,
    ),
  );

  const favouritesOf = (kind: TitleKind): CardLibrary['favourites'][TitleKind] =>
    lazily(() =>
      derived(
        [joins, library.favourites[kind], shows],
        ([isJoined, all, mayShow]) => {
          const own = all.filter(mayShow);
          return isJoined ? joinRecords(own) : own.map(alone);
        },
        sameTitles,
      ),
    );

  const state = lazily(() =>
    derived(
      [library.state, byTitle, library.whole],
      ([own, on, libraries]) => ({
        loaded: own.loaded && (!on || libraries.every(({ loaded }) => loaded)),
      }),
      (a, b) => a.loaded === b.loaded,
    ),
  );

  // --- One card ---------------------------------------------------------------------------------

  const progressBy = lazily(() => derived([saved.progress], ([all]) => recordsOfTitle(all)));
  const lastBy = lazily(() => derived([saved.progress], ([all]) => lastEpisodeOf(all)));
  const ownLastBy = lazily(() => derived([library.lastEpisodes], ([own]) => lastEpisodeOf(own)));
  const starsBy = {
    movie: lazily(() => derived([saved.favourites.movie], ([all]) => recordsOfTitle(all))),
    series: lazily(() => derived([saved.favourites.series], ([all]) => recordsOfTitle(all))),
  };
  const kindOf = ({ sources: [first] }: TitleCard): TitleKind =>
    first.item.kind === 'series' ? 'series' : 'movie';

  /** Its account is saved, on that server, and shown: not one removed since the card was noted. */
  const isShown = ({ libraryKey }: AccountItem): boolean => view.playsFrom(libraryKey) !== null;

  function begun(card: TitleCard): ReturnType<CardLibrary['begun']> {
    const all = byTitle.get();
    const lastOf = kindOf(card) === 'series' ? (all ? lastBy : ownLastBy).get() : undefined;
    const ended = all ? progressBy.get()(card) : [];
    const found = newestOf(card, lastOf ?? library.progressOf, ended);
    if (found === null || found.copy === null || !all || isShown(found.copy)) return found;
    return { copy: null, record: found.record };
  }

  /** The stars of a card's title: its copies' own, and those that `find` has by the title and the year. */
  function starsOf(
    card: TitleCard,
    find: (card: TitleCard) => readonly LibrarySnapshot[] = starsBy[kindOf(card)].get(),
  ): ReadonlyMap<ItemKey, LibrarySnapshot> {
    const own = card.sources.filter(({ libraryKey, itemKey }) =>
      library.of(libraryKey).isFavourite(itemKey),
    );
    const adult = isAdult(card, []);
    return new Map(
      [...own.map((copy) => recordOf(copy, adult)), ...find(card)].map((star) => [
        star.itemKey,
        star,
      ]),
    );
  }

  /** The copies to star: none in a library that has the star on another copy of the title. */
  function withoutStar(
    copies: readonly AccountItem[],
    stars: ReadonlyMap<ItemKey, LibrarySnapshot>,
  ): readonly AccountItem[] {
    const starred = new Set([...stars.values()].map(({ libraryKey }) => libraryKey));
    return copies.filter((copy) => isShown(copy) && !starred.has(copy.libraryKey));
  }

  /** `copy`'s, and one in each other library that has none. */
  function starsToAdd(
    card: TitleCard,
    copy: AccountItem,
    extras: SnapshotExtras,
  ): readonly LibrarySnapshot[] {
    const stars = starsOf(card);
    const others = withoutStar(copiesToWrite(card, copy), stars);
    const adult = extras.adult === true || isAdult(card, [...stars.values()]);
    return [
      ...(stars.has(copy.itemKey) ? [] : [starOn(copy, adult, extras)]),
      ...others.map((one) => recordOf(one, adult)),
    ];
  }

  /** Those that a library's choices hide too: shown again, one would come back in every library. */
  function starsToTakeOff(card: TitleCard): readonly LibrarySnapshot[] {
    const every = everyRecordOf(library.whole.get()).filter((record) => !isMinute(record));
    return [...starsOf(card, recordsOfTitle(every)).values()];
  }

  // --- The writes -------------------------------------------------------------------------------

  let turn: Promise<unknown> = Promise.resolve();
  /** Runs `write` after those before it, with every saved library read. */
  function inTurn(write: () => Promise<void>): Promise<void> {
    const mine = turn.then(() => saved.ready()).then(write);
    turn = mine.catch(() => undefined);
    return mine;
  }

  /** What nobody waits for: a failure is logged, and the other libraries are written. */
  const quietly = (write: Promise<void>): Promise<void> =>
    write.catch((caught: unknown) => {
      log.warn('cards: a library was not written', {
        code: toAppError(caught, 'save-library').code,
      });
    });

  const setStar = (star: LibrarySnapshot, on: boolean): Promise<void> =>
    library.of(star.libraryKey).setFavourite(star, on);

  /**
   * A film's or an episode's minute goes to `copies`, each for its library, unless that one has the
   * title at the same minute already. Then the title's newest record, `record` or the next episode's
   * by now, is written again, so that it stays the newest.
   */
  async function share(
    card: TitleCard,
    record: Progress,
    copies: readonly (AccountItem | EpisodeCopy)[],
  ) {
    if (stateOf(record) === 'none') return;
    const adult = isAdult(card, [record]);
    const newest = new Map<LibraryKey, Progress>();
    const own = card.sources.flatMap(({ itemKey }) => library.progressOf(itemKey) ?? []);
    for (const one of [...own, ...progressBy.get()(card)]) {
      const before = newest.get(one.libraryKey);
      if (before === undefined || one.updatedAt > before.updatedAt) newest.set(one.libraryKey, one);
    }
    const to = copies.filter(
      (copy) =>
        isShown(copy) &&
        !sameMinute(newest.get(copy.libraryKey), record) &&
        // An episode that was played there since, while its list was read.
        (library.progressOf(copy.itemKey)?.updatedAt ?? 0) <= record.updatedAt,
    );
    if (to.length === 0 && isMarkedAdult(record) === adult) return;
    const last = begun(card)?.record ?? record;
    for (const copy of to) positions.recordProgress(minuteOn(copy, record, adult));
    await positions.flush();
    await new Promise<void>((resolve) => void clock.after(LATER_MS, resolve));
    // As it is now: it may be playing again, or have been removed meanwhile.
    const now = library.progressOf(last.itemKey);
    if (now !== undefined) positions.recordProgress(adult ? markedAdult(now) : now);
    await positions.flush();
  }

  /** The episode on the page of `copy` that the title's newest record is of, whoever's it is. */
  async function onPage(
    record: Progress,
    { copy, list }: { readonly copy: AccountItem; readonly list: SeriesList },
  ): Promise<readonly EpisodeCopy[]> {
    const { libraryKey, itemKey, seriesId, season, episode: number } = record;
    const accountId = saved.progress.get().find((one) => one.itemKey === itemKey)?.accountId;
    if (libraryKey === copy.libraryKey || accountId === undefined) return [];
    if (seriesId === undefined || season === undefined || number === undefined) return [];
    const isIt = (one: { readonly season: number; readonly number: number }): boolean =>
      one.season === season && one.number === number;
    const here = await episodes.list({ accountId, seriesId });
    // An account that has ended may answer that it has nothing: the number alone says it then.
    const found =
      here?.episodes.some(isIt) === true
        ? sameEpisode(here, list, { season, number })
        : view.playsFrom(libraryKey) === null && list.episodes.find(isIt);
    return found ? [episodeCopy(copy, found)] : [];
  }

  return {
    state,
    continueWatching,
    lastEpisodes,
    favourites: { movie: favouritesOf('movie'), series: favouritesOf('series') },
    begun,

    async opened(card, page) {
      if (!byTitle.get()) return;
      const write = async (): Promise<void> => {
        const copies = copiesToWrite(card, null);
        const stars = starsOf(card);
        if (stars.size > 0) {
          const adult = isAdult(card, [...stars.values()]);
          for (const copy of withoutStar(copies, stars))
            await quietly(setStar(recordOf(copy, adult), true));
        }
        const record = kindOf(card) === 'movie' ? begun(card)?.record : undefined;
        if (record !== undefined) await share(card, record, copies);
      };
      await quietly(inTurn(write));
      // Of a year that the page's copy says too: else it may be another series (`copiesToWrite`).
      const [copy] =
        page === undefined ? [] : copiesToWrite({ ...card, sources: [page.copy] }, null);
      const record = begun(card)?.record;
      if (page === undefined || copy === undefined || record?.kind !== 'episode') return;
      const found = await onPage(record, page);
      const minute = async (): Promise<void> => {
        // Unless something was played while the list was read.
        const now = begun(card)?.record;
        if (now?.updatedAt === record.updatedAt) await share(card, now, found);
      };
      await quietly(inTurn(minute));
    },

    starred: (card) => starsOf(card, byTitle.get() ? undefined : () => []).size > 0,

    star(card, copy, on, extras = {}) {
      if (!byTitle.get()) return setStar(starOn(copy, isAdult(card, []), extras), on);
      return inTurn(async () => {
        const changes = on ? starsToAdd(card, copy, extras) : starsToTakeOff(card);
        const done: LibrarySnapshot[] = [];
        try {
          for (const star of changes) {
            await setStar(star, on);
            done.push(star);
          }
        } catch (caught) {
          // The one that failed is as it was: its LibraryService saw to it, and logged it.
          for (const star of done) await setStar(star, !on).catch(() => undefined);
          throw caught;
        }
      });
    },

    async left(itemKey, cardKey = itemKey) {
      const card = byTitle.get() ? memory.of(cardKey) : undefined;
      const copy = card?.sources.find((one) => one.itemKey === cardKey);
      if (card === undefined || copy === undefined) return;
      /** Null when it isn't the newest: nothing was saved this time, and another copy's is the title's. */
      const saveIt = async (): Promise<Progress | null> => {
        await positions.flush();
        await library.of(copy.libraryKey).ready();
        const record = library.progressOf(itemKey);
        const newest = begun(card)?.record.updatedAt ?? 0;
        return record === undefined || record.updatedAt < newest ? null : record;
      };
      const others = copiesToWrite(card, copy);
      const film = async (): Promise<void> => {
        const record = await saveIt();
        if (record !== null) await share(card, record, others);
      };
      const episode = async (): Promise<void> => {
        await saved.ready();
        const record = await saveIt();
        if (record === null) return;
        const from = { accountId: copy.accountId, itemKey, seriesId: copy.item.id };
        const found: EpisodeCopy[] = [];
        for (const series of others.filter(isShown)) {
          const same = await episodes.same(from, series, 'background');
          if (same !== null) found.push(same);
        }
        await inTurn(async () => {
          // Another minute by now, or none: it was played again, or removed.
          const now = library.progressOf(itemKey);
          if (now?.positionSec === record.positionSec) await share(card, now, found);
        });
      };
      // An episode's lists are read before its turn: a star doesn't wait for them.
      await quietly(copy.item.kind === 'series' ? episode() : inTurn(film));
    },

    remove(records) {
      const removeAll = async (all: readonly Progress[]): Promise<void> => {
        // The one that the row shows goes last: a failure before it leaves the title where it was.
        for (const { libraryKey, itemKey } of [...all].reverse()) {
          await library.of(libraryKey).removeProgress(itemKey);
        }
      };
      if (!byTitle.get()) return removeAll(records);
      return inTurn(() => {
        // The hidden ones too, as for a star.
        const every = everyRecordOf(library.whole.get()).filter(isMinute);
        const others = recordsLike(every, records).filter(
          ({ itemKey }) => !records.some((record) => record.itemKey === itemKey),
        );
        return removeAll([...records, ...others]);
      });
    },

    clearProgress() {
      const clearAll = async (): Promise<void> => {
        const failed: unknown[] = [];
        for (const { libraryKey } of library.whole.get()) {
          const cleared = library.of(libraryKey).clearProgress();
          await cleared.catch((caught: unknown) => failed.push(caught));
        }
        if (failed.length > 0) throw new AppFailure(toAppError(failed[0], 'clear-progress'));
      };
      if (!byTitle.get()) return clearAll();
      return inTurn(async () => {
        // A minute that still waits to be saved in another library would come back after it.
        await positions.flush();
        await clearAll();
      });
    },
  };
}
