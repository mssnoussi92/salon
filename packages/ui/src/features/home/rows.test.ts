// Home's rows and card facts (US-16; 05 §4.5, §4.15.2, §4.18): the order, the empty rows left
// out, the summary a PlayContext needs from a record's saved details, the "left" facts and the
// favourite channels' zap list. Placeholders only.
import { librarySnapshotOf } from '@salon/core/app';
import type { ItemSummary } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import {
  chipsOf,
  continueFacts,
  episodeCode,
  homeRows,
  sameRows,
  summaryOf,
  twinsOf,
  zapEntriesOf,
} from './rows.ts';
import { favourite, inProgress, LIBRARY_KEY, untimed } from './test-support.tsx';
import { BACKUP, MAIN, movedTo } from './household.test-support.ts';
import type { UpNextCard } from './types.ts';

describe('homeRows', () => {
  const cw = [inProgress('movie', '1')];
  const next = [{ key: 'up-next' } as unknown as UpNextCard];
  const channels = [favourite('live', '7')];
  const movies = [favourite('movie', '2')];
  const series = [favourite('series', '3')];

  it('keeps 05 §4.5 order: Continue watching, Up next, channels, films, series', () => {
    const rows = homeRows(cw, next, channels, movies, series);
    expect(rows.map((row) => row.id)).toEqual([
      'continue',
      'upnext',
      'channels',
      'movies',
      'series',
    ]);
    // The library's own arrays: a rail keeps its place until the library changes its list.
    expect(rows[0]?.items).toBe(cw);
    expect(rows[1]?.items).toBe(next);
    expect(rows[4]?.items).toBe(series);
  });

  it('leaves the empty rows out (05 §4.15.2)', () => {
    expect(homeRows([], [], channels, [], series).map((row) => row.id)).toEqual([
      'channels',
      'series',
    ]);
    expect(homeRows([], next, [], [], []).map((row) => row.id)).toEqual(['upnext']);
    expect(homeRows([], [], [], [], [])).toEqual([]);
  });
});

describe('sameRows', () => {
  const a = homeRows([], [], [favourite('live', '7')], [], []);

  it('the same rows with the same arrays are the same', () => {
    expect(sameRows(a, homeRows([], [], a[0]?.items as never, [], []))).toBe(true);
  });

  it('another array, another row or another count is a change', () => {
    expect(sameRows(a, homeRows([], [], [favourite('live', '7')], [], []))).toBe(false);
    expect(sameRows(a, homeRows([], [], [], [favourite('movie', '7')], []))).toBe(false);
    expect(sameRows(a, [])).toBe(false);
  });
});

describe('summaryOf', () => {
  it('builds the ItemSummary from the saved details: the provider ID ends the key', () => {
    const record = favourite('movie', '92|001', {
      year: 2019,
      image: 'http://provider.example:8080/images/film.jpg',
      container: 'mkv',
      categoryIds: ['4'],
      adult: true,
    });
    expect(summaryOf(record)).toEqual({
      kind: 'movie',
      id: '92|001',
      name: 'Film 92|001',
      title: 'Film 92|001',
      categoryIds: ['4'],
      year: 2019,
      image: 'http://provider.example:8080/images/film.jpg',
      container: 'mkv',
      adult: true,
    });
  });

  it('a channel keeps its number; missing details stay absent', () => {
    expect(summaryOf(favourite('live', '7', { num: 12, adult: false }))).toEqual({
      kind: 'live',
      id: '7',
      name: 'Channel 7',
      title: 'Channel 7',
      categoryIds: [],
      num: 12,
    });
  });

  it('a film keeps the raw name saved beside its clean title: other accounts are matched on it', () => {
    const item: ItemSummary = {
      kind: 'movie',
      id: '1',
      name: 'FR - Film [4K]',
      title: 'Film',
      categoryIds: [],
    };
    expect(summaryOf(librarySnapshotOf(LIBRARY_KEY, item))).toEqual(item);
  });

  it('a damaged key opens nothing', () => {
    expect(summaryOf({ ...favourite('movie', '1'), itemKey: 'broken' as never })).toBeNull();
  });
});

describe('chipsOf', () => {
  it('shows every tag of the record, in the chips order', () => {
    expect(chipsOf(favourite('movie', '1', { langTags: ['en', 'other', 'fr'] }))).toEqual([
      'FR',
      'EN',
    ]);
    expect(chipsOf(favourite('movie', '1'))).toEqual([]);
  });
});

describe('continueFacts', () => {
  it('a film: the share watched and what is left', () => {
    expect(
      continueFacts(inProgress('movie', '1', { positionSec: 900, durationSec: 3600 })),
    ).toEqual({ share: 0.25, leftMs: 2_700_000 });
  });

  it("falls back on the snapshot's duration", () => {
    const record = untimed(inProgress('movie', '1', { positionSec: 300 }));
    expect(continueFacts({ ...record, snapshot: { title: 'Film 1', durationSec: 1200 } })).toEqual({
      share: 0.25,
      leftMs: 900_000,
    });
  });

  it('no known duration: no bar and no "left"', () => {
    expect(continueFacts(untimed(inProgress('movie', '1')))).toEqual({});
  });

  it("an episode: its place, and what's left of it", () => {
    expect(
      continueFacts(
        inProgress('episode', '5', { season: 2, episode: 4, positionSec: 0, durationSec: 720 }),
      ),
    ).toEqual({ share: 0, leftMs: 720_000, episode: { season: 2, episode: 4 } });
    // A film never has an episode code, even with the fields set.
    expect(
      continueFacts(inProgress('movie', '1', { season: 1, episode: 1 })).episode,
    ).toBeUndefined();
  });
});

describe('episodeCode', () => {
  it('pads to two digits, never cuts', () => {
    expect(episodeCode({ season: 2, episode: 4 })).toBe('S02E04');
    expect(episodeCode({ season: 12, episode: 105 })).toBe('S12E105');
  });
});

describe('zapEntriesOf', () => {
  it('each channel with its own hint; a damaged record is left out', () => {
    const fr = favourite('live', '7', { langTags: ['fr'] });
    const plain = favourite('live', '8');
    const broken = { ...favourite('live', '9'), itemKey: `${LIBRARY_KEY}|live` as never };
    const entries = zapEntriesOf([fr, broken, plain]);
    expect(entries.map((entry) => entry.itemKey)).toEqual([fr.itemKey, plain.itemKey]);
    expect(entries[0]?.langHint).toEqual(['fr']);
    expect(entries[1]).not.toHaveProperty('langHint');
    expect(entries[1]?.item.id).toBe('8');
  });
});

describe('twinsOf (05 §4.5: a title two accounts have)', () => {
  const film = (id: string, title: string) => favourite('movie', id, { title });
  const mine = (id: string, title: string) => ({ ...film(id, title), accountId: MAIN.id });
  const theirs = (id: string, title: string) => ({
    ...movedTo(film(id, title), BACKUP),
    accountId: BACKUP.id,
  });

  it('every card with the title, whatever its case or its spaces', () => {
    const again = mine('3', 'Example film');
    const both = [mine('1', 'Example Film'), theirs('1', ' example film '), again];
    expect([...twinsOf([...both, theirs('2', 'Other film')])]).toEqual(
      both.map(({ itemKey }) => itemKey),
    );
  });

  it('none when one account has it twice, nor with one account’s Home', () => {
    expect(twinsOf([mine('1', 'Example film'), mine('2', 'Example film')]).size).toBe(0);
    expect(twinsOf([film('1', 'Example film'), film('2', 'Example film')]).size).toBe(0);
    expect(twinsOf([]).size).toBe(0);
  });
});
