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
    expect(SALON_READING.overtakeAfterMs).toBe(CARD_LIMITS.overtakeAfterMs);
  });

  it('hold no more than the cards do on the same device', () => {
    for (const guard of [12 * MB, 32 * MB]) {
      expect(maxChannelsOf(guard)).toBeLessThanOrEqual(maxCopiesOf(guard));
      expect(SALON_READING.maxCards).toBeLessThanOrEqual(maxCopiesOf(guard));
    }
  });
});

// R1 to R10 and R12 are tests since PR 3a, in ./live-reading.test.ts.
describe('PR 3b, the reading of films and series (ADR-0024 §5)', () => {
  it.todo('R11 films without an index: the next list is asked 40 cards before the end, not before');
});

describe('PR 6, the films and series of the indexes (ADR-0024 §6)', () => {
  it.todo('X1 one index is asked for accounts that have the same lists (R1), else one for each');
  it.todo('X2 an account without an index gives its lists after the others’ titles');
  it.todo('X3 a year asks for that year only, whatever a list’s name says of it');
  it.todo('X4 the genres of a year are those that every index asked has counted');
  it.todo('X4a a year in French: the language and the year together, with its own genres');
  it.todo('X5 until an index answers, the lists read by name are there: never an empty grid');
  it.todo('X6 the presets of US-64 are entries of this list, and nowhere else');
  it.todo('X6a no request but the adult entry’s own asks for adult items');
  it.todo('X6b a companion without `features.salonTitles` is asked nothing: the lists are read');
  it.todo('X6c a title marked adult in an ordinary list is in the adult entry, and in no other');
  it.todo(
    'X6d an index knows of titles marked adult and no list is adult: the adult entry is there',
  );
  it.todo('X7 a title of a list with an unknown name is under its own genre, language not said');
  it.todo('X7a a title marked in a language that is off stays with its list, language not said');
});
