// Specifications of one card per film and per series (CORE-20's DESIGN PR; PRD US-71; ADR-0020
// §13). What the types promise is checked now; each `it.todo` becomes a test of the same name, beside
// its code, in the pull request its section names (DESIGN.md §12). The rules have theirs already:
// join, place, best, languages, records, series and limits.
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { TrackPreferences } from '../../../domain/index.ts';
import { zapEntriesOfRows } from '../grouping.ts';
import type { AccountItem, GroupedChannel } from '../types.ts';
import { A, B, cardsOf, copy } from './cards.test-support.ts';
import { CARD_LIMITS } from './limits.ts';
import type { CopyChoice, EntryCards, TitleCard } from './types.ts';

describe('the types', () => {
  it('take a card as a row of Live TV: Next film walks the cards, across the accounts (US-70)', () => {
    expectTypeOf<TitleCard>().toExtend<GroupedChannel>();
    const cards = cardsOf(
      [copy(1, 'Larkhollow (2021)', { id: '1' })],
      [copy(2, 'Larkhollow 2021', { id: '8' }), copy(2, 'Harrowmere 2019', { id: '9' })],
    );
    expect(zapEntriesOfRows(cards).map(({ accountId, item }) => [accountId, item.id])).toEqual([
      [A, '1'],
      [B, '9'],
    ]);
  });

  it('take the household’s audio order as its languages, with nothing to choose anew', () => {
    expectTypeOf<TrackPreferences['audio']>().toExtend<CopyChoice['languages']>();
  });

  it('hold no host, no nickname and no address of a stream', () => {
    expectTypeOf<keyof AccountItem>().toEqualTypeOf<
      'accountId' | 'libraryKey' | 'item' | 'itemKey' | 'langHint'
    >();
  });

  it('say what is missing while the list can be used', () => {
    type Ready = Extract<EntryCards, { s: 'ready' }>;
    expectTypeOf<keyof Ready>().toEqualTypeOf<'s' | 'cards' | 'waiting' | 'coming' | 'apart'>();
  });
});

it('reads a slice of names in a task a remote control doesn’t feel: 100 ms', () => {
  // The first slice, the slowest: 60 to 100 ms for 50 names, Chromium 79 slowed 6 times (§3).
  expect(CARD_LIMITS.sliceItems * 2).toBeLessThanOrEqual(100);
});

describe('PR 1, one rule: core/app/search/cards.ts (DESIGN.md §2)', () => {
  it.todo('S1 a film found in French and in English is one card when both say the same year');
  it.todo('S2 the copies of one account are one card too, the one that matches best first');
  it.todo('S3 "4k" and "vostfr" open the copy that has it');
  it.todo('S4 a film without a year is grouped as in the grids: across accounts, one of each');
  it.todo('S5 a channel is grouped as Live TV groups it, unchanged');
});

describe('PR 2, the entry that is open: createTitleCards (DESIGN.md §3, §4)', () => {
  it.todo('T1 the first account’s first cards are there after one slice, before any other account');
  it.todo('T2 the others join one after another, in the accounts’ order');
  it.todo(
    'T3 an account that takes more than 3 s lets the next one start, and joins when it comes',
  );
  it.todo('T4 one that fails is apart with its error; Try again asks it alone');
  it.todo('T5 the first account fails: the next one’s films show; all fail: the first failure');
  it.todo('T6 an account that would pass `maxCopies` is apart, and those after it are still tried');
  it.todo('T7 a list over the byte guard is apart, and nothing else of it is read');
  it.todo('T8 a first list over `maxCopies` by itself is shown alone, the others apart');
  it.todo('T9 no request but the entry’s categories: one of each account, one list at a time');
  it.todo('T10 hidden categories and adult items are judged by each account’s own library');
  it.todo('T11 with the first cards held, no held card moves or changes its picture');
  it.todo('T12 `waiting` counts what belongs above; `settle` places it');
  it.todo('T13 another order places everything, the lists read once');
  it.todo('T14 opened again it is as it was left; another entry lets it go');
  it.todo('T15 a category read again behind is joined again whole, the held cards by their keys');
  it.todo('T16 closed, it asks for nothing more, and what comes late is dropped');
  it.todo(
    'T17 an account that joins, leaves or changes server closes the entry and opens it again',
  );
  it.todo('T18 no log line holds a title, a category, an account or a host');
});

describe('PR 3, the libraries by title: createCardLibrary (DESIGN.md §8)', () => {
  it.todo('L1 Continue watching shows a film once, at the newest minute, 20 titles at most');
  it.todo('L2 a favourite shows once, where its first star was added');
  it.todo('L3 a star goes on the copy shown and on one copy of each other library');
  it.todo('L4 a star taken off goes from every copy that has it');
  it.todo('L5 a film left at a minute has that minute in each other library, its own the newest');
  it.todo('L6 a film ended is seen in each of them');
  it.todo('L7 a film without a year is written where it was played, nowhere else');
  it.todo('L8 Remove from Continue watching removes every record of the title');
  it.todo('L9 nothing is written while a film plays but its own record');
  it.todo('L10 a library that can’t be written is logged by its code, and Back never waits');
  it.todo('L11 the account goes away: the star and the minute are in the other one’s library');
  it.todo('L12 with one account shown, every row and every write are AccountsLibrary’s own');
  it.todo('L13 the cards met are found again by any of their copies, 100 at most');
});

describe('PR 4, one list of copies: createCardCopies (DESIGN.md §7)', () => {
  it.todo('C1 the card’s copies are there with the page, without a request');
  it.todo('C2 an account that joined the entry isn’t looked in again');
  it.todo('C3 an account that didn’t is looked in when the list opens, and says so meanwhile');
  it.todo('C4 a copy both know is one row');
  it.todo('C5 a copy of a category its library hides is no source, here and in the finder');
  it.todo('C6 the player’s list of a film opened from a card has the same rows, in the same order');
});

describe('PR 5, a series in two accounts: (DESIGN.md §9)', () => {
  it.todo('E1 an episode left has its minute in the other library, at the same season and number');
  it.todo('E2 the other account’s series is read once a day at most, in the background lane');
  it.todo('E3 lists that count differently write nothing');
  it.todo('E4 after the last episode here, the one that only the other account has is offered');
  it.todo('E5 it never starts by itself');
});
