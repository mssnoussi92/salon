// Specifications of the smart categories on the device (US-64's DESIGN pull request; PRD US-64;
// DESIGN.md). What the types promise is checked now; each `it.todo` becomes a test of the same name,
// beside its code, in the pull request its section names (DESIGN.md §12). The rules have theirs:
// core/domain/smart, core/schemas/smart.test.ts, merge.test.ts here, and the server's
// smart-titles.test.ts; the service has smart-titles.test.ts and rails.test.ts here; the contract has
// its own in core/ports and core/schemas/companion.test.ts.
import { describe, expectTypeOf, it } from 'vitest';
import type { SmartCategories, SmartKind, SmartWhere } from '../../domain/index.ts';
import type { CompanionClient, TitlesRequest } from '../../ports/index.ts';
import type { PortableSetting } from '../library/index.ts';
import type { TitleCardsVisit } from '../sources/cards/types.ts';
import type { TitleKind } from '../sources/types.ts';
import type { SmartCards, SmartEntry, SmartTitles, SmartTitlesDeps, SmartVisit } from './types.ts';

describe('the types', () => {
  it('ask an index through the companion’s client: one at a time, as the contract says', () => {
    expectTypeOf<SmartTitlesDeps['titles']>().toEqualTypeOf<CompanionClient['index']['titles']>();
  });

  it('send no name of a category, and no year that moves', () => {
    // Null is for Salon's own categories (US-72).
    expectTypeOf<TitlesRequest['where']>().toEqualTypeOf<SmartWhere | null>();
    // `origins` and the two after it are of Salon's rail of films and series (US-74), `person` of an
    // actor's page (US-75).
    expectTypeOf<keyof SmartWhere>().toEqualTypeOf<
      | ('ratingMin' | 'yearFrom' | 'yearTo' | 'languages' | 'genres')
      | ('origins' | 'regions' | 'undated' | 'person')
    >();
  });

  it('are of films or of series, as the cards are', () => {
    expectTypeOf<SmartKind>().toEqualTypeOf<TitleKind>();
  });

  it('let one grid draw a category and a smart one: the same visit, the same cards', () => {
    expectTypeOf<Pick<SmartVisit, 'hold' | 'settle' | 'retry' | 'close'>>().toEqualTypeOf<
      Pick<TitleCardsVisit, 'hold' | 'settle' | 'retry' | 'close'>
    >();
    type Ready = Extract<SmartCards, { s: 'ready' }>;
    expectTypeOf<keyof Ready>().toEqualTypeOf<'s' | 'cards' | 'waiting' | 'end'>();
  });

  it('leave a preset’s name to the screens, and an own one’s to the household', () => {
    expectTypeOf<SmartEntry['name']>().toEqualTypeOf<string | null>();
  });

  it('ask for builds through the search’s own object, never one of their own, and take no index from it', () => {
    expectTypeOf<SmartTitlesDeps['indexes']>().toHaveProperty('follow');
    expectTypeOf<SmartTitlesDeps['indexes']>().not.toHaveProperty('gone');
    expectTypeOf<SmartTitles>().not.toHaveProperty('build');
  });

  it('fit the backup as they are: a setting that its owner reads', () => {
    expectTypeOf<SmartCategories>().toExtend<ReturnType<PortableSetting['read']>>();
  });
});

describe('PR 6, a row of Home (DESIGN.md §9)', () => {
  it.todo('H1 it is asked for once Home can be used, and never for a build');
  it.todo('H2 no answer in 3 s, or no title: no row, and nothing moves under the focus');
});

describe('PR 7, "Make your own" (DESIGN.md §9)', () => {
  it.todo('W1 the counts are by account, and an older question’s answer goes nowhere');
  it.todo('W2 a genre is offered only when an account’s lists have genres');
});
