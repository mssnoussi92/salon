// Specifications of one card per film and per series (CORE-20's DESIGN PR; PRD US-71; ADR-0020
// §13). What the types promise is checked now; each `it.todo` becomes a test of the same name, beside
// its code, in the pull request its section names (DESIGN.md §12). The rules have theirs already:
// join, place, best, languages, records, series and limits. PR 1's (S1 to S5) are in
// core/app/search/cards.test.ts, PR 2's (T1 to T19) in title-cards.test.ts, PR 3's (L1 to L29) in
// card-library.test.ts and card-memory.test.ts, PR 4's (C1 to C29) in card-copies.test.ts,
// core/app/playback/other-sources.test.ts and ui/features/player, its waits and its file without a
// picture in platform-web/src/engines, PR 5's (E1 to E11) in card-library.test.ts, episodes.test.ts,
// other-sources.test.ts and ui/features/player/player-next-elsewhere.test.tsx. What is left is the
// screens' (US-71 b).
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

describe('US-71 b, Play on a page whose copy this device can’t play: (DESIGN.md §7; OD-26)', () => {
  it.todo(
    'P1 its details say so, Switch automatically: Play starts the account’s next copy at once, and nothing is asked for the first',
  );
  it.todo('P2 Ask me: "Play another version" stands before Try here anyway; Do nothing: as today');
  it.todo('P3 a warning (may not play, likely no sound) and a learned failure: the copy is tried');
});
