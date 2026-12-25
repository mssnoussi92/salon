// Home's rows and card facts (US-16; 05 §4.5, §4.15.2, §4.18): the order, the empty rows left
// out, the summary a PlayContext needs from a record's saved details (cleaned when it was saved
// before clean titles, US-29b), the chips and the "left" facts. Placeholders only.
import { librarySnapshotOf } from '@salon/core/app';
import { itemKeyOf, type ItemSummary } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import {
  cardFacts,
  chipsOf,
  continueFacts,
  continueList,
  episodeCode,
  eveningChannel,
  homeRows,
  itemsIn,
  sameRows,
  summaryOf,
  titleOf,
  twinsOf,
} from './rows.ts';
import {
  episode,
  favourite,
  inProgress,
  lastChannel,
  LIBRARY_KEY,
  played,
  untimed,
} from './test-support.tsx';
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

/** The next episode of a series whose last one was watched at `watchedAt`. */
function nextOf(id: string, watchedAt: number, more: Partial<UpNextCard> = {}): UpNextCard {
  return {
    key: itemKeyOf(LIBRARY_KEY, 'series', id),
    title: `Series ${id}`,
    image: `http://provider.example:8080/${id}.jpg`,
    last: played(episode(id, 1, 1), 2990, watchedAt),
    action: { kind: 'play', episode: episode(id, 1, 2) },
    ...more,
  } as UpNextCard;
}

describe('continueList (UI-14, J1): "Continue" is one row by date', () => {
  const film = (id: string, updatedAt: number) => inProgress('movie', id, { updatedAt });
  const names = (list: ReturnType<typeof continueList>): string[] =>
    list.map((item) => cardFacts(item).title);

  it('a next episode stands at its series’ last date, among the things begun', () => {
    const list = continueList([film('1', 9), film('2', 4)], [nextOf('40', 6), nextOf('41', 2)]);
    expect(names(list)).toEqual(['Film 1', 'Series 40', 'Film 2', 'Series 41']);
  });

  it('20 cards at most (US-40 AC4)', () => {
    const films = Array.from({ length: 18 }, (_, i) => film(String(i), 100 - i));
    const list = continueList(films, [nextOf('40', 200), nextOf('41', 1), nextOf('42', 2)]);
    expect(list).toHaveLength(20);
    expect(names(list)[0]).toBe('Series 40');
    expect(names(list).slice(-1)).toEqual(['Series 42']);
  });

  it('one known only after Home was drawn comes after the first card, whatever its date', () => {
    const begun = [film('1', 9), film('2', 4)];
    const drawn = { first: begun[0]?.itemKey, next: new Set([nextOf('40', 6).key]) };
    const late = continueList(begun, [nextOf('41', 20), nextOf('40', 6)], drawn);
    expect(names(late)).toEqual(['Film 1', 'Series 41', 'Series 40', 'Film 2']);
    // One that its date puts after the first anyway is where it belongs.
    const older = continueList(begun, [nextOf('41', 5)], { ...drawn, next: new Set() });
    expect(names(older)).toEqual(['Film 1', 'Series 41', 'Film 2']);
  });

  it('what is watched meanwhile leads, and a first card that has gone holds nothing', () => {
    const begun = [film('3', 30), film('1', 9)];
    expect(names(continueList(begun, [], { first: begun[1]?.itemKey, next: new Set() }))).toEqual([
      'Film 3',
      'Film 1',
    ]);
    const gone = { first: film('7', 1).itemKey, next: new Set<never>() };
    expect(names(continueList(begun, [nextOf('40', 40)], gone))).toEqual([
      'Series 40',
      'Film 3',
      'Film 1',
    ]);
  });
});

describe('cardFacts (05 §2.16)', () => {
  it('a film: its share, its end, its length, its year and its pictures', () => {
    const film = inProgress('movie', '1', {
      snapshot: {
        title: 'Film 1',
        year: 2019,
        image: 'http://provider.example:8080/1.jpg',
        backdrop: 'http://provider.example:8080/1-wide.jpg',
      },
    });
    expect(cardFacts(film)).toEqual({
      title: 'Film 1',
      share: 0.2,
      leftMs: 2_400_000,
      durationMs: 3_000_000,
      year: 2019,
      poster: 'http://provider.example:8080/1.jpg',
      backdrop: 'http://provider.example:8080/1-wide.jpg',
    });
  });

  it('an episode: its place apart, once, and its series’ name', () => {
    const record = inProgress('episode', '5', {
      season: 2,
      episode: 4,
      snapshot: { title: 'Series 40 · S02E04' },
    });
    expect(cardFacts(record)).toMatchObject({
      title: 'Series 40',
      place: { season: 2, episode: 4 },
    });
    const older = { ...record, snapshot: { title: 'Series 40' } };
    expect(cardFacts(older).title).toBe('Series 40');
  });

  it('a next episode: its place and its length, no thread', () => {
    const facts = cardFacts(nextOf('40', 6));
    expect(facts).toEqual({
      title: 'Series 40',
      place: { season: 1, episode: 2 },
      leftMs: 3_000_000,
      poster: 'http://provider.example:8080/40.jpg',
    });
  });

  it('no known length: no thread and no end', () => {
    const facts = cardFacts(untimed(inProgress('movie', '1')));
    expect(facts).not.toHaveProperty('share');
    expect(facts).not.toHaveProperty('leftMs');
  });
});

describe('itemsIn', () => {
  it('a row’s own array, or none', () => {
    const movies = [favourite('movie', '2')];
    const rows = homeRows([], [], [], movies, []);
    expect(itemsIn(rows, 'movies')).toBe(movies);
    expect(itemsIn(rows, 'channels')).toEqual([]);
  });
});

describe('eveningChannel', () => {
  it('a record’s own item, with its account when it has one', () => {
    const channel = favourite('live', '7');
    expect(eveningChannel(channel)).toMatchObject({ key: channel.itemKey, item: { id: '7' } });
    expect(eveningChannel(channel)).not.toHaveProperty('accountId');
    expect(eveningChannel({ ...channel, accountId: BACKUP.id })?.accountId).toBe(BACKUP.id);
    expect(eveningChannel(lastChannel('8'))?.item).toMatchObject({ kind: 'live', id: '8' });
  });

  it('nothing for a damaged record', () => {
    expect(eveningChannel({ ...favourite('live', '7'), itemKey: 'broken' as never })).toBeNull();
  });
});
