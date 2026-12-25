// The merge's rules one by one (US-41 AC2; docs/briefs/US-41.md §3): the file fills what is
// missing, the newest date wins, nothing is ever removed.
import { describe, expect, it } from 'vitest';
import {
  itemKeyOf,
  type CategoryPref,
  type Favourite,
  type ItemPrefs,
  type Progress,
  type SourcePrefs,
} from '../../domain/index.ts';
import type { BackupSourcePrefs } from '../../schemas/index.ts';
import {
  CLOCK_TOLERANCE_MS,
  fileDates,
  mergeCategoryPref,
  mergeFavourite,
  mergeItemPrefs,
  mergeProgress,
  mergeSourcePrefs,
} from './backup-merge.ts';
import { LIBRARY, episodeAt, snapshotOf } from './library.test-support.ts';

const NOW = 1_796_688_000_000;
const HOUR = 3_600_000;
/** A file made an hour ago. */
const dates = fileDates(NOW - HOUR, NOW);

describe('the dates of a file', () => {
  it('compare as they are when the clocks agree, a few minutes apart included', () => {
    for (const exportedAt of [NOW - HOUR, NOW, NOW + CLOCK_TOLERANCE_MS]) {
      const { apart, at, beats } = fileDates(exportedAt, NOW);
      expect(apart).toBe(false);
      expect(at(NOW - 2 * HOUR)).toBe(NOW - 2 * HOUR);
      expect(beats(NOW - 2 * HOUR, NOW - 3 * HOUR)).toBe(true);
      expect(beats(NOW - 3 * HOUR, NOW - 3 * HOUR)).toBe(false);
      expect(beats(NOW - 4 * HOUR, NOW - 3 * HOUR)).toBe(false);
    }
  });

  it('win over nothing when they are after the export, or after now, and are never stored so', () => {
    expect(dates.beats(NOW - HOUR + 1, 0)).toBe(false);
    expect(dates.at(NOW - HOUR + 1)).toBe(NOW - HOUR);
    const close = fileDates(NOW + CLOCK_TOLERANCE_MS, NOW);
    expect(close.beats(NOW + 1, 0)).toBe(false);
    expect(close.at(NOW + 1)).toBe(NOW);
  });

  it('of a file from the future win over nothing, and move back in their order', () => {
    const later = fileDates(NOW + 48 * HOUR, NOW);
    expect(later.apart).toBe(true);
    expect(later.beats(NOW - 48 * HOUR, 0)).toBe(false);
    expect(later.at(NOW + 48 * HOUR)).toBe(NOW);
    expect(later.at(NOW + 24 * HOUR)).toBe(NOW - 24 * HOUR);
    expect(later.at(NOW + 500 * HOUR)).toBe(NOW);
    // A device whose clock stands at its first day.
    expect(fileDates(NOW, 5_000).at(NOW - HOUR)).toBe(0);
  });
});

describe('favourites are joined', () => {
  const file: Favourite = { ...snapshotOf('movie', '1'), addedAt: 100, updatedAt: 200 };

  it('one that is here stays as it is, whatever its date', () => {
    expect(mergeFavourite({ ...file, addedAt: 1, updatedAt: 1 }, file, dates)).toBeNull();
  });

  it('one that is missing, or was removed here, takes its old place', () => {
    expect(mergeFavourite(undefined, file, dates)).toEqual(file);
    const removed = { ...file, updatedAt: NOW, deletedAt: NOW };
    expect(mergeFavourite(removed, file, dates)).toEqual(file);
  });
});

describe('the newest position wins', () => {
  const at = (positionSec: number, updatedAt: number): Progress => ({
    ...episodeAt('3', positionSec),
    watched: false,
    updatedAt,
  });

  it('the file’s when it is newer, with the pictures only this device has', () => {
    const image = 'http://img.example/1.jpg';
    const here = { ...at(100, 1000), snapshot: { title: 'Old', image, backdrop: image } };
    expect(mergeProgress(here, at(200, 2000), dates)).toEqual({
      ...at(200, 2000),
      snapshot: { title: 'Example 3', image, backdrop: image },
    });
  });

  it('the file’s, made before CORE-20, with the place and the year this device has', () => {
    const { season, episode, ...older } = at(200, 2000);
    const mine = at(100, 1000);
    const here = { ...mine, snapshot: { ...mine.snapshot, year: 2021 } };
    expect(mergeProgress(here, older, dates)).toEqual({
      ...older,
      season,
      episode,
      snapshot: { ...older.snapshot, year: 2021 },
    });
  });

  it('the file’s, with the adult mark this device has (CHORE-CARDS-20)', () => {
    const mine = at(100, 1000);
    const here = { ...mine, snapshot: { ...mine.snapshot, adult: true } };
    expect(mergeProgress(here, at(200, 2000), dates)?.snapshot.adult).toBe(true);
  });

  it('this device’s when the file’s is older, as old, or the same position', () => {
    expect(mergeProgress(at(100, 2000), at(200, 1000), dates)).toBeNull();
    expect(mergeProgress(at(100, 2000), at(200, 2000), dates)).toBeNull();
    expect(mergeProgress(at(100, 1000), at(100, 2000), dates)).toBeNull();
  });

  it('one removed here comes back, though the removal is newer', () => {
    const removed = { ...at(100, NOW), deletedAt: NOW };
    expect(mergeProgress(removed, at(200, 1000), dates)).toEqual(at(200, 1000));
  });
});

describe('the newest choice wins', () => {
  const tick = (visibility: 'show' | 'hide', updatedAt: number): CategoryPref => ({
    libraryKey: LIBRARY,
    kind: 'movie',
    categoryId: '10',
    visibility,
    nameSnapshot: 'example',
    reason: 'user',
    updatedAt,
  });

  it('for a category, a tick taken back here included', () => {
    expect(mergeCategoryPref(undefined, tick('hide', 5), dates)).toEqual(tick('hide', 5));
    expect(mergeCategoryPref(tick('show', 5), tick('hide', 6), dates)).toEqual(tick('hide', 6));
    expect(mergeCategoryPref(tick('show', 6), tick('hide', 5), dates)).toBeNull();
    expect(mergeCategoryPref(tick('hide', 5), tick('hide', 6), dates)).toBeNull();
    const back = { ...tick('hide', 6), deletedAt: 6 };
    expect(mergeCategoryPref(back, tick('hide', 5), dates)).toBeNull();
    expect(mergeCategoryPref(back, tick('hide', 7), dates)).toEqual(tick('hide', 7));
  });

  it('for the tracks of an item, subtitles off included', () => {
    const prefs = (textTrack: ItemPrefs['textTrack'], updatedAt: number): ItemPrefs => ({
      itemKey: itemKeyOf(LIBRARY, 'movie', '1'),
      ...(textTrack === undefined ? {} : { textTrack }),
      updatedAt,
    });
    expect(mergeItemPrefs(undefined, prefs(null, 5), dates)).toEqual(prefs(null, 5));
    expect(mergeItemPrefs(prefs(undefined, 5), prefs(null, 6), dates)).toEqual(prefs(null, 6));
    expect(mergeItemPrefs(prefs(null, 5), prefs(null, 6), dates)).toBeNull();
    expect(mergeItemPrefs(prefs({ index: 1 }, 7), prefs(null, 6), dates)).toBeNull();
  });
});

describe('the languages and sorts of a server', () => {
  const ALL = { fr: true, ar: true, en: true, sub: true };
  const NARROW = { fr: true, ar: true, en: false, sub: false };
  const OTHER = { fr: false, ar: true, en: false, sub: false };
  const here = (
    contentLanguages: SourcePrefs['contentLanguages'],
    updatedAt: number,
    rest: Partial<SourcePrefs> = {},
  ): SourcePrefs => ({
    libraryKey: LIBRARY,
    ...(contentLanguages === undefined ? {} : { contentLanguages }),
    sort: {},
    showAdult: false,
    updatedAt,
    ...rest,
  });
  const file = (
    contentLanguages: SourcePrefs['contentLanguages'],
    updatedAt: number,
    sort: SourcePrefs['sort'] = {},
  ): BackupSourcePrefs => ({
    libraryKey: LIBRARY,
    ...(contentLanguages === undefined ? {} : { contentLanguages }),
    sort,
    updatedAt,
  });

  it('come with the file on a server without any, adult categories closed', () => {
    expect(mergeSourcePrefs(undefined, file(NARROW, 5, { movie: 'a-z' }), dates)).toEqual(
      here(NARROW, 5, { sort: { movie: 'a-z' } }),
    );
    // The first step was done there: it isn't asked again here.
    expect(mergeSourcePrefs(undefined, file(ALL, 5), dates)).toEqual(here(ALL, 5));
  });

  it('are the newest of two real choices', () => {
    expect(mergeSourcePrefs(here(NARROW, 5), file(OTHER, 6), dates)).toEqual(here(OTHER, 6));
    expect(mergeSourcePrefs(here(NARROW, 6), file(OTHER, 5), dates)).toBeNull();
    expect(mergeSourcePrefs(here(NARROW, 5), file(NARROW, 6), dates)).toBeNull();
  });

  it('four on, which the first step saves untouched, never wins and always gives way', () => {
    expect(mergeSourcePrefs(here(NARROW, 5), file(ALL, 6), dates)).toBeNull();
    // A new TV: its step was saved after the file was made.
    const next = mergeSourcePrefs(here(ALL, 9, { showAdult: true }), file(NARROW, 5), dates);
    expect(next).toEqual(here(NARROW, 9, { showAdult: true }));
    expect(mergeSourcePrefs(next ?? undefined, file(NARROW, 5), dates)).toBeNull();
  });

  it('each sort on its own: one this device never chose is filled', () => {
    const mine = here(NARROW, 9, { sort: { movie: 'rating' } });
    const sort = { movie: 'a-z', series: 'added' } as const;
    expect(mergeSourcePrefs(mine, file(undefined, 5, sort), dates)).toEqual({
      ...mine,
      sort: { movie: 'rating', series: 'added' },
    });
    expect(mergeSourcePrefs({ ...mine, updatedAt: 4 }, file(undefined, 5, sort), dates)).toEqual({
      ...mine,
      sort,
      updatedAt: 5,
    });
  });
});
