// Specifications of one card per film and per series (CORE-20's DESIGN PR; PRD US-71; ADR-0020
// §13). What the types promise is checked now; each `it.todo` becomes a test of the same name, beside
// its code, in the pull request its section names (DESIGN.md §12). The rules have theirs already:
// join, place, best, languages, records, series and limits. PR 1's (S1 to S5) are in
// core/app/search/cards.test.ts, PR 2's (T1 to T19) in title-cards.test.ts, PR 3's (L1 to L29) in
// card-library.test.ts and card-memory.test.ts.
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
