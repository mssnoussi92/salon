// Specifications of the session pool, the source finder and grouped Live TV (ADR-0020 §1, §2.4,
// §2.5, §4). DESIGN PR ADR-0020-SOURCES: the limits, the purposes and the privacy of the shapes are
// checked now; each `it.todo` becomes a real test in round 13 (`CORE-19a`, `CORE-19c`,
// `CORE-19d`), on fakes of the DataClient and the SecretStore and on the several-accounts mock
// (`QA-02b`). Placeholders only: provider.example, USER, PASS (AGENTS.md rule 2).
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { DataClient } from '../../data/index.ts';
import type { PlaybackState, ReadableStore, Unsubscribe } from '../../ports/index.ts';
import {
  DEFAULT_GROUPED_LIVE,
  FINDER_LIMITS,
  GROUPED_LIVE_SETTING,
  POOL_LIMITS,
} from './limits.ts';
import {
  HOLD_PURPOSES,
  type AccountSearch,
  type ChannelSource,
  type FindOpts,
  type FindOrigin,
  type GroupedChannel,
  type GroupedChannels,
  type GroupedLive,
  type GroupedLiveDeps,
  type GroupedRail,
  type GroupNote,
  type HoldPurpose,
  type LiveGroup,
  type LiveGroupMember,
  type PlayHolds,
  type PlayHoldsDeps,
  type SessionHold,
  type SourceCandidate,
  type SourceFinder,
  type SourceFinderDeps,
  type SourceSessionPool,
  type SourceSessionPoolDeps,
} from './types.ts';

describe('limits and settings (ADR-0020 §1.4, §2.4, §2.5, §4.1)', () => {
  it('keeps at most 4 lookup sessions, closed 10 min after their last use', () => {
    expect(POOL_LIMITS).toEqual({ maxLookupSessions: 4, idleCloseMs: 600_000 });
  });

  it('reads at most 2 categories per account and lookup, and keeps 200 results for 12 h', () => {
    expect(FINDER_LIMITS).toEqual({
      maxCategoriesPerAccount: 2,
      parallelAccounts: 2,
      maxResults: 200,
      resultTtlMs: 43_200_000,
    });
  });

  it('stores grouped Live TV as the device setting live.allAccounts, on by default', () => {
    expect(GROUPED_LIVE_SETTING).toBe('live.allAccounts');
    expect(DEFAULT_GROUPED_LIVE).toBe(true);
  });

  it('holds a session for four purposes', () => {
    expect(HOLD_PURPOSES).toEqual(['active', 'play', 'lookup', 'maintenance']);
  });
});

/** The fields no shape of this module may have (ADR-0020 §1.3; AGENTS.md rules 2 and 12). */
type Forbidden = 'url' | 'username' | 'password' | 'secrets' | 'nickname' | 'host' | 'baseUrl';
/** `true` exactly when `T` has none of the forbidden fields. */
type HoldsNone<T> = [Extract<keyof T, Forbidden>] extends [never] ? true : false;

describe('the shapes hold no secret, URL, host or nickname (ADR-0020 §1.3)', () => {
  it('a candidate, a search row, a member, a source and a note carry none', () => {
    expectTypeOf<HoldsNone<SourceCandidate>>().toEqualTypeOf<true>();
    expectTypeOf<HoldsNone<Extract<AccountSearch, { state: 'found' }>>>().toEqualTypeOf<true>();
    expectTypeOf<HoldsNone<LiveGroupMember>>().toEqualTypeOf<true>();
    expectTypeOf<HoldsNone<ChannelSource>>().toEqualTypeOf<true>();
    expectTypeOf<HoldsNone<GroupNote>>().toEqualTypeOf<true>();
    // The check itself: a shape with a URL fails it.
    expectTypeOf<HoldsNone<{ readonly url: string }>>().toEqualTypeOf<false>();
    expect(true).toBe(true);
  });

  it('the pool alone opens and closes sessions; the finder can only read a catalogue', () => {
    expectTypeOf<SourceSessionPoolDeps['data']>().toEqualTypeOf<
      Pick<DataClient, 'openSession' | 'closeSession'>
    >();
    expectTypeOf<SourceFinderDeps['data']>().toEqualTypeOf<Pick<DataClient, 'catalogue'>>();
    expectTypeOf<SourceFinderDeps>().not.toHaveProperty('secrets');
    expect(true).toBe(true);
  });

  it("play holds wrap the controller's resolver only, follow its state and read no secret", () => {
    expectTypeOf<PlayHolds['resolver']>().toEqualTypeOf<Pick<DataClient, 'resolvePlayback'>>();
    expectTypeOf<PlayHoldsDeps['data']>().toEqualTypeOf<Pick<DataClient, 'resolvePlayback'>>();
    expectTypeOf<PlayHolds['follow']>().parameter(0).toEqualTypeOf<ReadableStore<PlaybackState>>();
    expectTypeOf<PlayHolds['follow']>().returns.toEqualTypeOf<Unsubscribe>();
    expectTypeOf<PlayHoldsDeps>().not.toHaveProperty('secrets');
    expect(true).toBe(true);
  });
});

describe('the shapes round 13 writes to (ADR-0020 §1, §2.4, §4)', () => {
  it('a hold names its account and purpose, ends by a signal and holds no secret', () => {
    expectTypeOf<SessionHold['purpose']>().toEqualTypeOf<HoldPurpose>();
    expectTypeOf<SessionHold['ended']>().toEqualTypeOf<AbortSignal>();
    expectTypeOf<HoldsNone<SessionHold>>().toEqualTypeOf<true>();
    expectTypeOf<SourceSessionPool['hold']>().returns.resolves.toEqualTypeOf<SessionHold>();
    expect(true).toBe(true);
  });

  it('a lookup starts from an account and an item, never a URL, and asks for the first copy or all', () => {
    expectTypeOf<HoldsNone<FindOrigin>>().toEqualTypeOf<true>();
    expectTypeOf<FindOpts['mode']>().toEqualTypeOf<'first' | 'all'>();
    expectTypeOf<SourceFinder['find']>().parameter(0).toEqualTypeOf<FindOrigin>();
    expectTypeOf<SourceFinder['find']>().parameter(1).toEqualTypeOf<FindOpts>();
    expect(true).toBe(true);
  });

  it('grouped Live TV gives groups and rows with notes, holds no secret and reads catalogues only', () => {
    expectTypeOf<GroupedRail['groups']>().toEqualTypeOf<readonly LiveGroup[]>();
    expectTypeOf<GroupedChannels['rows']>().toEqualTypeOf<readonly GroupedChannel[]>();
    expectTypeOf<GroupedLive['rail']>().returns.resolves.toEqualTypeOf<GroupedRail>();
    expectTypeOf<GroupedLive['channels']>().returns.resolves.toEqualTypeOf<GroupedChannels>();
    expectTypeOf<HoldsNone<LiveGroup>>().toEqualTypeOf<true>();
    expectTypeOf<HoldsNone<GroupedChannel>>().toEqualTypeOf<true>();
    expectTypeOf<GroupedLiveDeps['data']>().toEqualTypeOf<Pick<DataClient, 'catalogue'>>();
    expectTypeOf<GroupedLiveDeps>().not.toHaveProperty('secrets');
    expect(true).toBe(true);
  });
});

describe('SourceSessionPool (ADR-0020 §1; CORE-19a)', () => {
  it.todo(
    'P1: the first hold of an account reads its secrets from the SecretStore and opens its session once; a second hold, even while the open waits, shares it (one openSession)',
  );
  it.todo(
    'P2: SessionService.activate takes an `active` hold on the new account and releases the old one, which closes at once unless another hold remains (credentials wiped at a switch, 03 §4.9)',
  );
  it.todo(
    'P3: an account already open for `lookup` that becomes active is not opened again; its holds go on',
  );
  it.todo(
    'P4: the last `lookup` or `play` hold released starts the 10 min idle delay; a new hold within it keeps the session; after it, closeSession',
  );
  it.todo(
    'P5: a fifth lookup-only session closes the least recently used one first; a session with a `play` hold or the active one never closes for the limit',
  );
  it.todo(
    "P6: drop (removed or replaced account) closes at once and aborts every hold's `ended`; a replaced account opens again with its new secrets at its next hold",
  );
  it.todo('P7: dropAll (Remove all accounts, Reset) closes every session');
  it.todo(
    "P8: no secrets (STORAGE_LOST), an unknown account (UNKNOWN) or a failed open reject with the caller's op and keep nothing open",
  );
  it.todo(
    "P9: AccountService.clearCache of an account that isn't active takes a `maintenance` hold, so a lookup session of that account stays open",
  );
  it.todo(
    'P10: logs carry the purpose and a code only: never a nickname, a host, an AccountId, USER or PASS',
  );
  it.todo('P11: dispose stops the idle timers and leaves open sessions as they are');
});

describe('PlayHolds (ADR-0020 §1.1; CORE-19a)', () => {
  it.todo(
    'H1: a resolve for an account that is not the active one takes a `play` hold on it before resolvePlayback (the session opened first when closed); a resolve for the active account takes none',
  );
  it.todo(
    "H2: a CH+ to a grouped Live TV row of account B, 15 min after the list was read (B's lookup session closed by the idle delay, or at once by the limit): the hold opens B's session again and the resolve succeeds, never UNKNOWN",
  );
  it.todo(
    "H3: one `play` hold at a time: more resolves of the account playing (US-24's tries, a reopen, the busy retry, Try again) share it; a resolve for another account takes that account's hold, and the old one goes",
  );
  it.todo(
    "H4: the hold goes when playback leaves its account (state idle, or a context of another account); failed on that account keeps it; the pool's idle delay counts from then",
  );
  it.todo('H5: while the hold lasts the limit never closes that session (P5)');
  it.todo(
    'H6: a hold that fails (STORAGE_LOST, UNKNOWN for a removed account, a failed open) rejects the resolve with that AppFailure, op `play`: the controller takes its resolve failure path',
  );
  it.todo(
    "H7: the hold's `ended` (the account removed or replaced while it plays): forgotten; the next resolve holds again",
  );
  it.todo('H8: dispose releases the hold and stops following the state');
  it.todo(
    'H9: activeId names an account only once its `active` hold has opened: a resolve while it is null (a switch running) takes a `play` hold, so it never meets a closed session',
  );
});

describe('SourceFinder (ADR-0020 §2.4, §2.5; CORE-19c)', () => {
  it.todo(
    "F1: accounts in saved order, without the origin's; expired, banned or disabled ones (last status or countdown) are `skipped`; an `unknown` status is looked at (OD-10)",
  );
  it.todo(
    "F2: per account: its category list of the kind, then at most 2 categories whose key equals an origin category's key, one at a time; never a third, never another category, never listAllItems",
  );
  it.todo('F3: no category with a matching key: `not-found`, with no category download');
  it.todo(
    "F4: candidates come from compareItems: best level first, then the provider's order; ties stay (Channel A HD and FHD)",
  );
  it.todo(
    'F5: an episode: the series found as a film is, then its detail (one request, cached 24 h), then the same season and number; none: `not-found`',
  );
  it.todo(
    'F6: CATEGORY_TOO_LARGE from the byte guard: that account is `too-large`, its next category is not tried, and the oversize marker stops the next lookup at once',
  );
  it.todo(
    'F7: `first` mode looks at one account after another and stops at the first exact candidate; `all` mode looks at 2 accounts side by side and every account gets a row',
  );
  it.todo('F8: requests go in the `user` lane unless `priority` says otherwise');
  it.todo(
    'F9: the signal aborts every request of the run; no request follows; `done` still resolves',
  );
  it.todo(
    "F10: results (found, not found, too large) are remembered in memory: the same origin again sends nothing for 12 h, unless that account's categories revalidate with changed: true",
  );
  it.todo(
    "F11: at most 200 results are remembered, the oldest dropped first; forget(id) drops one account's",
  );
  it.todo(
    'F12: no secrets for an account (STORAGE_LOST from the pool): `skipped` with `no-secrets`, logged once per page',
  );
  it.todo(
    'F13: a failed category list or detail: that account is `failed` with the AppError; the others go on',
  );
  it.todo('F14: `exclude` leaves those accounts out entirely');
  it.todo("F15: each account's hold is `lookup` and is released when its part of the run ends");
});

describe('GroupedLive (ADR-0020 §4; CORE-19d)', () => {
  it.todo(
    'G1: enabled only when live.allAccounts is on and at least two accounts take part; with one, Live TV uses CatalogueService as today',
  );
  it.todo(
    'G2: the rail groups categories by category key across accounts; several categories of one account with one key are members of one entry',
  );
  it.todo(
    "G3: visibility per member under its own library (adult switch, override, tags against that host's selection); an entry shows when one member is visible",
  );
  it.todo(
    'G4: rail order: entries with a member of the account in use, in its order; then the others, account by account in saved order, each in its own order',
  );
  it.todo(
    "G5: opening an entry reads each visible member's items, one category per account, in the `visible` lane; a hidden member is not read",
  );
  it.todo('G6: a member that fails or is too large is left out and gets a note; the others show');
  it.todo(
    'G7: channels with equal item keys and no language conflict become one row; sources: the account in use first, then saved order, then provider order',
  );
  it.todo(
    "G8: row order: the first member's channel order, then channels only in later members, member by member",
  );
  it.todo(
    "G9: a row is a favourite when one source is; setFavourite(on) writes the first source's favourite in its own library; off clears every source's",
  );
  it.todo(
    "G10: favourites() reads the live favourites of every taking-part account's library (no catalogue request) and merges them into rows",
  );
  it.todo(
    'G11: hide writes a `hide` override for every visible member in its own library, with its nameSnapshot',
  );
  it.todo(
    'G12: an account that is removed, replaced or expires leaves the rail at the next change (onChanged); a new account joins it',
  );
  it.todo(
    'G13: setSetting applies at once and stores the Setting record; a failed write restores and rejects',
  );
  it.todo(
    'G14: its holds are `lookup`; on the account in use a hold shares the open session, so nothing opens twice',
  );
  it.todo(
    "G15: nowNext(accountId, channels) reads that account's now/next (another account's under a `lookup` hold); a row's line and the zap banner of a row of account B come from B, never from the account in use's catalogue; it answers whatever `enabled` says, so a live copy's banner reads it with grouped Live TV off",
  );
});
