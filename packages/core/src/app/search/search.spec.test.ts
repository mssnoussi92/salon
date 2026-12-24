// Specifications of the device's search (CORE-16's DESIGN PR; PRD US-37, US-38 AC4 and AC9, US-69;
// ADR-0011 §2, §5). What the types promise is checked now; each `it.todo` becomes a test of the same
// name in the pull request its section names (DESIGN.md §12). The rules have theirs already:
// builds.test.ts, cards.test.ts, coverage.test.ts, request.test.ts. PR 1's (R1 to R3) are in
// core/search/engine.test.ts; PR 2's in core/data/search-cached.test.ts, but F12, which is in
// core/worker/worker.test.ts; PR 3's (I1 to I21) in account-indexes.test.ts; PR 4's
// (S1 to S25) in search-service.test.ts, but S21, which is in ../companion/index-calls.test.ts.
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Account } from '../../domain/index.ts';
import type { CatalogueRepository } from '../../data/index.ts';
import type { CompanionClient, SearchHit, SearchRequest } from '../../ports/index.ts';
import { zapEntriesOfRows } from '../sources/grouping.ts';
import type { AccountItem, GroupedChannel } from '../sources/types.ts';
import { cardsOf } from './cards.ts';
import type { AnsweringAccount, FoundItem } from './found.ts';
import { SEARCH_LIMITS } from './limits.ts';
import { A, answerOf, B, hit } from './search.test-support.ts';
import type { AccountIndexesDeps, IndexRef, SearchCard, SearchServiceDeps } from './types.ts';

describe('the types (DESIGN.md §1, §4, §8)', () => {
  it('take a card as a row of Live TV: CH+ and CH− walk the channels found (US-20 AC1)', () => {
    expectTypeOf<SearchCard>().toExtend<GroupedChannel>();
    const cards = cardsOf(
      'live',
      [
        answerOf(1, [hit('live', 'Channel A', { id: '1' })]),
        answerOf(2, [hit('live', 'Channel B', { id: '2' }), hit('live', 'Channel A HD')]),
      ],
      { together: true, limit: SEARCH_LIMITS.perKind },
    );
    expect(zapEntriesOfRows(cards).map(({ accountId, item }) => [accountId, item.id])).toEqual([
      [A, '1'],
      [B, '2'],
    ]);
  });

  it('give the screens an item without its rank, and never a host or a login', () => {
    expectTypeOf<FoundItem['source']>().toEqualTypeOf<AccountItem>();
    expectTypeOf<AccountItem['item']>().not.toHaveProperty('rank');
    expectTypeOf<keyof FoundItem>().toEqualTypeOf<'source' | 'rank'>();
    expectTypeOf<SearchHit>().toHaveProperty('rank');
    expectTypeOf<AnsweringAccount>().not.toHaveProperty('config');
  });

  it('keep what the account record already has room for, and nothing else', () => {
    expectTypeOf<IndexRef>().toEqualTypeOf<NonNullable<Account['indexRef']>>();
    expectTypeOf<keyof IndexRef>().toEqualTypeOf<'indexId' | 'builtAt'>();
  });

  it('ask for no more of the companion than each part needs', () => {
    type Index = CompanionClient['index'];
    expectTypeOf<SearchServiceDeps['index']>().toEqualTypeOf<Pick<Index, 'search'>>();
    expectTypeOf<AccountIndexesDeps['index']>().toEqualTypeOf<
      Pick<Index, 'ensure' | 'status' | 'cancel'>
    >();
  });

  it('give the fallback the signal of the other reads (PR 2, F10)', () => {
    type SearchCached = NonNullable<CatalogueRepository['searchCached']>;
    expectTypeOf<SearchCached>().parameter(0).toEqualTypeOf<SearchRequest>();
    expectTypeOf<SearchCached>()
      .parameter(1)
      .toEqualTypeOf<{ readonly signal?: AbortSignal } | undefined>();
  });
});

it('answers within a second of the last key (US-37 AC2), merging included', () => {
  /** Five accounts merged on Chromium 79 slowed 6 times, the three kinds (DESIGN.md §10). */
  const mergeMs = 280;
  expect(SEARCH_LIMITS.pauseMs + SEARCH_LIMITS.togetherMs + mergeMs).toBeLessThanOrEqual(1_000);
});

describe('PR 5, the root: apps/web/src/search.ts (DESIGN.md §12)', () => {
  it.todo('W1 loads the search in a chunk of its own, the first time Search opens');
  it.todo('W2 gives the indexes the playback’s state for the app’s life, one service for the page');
  it.todo('W3 the first download has none of it');
});
