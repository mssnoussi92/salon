// What the libraries say of a card, joined as it is read (CORE-20; DESIGN.md §8).
import { describe, expect, it } from 'vitest';
import {
  itemKeyOf,
  type LangTag,
  type LibrarySnapshot,
  type Progress,
} from '../../../domain/index.ts';
import type { OnAccount } from '../../library/accounts-library.ts';
import { itemSnapshotOf } from '../../library/snapshot.ts';
import type { AccountItem } from '../types.ts';
import { copiesInOrder, nextCopies } from './best.ts';
import { A, B, cardOf, cardsOf, copy } from './cards.test-support.ts';
import {
  adultTitlesIn,
  cardOfRecords,
  copiesToWrite,
  joinLastEpisodes,
  joinRecords,
  lastEpisodeOf,
  minuteFor,
  newestOf,
  recordsLike,
  recordsOfTitle,
  resumeAcross,
} from './records.ts';
import type { TitleCard } from './types.ts';

/** A record of `of` as the library keeps it, on its account. */
const recordOf = (of: AccountItem): OnAccount<LibrarySnapshot> => ({
  accountId: of.accountId,
  libraryKey: of.libraryKey,
  itemKey: of.itemKey,
  kind: of.item.kind,
  snapshot: itemSnapshotOf(of.item, { langTags: of.langHint }),
});

interface EpisodeOptions {
  readonly id?: string;
  /** Its series' year. */
  readonly year?: number;
  readonly langTags?: readonly LangTag[];
  readonly seriesId?: string;
  readonly updatedAt?: number;
  /** Saved before a record had fields for its place and its series' year (DESIGN.md §12, PR 0). */
  readonly older?: true;
  /** Its place couldn't be read when it was saved, and its text is a later one: `S2 E4`. */
  readonly unplaced?: true;
}

/** The record of an episode of `series` on account `n`, titled as the player writes it. */
function episode(
  n: number,
  series: string,
  [season, number]: readonly [number, number],
  options: EpisodeOptions = {},
): OnAccount<Progress> {
  const { accountId, libraryKey } = copy(n, series);
  const {
    id = '5',
    year,
    langTags = [],
    seriesId = '60',
    updatedAt = 0,
    older,
    unplaced,
  } = options;
  const place = unplaced
    ? `S${String(season)} E${String(number)}`
    : `S0${String(season)}E0${String(number)}`;
  return {
    accountId,
    libraryKey,
    kind: 'episode',
    itemKey: itemKeyOf(libraryKey, 'episode', id),
    seriesId,
    positionSec: 60,
    watched: false,
    updatedAt,
    ...(older || unplaced ? {} : { season, episode: number }),
    snapshot: {
      title: `${series} · ${place}`,
      categoryIds: ['7'],
      langTags,
      ...(older || year === undefined ? {} : { year }),
    },
  };
}

const titles = (groups: readonly (readonly LibrarySnapshot[])[]): string[][] =>
  groups.map((group) => group.map(({ snapshot }) => snapshot.name ?? snapshot.title));

describe('joinRecords', () => {
  it('shows a film once, where its first record stands, and that record first', () => {
    const records = [
      copy(2, 'FR: Larkhollow 2021', { title: 'Larkhollow', year: 2021 }),
      copy(1, 'Harrowmere (2019)', { title: 'Harrowmere', year: 2019 }),
      copy(1, 'Larkhollow (2021)', { title: 'Larkhollow', year: 2021 }),
    ].map(recordOf);
    expect(titles(joinRecords(records))).toEqual([
      ['FR: Larkhollow 2021', 'Larkhollow (2021)'],
      ['Harrowmere (2019)'],
    ]);
  });

  it('joins an episode by its series and its place, never with another episode', () => {
    const records = [
      episode(1, 'Example Series', [2, 4], { year: 2021 }),
      episode(2, 'Example Series', [2, 4], { year: 2021, id: '77' }),
      episode(2, 'Example Series', [2, 5], { year: 2021, id: '78' }),
    ];
    expect(titles(joinRecords(records))).toEqual([
      ['Example Series · S02E04', 'Example Series · S02E04'],
      ['Example Series · S02E05'],
    ]);
  });

  it('never joins the episodes of two series of one title and two years', () => {
    const records = [
      episode(1, 'Larkhollow', [1, 1], { year: 1984 }),
      episode(2, 'Larkhollow', [1, 1], { year: 2021 }),
    ];
    expect(joinRecords(records)).toEqual(records.map((record) => [record]));
  });

  it('joins an episode whatever the languages of its series, as the series is one card', () => {
    const tags: readonly (readonly LangTag[])[] = [['fr'], ['en'], []];
    const records = tags.map((langTags, at) =>
      episode(at + 1, 'Larkhollow', [1, 1], { year: 2021, langTags }),
    );
    expect(joinRecords(records)).toEqual([records]);
  });

  it('takes the place from the record, not from the text the screens show', () => {
    const [mine, theirs] = [1, 2].map((n) => episode(n, 'Larkhollow', [2, 4], { year: 2021 })) as [
      OnAccount<Progress>,
      OnAccount<Progress>,
    ];
    const written = { ...theirs, snapshot: { ...theirs.snapshot, title: 'Larkhollow · S2 É4' } };
    expect(joinRecords([mine, written])).toEqual([[mine, written]]);
  });

  it('joins a series that says no year as the grids do: one language, one by library', () => {
    const fr: readonly LangTag[] = ['fr'];
    const [mine, theirs] = [1, 2].map((n) =>
      episode(n, 'Larkhollow', [1, 1], { langTags: fr }),
    ) as [OnAccount<Progress>, OnAccount<Progress>];
    const english = episode(3, 'Larkhollow', [1, 1], { langTags: ['en'] });
    expect(joinRecords([mine, theirs, english])).toEqual([[mine, theirs], [english]]);
  });

  it('joins an older episode, which doesn’t say its series’ year, to the one series of that title', () => {
    const records = [
      episode(1, 'Larkhollow', [1, 1], { older: true }),
      episode(2, 'Larkhollow', [1, 1], { year: 2021 }),
      episode(3, 'Larkhollow', [1, 2], { older: true }),
    ] as const;
    expect(joinRecords(records)).toEqual([[records[0], records[1]], [records[2]]]);
    expect(joinLastEpisodes(records)).toEqual([records]);
  });

  it('leaves an older one alone when two series of that title are known, or none', () => {
    const older = episode(1, 'Larkhollow', [1, 1], { older: true });
    const recent = episode(2, 'Larkhollow', [1, 1], { year: 2021 });
    const remade = episode(3, 'Larkhollow', [1, 1], { year: 1984 });
    // Another account's older one says no more than this one: they may be of two series.
    for (const others of [[recent, remade], [episode(2, 'Larkhollow', [1, 1], { older: true })]]) {
      const records = [older, ...others];
      expect(joinRecords(records)).toEqual(records.map((record) => [record]));
      expect(joinLastEpisodes(records)).toEqual(records.map((record) => [record]));
    }
  });

  it('knows an older one’s series by its ID, whatever others have its title', () => {
    const records = [
      episode(1, 'Larkhollow', [1, 1], { older: true, seriesId: '60' }),
      episode(2, 'Larkhollow', [1, 1], { year: 1984 }),
      episode(3, 'Larkhollow', [1, 1], { year: 2021 }),
    ] as const;
    // Its own library has a star on series 60, of 1984.
    const starred = recordOf(copy(1, 'Larkhollow (1984)', { kind: 'series', id: '60' }));
    expect(joinRecords(records, { known: [...records, starred] })).toEqual([
      [records[0], records[1]],
      [records[2]],
    ]);
  });

  it('knows by its ID that an older one’s series has no year: never that of 2021 then', () => {
    const older = episode(1, 'Larkhollow', [1, 1], { older: true, seriesId: '60' });
    const recent = episode(2, 'Larkhollow', [1, 1], { year: 2021 });
    // The same series 60, by a star or by a later episode: neither says a year.
    const starred = recordOf(copy(1, 'Larkhollow', { kind: 'series', id: '60' }));
    const later = episode(1, 'Larkhollow', [1, 2], { seriesId: '60', id: '6' });
    for (const known of [starred, later]) {
      const joined = joinRecords([older, recent], { known: [older, recent, known] });
      expect(joined).toEqual([[older], [recent]]);
    }
    // The year wins, whichever record comes first.
    const dated = recordOf(copy(1, 'Larkhollow (2021)', { kind: 'series', id: '60' }));
    for (const known of [
      [later, dated],
      [dated, later],
    ]) {
      expect(joinRecords([older, recent], { known })).toEqual([[older, recent]]);
    }
  });

  it('knows a series by an older episode too, when its title kept the year', () => {
    const records = [
      episode(1, 'Larkhollow 2021', [1, 1], { older: true, seriesId: '60' }),
      episode(1, 'Larkhollow', [1, 2], { older: true, seriesId: '60', id: '6' }),
      episode(2, 'Larkhollow', [1, 2], { year: 2021 }),
    ] as const;
    expect(joinRecords(records)).toEqual([[records[0]], [records[1], records[2]]]);
  });

  it('never joins an episode whose place it can’t read, but knows its series', () => {
    const records = [1, 2].map((n) =>
      episode(n, 'Larkhollow', [2, 4], { year: 2021, unplaced: true }),
    );
    expect(joinRecords(records)).toHaveLength(2);
    expect(joinLastEpisodes(records)).toHaveLength(1);
  });

  it('R6 the older way of writing a place is read, and no other text is', () => {
    const recent = episode(2, 'Larkhollow', [2, 4], { year: 2021 });
    const older = episode(1, 'Larkhollow', [2, 4], { older: true });
    const written = (text: string): OnAccount<Progress> => ({
      ...older,
      snapshot: { ...older.snapshot, title: `Larkhollow · ${text}` },
    });
    expect(joinRecords([written('S02E04'), recent])).toHaveLength(1);
    // Three digits, as every screen wrote them.
    const long = episode(2, 'Larkhollow', [12, 105], { year: 2021 });
    expect(joinRecords([written('S12E105'), long])).toHaveLength(1);
    for (const other of ['S2E4', 'S2 E4', 'S2 É4', 's02e04', 'S02E04 VF', 'S02E05', 'Part 4']) {
      expect(joinRecords([written(other), recent]), other).toHaveLength(2);
    }
  });

  it('cleans the title of a film saved before titles were clean', () => {
    const name = 'Larkhollow [FR] (2021)';
    const old = { ...recordOf(copy(1, name)), snapshot: { title: name, categoryIds: ['7'] } };
    const records = [old, recordOf(copy(2, 'Larkhollow (2021)'))];
    expect(joinRecords(records)).toHaveLength(1);
  });

  it('never takes a film for an episode with the same ID', () => {
    const film = recordOf(copy(1, 'Larkhollow (2021)', { id: '5' }));
    expect(joinRecords([film, episode(1, 'Example Series', [1, 1])])).toHaveLength(2);
  });

  it('keeps a damaged record, alone', () => {
    const damaged = { ...recordOf(copy(1, 'Larkhollow (2021)')), itemKey: 'damaged' };
    expect(joinRecords([damaged as OnAccount<LibrarySnapshot>])).toHaveLength(1);
  });

  it('leaves other titles as they are', () => {
    const records = ['Larkhollow', 'Harrowmere (2019)', 'Wendelgrove'].map((name) =>
      recordOf(copy(1, name)),
    );
    expect(joinRecords(records)).toEqual(records.map((record) => [record]));
  });
});

describe('joinLastEpisodes', () => {
  it('shows a series once, by its newest episode, wherever each account stands', () => {
    const records = [
      episode(2, 'Larkhollow', [2, 5], { year: 2021, langTags: ['en'] }),
      episode(1, 'Harrowmere', [1, 1], { year: 2019 }),
      episode(1, 'Larkhollow', [2, 4], { year: 2021, langTags: ['fr'], id: '6' }),
    ];
    expect(titles(joinLastEpisodes(records))).toEqual([
      ['Larkhollow · S02E05', 'Larkhollow · S02E04'],
      ['Harrowmere · S01E01'],
    ]);
  });

  it('keeps two series of one title and two years apart', () => {
    const records = [
      episode(1, 'Larkhollow', [1, 1], { year: 1984 }),
      episode(2, 'Larkhollow', [1, 2], { year: 2021 }),
    ];
    expect(joinLastEpisodes(records)).toHaveLength(2);
  });
});

describe('lastEpisodeOf', () => {
  it('says which copy of a series was begun last: a series has no record of its own', () => {
    const card = cardOf(
      copy(1, 'Larkhollow (2021)', { kind: 'series', id: '60' }),
      copy(2, 'Larkhollow (2021)', { kind: 'series', id: '61' }),
      copy(3, 'Larkhollow (2021)', { kind: 'series', id: '62' }),
    );
    // Found by the series' ID, so an older record counts too.
    const records = [
      episode(1, 'Larkhollow', [1, 3], { seriesId: '60', updatedAt: 10 }),
      episode(2, 'Larkhollow', [1, 2], { seriesId: '61', updatedAt: 20, older: true }),
      episode(3, 'Harrowmere', [1, 1], { seriesId: '99', updatedAt: 30 }),
    ];
    expect(newestOf(card, lastEpisodeOf(records))).toEqual({
      copy: card.sources[1],
      record: records[1],
    });
    expect(newestOf(card, lastEpisodeOf([]))).toBeNull();
  });
});

const mine = copy(1, 'Larkhollow (2021)');
const theirs = copy(2, 'Larkhollow 2021 HD');
const theirOther = copy(2, 'Larkhollow 2021 4K');

describe('newestOf', () => {
  it('is the record updated last, with its copy: what the card shows and goes on with', () => {
    const records = new Map([
      [mine.itemKey, { updatedAt: 10 }],
      [theirs.itemKey, { updatedAt: 20 }],
    ]);
    const card = cardOf(mine, theirs, theirOther);
    expect(newestOf(card, (key) => records.get(key))).toEqual({
      copy: theirs,
      record: { updatedAt: 20 },
    });
    expect(newestOf(card, () => undefined)).toBeNull();
  });

  it('is an ended account’s when that one is the newest: its minute, and no copy begun', () => {
    const card = cardOf(mine, theirs);
    const progressOf = (): { updatedAt: number } => ({ updatedAt: 20 });
    expect(newestOf(card, progressOf, [{ updatedAt: 30 }])).toEqual({
      copy: null,
      record: { updatedAt: 30 },
    });
    expect(newestOf(card, progressOf, [{ updatedAt: 10 }])?.copy).toBe(mine);
  });
});

describe('a copy chosen in Sources', () => {
  const english = copy(1, 'EN: Larkhollow 2021');
  const french = copy(2, 'FR: Larkhollow 2021');
  /** What the card opens next, once a record of `recorded` was saved at each of these times. */
  function opensNext(recorded: readonly (readonly [AccountItem, number])[]): AccountItem {
    const card = cardOf(english, french);
    const records = new Map(recorded.map(([of, updatedAt]) => [of.itemKey, { updatedAt }]));
    const begun = newestOf(card, (key) => records.get(key))?.copy ?? undefined;
    const choice = { accounts: [A, B], languages: ['en'] } as const;
    return copiesInOrder(card, begun === undefined ? choice : { ...choice, begun })[0];
  }

  it('is the one the card opens next, as its minute is saved in its own record', () => {
    expect(opensNext([])).toBe(english);
    expect(
      opensNext([
        [english, 10],
        [french, 20],
      ]),
    ).toBe(french);
    // Saved for the copy it took the place of, as today, the choice would be lost.
    expect(opensNext([[english, 20]])).toBe(english);
  });
});

describe('a 4K copy that doesn’t start (OD-26)', () => {
  it('leaves the card to the copy that followed it, as that one has its own record', () => {
    const card = cardOf(theirs, theirOther);
    const usual = { accounts: [B], languages: ['fr'] } as const;
    expect(copiesInOrder(card, usual)[0]).toBe(theirOther);
    expect(nextCopies(card, theirOther, usual)).toEqual([theirs]);

    const opensNext = (recorded: AccountItem): AccountItem => {
      const begun = newestOf(card, (key) =>
        key === recorded.itemKey ? { updatedAt: 10 } : undefined,
      )?.copy;
      return copiesInOrder(card, begun ? { ...usual, begun } : usual)[0];
    };
    expect(opensNext(theirs)).toBe(theirs);
    // Recorded for the one it followed, as a copy of another account is, the 4K one would be tried
    // and fail every time.
    expect(opensNext(theirOther)).toBe(theirOther);
  });
});

describe('a title opened when one account is left, after a trial ended', () => {
  // The card that the page makes, of the one copy it shows (DESIGN.md §11).
  const [card] = cardsOf([copy(2, 'Larkhollow 2021 HD')]) as [TitleCard];
  const trial = copy(1, 'Larkhollow (2021)');

  it('has the trial’s star and minute, written to the one copy there is', () => {
    const ended = [recordOf(trial), recordOf(copy(1, 'Harrowmere (2021)'))];
    expect(recordsOfTitle(ended)(card)).toEqual([ended[0]]);
    expect(copiesToWrite(card, null)).toEqual(card.sources);
  });

  it('goes on at the trial’s minute until it is played again', () => {
    const theTrial = { updatedAt: 10 };
    expect(newestOf(card, () => undefined, [theTrial])).toEqual({ copy: null, record: theTrial });
    const played = { updatedAt: 20 };
    expect(newestOf(card, () => played, [theTrial])).toEqual({
      copy: card.sources[0],
      record: played,
    });
  });
});

describe('recordsOfTitle', () => {
  it('finds what an ended account says of a card, by the title and the year', () => {
    const ended = [
      'FR - LARKHOLLOW [4K] 2021',
      'Larkhollow (1984)',
      'Larkhollow',
      'Harrowmere (2021)',
    ].map((name) => recordOf(copy(3, name)));
    const find = recordsOfTitle(ended);
    expect(find(cardOf(mine, theirs))).toEqual([ended[0]]);
    expect(find(cardOf(copy(1, 'Larkhollow')))).toEqual([]);
    expect(find(cardOf(copy(1, 'Wendelgrove (2021)')))).toEqual([]);
  });

  it('finds a series’ star and its last episode, unless that one is older', () => {
    const series = copy(3, 'Larkhollow (2021)', { kind: 'series', id: '60' });
    const card = cardOf(copy(1, 'Larkhollow (2021)', { kind: 'series', id: '8' }));
    const last = episode(3, 'Larkhollow', [2, 4], { year: 2021 });
    expect(recordsOfTitle([recordOf(series)])(card)).toEqual([recordOf(series)]);
    expect(recordsOfTitle([last])(card)).toEqual([last]);
    expect(recordsOfTitle([episode(3, 'Larkhollow', [2, 4], { older: true })])(card)).toEqual([]);
  });
});

describe('adultTitlesIn', () => {
  const adult = <T extends LibrarySnapshot>(record: T): T => ({
    ...record,
    snapshot: { ...record.snapshot, adult: true },
  });
  /** Which of the records are of an adult title. */
  const judged = (records: readonly OnAccount<LibrarySnapshot>[]): boolean[] =>
    records.map(adultTitlesIn(records));

  it('a film is, once one of its records says so: not that of another year', () => {
    const hd = recordOf(copy(1, 'Larkhollow (2021)'));
    const others = [
      copy(2, 'FR - Larkhollow 2021 4K'),
      copy(1, 'Larkhollow (1984)'),
      copy(3, 'Larkhollow'),
      copy(3, 'Larkhollow (2021)', { kind: 'series' }),
    ].map(recordOf);
    expect(judged([adult(hd), ...others])).toEqual([true, true, false, false, false]);
    expect(judged([hd, ...others])).toEqual(others.concat(hd).map(() => false));
  });

  it('a series is, by its star or by any of its episodes, and so is each of its records', () => {
    const show = recordOf(copy(1, 'Example Series (2021)', { kind: 'series', id: '60' }));
    const own = episode(1, 'Example Series', [1, 1], { year: 2021 });
    const theirs = [
      episode(2, 'Example Series', [2, 4], { year: 2021, id: '77' }),
      episode(2, 'Example Series', [2, 5], { year: 2021, id: '78' }),
      recordOf(copy(3, 'Example Series 2021', { kind: 'series' })),
      // Saved before a record said its series' year.
      episode(3, 'Example Series', [2, 5], { older: true, id: '79' }),
    ];
    expect(judged([adult(show), own, ...theirs])).toEqual(Array(6).fill(true));
    expect(judged([adult(own), show, ...theirs])).toEqual(Array(6).fill(true));
    // The series of 1984 isn't, and nobody can say any more which one the older episode is of.
    const other = episode(2, 'Example Series', [2, 4], { year: 1984, seriesId: '61', id: '80' });
    expect(judged([adult(own), ...theirs, other])).toEqual([true, true, true, true, false, false]);
  });

  it('without a year it goes as the cards do: one language, one in each library', () => {
    const [first, second, third] = [1, 2, 3].map((n) => recordOf(copy(n, 'Nimbrel'))) as [
      OnAccount<LibrarySnapshot>,
      OnAccount<LibrarySnapshot>,
      OnAccount<LibrarySnapshot>,
    ];
    const french = recordOf(copy(2, 'Nimbrel', { tags: ['fr'] }));
    expect(judged([adult(first), second, third])).toEqual([true, true, true]);
    expect(judged([adult(first), french])).toEqual([true, false]);
    // Two in one account: nobody can say which one is another account's.
    expect(judged([adult(first), second, recordOf(copy(2, 'Nimbrel HD'))])).toEqual([
      true,
      false,
      false,
    ]);
    // Several episodes of one series are one series.
    const episodes = [1, 2].map((number) =>
      episode(2, 'Nimbrel', [1, number], { id: `7${String(number)}` }),
    );
    const show = recordOf(copy(1, 'Nimbrel', { kind: 'series' }));
    expect(judged([adult(show), ...episodes])).toEqual([true, true, true]);
  });

  it('a star and a minute of one copy are of one title, a damaged or a nameless one too', () => {
    const one = recordOf(copy(1, 'FHD'));
    expect(judged([adult(one), { ...one }])).toEqual([true, true]);
    // The name of the record that says the year counts for both.
    const film = copy(1, 'Larkhollow (2021)');
    const old = { ...recordOf(film), snapshot: { title: 'Larkhollow' } };
    const other = recordOf(copy(2, 'Larkhollow (2021)'));
    expect(judged([old, adult(recordOf(film)), other])).toEqual([true, true, true]);
  });
});

describe('recordsLike', () => {
  it('finds a title’s other records by its year, an episode’s by its place too', () => {
    const own = recordOf(copy(1, 'Larkhollow (2021)'));
    const same = recordOf(copy(3, 'FR - LARKHOLLOW [4K] 2021'));
    const s2e4 = episode(2, 'Larkhollow', [2, 4], { year: 2021 });
    const all: OnAccount<LibrarySnapshot>[] = [
      own,
      same,
      s2e4,
      episode(3, 'Larkhollow', [2, 5], { year: 2021 }),
      episode(3, 'Larkhollow', [2, 4], { year: 1984 }),
      recordOf(copy(2, 'Larkhollow (1984)')),
      recordOf(copy(2, 'Larkhollow')),
    ];
    expect(recordsLike(all, [own])).toEqual([own, same]);
    expect(recordsLike(all, [episode(1, 'Larkhollow', [2, 4], { year: 2021 })])).toEqual([s2e4]);
  });

  it('finds none for one that says no year: a title alone may be another film', () => {
    const all = [recordOf(copy(1, 'Larkhollow')), recordOf(copy(2, 'Larkhollow (2021)'))];
    expect(recordsLike(all, [recordOf(copy(3, 'Larkhollow'))])).toEqual([]);
    expect(recordsLike(all, [episode(3, 'Larkhollow', [2, 4], { older: true })])).toEqual([]);
  });
});

describe('copiesToWrite', () => {
  it('is one copy of each other library', () => {
    const third = copy(3, 'Larkhollow (2021)');
    expect(copiesToWrite(cardOf(mine, theirs, theirOther, third), mine)).toEqual([theirs, third]);
    expect(copiesToWrite(cardOf(mine, theirs, theirOther), theirOther)).toEqual([mine]);
  });

  it('is one copy of each library for what an ended account says', () => {
    expect(copiesToWrite(cardOf(mine, theirs, theirOther), null)).toEqual([mine, theirs]);
  });

  it('is none for a title without a year, nor for a film that one account has', () => {
    const undated = copy(1, 'Larkhollow');
    const card = cardOf(undated, copy(2, 'Larkhollow'));
    expect(copiesToWrite(card, undated)).toEqual([]);
    expect(copiesToWrite(card, null)).toEqual([]);
    expect(copiesToWrite(cardOf(mine), mine)).toEqual([]);
  });

  it('leaves out one that says no year beside others that do', () => {
    // Accounts 1 and 2 are on one server and name one stream differently: they join by its key, and
    // account 3's copy joins the one of them that says no year.
    const dated = copy(1, 'Larkhollow (2021)', { id: '70', server: 1 });
    const undated = copy(2, 'Larkhollow', { id: '70', server: 1 });
    const card = cardOf(dated, undated, copy(3, 'Larkhollow'), theirs);
    expect(copiesToWrite(card, dated)).toEqual([theirs]);
    expect(copiesToWrite(card, null)).toEqual([dated, theirs]);
    expect(copiesToWrite(card, undated)).toEqual([]);
  });
});

describe('resumeAcross', () => {
  const point = (
    positionSec: number,
    durationSec?: number,
  ): Pick<Progress, 'positionSec' | 'durationSec'> =>
    durationSec === undefined ? { positionSec } : { positionSec, durationSec };

  it('is the same second in a copy of the same length, or of an unknown one', () => {
    expect(resumeAcross(point(3_000, 7_200), 7_230)).toBe(3_000);
    expect(resumeAcross(point(3_000, 7_200), undefined)).toBe(3_000);
    expect(resumeAcross(point(3_000), 7_200)).toBe(3_000);
  });

  it('is the same moment in a copy that runs at 25 images a second', () => {
    expect(resumeAcross(point(3_600, 7_200), 6_912)).toBe(3_456);
  });

  it('is nowhere in another cut', () => {
    expect(resumeAcross(point(3_600, 7_200), 8_400)).toBeNull();
  });

  it('is never past the end of the copy', () => {
    expect(resumeAcross(point(7_190, 7_200), 7_150)).toBe(7_150);
  });
});

describe('cardOfRecords', () => {
  it('a film: a copy for each record, with the clean title', () => {
    const card = cardOfRecords(
      [
        copy(2, 'FR: Larkhollow 2021', { title: 'Larkhollow', year: 2021, tags: ['fr'] }),
        copy(1, 'Larkhollow (2021)', { title: 'Larkhollow', year: 2021 }),
      ].map(recordOf),
    );
    expect(card?.sources.map(({ accountId, item }) => [accountId, item.title, item.year])).toEqual([
      [copy(2, '').accountId, 'Larkhollow', 2021],
      [copy(1, '').accountId, 'Larkhollow', 2021],
    ]);
    expect(card?.sources[0].langHint).toEqual(['fr']);
    expect(copiesToWrite(card as TitleCard, null)).toHaveLength(2);
  });

  it('an episode: its series, by the series’ own key, and once for each library', () => {
    const card = cardOfRecords([
      episode(1, 'Example Series', [2, 4], { year: 2021 }),
      episode(1, 'Example Series', [2, 3], { year: 2021, id: '6' }),
      episode(2, 'Example Series', [2, 4], { year: 2021, seriesId: '90' }),
    ]);
    expect(card?.sources.map(({ itemKey, item }) => [itemKey, item.kind, item.title])).toEqual([
      [itemKeyOf(copy(1, '').libraryKey, 'series', '60'), 'series', 'Example Series'],
      [itemKeyOf(copy(2, '').libraryKey, 'series', '90'), 'series', 'Example Series'],
    ]);
  });

  it('nothing for a record that doesn’t say its series', () => {
    expect(cardOfRecords([episode(1, 'Example Series', [2, 4], { seriesId: '' })])).toBeNull();
  });
});

describe('minuteFor', () => {
  const own = copy(1, 'Larkhollow (2021)').itemKey;
  const saved = (extra: Partial<Progress> = {}): Progress => ({
    ...recordOf(copy(2, 'Larkhollow (2021)')),
    kind: 'movie',
    positionSec: 1000,
    durationSec: 6000,
    watched: false,
    updatedAt: 1,
    ...extra,
  });

  it('another copy goes on at the same second, at the same share, or not at all', () => {
    expect(minuteFor(saved(), own, 6000)).toMatchObject({ positionSec: 1000, durationSec: 6000 });
    expect(minuteFor(saved(), own, undefined)).toMatchObject({ positionSec: 1000 });
    expect(minuteFor(saved(), own, 5760)).toMatchObject({ positionSec: 960, durationSec: 5760 });
    expect(minuteFor(saved(), own, 4000)).toBeNull();
  });

  it('its own record is as it is; one watched, or none, gives nothing', () => {
    const mine = saved({ itemKey: own });
    expect(minuteFor(mine, own, 4000)).toBe(mine);
    expect(minuteFor(saved({ watched: true }), own, 6000)).toBeNull();
    expect(minuteFor(undefined, own, 6000)).toBeNull();
  });
});
