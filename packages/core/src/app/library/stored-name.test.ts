// The raw name in a library record, as US-29b part 2 (#70) stores it (CORE-11d). The rows are written
// out in full: what that code stored is still stored, and read, field for field. Invented names only.
import { describe, expect, it } from 'vitest';
import { NOW } from '../../data/catalogue.test-support.ts';
import {
  parseItemKey,
  type Favourite,
  type ItemKey,
  type ItemSummary,
  type Progress,
} from '../../domain/index.ts';
import { LIBRARY_STORES } from './library-db.ts';
import { LIBRARY, openTestLibrary } from './library.test-support.ts';
import { itemOfRecord } from './record-item.ts';
import { librarySnapshotOf, savedNameOf } from './snapshot.ts';

function keyOf(text: string): ItemKey {
  if (parseItemKey(text) === null) throw new Error('bad placeholder');
  return text as ItemKey;
}

const film: ItemSummary = {
  kind: 'movie',
  id: '42',
  name: 'FR - Umbrella Court (2021) 4K',
  title: 'Umbrella Court',
  year: 2021,
  image: 'http://img.example/42.jpg',
  categoryIds: ['10'],
  container: 'mkv',
};

const FILM = {
  itemKey: keyOf('xtream:http://provider.example:8080|movie|42'),
  libraryKey: LIBRARY,
  kind: 'movie',
  snapshot: {
    title: 'Umbrella Court',
    name: 'FR - Umbrella Court (2021) 4K',
    image: 'http://img.example/42.jpg',
    year: 2021,
    container: 'mkv',
    categoryIds: ['10'],
    langTags: ['fr'],
  },
} as const;

const FAVOURITE: Favourite = { ...FILM, addedAt: NOW, updatedAt: NOW };
const POSITION: Progress = { ...FILM, positionSec: 600, watched: false, updatedAt: NOW };

/** Saved before clean titles: the provider's own text is the title, and there is no `name`. */
const OLDER: Favourite = {
  itemKey: keyOf('xtream:http://provider.example:8080|series|7'),
  libraryKey: LIBRARY,
  kind: 'series',
  snapshot: { title: 'EN | Harbour Lights', categoryIds: ['20'] },
  addedAt: NOW - 1,
  updatedAt: NOW - 1,
};

describe('the raw name in a library record (US-29b, CORE-11d)', () => {
  it('is stored as before, in a favourite and in a position', async () => {
    const { repo, storage } = await openTestLibrary();
    const saved = librarySnapshotOf(LIBRARY, film, { langTags: ['fr'] });
    await repo.setFavourite(saved, true);
    await repo.saveProgress({ ...saved, kind: 'movie', positionSec: 600 });
    expect(storage.rows('salon-library', LIBRARY_STORES.favourites)).toEqual([FAVOURITE]);
    expect(storage.rows('salon-library', LIBRARY_STORES.progress)).toEqual([POSITION]);
  });

  it('is read as before from the rows stored then, and from older ones without it', async () => {
    const { repo, db } = await openTestLibrary();
    const { favourites, progress } = LIBRARY_STORES;
    await db.tx([favourites, progress], 'readwrite', async (t) => {
      await t.put(favourites, OLDER);
      await t.put(favourites, FAVOURITE);
      await t.put(progress, POSITION);
    });
    const starred = await repo.favourites(LIBRARY);
    expect(starred).toEqual([OLDER, FAVOURITE]);
    expect(await repo.progress(LIBRARY)).toEqual([POSITION]);
    expect(starred.map(({ snapshot }) => savedNameOf(snapshot))).toEqual([
      'EN | Harbour Lights',
      'FR - Umbrella Court (2021) 4K',
    ]);
    expect(starred.map(itemOfRecord)).toEqual([
      {
        kind: 'series',
        id: '7',
        name: 'EN | Harbour Lights',
        title: 'EN | Harbour Lights',
        categoryIds: ['20'],
      },
      film,
    ]);
  });

  it('a channel kept with its provider’s marks is shown without them; its row stays (CHORE-NAMES-20)', async () => {
    const { repo, db } = await openTestLibrary();
    const starred = (id: string, title: string): Favourite => ({
      itemKey: keyOf(`xtream:http://provider.example:8080|live|${id}`),
      libraryKey: LIBRARY,
      kind: 'live',
      snapshot: { title, categoryIds: ['30'], num: 4 },
      addedAt: NOW,
      updatedAt: NOW,
    });
    const rows = [starred('8', '↺ Larkhollow News ✅'), starred('9', '=== SPORT ===')];
    for (const row of rows) await db.put(LIBRARY_STORES.favourites, row);
    const read = await repo.favourites(LIBRARY);
    expect(read).toEqual(rows);
    // No raw name is kept, so a starred heading is a channel like another for CH+ and CH−.
    expect(read.map(itemOfRecord)).toMatchObject([
      { id: '8', name: 'Larkhollow News', title: 'Larkhollow News', num: 4 },
      { id: '9', name: 'SPORT', title: 'SPORT', num: 4 },
    ]);
  });
});
