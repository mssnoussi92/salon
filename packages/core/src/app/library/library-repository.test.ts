// The LibraryRepository over salon-library (CORE-08): every method of the frozen contract, the
// timestamps and tombstones (ADR-0007 §5), the key checks, the clean copies, the quota path.
import { describe, expect, it, vi } from 'vitest';
import { NOW, failureOf } from '../../data/catalogue.test-support.ts';
import {
  itemKeyOf,
  type CategoryPref,
  type ItemKey,
  type ItemSnapshot,
  type LibraryKey,
  type SourcePrefs,
} from '../../domain/index.ts';
import type { DbTx } from '../../ports/index.ts';
import { LIBRARY_STORES } from './library-db.ts';
import {
  TOMBSTONE_TTL_MS,
  type ImportedRecords,
  type StoredRecords,
} from './library-repository.ts';
import {
  LIBRARY,
  OTHER_LIBRARY,
  episodeAt,
  openTestLibrary,
  snapshotOf,
} from './library.test-support.ts';

const DAY = 24 * 60 * 60 * 1000;

function categoryPref(categoryId: string, extra: Partial<CategoryPref> = {}): CategoryPref {
  return {
    libraryKey: LIBRARY,
    kind: 'movie',
    categoryId,
    visibility: 'hide',
    nameSnapshot: `example ${categoryId}`,
    reason: 'user',
    updatedAt: 0,
    ...extra,
  };
}

function sourcePrefs(extra: Partial<SourcePrefs> = {}): SourcePrefs {
  return { libraryKey: LIBRARY, sort: {}, showAdult: false, updatedAt: 0, ...extra };
}

const titles = (rows: readonly { snapshot: { title: string } }[]): string[] =>
  rows.map((row) => row.snapshot.title);

describe('favourites', () => {
  it('keeps the order they were added in, per library and kind (US-25 AC2)', async () => {
    const { repo, clock } = await openTestLibrary();
    await repo.setFavourite(snapshotOf('live', '3'), true);
    clock.advance(10);
    await repo.setFavourite(snapshotOf('movie', '1'), true);
    clock.advance(10);
    await repo.setFavourite(snapshotOf('live', '2'), true);
    await repo.setFavourite(snapshotOf('live', '9', OTHER_LIBRARY), true);
    expect(titles(await repo.favourites(LIBRARY))).toEqual(['Example 3', 'Example 1', 'Example 2']);
    expect(titles(await repo.favourites(LIBRARY, 'live'))).toEqual(['Example 3', 'Example 2']);
    expect(titles(await repo.favourites(OTHER_LIBRARY))).toEqual(['Example 9']);
    expect(await repo.favourites(LIBRARY, 'series')).toEqual([]);
  });

  it('stamps addedAt and updatedAt from the clock; adding again keeps addedAt', async () => {
    const { repo, clock } = await openTestLibrary();
    await repo.setFavourite(snapshotOf('live', '1'), true);
    clock.advance(500);
    await repo.setFavourite({ ...snapshotOf('live', '1'), snapshot: { title: 'Renamed' } }, true);
    expect(await repo.favourites(LIBRARY)).toEqual([
      {
        ...snapshotOf('live', '1'),
        snapshot: { title: 'Renamed' },
        addedAt: NOW,
        updatedAt: NOW + 500,
      },
    ]);
  });

  it('removing one leaves a tombstone; adding it back puts it last', async () => {
    const { repo, clock, storage } = await openTestLibrary();
    await repo.setFavourite(snapshotOf('live', '1'), true);
    await repo.setFavourite(snapshotOf('live', '2'), true);
    clock.advance(100);
    await repo.setFavourite(snapshotOf('live', '1'), false);
    expect(titles(await repo.favourites(LIBRARY))).toEqual(['Example 2']);
    expect(storage.rows('salon-library', LIBRARY_STORES.favourites)).toContainEqual({
      ...snapshotOf('live', '1'),
      addedAt: NOW,
      updatedAt: NOW + 100,
      deletedAt: NOW + 100,
    });
    // Removing it again, or removing one that never existed, writes nothing.
    clock.advance(100);
    await repo.setFavourite(snapshotOf('live', '1'), false);
    await repo.setFavourite(snapshotOf('live', '5'), false);
    expect(storage.rows('salon-library', LIBRARY_STORES.favourites)).toHaveLength(2);
    expect(storage.rows('salon-library', LIBRARY_STORES.favourites)[0]).toMatchObject({
      deletedAt: NOW + 100,
    });
    clock.advance(100);
    await repo.setFavourite(snapshotOf('live', '1'), true);
    const favourites = await repo.favourites(LIBRARY);
    expect(titles(favourites)).toEqual(['Example 2', 'Example 1']);
    expect(favourites[1]).not.toHaveProperty('deletedAt');
    expect(favourites[1]).toMatchObject({ addedAt: NOW + 300, updatedAt: NOW + 300 });
  });

  it('stores the raw name beside a clean title, and no name that is not text (US-29b)', async () => {
    const { repo } = await openTestLibrary();
    const save = async (id: string, name: unknown): Promise<void> => {
      const snapshot = { title: 'Umbrella Court', name } as never;
      await repo.setFavourite({ ...snapshotOf('movie', id), snapshot }, true);
    };
    await save('1', 'FR - Umbrella Court 4K');
    await save('2', 7);
    const favourites = await repo.favourites(LIBRARY);
    expect(favourites.map(({ snapshot }) => snapshot)).toEqual(
      expect.arrayContaining([
        { title: 'Umbrella Court', name: 'FR - Umbrella Court 4K' },
        { title: 'Umbrella Court' },
      ]),
    );
    expect(favourites).toHaveLength(2);
  });

  it('stores only the known snapshot fields, and drops a picture that holds credentials', async () => {
    const { repo, log } = await openTestLibrary();
    const item = snapshotOf('movie', '1');
    await repo.setFavourite(
      {
        ...item,
        snapshot: {
          title: 'Example 1',
          image: 'http://provider.example:8080/movie/USER/PASS/1.jpg',
          backdrop: 'http://provider.example:8080/wide/1.jpg?username=USER&password=PASS',
          year: 2020,
          num: Number.NaN,
          durationSec: 0,
          container: 'mkv',
          categoryIds: ['10', 11 as unknown as string],
          langTags: ['fr', 'xx' as unknown as 'fr'],
          adult: false,
          url: 'http://provider.example:8080/movie/USER/PASS/1.mkv',
        } as never,
      },
      true,
    );
    const [stored] = await repo.favourites(LIBRARY);
    expect(stored?.snapshot).toEqual({
      title: 'Example 1',
      year: 2020,
      container: 'mkv',
      categoryIds: ['10'],
      langTags: ['fr'],
      adult: false,
    });
    expect(log.lines).toEqual([
      {
        level: 'warn',
        message: 'salon-library: an image URL that looked like it held credentials was dropped',
        fields: { kind: 'movie' },
      },
    ]);
  });

  it('a backdrop is checked by itself: the image stays, the log says so without the address (CORE-11e)', async () => {
    const { repo, log } = await openTestLibrary();
    const image = 'http://img.example/1.jpg';
    const save = (backdrop: unknown) =>
      repo.setFavourite(
        { ...snapshotOf('movie', '1'), snapshot: { title: 'Example 1', image, backdrop } as never },
        true,
      );
    await save('http://provider.example:8080/movie/USER/PASS/1.jpg');
    await save(7);
    expect((await repo.favourites(LIBRARY))[0]?.snapshot).toEqual({ title: 'Example 1', image });
    expect(log.lines).toHaveLength(1);
    expect(JSON.stringify(log.lines)).not.toMatch(/USER|PASS|provider/);
  });

  it('a later copy without a backdrop keeps the one a page wrote; another one replaces it (CORE-11e)', async () => {
    const { repo } = await openTestLibrary();
    const save = (snapshot: Partial<ItemSnapshot>, on = true) =>
      repo.setFavourite(
        { ...snapshotOf('movie', '1'), snapshot: { title: 'Example 1', ...snapshot } },
        on,
      );
    const stored = async () => (await repo.favourites(LIBRARY))[0]?.snapshot;
    await save({ backdrop: 'http://img.example/wide/1.jpg' });
    await save({ year: 2020 });
    expect(await stored()).toEqual({
      title: 'Example 1',
      year: 2020,
      backdrop: 'http://img.example/wide/1.jpg',
    });
    await save({ backdrop: 'http://img.example/wide/2.jpg' });
    expect(await stored()).toMatchObject({ backdrop: 'http://img.example/wide/2.jpg' });
    // Removed and added again: a new record, with what is known then.
    await save({}, false);
    await save({});
    expect(await stored()).toEqual({ title: 'Example 1' });
  });

  it('a copy that doesn’t say it is adult keeps the mark of the record it replaces, a star and a position; a new record doesn’t (CHORE-CARDS-20)', async () => {
    const { repo } = await openTestLibrary();
    const { snapshot, ...film } = snapshotOf('movie', '1');
    const star = (adult: boolean, on = true) =>
      repo.setFavourite({ ...film, snapshot: { ...snapshot, ...(adult ? { adult } : {}) } }, on);
    const at = (positionSec: number, adult = false) =>
      repo.saveProgress({
        ...film,
        kind: 'movie',
        positionSec,
        snapshot: { ...snapshot, ...(adult ? { adult } : {}) },
      });
    const marks = async () =>
      [...(await repo.favourites(LIBRARY)), ...(await repo.progress(LIBRARY))].map(
        (record) => record.snapshot.adult === true,
      );
    await star(true);
    await star(false);
    await at(100, true);
    await at(200);
    expect(await marks()).toEqual([true, true]);
    await star(false, false);
    await star(false);
    await repo.removeProgress(film.itemKey);
    await at(300);
    expect(await marks()).toEqual([false, false]);
  });

  it('keeps an image without credentials and every optional field', async () => {
    const { repo } = await openTestLibrary();
    const snapshot = {
      title: 'Example 1',
      image: 'http://provider.example:8080/images/1.jpg',
      backdrop: 'http://provider.example:8080/images/1-wide.jpg',
      num: 4,
      seriesId: '7',
      durationSec: 3600,
    };
    await repo.setFavourite({ ...snapshotOf('series', '7'), snapshot }, true);
    expect((await repo.favourites(LIBRARY))[0]?.snapshot).toEqual(snapshot);
  });

  it('refuses a key that names another library or kind, or a snapshot without a title', async () => {
    const { repo, storage } = await openTestLibrary();
    const invalid = { code: 'UNKNOWN', op: 'save-library', details: 'invalid library record' };
    const item = snapshotOf('live', '1');
    expect(
      await failureOf(repo.setFavourite({ ...item, libraryKey: OTHER_LIBRARY }, true)),
    ).toEqual(invalid);
    expect(await failureOf(repo.setFavourite({ ...item, kind: 'movie' }, true))).toEqual(invalid);
    expect(
      await failureOf(repo.setFavourite({ ...item, itemKey: 'nonsense' as ItemKey }, true)),
    ).toEqual(invalid);
    expect(await failureOf(repo.setFavourite({ ...item, snapshot: {} as never }, true))).toEqual(
      invalid,
    );
    expect(storage.rows('salon-library', LIBRARY_STORES.favourites)).toEqual([]);
  });
});

describe('progress', () => {
  it('lists newest first, per library, with the limit (US-40 AC4)', async () => {
    const { repo, clock } = await openTestLibrary();
    for (const id of ['1', '2', '3']) {
      await repo.saveProgress(episodeAt(id, 120));
      clock.advance(10);
    }
    await repo.saveProgress(episodeAt('4', 120, OTHER_LIBRARY));
    expect(titles(await repo.progress(LIBRARY))).toEqual(['Example 3', 'Example 2', 'Example 1']);
    expect(titles(await repo.progress(LIBRARY, { limit: 2 }))).toEqual(['Example 3', 'Example 2']);
    expect(titles(await repo.progress(LIBRARY, { limit: 1.9 }))).toEqual(['Example 3']);
    for (const limit of [0, -1, 0.5, Number.NaN])
      expect(await repo.progress(LIBRARY, { limit })).toEqual([]);
    expect(await repo.progress(LIBRARY, { limit: Infinity })).toHaveLength(3);
    // Saving again moves it to the front.
    await repo.saveProgress(episodeAt('1', 130));
    expect(titles(await repo.progress(LIBRARY, { limit: 1 }))).toEqual(['Example 1']);
  });

  it('a position without a backdrop keeps the record’s; not one removed since (CORE-11e)', async () => {
    const { repo } = await openTestLibrary();
    const backdrop = 'http://img.example/wide/1.jpg';
    const at = (positionSec: number, snapshot: Partial<ItemSnapshot> = {}) =>
      repo.saveProgress({
        ...episodeAt('1', positionSec),
        snapshot: { title: 'Example 1', ...snapshot },
      });
    const stored = async () => (await repo.progress(LIBRARY))[0];
    await at(120, { backdrop });
    await at(240);
    expect(await stored()).toMatchObject({
      positionSec: 240,
      snapshot: { title: 'Example 1', backdrop },
    });
    await repo.removeProgress(episodeAt('1', 0).itemKey);
    await at(300);
    expect((await stored())?.snapshot).toEqual({ title: 'Example 1' });
  });

  it('a position that doesn’t say its episode’s place keeps the record’s; not a removed one’s (CORE-20)', async () => {
    const { repo } = await openTestLibrary();
    const { season, episode, ...unplaced } = episodeAt('4', 120);
    await repo.saveProgress(episodeAt('4', 60));
    await repo.saveProgress(unplaced);
    expect(await repo.progress(LIBRARY)).toMatchObject([{ positionSec: 120, season, episode }]);
    // The provider numbers it anew: the new place wins.
    await repo.saveProgress({ ...unplaced, season: 2, episode: 1 });
    expect(await repo.progress(LIBRARY)).toMatchObject([{ season: 2, episode: 1 }]);
    await repo.removeProgress(unplaced.itemKey);
    await repo.saveProgress(unplaced);
    expect((await repo.progress(LIBRARY))[0]).not.toHaveProperty('season');
  });

  it('marks watched at 95 % (LIB-02) and lists in progress only after 60 s (US-40 AC2)', async () => {
    const { repo, clock } = await openTestLibrary();
    await repo.saveProgress(episodeAt('1', 60));
    clock.advance(1);
    await repo.saveProgress(episodeAt('2', 61));
    clock.advance(1);
    await repo.saveProgress(episodeAt('3', 949));
    clock.advance(1);
    await repo.saveProgress(episodeAt('4', 950));
    const all = await repo.progress(LIBRARY);
    expect(all.map((p) => [p.snapshot.title, p.watched])).toEqual([
      ['Example 4', true],
      ['Example 3', false],
      ['Example 2', false],
      ['Example 1', false],
    ]);
    expect(titles(await repo.progress(LIBRARY, { inProgressOnly: true }))).toEqual([
      'Example 3',
      'Example 2',
    ]);
    expect(titles(await repo.progress(LIBRARY, { inProgressOnly: true, limit: 1 }))).toEqual([
      'Example 3',
    ]);
  });

  it('takes the duration from the snapshot when the input has none; none means never watched', async () => {
    const { repo } = await openTestLibrary();
    const film = itemKeyOf(LIBRARY, 'movie', '5');
    const base = { itemKey: film, libraryKey: LIBRARY, kind: 'movie' as const, positionSec: 5000 };
    await repo.saveProgress({ ...base, snapshot: { title: 'Example 5', durationSec: 5200 } });
    expect((await repo.progress(LIBRARY))[0]).toEqual({
      ...base,
      snapshot: { title: 'Example 5', durationSec: 5200 },
      watched: true,
      updatedAt: NOW,
    });
    await repo.saveProgress({ ...base, snapshot: { title: 'Example 5' } });
    expect((await repo.progress(LIBRARY))[0]?.watched).toBe(false);
  });

  it('stores the episode fields as given', async () => {
    const { repo } = await openTestLibrary();
    await repo.saveProgress(episodeAt('2', 300));
    expect(await repo.progress(LIBRARY)).toEqual([
      { ...episodeAt('2', 300), watched: false, updatedAt: NOW },
    ]);
  });

  it('refuses live, a key of another library or kind, and bad numbers (US-40 AC5)', async () => {
    const { repo, storage } = await openTestLibrary();
    const invalid = { code: 'UNKNOWN', op: 'save-library', details: 'invalid library record' };
    const episode = episodeAt('1', 100);
    const live = { ...episode, itemKey: itemKeyOf(LIBRARY, 'live', '1'), kind: 'live' };
    const bad = [
      live as never,
      { ...episode, libraryKey: OTHER_LIBRARY },
      { ...episode, kind: 'movie' as const },
      { ...episode, positionSec: -1 },
      { ...episode, positionSec: Number.NaN },
      { ...episode, durationSec: 0 },
      { ...episode, durationSec: Infinity },
      { ...episode, season: Number.NaN },
      { ...episode, episode: Infinity },
      { ...episode, seriesId: 7 as unknown as string },
      { ...episode, snapshot: null as never },
    ];
    for (const input of bad) expect(await failureOf(repo.saveProgress(input))).toEqual(invalid);
    expect(storage.rows('salon-library', LIBRARY_STORES.progress)).toEqual([]);
  });

  it('removeProgress tombstones one record (US-40 AC4)', async () => {
    const { repo, clock, storage } = await openTestLibrary();
    await repo.saveProgress(episodeAt('1', 120));
    await repo.saveProgress(episodeAt('2', 120));
    clock.advance(1000);
    await repo.removeProgress(episodeAt('1', 0).itemKey);
    expect(titles(await repo.progress(LIBRARY))).toEqual(['Example 2']);
    expect(storage.rows('salon-library', LIBRARY_STORES.progress)[0]).toMatchObject({
      updatedAt: NOW + 1000,
      deletedAt: NOW + 1000,
    });
    // Again, or an unknown item: nothing changes.
    clock.advance(1000);
    await repo.removeProgress(episodeAt('1', 0).itemKey);
    await repo.removeProgress(episodeAt('8', 0).itemKey);
    expect(storage.rows('salon-library', LIBRARY_STORES.progress)).toHaveLength(2);
    expect(storage.rows('salon-library', LIBRARY_STORES.progress)[0]).toMatchObject({
      deletedAt: NOW + 1000,
    });
    // Watching it again brings it back.
    await repo.saveProgress(episodeAt('1', 200));
    expect(titles(await repo.progress(LIBRARY))).toEqual(['Example 1', 'Example 2']);
    expect((await repo.progress(LIBRARY))[0]).not.toHaveProperty('deletedAt');
    expect(await failureOf(repo.removeProgress('nonsense' as ItemKey))).toEqual({
      code: 'UNKNOWN',
      op: 'clear-progress',
      details: 'invalid library record',
    });
  });

  it('clearProgress tombstones every record of one library (US-53)', async () => {
    const { repo, clock, storage } = await openTestLibrary();
    await repo.saveProgress(episodeAt('1', 120));
    await repo.saveProgress(episodeAt('2', 120));
    await repo.saveProgress(episodeAt('3', 120, OTHER_LIBRARY));
    clock.advance(10);
    await repo.removeProgress(episodeAt('2', 0).itemKey);
    clock.advance(10);
    await repo.clearProgress(LIBRARY);
    expect(await repo.progress(LIBRARY)).toEqual([]);
    expect(titles(await repo.progress(OTHER_LIBRARY))).toEqual(['Example 3']);
    const deletedAt = storage
      .rows('salon-library', LIBRARY_STORES.progress)
      .map((row) => (row as { deletedAt?: number }).deletedAt);
    // In key order (the other host sorts first). The one removed earlier keeps its own time.
    expect(deletedAt).toEqual([undefined, NOW + 20, NOW + 10]);
    expect(await failureOf(repo.clearProgress('nonsense' as LibraryKey))).toMatchObject({
      op: 'clear-progress',
    });
  });
});

describe('item preferences (US-44 AC1)', () => {
  it('stores the track choices, null for subtitles off, and reads them back', async () => {
    const { repo, clock } = await openTestLibrary();
    const itemKey = itemKeyOf(LIBRARY, 'movie', '1');
    expect(await repo.itemPrefs(itemKey)).toBeUndefined();
    await repo.setItemPrefs({
      itemKey,
      audioTrack: { index: 1, lang: 'ar', label: 'Arabic', extra: 'x' } as never,
      textTrack: null,
      updatedAt: 0,
    });
    expect(await repo.itemPrefs(itemKey)).toEqual({
      itemKey,
      audioTrack: { index: 1, lang: 'ar', label: 'Arabic' },
      textTrack: null,
      updatedAt: NOW,
    });
    clock.advance(5);
    await repo.setItemPrefs({ itemKey, textTrack: { index: 0 }, updatedAt: 0 });
    expect(await repo.itemPrefs(itemKey)).toEqual({
      itemKey,
      textTrack: { index: 0 },
      updatedAt: NOW + 5,
    });
  });

  it('a deletedAt from the caller deletes them', async () => {
    const { repo, storage } = await openTestLibrary();
    const itemKey = itemKeyOf(LIBRARY, 'movie', '1');
    await repo.setItemPrefs({ itemKey, textTrack: null, updatedAt: 0 });
    await repo.setItemPrefs({ itemKey, updatedAt: 0, deletedAt: 1 });
    expect(await repo.itemPrefs(itemKey)).toBeUndefined();
    expect(storage.rows('salon-library', LIBRARY_STORES.itemPrefs)).toEqual([
      { itemKey, updatedAt: NOW, deletedAt: NOW },
    ]);
  });

  it('refuses a bad key or track', async () => {
    const { repo } = await openTestLibrary();
    const itemKey = itemKeyOf(LIBRARY, 'movie', '1');
    const bad = [
      { itemKey: 'nonsense' as ItemKey, updatedAt: 0 },
      { itemKey, audioTrack: { index: -1 }, updatedAt: 0 },
      { itemKey, audioTrack: { index: 0.5 }, updatedAt: 0 },
      { itemKey, audioTrack: 'fr' as never, updatedAt: 0 },
      { itemKey, textTrack: { lang: 'fr' } as never, updatedAt: 0 },
    ];
    for (const prefs of bad) {
      expect(await failureOf(repo.setItemPrefs(prefs))).toMatchObject({
        op: 'save-library',
        details: 'invalid library record',
      });
    }
  });
});

describe('category preferences (PERS-01, ADR-0019 §3)', () => {
  it('lists the live overrides of one library and kind', async () => {
    const { repo, clock } = await openTestLibrary();
    await repo.setCategoryPref(categoryPref('10'));
    await repo.setCategoryPref(categoryPref('2', { visibility: 'show' }));
    await repo.setCategoryPref(categoryPref('3', { kind: 'series' }));
    await repo.setCategoryPref(categoryPref('4', { libraryKey: OTHER_LIBRARY }));
    clock.advance(10);
    // null = automatic again (ContentLanguageService.setOverride): a tombstone.
    await repo.setCategoryPref(categoryPref('2', { deletedAt: 1 }));
    expect(await repo.categoryPrefs(LIBRARY, 'movie')).toEqual([
      { ...categoryPref('10'), updatedAt: NOW },
    ]);
    expect((await repo.categoryPrefs(LIBRARY, 'series')).map((c) => c.categoryId)).toEqual(['3']);
    expect((await repo.categoryPrefs(OTHER_LIBRARY, 'movie')).map((c) => c.categoryId)).toEqual([
      '4',
    ]);
    // Setting it again brings it back.
    await repo.setCategoryPref(categoryPref('2'));
    expect((await repo.categoryPrefs(LIBRARY, 'movie')).map((c) => c.categoryId)).toEqual([
      '10',
      '2',
    ]);
  });

  it('refuses a bad field and stores no unknown one', async () => {
    const { repo, storage } = await openTestLibrary();
    const bad: Partial<CategoryPref>[] = [
      { libraryKey: 'nonsense' as LibraryKey },
      { kind: 'episode' as never },
      { categoryId: '' },
      { visibility: 'maybe' as never },
      { nameSnapshot: 3 as never },
      { reason: 'auto' as never },
    ];
    for (const extra of bad) {
      expect(await failureOf(repo.setCategoryPref(categoryPref('1', extra)))).toMatchObject({
        details: 'invalid library record',
      });
    }
    await repo.setCategoryPref({ ...categoryPref('1'), note: 'x' } as CategoryPref);
    expect(storage.rows('salon-library', LIBRARY_STORES.categoryPrefs)).toEqual([
      { ...categoryPref('1'), updatedAt: NOW },
    ]);
  });
});

describe('source preferences (ADR-0019 §3, US-26 AC3)', () => {
  it('is undefined for a new library, then holds the selection and the sort', async () => {
    const { repo, clock } = await openTestLibrary();
    expect(await repo.sourcePrefs(LIBRARY)).toBeUndefined();
    // First: no language step done yet on this host (ADR-0019 §4).
    await repo.setSourcePrefs(sourcePrefs());
    expect(await repo.sourcePrefs(LIBRARY)).toEqual(sourcePrefs({ updatedAt: NOW }));
    clock.advance(1);
    const prefs = sourcePrefs({
      contentLanguages: { fr: true, ar: false, en: true, sub: false },
      sort: { movie: 'a-z', series: 'added' },
      showAdult: true,
    });
    await repo.setSourcePrefs(prefs);
    expect(await repo.sourcePrefs(LIBRARY)).toEqual({ ...prefs, updatedAt: NOW + 1 });
    expect(await repo.sourcePrefs(OTHER_LIBRARY)).toBeUndefined();
    await repo.setSourcePrefs(sourcePrefs({ deletedAt: 1 }));
    expect(await repo.sourcePrefs(LIBRARY)).toBeUndefined();
  });

  it('refuses a bad field', async () => {
    const { repo } = await openTestLibrary();
    const bad: Partial<SourcePrefs>[] = [
      { libraryKey: 'nonsense' as LibraryKey },
      { sort: { episode: 'a-z' } as never },
      { sort: { movie: 'random' } as never },
      { sort: null as never },
      { showAdult: 'no' as never },
      { contentLanguages: { fr: true, ar: true, en: true } as never },
      { contentLanguages: 'fr' as never },
    ];
    for (const extra of bad) {
      expect(await failureOf(repo.setSourcePrefs(sourcePrefs(extra)))).toMatchObject({
        details: 'invalid library record',
      });
    }
  });
});

describe('pruneTombstones (ADR-0007 §5: kept 90 days)', () => {
  it('deletes only the tombstones older than 90 days, in every store', async () => {
    const { repo, clock, storage, log } = await openTestLibrary();
    const film = itemKeyOf(LIBRARY, 'movie', '1');
    await repo.setFavourite(snapshotOf('live', '1'), true);
    await repo.setFavourite(snapshotOf('live', '2'), true);
    await repo.saveProgress(episodeAt('1', 120));
    await repo.saveProgress(episodeAt('2', 120));
    await repo.setCategoryPref(categoryPref('1'));
    await repo.setItemPrefs({ itemKey: film, textTrack: null, updatedAt: 0 });
    await repo.setSourcePrefs(sourcePrefs({ libraryKey: OTHER_LIBRARY }));
    // The old tombstones.
    await repo.setFavourite(snapshotOf('live', '1'), false);
    await repo.removeProgress(episodeAt('1', 0).itemKey);
    await repo.setCategoryPref(categoryPref('1', { deletedAt: 1 }));
    await repo.setItemPrefs({ itemKey: film, updatedAt: 0, deletedAt: 1 });
    await repo.setSourcePrefs(sourcePrefs({ libraryKey: OTHER_LIBRARY, deletedAt: 1 }));
    clock.advance(TOMBSTONE_TTL_MS - DAY);
    // A recent tombstone.
    await repo.removeProgress(episodeAt('2', 0).itemKey);
    expect(await repo.pruneTombstones()).toBe(0);
    clock.advance(DAY);
    expect(await repo.pruneTombstones()).toBe(5);
    expect(storage.rows('salon-library', LIBRARY_STORES.favourites)).toHaveLength(1);
    expect(storage.rows('salon-library', LIBRARY_STORES.progress)).toEqual([
      expect.objectContaining({ itemKey: episodeAt('2', 0).itemKey }),
    ]);
    for (const store of [
      LIBRARY_STORES.categoryPrefs,
      LIBRARY_STORES.itemPrefs,
      LIBRARY_STORES.sourcePrefs,
    ]) {
      expect(storage.rows('salon-library', store)).toEqual([]);
    }
    expect(log.find('pruned')).toEqual([
      { level: 'info', message: 'salon-library: old tombstones pruned', fields: { count: 5 } },
    ]);
  });
});

describe('storage failures', () => {
  it('a write past the quota frees the cache once and is tried again (03 §6.5)', async () => {
    const evictCache = vi.fn(() => {
      storage.quotaBytes = undefined;
      return Promise.resolve();
    });
    const { repo, storage, log } = await openTestLibrary(evictCache);
    storage.quotaBytes = 1;
    await repo.setFavourite(snapshotOf('live', '1'), true);
    expect(evictCache).toHaveBeenCalledTimes(1);
    expect(await repo.favourites(LIBRARY)).toHaveLength(1);
    expect(log.find('full')).toEqual([
      {
        level: 'warn',
        message: 'salon-library full: freeing the catalogue cache',
        fields: { op: 'save-library', stores: 'favourites' },
      },
    ]);
  });

  it('still full after that: STORAGE_FULL with the method’s op, nothing half-written', async () => {
    const evictCache = vi.fn(() => Promise.resolve());
    const { repo, storage } = await openTestLibrary(evictCache);
    await repo.saveProgress(episodeAt('1', 120));
    await repo.saveProgress(episodeAt('2', 120));
    storage.quotaBytes = 1;
    expect(await failureOf(repo.clearProgress(LIBRARY))).toEqual({
      code: 'STORAGE_FULL',
      op: 'clear-progress',
      details: 'IndexedDB QuotaExceededError',
    });
    expect(evictCache).toHaveBeenCalledTimes(1);
    storage.quotaBytes = undefined;
    expect(await repo.progress(LIBRARY)).toHaveLength(2);
  });

  it('a failed eviction, or none to call: STORAGE_FULL', async () => {
    const evictCache = vi.fn(() => Promise.reject(new Error('worker gone')));
    const failing = await openTestLibrary(evictCache);
    failing.storage.quotaBytes = 1;
    expect(await failureOf(failing.repo.setSourcePrefs(sourcePrefs()))).toEqual({
      code: 'STORAGE_FULL',
      op: 'save-library',
    });
    expect(failing.log.find('freeing the cache failed')).toEqual([
      {
        level: 'warn',
        message: 'salon-library: freeing the cache failed',
        fields: { code: 'UNKNOWN' },
      },
    ]);
    const none = await openTestLibrary();
    none.storage.quotaBytes = 1;
    expect(await failureOf(none.repo.setSourcePrefs(sourcePrefs()))).toEqual({
      code: 'STORAGE_FULL',
      op: 'save-library',
      details: 'IndexedDB QuotaExceededError',
    });
  });

  it('other failures are not retried; reads report load-library', async () => {
    const evictCache = vi.fn(() => Promise.resolve());
    const { repo, storage, db } = await openTestLibrary(evictCache);
    storage.failReads = true;
    expect(await failureOf(repo.sourcePrefs(LIBRARY))).toEqual({
      code: 'UNKNOWN',
      op: 'load-library',
      details: 'IndexedDB UnknownError',
    });
    expect(await failureOf(repo.setFavourite(snapshotOf('live', '1'), true))).toEqual({
      code: 'UNKNOWN',
      op: 'save-library',
      details: 'IndexedDB UnknownError',
    });
    storage.failReads = false;
    db.close();
    expect(await failureOf(repo.removeProgress(episodeAt('1', 0).itemKey))).toEqual({
      code: 'UNKNOWN',
      op: 'clear-progress',
      details: 'IndexedDB connection closed',
    });
    for (const read of [
      () => repo.favourites(LIBRARY),
      () => repo.progress(LIBRARY),
      () => repo.itemPrefs(episodeAt('1', 0).itemKey),
      () => repo.categoryPrefs(LIBRARY, 'movie'),
    ]) {
      expect(await failureOf(read())).toMatchObject({ op: 'load-library' });
    }
    expect(evictCache).not.toHaveBeenCalled();
  });
});

describe('onStored: what is stored, once it is (CORE-11c)', () => {
  it('each favourite and position as it is stored now, a removed one with its `deletedAt`', async () => {
    const { repo, clock } = await openTestLibrary();
    const heard: StoredRecords[] = [];
    repo.onStored((stored) => heard.push(stored));
    const film = snapshotOf('movie', '1', OTHER_LIBRARY);
    await repo.setFavourite(film, true);
    expect(heard).toEqual([
      {
        libraryKey: OTHER_LIBRARY,
        favourites: await repo.favourites(OTHER_LIBRARY),
        progress: [],
      },
    ]);
    await repo.saveProgress(episodeAt('2', 120));
    await repo.saveProgress(episodeAt('3', 240));
    expect(heard.slice(1).map(({ libraryKey, progress }) => [libraryKey, progress])).toEqual([
      [LIBRARY, [{ ...episodeAt('2', 120), watched: false, updatedAt: NOW }]],
      [LIBRARY, [{ ...episodeAt('3', 240), watched: false, updatedAt: NOW }]],
    ]);

    heard.length = 0;
    clock.advance(10);
    await repo.setFavourite(film, false);
    await repo.removeProgress(episodeAt('2', 0).itemKey);
    await repo.clearProgress(LIBRARY);
    expect(
      heard.map(({ favourites, progress }) =>
        [...favourites, ...progress].map(({ itemKey, deletedAt }) => [itemKey, deletedAt]),
      ),
    ).toEqual([
      [[film.itemKey, NOW + 10]],
      [[episodeAt('2', 0).itemKey, NOW + 10]],
      [[episodeAt('3', 0).itemKey, NOW + 10]],
    ]);
  });

  it('nothing for a write that changed nothing, one that failed, or other records', async () => {
    const { repo, db } = await openTestLibrary();
    const heard = vi.fn();
    const stop = repo.onStored(heard);
    await repo.setFavourite(snapshotOf('movie', '1'), false);
    await repo.removeProgress(episodeAt('1', 0).itemKey);
    await repo.clearProgress(LIBRARY);
    await repo.setSourcePrefs(sourcePrefs());
    await repo.setCategoryPref(categoryPref('10'));
    const tx = vi.spyOn(db, 'tx').mockRejectedValue(new Error('no'));
    await failureOf(repo.saveProgress(episodeAt('1', 120)));
    tx.mockRestore();
    expect(heard).not.toHaveBeenCalled();
    stop();
    await repo.saveProgress(episodeAt('1', 120));
    expect(heard).not.toHaveBeenCalled();
  });
});

describe('runImport: one transaction over every store (US-41)', () => {
  const ticked: ImportedRecords = { libraryKey: OTHER_LIBRARY, favourites: [], progress: [] };

  it('writes to any store, then tells each library as imported, a choice alone included', async () => {
    const { repo, storage } = await openTestLibrary();
    const heard: StoredRecords[] = [];
    repo.onStored((stored) => heard.push(stored));
    const film = { ...snapshotOf('movie', '1'), addedAt: NOW, updatedAt: NOW };
    const before = storage.calls.transactions;
    const result = await repo.runImport(async (t) => {
      await Promise.all([
        t.put(LIBRARY_STORES.favourites, film),
        t.put(LIBRARY_STORES.sourcePrefs, sourcePrefs({ libraryKey: OTHER_LIBRARY })),
        t.put(LIBRARY_STORES.settings, { key: 'one', value: true, updatedAt: NOW }),
      ]);
      expect(heard).toEqual([]);
      return {
        result: 3,
        stored: [{ libraryKey: LIBRARY, favourites: [film], progress: [] }, ticked],
      };
    });
    expect(result).toBe(3);
    expect(storage.calls.transactions).toBe(before + 1);
    expect(heard).toEqual([
      { libraryKey: LIBRARY, favourites: [film], progress: [], imported: true },
      { ...ticked, imported: true },
    ]);
  });

  it('a listener that throws is logged by its code: the others are told, the result stands', async () => {
    const { repo, log } = await openTestLibrary();
    const heard: LibraryKey[] = [];
    repo.onStored(({ libraryKey }) => {
      throw new Error(`no ${libraryKey}`);
    });
    repo.onStored(({ libraryKey }) => heard.push(libraryKey));
    const result = await repo.runImport(async (t) => {
      await t.put(LIBRARY_STORES.sourcePrefs, sourcePrefs());
      return { result: 1, stored: [{ ...ticked, libraryKey: LIBRARY }, ticked] };
    });
    expect(result).toBe(1);
    expect(heard).toEqual([LIBRARY, OTHER_LIBRARY]);
    expect(await repo.sourcePrefs(LIBRARY)).toBeDefined();
    const line = expect.objectContaining({ level: 'warn', fields: { code: 'UNKNOWN' } }) as unknown;
    expect(log.find('a listener failed')).toEqual([line, line]);
  });

  it('past the quota it runs once more from the start, and is told once', async () => {
    const evictCache = vi.fn(() => {
      storage.quotaBytes = undefined;
      return Promise.resolve();
    });
    const { repo, storage } = await openTestLibrary(evictCache);
    const heard = vi.fn();
    repo.onStored(heard);
    storage.quotaBytes = 1;
    const fn = vi.fn(async (t: DbTx) => {
      await t.put(LIBRARY_STORES.sourcePrefs, sourcePrefs());
      return { result: undefined, stored: [ticked] };
    });
    await repo.runImport(fn);
    expect(evictCache).toHaveBeenCalledOnce();
    expect(fn).toHaveBeenCalledTimes(2);
    expect(heard).toHaveBeenCalledOnce();
  });

  it('a failure half-way leaves every store as it was, op `import`, and nobody is told', async () => {
    const { repo } = await openTestLibrary();
    const heard = vi.fn();
    repo.onStored(heard);
    const failure = await failureOf(
      repo.runImport(async (t) => {
        await t.put(LIBRARY_STORES.sourcePrefs, sourcePrefs());
        throw new Error('no');
      }),
    );
    expect(failure).toMatchObject({ code: 'UNKNOWN', op: 'import' });
    expect(await repo.sourcePrefs(LIBRARY)).toBeUndefined();
    expect(heard).not.toHaveBeenCalled();
  });
});
