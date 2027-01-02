// The number beside an entry by language and by year (US-74, B12): "38 films", or "120 films and more".
import { describe, expect, it } from 'vitest';
import { accountIdFromBytes, fail } from '../../../domain/index.ts';
import type { TitleCard } from '../../sources/cards/types.ts';
import type { SalonTitlesState } from '../types.ts';
import { cardsOf } from './cards-of.ts';
import { NO_FILTERS } from './places.ts';
import type { OriginRail, OriginRow } from './types.ts';

const A = accountIdFromBytes(new Array<number>(16).fill(1));
const NOTE = { accountId: A, error: fail('COMPANION_UNAVAILABLE', 'search').error };

const railAt = (place: 'all' | 'ar', row: OriginRow, more: Partial<OriginRail> = {}) =>
  ({
    open: { place, row },
    filters: NO_FILTERS,
    isAsking: false,
    byNames: [],
    notes: [],
    ...more,
  }) as unknown as OriginRail;
const cards = (count: number, more: object = {}) =>
  ({
    s: 'ready',
    rows: new Array<TitleCard>(count),
    reading: { read: 1, lists: 1, rest: 'none' },
    notes: [],
    ...more,
  }) as unknown as SalonTitlesState;
const YEAR: OriginRow = { by: 'years', from: 2026, to: 2026 };

describe('the number of an entry', () => {
  it('is whole once every page of every account was read', () => {
    expect(cardsOf(cards(38), railAt('ar', YEAR))).toEqual({ count: 38, isWhole: true });
    const some = { reading: { read: 1, lists: 2, rest: 'coming' } };
    expect(cardsOf(cards(120, some), railAt('ar', YEAR))).toEqual({ count: 120, isWhole: false });
    expect(cardsOf({ s: 'loading' }, railAt('ar', YEAR))).toEqual({ count: 0, isWhole: false });
  });

  it('is never whole while an account may still come, or when one has failed', () => {
    expect(cardsOf(cards(3), railAt('ar', YEAR, { isAsking: true })).isWhole).toBe(false);
    expect(cardsOf(cards(3), railAt('ar', YEAR, { notes: [NOTE] })).isWhole).toBe(false);
    expect(cardsOf(cards(3, { notes: [NOTE] }), railAt('ar', YEAR)).isWhole).toBe(false);
  });

  it('is never whole with an account by the names of its lists, but for all of them', () => {
    const named = { byNames: [A] };
    expect(cardsOf(cards(3), railAt('ar', { by: 'all' }, named)).isWhole).toBe(false);
    expect(cardsOf(cards(3), railAt('all', { by: 'all' }, named)).isWhole).toBe(true);
    const filters = { ...NO_FILTERS, ratingMin: 7 as const };
    expect(cardsOf(cards(3), railAt('all', { by: 'all' }, { ...named, filters })).isWhole).toBe(
      false,
    );
  });

  it('is whole at the 500th of the best, whoever has more', () => {
    const best = railAt('all', { by: 'best' }, { byNames: [A] });
    expect(cardsOf(cards(500), best)).toEqual({ count: 500, isWhole: true });
    expect(cardsOf(cards(499), best).isWhole).toBe(false);
  });

  it('isn’t whole at the 500th of the best while a better one may come, or waits', () => {
    const best = railAt('all', { by: 'best' });
    const coming = { reading: { read: 1, lists: 0, rest: 'below' } };
    expect(cardsOf(cards(500, coming), best).isWhole).toBe(false);
    expect(cardsOf(cards(500, { waiting: 3 }), best).isWhole).toBe(false);
  });
});
