// Specifications of the device's search (CORE-16's DESIGN PR; PRD US-37, US-38 AC4 and AC9, US-69;
// ADR-0011 §2, §5). What the types promise is checked now; each `it.todo` becomes a test of the same
// name in the pull request its section names (DESIGN.md §12). The rules have theirs already:
// builds.test.ts, cards.test.ts, coverage.test.ts, request.test.ts. PR 1's (R1 to R3) are in
// core/search/engine.test.ts.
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

  it('leave the fallback as the Data API froze it: its signal comes with PR 2 (F10)', () => {
    expectTypeOf<Parameters<NonNullable<CatalogueRepository['searchCached']>>>().toEqualTypeOf<
      [request: SearchRequest]
    >();
  });
});

it('answers within a second of the last key (US-37 AC2), merging included', () => {
  /** Five accounts merged on Chromium 79 slowed 6 times, the three kinds (DESIGN.md §10). */
  const mergeMs = 280;
  expect(SEARCH_LIMITS.pauseMs + SEARCH_LIMITS.togetherMs + mergeMs).toBeLessThanOrEqual(1_000);
});

describe('PR 2, the fallback: core/data/search-cached.ts, in the worker (DESIGN.md §9)', () => {
  it.todo('F1 finds what the companion finds, for the categories that are cached (US-38 AC9)');
  it.todo('F2 says `cached-only`, the tags of the categories, and each hit’s rank');
  it.todo('F3 downloads nothing, whatever is cached or not (US-37 AC8)');
  it.todo('F4 leaves out the categories and the adult items the request says');
  it.todo('F5 gives an item of two cached categories once, with its best rank');
  it.todo('F6 prepares 500 items at a time, and answers other calls between two parts');
  it.todo('F7 an empty text prepares the rows and finds nothing');
  it.todo('F8 the last opened categories first, 20,000 items at most for all the accounts');
  it.todo('F9 a category loaded again is prepared again; an account that is removed is let go');
  it.todo('F10 its signal ends a search between two parts; the next one goes on from there');
  it.todo('F11 lets go of everything 60 s after the last call');
  it.todo('F12 through the RPC: a rejection is an AppFailure with the op `search`');
  it.todo('F13 leaves out the words after the 16th, as the companion does: the ranks compare');
});

describe('PR 3, the indexes: createAccountIndexes (DESIGN.md §4)', () => {
  it.todo('I1 asks nothing before Search opens: not at start, not when an account changes');
  it.todo('I2 asks for the account in use first, for the next one when that build has ended');
  it.todo('I3 sends one login at a time, reads it for that call and keeps it nowhere');
  it.todo('I4 asks for no build without `features.searchIndex`');
  it.todo('I5 asks nothing while something plays here, and goes on when it has stopped');
  it.todo('I6 a start sends `cancel` for the build it asked for, and the start waits for nothing');
  it.todo('I7 the same after Search has closed, for 5 minutes; not for a build it never asked for');
  it.todo('I8 `leave` asks for no other account, and lets the running build go on');
  it.todo('I9 `follow` again joins that build: `ensure`, not a second one beside it');
  it.todo('I10 writes `indexRef` when an answer has `builtAt`, and once for the same answer');
  it.todo('I11 forgets an index that is gone, and asks for it once more');
  it.todo('I12 an account removed in the middle: nothing is written, nothing more is asked');
  it.todo('I13 replacing the login drops `indexRef` when the host or the user name changes');
  it.todo('I14 an account whose login is lost (STORAGE_LOST) gives up, and the next one is asked');
  it.todo('I15 a status whose `error` this app doesn’t know reads as UNKNOWN, not as stopped');
  it.todo('I16 logs counts, codes and times: no index ID, no host, no login');
  it.todo(
    'I17 something starts while `ensure` is in the air: its answer sends `cancel` at once, and nothing is followed',
  );
  it.todo(
    'I18 no answer to `ensure` in 10 s, and something plays: `cancel` for the ID of `indexRef`, or nothing without one; `ensure` is not sent again',
  );
  it.todo('I19 looks at the playback once more after the login is read, right before `ensure`');
  it.todo(
    'I20 `/capabilities` is asked when Search opens while it is null, then 30 s after each answer; never while Search is closed, never two at once',
  );
  it.todo('I21 a companion that comes while Search is open: `available`, then the first build');
});

describe('PR 4, the service: createSearchService (DESIGN.md §2, §3, §5 to §8)', () => {
  it.todo('S1 asks 300 ms after the last change, once; `submit` asks at once');
  it.todo('S2 a text without a word empties the list and asks nobody');
  it.todo('S3 one letter, and an Arabic text, are asked as typed');
  it.todo('S4 a new text aborts the requests of the one before');
  it.todo('S5 an answer to an older text is never shown, even when it comes last');
  it.todo('S6 the cards before stay until the new text is answered; `query` says whose they are');
  it.todo('S7 one request per account, naming one index; four at once, the account in use first');
  it.todo('S8 shows the accounts together, or after 400 ms those that are in; later ones join');
  it.todo('S9 each kind is merged in a task of its own');
  it.todo('S10 `hold` keeps the first cards in place when an answer joins; a new text lets go');
  it.todo('S11 one account chosen: that one alone, nothing grouped');
  it.todo('S12 channels of the other accounts only while Live TV shows them');
  it.todo('S13 an account without an index: its opened categories; again, whole, once it has one');
  it.todo(
    'S14 no answer from the companion: the opened categories, no other try for 30 s, and each account is `limited` until it answers again',
  );
  it.todo('S15 a 404: that index is forgotten, and the opened categories answer');
  it.todo('S16 leaves out what each account’s own library hides, and checks the answers again');
  it.todo('S17 a kind whose category list couldn’t be read isn’t asked for');
  it.todo('S18 one account that fails leaves the others’ cards; `error` only when all of them do');
  it.todo(
    'S19 `line` follows the builds, the view, the accounts, and whether the companion answers each of them',
  );
  it.todo('S20 `close` aborts what runs and leaves the indexes');
  it.todo(
    'S21 `index.search`: 3 s, no second try, 256 KB at most, an answer that isn’t one refused',
  );
  it.todo('S22 logs counts, codes and times: no text typed, no title');
  it.todo('S23 a 429, a 503 or a 500 is that account’s, for that text: the next text asks again');
  it.todo('S24 `open(again)` starts from the view, with all its cards held from the first moment');
  it.todo('S25 a companion that comes while a text is on screen: the text is asked again');
});

describe('PR 5, the root: apps/web/src/search.ts (DESIGN.md §12)', () => {
  it.todo('W1 loads the search in a chunk of its own, the first time Search opens');
  it.todo('W2 gives the indexes the playback’s state for the app’s life, one service for the page');
  it.todo('W3 the first download has none of it');
});
