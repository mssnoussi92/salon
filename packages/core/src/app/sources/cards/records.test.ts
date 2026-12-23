// What the libraries say of a card, joined as it is read (CORE-20; DESIGN.md §8).
import { describe, expect, it } from 'vitest';
import {
  itemKeyOf,
  type ItemKind,
  type LibrarySnapshot,
  type Progress,
} from '../../../domain/index.ts';
import type { OnAccount } from '../../library/accounts-library.ts';
import { itemSnapshotOf } from '../../library/snapshot.ts';
import type { AccountItem } from '../types.ts';
import { cardOf, copy } from './cards.test-support.ts';
import { copiesToWrite, joinRecords, newestOf, resumeAcross } from './records.ts';

/** A record of `of` as the library keeps it, on its account. */
const recordOf = (of: AccountItem): OnAccount<LibrarySnapshot> => ({
  accountId: of.accountId,
  libraryKey: of.libraryKey,
  itemKey: of.itemKey,
  kind: of.item.kind,
  snapshot: itemSnapshotOf(of.item, { langTags: of.langHint }),
});

/** An episode's record, titled as the player writes it. */
function episode(n: number, title: string, id = '5'): OnAccount<LibrarySnapshot> {
  const { accountId, libraryKey } = copy(n, title);
  const kind: ItemKind = 'episode';
  const snapshot = { title, categoryIds: ['7'] };
  return { accountId, libraryKey, kind, itemKey: itemKeyOf(libraryKey, kind, id), snapshot };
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
      episode(1, 'Example Series · S02E04'),
      episode(2, 'Example Series · S02E04', '77'),
      episode(2, 'Example Series · S02E05', '78'),
    ];
    expect(titles(joinRecords(records))).toEqual([
      ['Example Series · S02E04', 'Example Series · S02E04'],
      ['Example Series · S02E05'],
    ]);
  });

  it('never takes a film for an episode with the same ID', () => {
    const film = recordOf(copy(1, 'Larkhollow (2021)', { id: '5' }));
    expect(joinRecords([film, episode(1, 'Example Series · S01E01')])).toHaveLength(2);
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
