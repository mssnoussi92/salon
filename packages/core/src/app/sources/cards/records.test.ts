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
import { cardOf, copy } from './cards.test-support.ts';
import {
  copiesToWrite,
  joinLastEpisodes,
  joinRecords,
  lastEpisodeOf,
  newestOf,
  resumeAcross,
} from './records.ts';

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
  /** Saved before a record said its place and its series' year (DESIGN.md §12, PR 0). */
  readonly older?: true;
}

/** The record of an episode of `series` on account `n`, titled as the player writes it. */
function episode(
  n: number,
  series: string,
  [season, number]: readonly [number, number],
  { id = '5', year, langTags = [], seriesId = '60', updatedAt = 0, older }: EpisodeOptions = {},
): OnAccount<Progress> {
  const { accountId, libraryKey } = copy(n, series);
  const title = `${series} · S0${String(season)}E0${String(number)}`;
  return {
    accountId,
    libraryKey,
    kind: 'episode',
    itemKey: itemKeyOf(libraryKey, 'episode', id),
    seriesId,
    positionSec: 60,
    watched: false,
    updatedAt,
    ...(older ? {} : { season, episode: number }),
    snapshot: {
      title,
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

  it('leaves an older record alone: it says neither its place nor its series’ year', () => {
    const records = [
      episode(1, 'Larkhollow', [1, 1], { older: true }),
      episode(2, 'Larkhollow', [1, 1], { older: true }),
      episode(3, 'Larkhollow', [1, 1], { year: 2021 }),
    ];
    expect(joinRecords(records)).toEqual(records.map((record) => [record]));
    expect(joinLastEpisodes(records)).toEqual(records.map((record) => [record]));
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
});

describe('copiesToWrite', () => {
  it('is one copy of each other library', () => {
    const third = copy(3, 'Larkhollow (2021)');
    expect(copiesToWrite(cardOf(mine, theirs, theirOther, third), mine)).toEqual([theirs, third]);
    expect(copiesToWrite(cardOf(mine, theirs, theirOther), theirOther)).toEqual([mine]);
  });

  it('is none for a title without a year, nor for a film that one account has', () => {
    const undated = copy(1, 'Larkhollow');
    expect(copiesToWrite(cardOf(undated, copy(2, 'Larkhollow')), undated)).toEqual([]);
    expect(copiesToWrite(cardOf(mine), mine)).toEqual([]);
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
