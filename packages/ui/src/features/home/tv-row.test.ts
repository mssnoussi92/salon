// The TV's row "Continue" (UI-14 h5, h5a, h5b; 05 §4.5 item 1): by date, the channel first or second, a
// next episode known late after the card the remote is on. Placeholders only.
import type { ItemKey } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { cardKey } from './rows.ts';
import { episode, inProgress, lastChannel, played } from './test-support.tsx';
import { createTvRow, tvKey, type TvCard } from './tv-row.ts';
import type { HomeLastChannel, UpNextCard } from './types.ts';

const film = (id: string, updatedAt: number) => inProgress('movie', id, { updatedAt });
const next = (id: string, updatedAt: number): UpNextCard =>
  ({
    key: `series-${id}` as ItemKey,
    seriesId: id,
    title: `Series ${id}`,
    last: played(episode(id, 1, 1), 2990, updatedAt),
  }) as UpNextCard; // all the order reads
const channel = (watchedAt: number): HomeLastChannel => ({ ...lastChannel('7'), watchedAt });

const A = film('1', 30);
const B = film('2', 20);
const C = film('3', 10);
const names = (row: readonly TvCard[]): string[] =>
  row.map((card) => ('key' in card ? card.title : card.snapshot.title));

describe('the channel watched last', () => {
  it('is first when it was watched last, else second, however old', () => {
    expect(names(createTvRow()([A, B], channel(40), undefined))[0]).toBe('Channel 7');
    expect(names(createTvRow()([A, B, C], channel(1), undefined))).toEqual([
      'Film 1',
      'Channel 7',
      'Film 2',
      'Film 3',
    ]);
  });

  it('is a row by itself, and counts among the 20', () => {
    expect(names(createTvRow()([], channel(1), undefined))).toEqual(['Channel 7']);
    const many = Array.from({ length: 20 }, (_, i) => film(String(i), 100 - i));
    const row = createTvRow()(many, channel(1), undefined);
    expect(row).toHaveLength(20);
    expect(names(row)[1]).toBe('Channel 7');
  });

  it('keeps its place for the visit when the first card goes', () => {
    const row = createTvRow();
    row([A, B], channel(25), undefined);
    expect(names(row([B, C], channel(25), undefined))).toEqual(['Film 2', 'Channel 7', 'Film 3']);
  });
});

describe('a next episode known late', () => {
  it('stands just after the card the remote is on, and stays there', () => {
    const row = createTvRow();
    row([A, B, C], null, cardKey(A));
    const late = next('40', 99);
    expect(names(row([late, A, B, C], null, cardKey(B)))).toEqual([
      'Film 1',
      'Film 2',
      'Series 40',
      'Film 3',
    ]);
    expect(names(row([late, A, B, C], null, cardKey(A)))[2]).toBe('Series 40');
  });

  it('with the remote on the first card and the channel second: after the channel', () => {
    const row = createTvRow();
    row([A, B], channel(1), cardKey(A));
    expect(names(row([next('40', 99), A, B], channel(1), cardKey(A)))).toEqual([
      'Film 1',
      'Channel 7',
      'Series 40',
      'Film 2',
    ]);
  });

  it('with the remote on the channel, first: after the channel', () => {
    const row = createTvRow();
    row([A], channel(40), tvKey(channel(40)));
    expect(names(row([next('40', 99), A], channel(40), tvKey(channel(40))))).toEqual([
      'Channel 7',
      'Series 40',
      'Film 1',
    ]);
  });

  it('one known when the row is drawn stands at its date; several keep theirs', () => {
    expect(names(createTvRow()([next('40', 99), A], null, undefined))).toEqual([
      'Series 40',
      'Film 1',
    ]);
    const row = createTvRow();
    row([A, B], null, undefined);
    expect(names(row([next('40', 99), next('41', 98), A, B], null, undefined))).toEqual([
      'Film 1',
      'Series 40',
      'Series 41',
      'Film 2',
    ]);
  });

  it('the card before it goes: it stays near the start, and the channel second', () => {
    const row = createTvRow();
    row([A, B], channel(1), cardKey(B));
    const late = next('40', 99);
    row([late, A, B], channel(1), cardKey(B));
    expect(names(row([late, A], channel(1), undefined))).toEqual([
      'Film 1',
      'Channel 7',
      'Series 40',
    ]);
  });
});
