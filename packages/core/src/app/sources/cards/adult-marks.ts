// The adult mark in the records themselves (ADR-0020 §10.3; DESIGN.md §8). A row judges a title by all
// its records, so one without the mark is hidden by another account's. When that account is removed,
// its library isn't read any more, and nobody could tell. So a record judged adult says it itself.
//
// It isn't something that the person did: the record keeps its date, so its place in a row, and which
// record of the title is the newest, stay as they are. That is why it goes through the import's
// transaction (`LibraryStore.runImport`), which stores records as they are given and tells every
// service that holds the library in memory, the app's own too.
import type { Favourite, ItemSnapshot, LibraryKey, Progress } from '../../../domain/index.ts';
import type { LIBRARY_STORES } from '../../library/library-db.ts';
import type { ImportedRecords, LibraryStore } from '../../library/library-repository.ts';

type Saved = Progress | Favourite;

/** Named here and checked by their type only, as in core/app/playback/other-sources.ts. */
const PROGRESS: typeof LIBRARY_STORES.progress = 'progress';
const FAVOURITES: typeof LIBRARY_STORES.favourites = 'favourites';

/** In an adult category, or adult itself, as its own account says; or a title that another one says is. */
export const isMarkedAdult = ({ snapshot }: { readonly snapshot: ItemSnapshot }): boolean =>
  snapshot.adult === true;

export const markedAdult = <T extends { readonly snapshot: ItemSnapshot }>(record: T): T => ({
  ...record,
  snapshot: { ...record.snapshot, adult: true },
});

/** Marks `records` as they are stored now; one removed meanwhile stays removed. */
export const storeAdultMarks = (
  store: Pick<LibraryStore, 'runImport'>,
  records: readonly Saved[],
): Promise<void> =>
  store.runImport(async (t) => {
    const stored = new Map<LibraryKey, { favourites: Favourite[]; progress: Progress[] }>();
    for (const { libraryKey, itemKey, ...record } of records) {
      const name = 'positionSec' in record ? PROGRESS : FAVOURITES;
      const now = await t.get<Saved>(name, itemKey);
      if (now === undefined || isMarkedAdult(now)) continue;
      const marked = markedAdult(now);
      await t.put(name, marked);
      const of = stored.get(libraryKey) ?? { favourites: [], progress: [] };
      stored.set(libraryKey, of);
      if ('positionSec' in marked) of.progress.push(marked);
      else of.favourites.push(marked);
    }
    const all: ImportedRecords[] = [...stored].map(([libraryKey, of]) => ({ libraryKey, ...of }));
    return { result: undefined, stored: all };
  });
