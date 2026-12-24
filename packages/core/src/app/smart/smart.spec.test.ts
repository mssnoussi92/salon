// Specifications of the smart categories on the device (US-64's DESIGN pull request; PRD US-64;
// DESIGN.md). What the types promise is checked now; each `it.todo` becomes a test of the same name,
// beside its code, in the pull request its section names (DESIGN.md §12). The rules have theirs:
// core/domain/smart, core/schemas/smart.test.ts, merge.test.ts here, and the server's
// smart-titles.test.ts.
import { describe, expectTypeOf, it } from 'vitest';
import type {
  GenreId,
  ItemSummary,
  SmartCategories,
  SmartKind,
  SmartWhere,
  TitlesPage,
  TitlesRequest,
} from '../../domain/index.ts';
import type { CategoryItemsPage, SearchHit, SearchRequest } from '../../ports/index.ts';
import type { PortableSetting } from '../library/index.ts';
import type { TitleCardsVisit } from '../sources/cards/types.ts';
import type { TitleKind } from '../sources/types.ts';
import type { SmartCards, SmartEntry, SmartTitles, SmartTitlesDeps, SmartVisit } from './types.ts';

describe('the types', () => {
  it('ask one index, and give it no place for an account or a second one', () => {
    expectTypeOf<keyof TitlesRequest>().toEqualTypeOf<
      'kind' | 'where' | 'excludeCategoryIds' | 'includeAdultItems' | 'offset' | 'limit'
    >();
    expectTypeOf<SearchRequest['includeAdultItems']>().toEqualTypeOf<
      TitlesRequest['includeAdultItems']
    >();
  });

  it('send no name of a category, and no year that moves', () => {
    expectTypeOf<keyof SmartWhere>().toEqualTypeOf<
      'ratingMin' | 'yearFrom' | 'yearTo' | 'languages' | 'genres'
    >();
  });

  it('answer with titles as a hit of the search is, without its rank', () => {
    expectTypeOf<Omit<SearchHit, 'rank'>>().toExtend<TitlesPage['items'][number]>();
    expectTypeOf<TitlesPage>().toExtend<CategoryItemsPage>();
    // Until the contract has it, the genre is the server's alone (DESIGN.md §11).
    expectTypeOf<ItemSummary>().not.toHaveProperty('genre');
    expectTypeOf<GenreId>().toExtend<string>();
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

  it('ask for builds through the search’s own object, never one of their own', () => {
    expectTypeOf<SmartTitlesDeps['indexes']>().toHaveProperty('follow');
    expectTypeOf<SmartTitles>().not.toHaveProperty('build');
  });

  it('fit the backup as they are: a setting that its owner reads', () => {
    expectTypeOf<SmartCategories>().toExtend<ReturnType<PortableSetting['read']>>();
  });
});

describe('PR 3, what an index is asked and what the accounts answer (DESIGN.md §5, §6, §8)', () => {
  it.todo('D1 nothing is offered or asked without a companion that says `titles`');
  it.todo('D2 one request per account, each naming one index; the first pages go together');
  it.todo('D3 the names left out are the account’s own category IDs, with its hidden ones');
  it.todo(
    'D4 an account whose category list can’t be read isn’t asked: nobody knows what it hides',
  );
  it.todo('D5 what an answer has and the library hides isn’t shown, adult titles first');
  it.todo('D6 the host comes back in the pictures, as in a hit of the search');
  it.todo(
    'D7 the next pages are asked of the accounts that the next cards wait for, and of no other',
  );
  it.todo('D8 40 cards stay ready below the last one on screen; 500 cards are the end');
  it.todo('D9 the last three years are the home server’s, whatever the TV’s clock says');
  it.todo(
    'D10 `together` is AccountsView’s: one account chosen, or one alone that takes part, has nothing joined, HD and 4K are two cards',
  );
});

describe('PR 3, an account that can’t answer (DESIGN.md §6)', () => {
  it.todo(
    'E1 one without an index is left out and named; a build is asked for by the rule of DESIGN.md §6',
  );
  it.todo(
    'E2 its cards join once it is built: a card on screen keeps its place, its key and its picture',
  );
  it.todo(
    'E2b it is read until its pages reach the last card held, 500 titles at most: five requests',
  );
  it.todo('E2c a list shorter than the one shown isn’t shown while a page is awaited');
  it.todo('E2d `settle` puts everything in order, also when nothing was said to wait');
  it.todo(
    'E2e a film shown below the screen stays in the list when a later account has a newer copy of it',
  );
  it.todo('E3 one whose provider refuses an index is named, and nothing is asked again');
  it.todo(
    'E4 the others are shown after 400 ms, and one that comes later joins; after 3 s it is named',
  );
  it.todo('E4b one whose next page fails keeps what it gave, and is named');
  it.todo('E5 a 404 forgets the index, as the search does: the account is then one without');
  it.todo('E6 none has an index: `preparing`, with the line that says when');
  it.todo('E7 the companion is gone: `failed`, and Try again asks each account again');
  it.todo('E8 an index built again between two pages: no title twice, and the list goes on');
  it.todo('E9 nothing is built while something plays here (AGENTS.md rule 4)');
});

describe('PR 3, the entry that is open', () => {
  it.todo('O1 Back from a film finds the cards as they were left, without a request');
  it.todo('O2 another entry closes the one before: its answers go nowhere');
  it.todo(
    'O3 a library’s choices that change ask again, from the first page; what they hide goes at once, held or not',
  );
  it.todo('O4 no filter, no name and no index ID in a log line');
  it.todo('O5 a card that didn’t change is the same object: the grid draws nothing again');
});

describe('PR 4, the setting and the presets (DESIGN.md §7, §8)', () => {
  it.todo('T1 the entries are the presets of the household’s languages, then its own');
  it.todo('T2 a hidden preset isn’t there');
  it.todo(
    'T2b one without a title leaves at the next opening once every account that takes part has answered 0, and stays while one has no index, failed or wasn’t asked',
  );
  it.todo(
    'T2c it is offered again once an account, the `builtAt` of an index or what a library shows is another one',
  );
  it.todo('T3 the rail that is open never changes by itself');
  it.todo('T4 a change that couldn’t be stored rejects, and the entries are as before');
  it.todo('T5 the backup carries the setting, and an older Salon ignores it');
  it.todo('T6 a file’s setting replaces this device’s, as its other settings do');
});

describe('PR 6, a row of Home (DESIGN.md §9)', () => {
  it.todo('H1 it is asked for once Home can be used, and never for a build');
  it.todo('H2 no answer in 3 s, or no title: no row, and nothing moves under the focus');
});

describe('PR 7, "Make your own" (DESIGN.md §9)', () => {
  it.todo('W1 the counts are by account, and an older question’s answer goes nowhere');
  it.todo('W2 a genre is offered only when an account’s lists have genres');
});
