// Home's rows and card facts (US-16; 05 §4.5, §4.15.2, §4.18): the order, the empty rows left
// out, the summary a PlayContext needs from a record's saved details (cleaned when it was saved
// before clean titles, US-29b), the chips and the "left" facts. Placeholders only.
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
  titleOf,
  twinsOf,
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

  it('a film or a series saved before clean titles: cleaned here, the record as it was', () => {
    const raw = 'FR - Example Film (2021) [MULTI]';
    const record = inProgress('movie', '1', { snapshot: { title: raw } });
    expect(summaryOf(record)).toEqual({
      kind: 'movie',
      id: '1',
      name: raw,
      title: 'Example Film',
      year: 2021,
      categoryIds: [],
    });
    expect(titleOf(record)).toBe('Example Film');
    expect(record.snapshot).toEqual({ title: raw });
    expect(titleOf(favourite('series', '2', { title: 'Example Show [مترجم]' }))).toBe(
      'Example Show',
    );
    // Once per record: a card asks at each draw.
    expect(summaryOf(record)).toBe(summaryOf(record));
    // Saved again from here, it keeps both, so no later read cleans the title a second time.
    const again = librarySnapshotOf(LIBRARY_KEY, summaryOf(record)!);
    expect(again.snapshot).toMatchObject({ title: 'Example Film', name: raw });
    expect(summaryOf(again)).toEqual(summaryOf(record));
  });

  it('a title saved with its raw name is clean already; channels and episodes keep theirs', () => {
    const clean = favourite('movie', '1', { title: 'AR - Rahil', name: 'FR - AR - Rahil' });
    expect(titleOf(clean)).toBe('AR - Rahil');
    expect(titleOf(favourite('live', '7', { title: 'FR - One 4K' }))).toBe('FR - One 4K');
    expect(titleOf(inProgress('episode', '5', { snapshot: { title: 'FR - Show · S02E04' } }))).toBe(
      'FR - Show · S02E04',
    );
  });

  it('a damaged key opens nothing; its card keeps the saved title', () => {
    const broken = { ...favourite('movie', '1'), itemKey: 'broken' as never };
    expect(summaryOf(broken)).toBeNull();
    expect(titleOf(broken)).toBe('Film 1');
    expect(chipsOf(broken)).toEqual([]);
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

  it('joins the marks of the film’s own name, saved with it or left in an old title (US-29b)', () => {
    const name = 'Film 1 [مترجم]';
    expect(chipsOf(favourite('movie', '1', { name, langTags: ['fr'] }))).toEqual(['FR', 'SUB']);
    expect(chipsOf(favourite('movie', '1', { name }))).toEqual(['SUB']);
    expect(chipsOf(inProgress('movie', '1', { snapshot: { title: name } }))).toEqual(['SUB']);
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

describe('the place of an episode whose title ends in it (CORE-20)', () => {
  it('isn’t said twice: the card is as it was before the record had fields for it', () => {
    const at = { season: 2, episode: 4, positionSec: 0, durationSec: 720 };
    const of = (title: string) =>
      continueFacts(inProgress('episode', '5', { ...at, snapshot: { title } }));
    expect(of('Example Series · S02E04')).toEqual({ share: 0, leftMs: 720_000 });
    // Another way of writing it, or none: the place is said.
    expect(of('Example Series · S2 E4').episode).toEqual({ season: 2, episode: 4 });
  });
});

describe('episodeCode', () => {
  it('pads to two digits, never cuts', () => {
    expect(episodeCode({ season: 2, episode: 4 })).toBe('S02E04');
    expect(episodeCode({ season: 12, episode: 105 })).toBe('S12E105');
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

  it('two records of a film, one saved before clean titles, are the same title (US-29b)', () => {
    const both = [mine('1', 'FR - Example film [4K]'), theirs('1', 'Example film')];
    expect(twinsOf(both).size).toBe(2);
  });

  it('none when one account has it twice, nor with one account’s Home', () => {
    expect(twinsOf([mine('1', 'Example film'), mine('2', 'Example film')]).size).toBe(0);
    expect(twinsOf([film('1', 'Example film'), film('2', 'Example film')]).size).toBe(0);
    expect(twinsOf([]).size).toBe(0);
  });
});
