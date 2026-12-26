// Specifications of Salon's own categories over the accounts (US-72's DESIGN pull request; PRD US-72;
// ADR-0024). What the types and the numbers promise is checked now; each `it.todo` becomes a test of
// the same name, beside its code, in the pull request its section names (docs/briefs/US-72.md §5).
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { SalonCategoryId, SmartKind, SourceKey } from '../../domain/index.ts';
import { MB } from '../../ports/index.ts';
import { CARD_LIMITS, maxCopiesOf } from '../sources/cards/limits.ts';
import { POOL_LIMITS } from '../sources/limits.ts';
import type { CategoryGroup, CategoryGroupMember, TitleKind } from '../sources/types.ts';
import {
  maxChannelsOf,
  SALON_READING,
  type ListRead,
  type SalonEntry,
  type ServerMember,
} from './index.ts';

describe('the types', () => {
  it('give today’s services an entry as they know it: a group of the accounts’ categories', () => {
    expectTypeOf<SalonEntry['lists']>().toEqualTypeOf<CategoryGroup | null>();
    expectTypeOf<ListRead['member']>().toEqualTypeOf<CategoryGroupMember>();
    expectTypeOf<SmartKind>().toEqualTypeOf<TitleKind>();
    // A server is told by its address, never by a library that another server may have left.
    expectTypeOf<ServerMember['server']>().toEqualTypeOf<SourceKey>();
  });

  it('name an entry by its ID, and leave its words to the screens', () => {
    expectTypeOf<SalonEntry['category']>().not.toHaveProperty('name');
    expectTypeOf<'live/ar/sport'>().toExtend<SalonCategoryId>();
    expectTypeOf<'movie/all/2026'>().toExtend<SalonCategoryId>();
    expectTypeOf<'movie/fr/2025'>().toExtend<SalonCategoryId>();
    expectTypeOf<'live/all/adult'>().toExtend<SalonCategoryId>();
    expectTypeOf<'movie/de/sport'>().not.toExtend<SalonCategoryId>();
  });
});

describe('the bounds', () => {
  it('leave turns of the accounts for the rest of the app', () => {
    expect(SALON_READING.serversAtOnce).toBeLessThan(POOL_LIMITS.maxLookupSessions);
    expect(SALON_READING.serversOnceLate).toBeLessThan(POOL_LIMITS.maxLookupSessions);
    expect(SALON_READING.askNextAfterMs).toBe(CARD_LIMITS.askNextAfterMs);
    expect(SALON_READING.overtakeAfterMs).toBe(CARD_LIMITS.overtakeAfterMs);
  });

  it('hold no more than the cards do on the same device', () => {
    for (const guard of [12 * MB, 32 * MB]) {
      expect(maxChannelsOf(guard)).toBeLessThanOrEqual(maxCopiesOf(guard));
      expect(SALON_READING.maxCards).toBeLessThanOrEqual(maxCopiesOf(guard));
    }
  });
});

// R1 to R10 and R12 are tests since PR 3a, in ./live-reading.test.ts; R11 since PR 3b, in
// ./title-reading.test.ts.

// X1 to X3, X5, X6a to X6c, X7 and X7a are tests since PR 6a, in ./entry-titles.test.ts.

describe('PR 6b, the films and series of the indexes (ADR-0024 §6)', () => {
  it.todo('X4 the genres of a year are those that every index asked has counted');
  it.todo('X4a a year in French: the language and the year together, with its own genres');
  it.todo('X6 the presets of US-64 are entries of this list, and nowhere else');
  it.todo(
    'X6d an index knows of titles marked adult and no list is adult: the adult entry is there',
  );
});
