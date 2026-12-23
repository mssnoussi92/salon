// The TrackService (US-44a; US-44 AC8, AC9): the device setting `playback.trackPrefs` in
// salon-library, read once, applied at once, stored in order; Move up and Move down; the AC9 rule.
import { describe, expect, it } from 'vitest';
import {
  AppFailure,
  DEFAULT_TRACK_PREFERENCES,
  type TrackPreferences,
} from '../../domain/index.ts';
import type { Db } from '../../ports/index.ts';
import { LIBRARY_STORES } from '../library/library-db.ts';
import { openTestLibrary } from '../library/library.test-support.ts';
import {
  createTrackService,
  moveLanguage,
  parseTrackPreferences,
  TRACK_PREFS_SETTING,
} from './track-settings.ts';

const CHANGED: TrackPreferences = {
  audio: ['ar', 'fr', 'en'],
  subtitles: ['fr', 'en', 'ar'],
  autoSubtitles: false,
};

describe('parseTrackPreferences', () => {
  it('takes both orders and the switch', () => {
    expect(parseTrackPreferences(CHANGED)).toEqual(CHANGED);
    expect(parseTrackPreferences(DEFAULT_TRACK_PREFERENCES)).toEqual(DEFAULT_TRACK_PREFERENCES);
  });

  it.each([
    ['nothing', undefined],
    ['a string', 'fr,ar,en'],
    ['no switch', { audio: ['fr', 'ar', 'en'], subtitles: ['ar', 'fr', 'en'] }],
    ['a switch that is not one', { ...CHANGED, autoSubtitles: 'yes' }],
    ['a language missing', { ...CHANGED, audio: ['fr', 'ar'] }],
    ['a language twice', { ...CHANGED, subtitles: ['fr', 'fr', 'en'] }],
    ['another language', { ...CHANGED, audio: ['fr', 'ar', 'tr'] }],
    ['an empty order', { ...CHANGED, subtitles: [] }],
  ])('refuses %s', (_name, value) => {
    expect(parseTrackPreferences(value)).toBeUndefined();
  });
});

describe('moveLanguage', () => {
  const order = ['fr', 'ar', 'en'] as const;

  it('moves one place up or down', () => {
    expect(moveLanguage(order, 'ar', -1)).toEqual(['ar', 'fr', 'en']);
    expect(moveLanguage(order, 'ar', 1)).toEqual(['fr', 'en', 'ar']);
    expect(moveLanguage(order, 'fr', 1)).toEqual(['ar', 'fr', 'en']);
  });

  it('keeps the order at either end, and never loses a language', () => {
    expect(moveLanguage(order, 'fr', -1)).toBe(order);
    expect(moveLanguage(order, 'en', 1)).toBe(order);
    expect(moveLanguage(['fr', 'ar'], 'en', -1)).toEqual(['fr', 'ar']);
  });
});

describe('createTrackService: the preferences', () => {
  it('starts with the household defaults, and keeps them with nothing stored', async () => {
    const { db, clock, log } = await openTestLibrary();
    const service = createTrackService({ db, clock, log });
    expect(service.prefs.get()).toBe(DEFAULT_TRACK_PREFERENCES);
    await service.load();
    expect(service.prefs.get()).toBe(DEFAULT_TRACK_PREFERENCES);
  });

  it('stores a change as a Setting record, read again by the next start', async () => {
    const { db, clock, log } = await openTestLibrary();
    const first = createTrackService({ db, clock, log });
    await first.setPrefs(CHANGED);
    expect(first.prefs.get()).toEqual(CHANGED);
    expect(await db.get(LIBRARY_STORES.settings, TRACK_PREFS_SETTING)).toEqual({
      key: TRACK_PREFS_SETTING,
      value: CHANGED,
      updatedAt: clock.now(),
    });
    const next = createTrackService({ db, clock, log });
    await next.load();
    expect(next.prefs.get()).toEqual(CHANGED);
  });

  it('applies a change at once, before it is stored', async () => {
    const { db, clock, log } = await openTestLibrary();
    const service = createTrackService({ db, clock, log });
    const seen: TrackPreferences[] = [];
    service.prefs.subscribe((prefs) => seen.push(prefs));
    const saved = service.setPrefs(CHANGED);
    expect(service.prefs.get()).toEqual(CHANGED);
    await saved;
    expect(seen).toEqual([CHANGED]);
  });

  it('ignores a stored value that is not three languages twice and a switch', async () => {
    const { db, clock, log } = await openTestLibrary();
    await db.put(LIBRARY_STORES.settings, {
      key: TRACK_PREFS_SETTING,
      value: { audio: ['fr'], subtitles: [], autoSubtitles: true },
      updatedAt: 1,
    });
    const service = createTrackService({ db, clock, log });
    await service.load();
    expect(service.prefs.get()).toBe(DEFAULT_TRACK_PREFERENCES);
  });

  it('keeps a choice made while the stored value was being read', async () => {
    const { db, clock, log } = await openTestLibrary();
    await db.put(LIBRARY_STORES.settings, {
      key: TRACK_PREFS_SETTING,
      value: DEFAULT_TRACK_PREFERENCES,
      updatedAt: 1,
    });
    const service = createTrackService({ db, clock, log });
    const loading = service.load();
    void service.setPrefs(CHANGED);
    await loading;
    expect(service.prefs.get()).toEqual(CHANGED);
  });

  it('reads them again after an import, also once a choice was made (US-41)', async () => {
    const { db, clock, log } = await openTestLibrary();
    const service = createTrackService({ db, clock, log });
    await service.setPrefs(CHANGED);
    await db.put(LIBRARY_STORES.settings, {
      key: TRACK_PREFS_SETTING,
      value: DEFAULT_TRACK_PREFERENCES,
      updatedAt: clock.now(),
    });
    await service.load();
    expect(service.prefs.get()).toEqual(DEFAULT_TRACK_PREFERENCES);
  });

  it('writes two quick changes in the order they were made', async () => {
    const { db, clock, log } = await openTestLibrary();
    const service = createTrackService({ db, clock, log });
    const later: TrackPreferences = { ...CHANGED, autoSubtitles: true };
    await Promise.all([service.setPrefs(CHANGED), service.setPrefs(later)]);
    const record = await db.get<{ value: unknown }>(LIBRARY_STORES.settings, TRACK_PREFS_SETTING);
    expect(record?.value).toEqual(later);
  });

  it('logs a failed read by its code and keeps the defaults', async () => {
    const { db, clock, log } = await openTestLibrary();
    const broken: Db = { ...db, get: () => Promise.reject(new Error('read failed')) };
    const service = createTrackService({ db: broken, clock, log });
    await service.load();
    expect(service.prefs.get()).toBe(DEFAULT_TRACK_PREFERENCES);
    expect(log.find('tracks: the preferences were not read')).toEqual([
      {
        level: 'warn',
        message: 'tracks: the preferences were not read',
        fields: { code: 'UNKNOWN' },
      },
    ]);
  });

  it('rejects with save-settings when the change is not stored, and keeps it for the page', async () => {
    const { db, clock, log } = await openTestLibrary();
    const broken: Db = { ...db, put: () => Promise.reject(new Error('write failed')) };
    const service = createTrackService({ db: broken, clock, log });
    const failure = await service.setPrefs(CHANGED).catch((caught: unknown) => caught);
    expect(failure).toBeInstanceOf(AppFailure);
    expect((failure as AppFailure).error).toEqual({ code: 'UNKNOWN', op: 'save-settings' });
    expect(service.prefs.get()).toEqual(CHANGED);
    expect(log.find('tracks: the preferences were not saved')).toHaveLength(1);
    // A later change is still written.
    const fixed = createTrackService({ db, clock, log });
    await fixed.setPrefs(DEFAULT_TRACK_PREFERENCES);
    expect(fixed.prefs.get()).toBe(DEFAULT_TRACK_PREFERENCES);
  });

  it('without the library, holds a change for the page and says it was not stored', async () => {
    const { clock, log } = await openTestLibrary();
    const service = createTrackService({ clock, log });
    await service.load();
    await expect(service.setPrefs(CHANGED)).rejects.toBeInstanceOf(AppFailure);
    expect(service.prefs.get()).toEqual(CHANGED);
  });
});

describe('createTrackService: subtitles may not show (US-44 AC9)', () => {
  it('says so for a Sub item in a container the device cannot show tracks of', async () => {
    const { clock, log } = await openTestLibrary();
    const service = createTrackService({ clock, log, subtitleGaps: ['mkv'] });
    expect(service.subtitlesMayNotShow({ container: 'mkv' }, ['sub'])).toBe(true);
    expect(service.subtitlesMayNotShow({ container: 'MKV' }, ['fr', 'sub'])).toBe(true);
  });

  it('says nothing without the Sub chip, for another container, or with no container', async () => {
    const { clock, log } = await openTestLibrary();
    const service = createTrackService({ clock, log, subtitleGaps: ['mkv'] });
    expect(service.subtitlesMayNotShow({ container: 'mkv' }, ['fr'])).toBe(false);
    expect(service.subtitlesMayNotShow({ container: 'mkv' }, undefined)).toBe(false);
    expect(service.subtitlesMayNotShow({ container: 'mp4' }, ['sub'])).toBe(false);
    expect(service.subtitlesMayNotShow({}, ['sub'])).toBe(false);
  });

  it('says nothing on a device whose data names no container', async () => {
    const { clock, log } = await openTestLibrary();
    const service = createTrackService({ clock, log });
    expect(service.subtitlesMayNotShow({ container: 'mkv' }, ['sub'])).toBe(false);
  });
});
