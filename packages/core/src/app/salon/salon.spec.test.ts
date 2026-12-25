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

describe('PR 2b, the entries (ADR-0024 §2 to §4, §7)', () => {
  // E1 is a property over drawn accounts and choices: overrides, the switches of each library, the
  // signals, the adult switch.
  it.todo(
    'E1 every visible category is in one entry at least; a hidden one in none, whatever it says',
  );
  it.todo('E1a a signal says a language that is off: the list stays in `unsaid`');
  it.todo('E1b a list shown by hand whose languages are all off is in `other`');
  it.todo('E1c an adult list is in `‹kind›/all/adult` and in no other entry, nor is it folded');
  it.todo(
    'E2 hidden by its language, by hand or as adult: the rule is `isCategoryVisible`, no other',
  );
  it.todo('E3 a category of two languages is in the one the household has on, or in both');
  it.todo('E4 the blocks follow the household’s order; an entry without a list isn’t there');
  it.todo(
    'E5 past 12 entries themes join `other` in the order of FOLDS_FIRST, and no list is lost',
  );
  it.todo('E6 a signal places a list whose name says no language, and changes no tag and no chip');
  it.todo('E7 a list placed by a signal comes after those whose names say it');
  it.todo('E8 the rail is there at once from what was kept, also with an account that is down');
  it.todo('E8a the first time, entries come in the table’s order, whoever answers first');
  it.todo(
    'E8b settled, an account that answers last adds lists to the entries there, and no entry before the next opening',
  );
  it.todo('E8c the entry that is open is never folded nor taken away');
  it.todo('E9 `smart.categories` of today’s Salon is read as it is; an entry hidden stays hidden');
  it.todo('E10 view `provider`: the rail is today’s, entry for entry');
  it.todo('E11 `other` offers its lists by their names, equal names joined as on today’s rail');
  it.todo('E11a `platform` offers a row for each platform from two on, also for one with one list');
  it.todo('E12 hiding an entry writes its ID, and no `hide` on any category of any account');
});

describe('PR 3a and 3b, the reading (ADR-0024 §5)', () => {
  it.todo('R1 two accounts with the same lists are asked once, of the account in use first');
  it.todo('R1a one category more, or another name: each account is read on its own');
  it.todo('R1b equal categories and a first list with other streams: each is read on its own');
  it.todo('R1c two servers behind one kept library are two servers; one server behind two is one');
  it.todo(
    'R2 the other account’s copy is a source of the row, and is asked for when it plays only',
  );
  it.todo('R3 the same ID under another name, or on another server, is another list');
  it.todo('R4 the rows are in the order of the plan, whichever server answers first');
  it.todo(
    'R5 one list at a time a server, two servers at once; nothing before the entry stays open',
  );
  it.todo('R6 it stops when the entry is left or a channel starts, and goes on where it was');
  it.todo('R6a opened while something plays: the first list of each server, no more by itself');
  it.todo('R7 a row that is on screen never moves: a later list adds rows at the end, or a source');
  it.todo('R8 the zap list is the rows there were when the channel was chosen');
  it.todo('R9 a row of ornaments (`#### NAME ####`) is no channel: not shown, not in the zap list');
  it.todo('R10 past the bound nothing more is asked, and the state says `over`');
  it.todo('R11 films without an index: the next list is asked 40 cards before the end, not before');
  it.todo('R12 a country chosen: only its lists are asked');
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
  it.todo('X7 a title of a list with an unknown name is under its own genre, language not said');
  it.todo('X7a a title marked in a language that is off stays with its list, language not said');
});
