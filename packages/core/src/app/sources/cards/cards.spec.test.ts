// Specifications of one card per film and per series (CORE-20's DESIGN PR; PRD US-71; ADR-0020
// §13). What the types promise is checked now; each `it.todo` becomes a test of the same name, beside
// its code, in the pull request its section names (DESIGN.md §12). The rules have theirs already:
// join, place, best, languages, records, series and limits. PR 1's (S1 to S5) are in
// core/app/search/cards.test.ts, PR 2's (T1 to T19) in title-cards.test.ts.
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { TrackPreferences } from '../../../domain/index.ts';
import { zapEntriesOfRows } from '../grouping.ts';
import type { AccountItem, GroupedChannel, TitleKind } from '../types.ts';
import { A, B, cardsOf, copy } from './cards.test-support.ts';
import type { CardLibrary, CopyChoice, EntryCards, TitleCard, TitleCards } from './types.ts';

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

  it('give one owner of the open entry to Movies and Series: the bound is the device’s', () => {
    expectTypeOf<TitleCards>().not.toHaveProperty('kind');
    expectTypeOf<Parameters<TitleCards['open']>[0]>().toEqualTypeOf<TitleKind>();
  });

  it('let the copy begun last choose what a card opens, a series’ too', () => {
    type Begun = NonNullable<ReturnType<CardLibrary['begun']>>;
    expectTypeOf<NonNullable<Begun['copy']>>().toExtend<NonNullable<CopyChoice['begun']>>();
  });

  it('say what is missing while the list can be used', () => {
    type Ready = Extract<EntryCards, { s: 'ready' }>;
    expectTypeOf<keyof Ready>().toEqualTypeOf<'s' | 'cards' | 'waiting' | 'coming' | 'apart'>();
  });
});

describe('PR 0, what an episode’s record says: (DESIGN.md §8, §12)', () => {
  it.todo('R1 the page, the player’s next episode and Up next give an episode its series’ year');
  it.todo('R2 so does the finder, for a copy in another account');
  it.todo('R3 a position saved says the season and the number, those of the episode chosen');
  it.todo('R4 while the place isn’t read, or can’t be, the position is saved without it');
  it.todo('R5 an older record is whole once its episode plays again');
  it.todo('R6 the older way of writing a place is read, and no other text is');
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
  it.todo('L12 with one saved account, or one chosen, all is AccountsLibrary’s own, as today');
  it.todo('L13 the cards met are found again by any of their copies, 100 at most');
  it.todo('L14 Up next shows a series once, from its newest episode, in that episode’s account');
  it.todo('L15 not a series whose newest episode Continue watching shows, from any account');
  it.todo('L16 `begun` is a series’ copy whose episode was played last, a film’s played last');
  it.todo('L17 an episode written to the other library is one entry with its own, in both rows');
  it.todo(
    'L18 a film ended since on another account isn’t in Continue watching: the newest decides',
  );
  it.todo('L19 a record’s names are read once, not at each change of the library');
  it.todo('L20 an account added after another ended has its star and its minute, once opened');
  it.todo(
    'L21 so has one added while the first still plays: at each opening, only what is missing',
  );
  it.todo('L22 the ended account’s newest minute is offered, and no copy counts as begun');
  it.todo('L23 a star taken off, a title removed: an ended account doesn’t bring them back');
  it.todo('L24 what is lost: the ended account was removed before the title was opened again');
  it.todo('L25 a title that only an ended account has is in no row, as today');
  it.todo(
    'L26 All accounts, one takes part and another ended: its own rows, but a title opened there has the ended one’s star and minute',
  );
  it.todo('L27 there too, a star taken off and Remove reach the ended account’s library');
  it.todo('L28 there, a film that is two posters has the ended one’s star on one, not on both');
  it.todo(
    'L29 a film left after a change of copy: the record of the one that played last is newest',
  );
});

describe('PR 4, one list of copies: createCardCopies (DESIGN.md §7)', () => {
  it.todo('C1 the card’s copies are there with the page, without a request');
  it.todo('C2 an account with a copy on the card isn’t looked in');
  it.todo('C3 one without is looked in when the list opens, and says so meanwhile');
  it.todo('C4 a copy both know is one row');
  it.todo('C5 a copy of a category its library hides is no source, here and in the finder');
  it.todo('C6 the player’s list of a film opened from a card has the same rows, in the same order');
  it.todo('C7 one that joined the entry with another card is too: "Year unknown" is still listed');
  it.todo('C8 the finder reads a title as the cards do: `Larkhollow [FR] (2021)` is found');
  it.todo(
    'C9 a copy chosen in Sources and left is the one the card opens next, from the page and from the player',
  );
  it.todo(
    'C10 the same for an episode: the series opens in that account next, and goes on with its next episode',
  );
  it.todo('C11 so is one chosen among the offers after a failure');
  it.todo(
    'C12 a copy of another account that Switch automatically plays is recorded for the one that failed',
  );
  it.todo('C13 so is one that isn’t on the card, and any with one account chosen, as today');
  it.todo(
    'C14 a copy chosen that shows no picture writes nothing: the other offers come back, and Try again plays the source from before it',
  );
  it.todo('C15 once it plays, Try again, Play again, the star and Back are the chosen copy’s');
  it.todo('C16 Next film then goes on in the same list, each film from its own account');
});

describe('PR 4, the 4K copy is a try: the account’s next copy follows (DESIGN.md §7; OD-26)', () => {
  it.todo(
    'C17 4K doesn’t start, Switch automatically: its account’s next copy in that language plays, with no lookup, before any other account',
  );
  it.todo(
    'C18 it plays without an origin, as the 4K one did: the card opens it the next time, not the 4K one',
  );
  it.todo('C19 4K stops in the middle: the next copy goes on at that minute, in its own record');
  it.todo(
    'C20 that one fails too: its words are on the screen, Try again plays it, and another account’s copy is recorded for it, not for the 4K one',
  );
  it.todo(
    'C21 it is its account’s second copy of two and the first try of three: two are left for the other accounts',
  );
  it.todo(
    'C22 STREAM_FAILED, TITLE_REMOVED, PROVIDER_DOWN and FORMAT_UNSUPPORTED lead to it, on any copy, 4K or not',
  );
  it.todo(
    'C23 ACCOUNT_BUSY and the failures of the whole account don’t: the other accounts at once, as today',
  );
  it.todo(
    'C24 Ask me: "Play another version" is the first offer, there while the other accounts are looked in; nothing plays by itself',
  );
  it.todo(
    'C25 Ask me: the one chosen doesn’t start either: the offers come back without it, its account’s next one first',
  );
  it.todo('C26 Do nothing: nothing follows, and the card opens the same copy the next time');
  it.todo(
    'C27 one known not to play here is neither tried nor offered; a learned failure of its container, the 4K copy’s own, doesn’t count',
  );
  it.todo('C28 it waits once for a busy account, as any item without an origin');
  it.todo('C29 the notice and the source line: "Now playing another version", the same account');
});

describe('PR 5, a series in two accounts: (DESIGN.md §9)', () => {
  it.todo('E1 an episode left has its minute in the other library, at the same season and number');
  it.todo('E2 the other account’s series is read once a day at most, in the background lane');
  it.todo('E3 lists that count differently write nothing');
  it.todo(
    'E4 the account that plays has no next episode and another has it: offered, with its name',
  );
  it.todo('E5 it never starts by itself; the next one of the account that plays does, as in US-35');
  it.todo(
    'E6 the record written says its season, its number and its series’ year: no second entry',
  );
  it.todo('E7 the account in use has the next episode, the one that plays hasn’t: offered too');
  it.todo('E8 a series’ page opened after its account ended finds its last episode and its minute');
  it.todo(
    'E9 an episode of a 4K series doesn’t start, or stops: the same episode of its account’s next series plays, at that minute (`sameEpisode`)',
  );
  it.todo('E10 it is recorded with its own series: the card opens that one, and goes on with it');
  it.todo(
    'E11 that series’ list is read then, in the user lane, from the cache of a day; the two count differently: the other accounts, as today',
  );
});

describe('US-71 b, Play on a page whose copy this device can’t play: (DESIGN.md §7; OD-26)', () => {
  it.todo(
    'P1 its details say so, Switch automatically: Play starts the account’s next copy at once, and nothing is asked for the first',
  );
  it.todo('P2 Ask me: "Play another version" stands before Try here anyway; Do nothing: as today');
  it.todo('P3 a warning (may not play, likely no sound) and a learned failure: the copy is tried');
});
