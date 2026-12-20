// Specifications of other sources in the player (ADR-0020 §3, §6). DESIGN PR ADR-0020-SOURCES: the
// setting, the trigger tables and the limits are checked now; each `it.todo` becomes a real test in
// round 13's `PLY-28` (after the contract PR `CORE-01b`), on the controller's spec harness
// (testing/spec.ts: a fake engine, a fake clock, `maxOpen ≤ 1` after every spec), a fake finder
// and a fake pool. Placeholders only (AGENTS.md rule 2).
import { describe, expect, expectTypeOf, it } from 'vitest';
import { ERROR_CODES, type AccountId, type AppError } from '../../domain/index.ts';
import {
  writable,
  type ExternalKind,
  type PlaybackController,
  type PlayContext,
  type ReadableStore,
} from '../../ports/index.ts';
import { createFailureClassifier } from './classify.ts';
import {
  ACCOUNT_WIDE_FAILURES,
  DEFAULT_OTHER_SOURCES_MODE,
  FALLBACK_TRIGGERS,
  OTHER_SOURCES_LIMITS,
  OTHER_SOURCES_MODES,
  OTHER_SOURCES_SETTING,
  type FailedPlay,
  type OtherSources,
  type OtherSourcesDeps,
  type OtherSourcesState,
  type RefuseStart,
} from './other-sources.ts';
import { channelList, liveContext } from './testing/fixtures.ts';

describe('the setting (ADR-0020 §3.1)', () => {
  it('offers Switch automatically, Ask me and Do nothing; Ask me by default', () => {
    expect(OTHER_SOURCES_MODES).toEqual(['auto', 'ask', 'off']);
    expect(DEFAULT_OTHER_SOURCES_MODE).toBe('ask');
  });

  it('is the device setting playback.otherSources', () => {
    expect(OTHER_SOURCES_SETTING).toBe('playback.otherSources');
  });
});

describe('what starts it (ADR-0020 §3.2, §3.3 item 8)', () => {
  it('triggers on the failures another account may cure, each a known code, once', () => {
    expect([...FALLBACK_TRIGGERS].sort()).toEqual(
      [
        'ACCOUNT_BUSY',
        'ACCOUNT_DISABLED',
        'ACCOUNT_EXPIRED',
        'AUTH_REFUSED',
        'FORMAT_UNSUPPORTED',
        'PROVIDER_DOWN',
        'PROVIDER_UNREACHABLE',
        'STREAM_FAILED',
        'TITLE_REMOVED',
      ].sort(),
    );
    for (const code of FALLBACK_TRIGGERS) expect(ERROR_CODES).toContain(code);
  });

  it('never triggers when no account helps: offline, unknown, storage, catalogue', () => {
    for (const code of [
      'DEVICE_OFFLINE',
      'UNKNOWN',
      'STORAGE_FULL',
      'STORAGE_LOST',
      'CATEGORY_TOO_LARGE',
      'NOT_XTREAM',
      'COMPANION_UNAVAILABLE',
    ] as const) {
      expect(FALLBACK_TRIGGERS).not.toContain(code);
    }
  });

  it("counts four failures as the whole account's, each also a trigger; PROVIDER_DOWN is a trigger only", () => {
    expect(ACCOUNT_WIDE_FAILURES).toEqual([
      'ACCOUNT_EXPIRED',
      'ACCOUNT_DISABLED',
      'AUTH_REFUSED',
      'PROVIDER_UNREACHABLE',
    ]);
    for (const code of ACCOUNT_WIDE_FAILURES) expect(FALLBACK_TRIGGERS).toContain(code);
    expect(FALLBACK_TRIGGERS).toContain('PROVIDER_DOWN');
    expect(ACCOUNT_WIDE_FAILURES).not.toContain('PROVIDER_DOWN');
  });

  it("marks nothing out for one stream's own answer: after US-24's tries a 404 or a 5xx runs no account check and is no account-wide failure", async () => {
    const asked: AccountId[] = [];
    const classify = createFailureClassifier({
      online: writable(true),
      check: (accountId) => {
        asked.push(accountId);
        return Promise.resolve({ state: 'active' as const });
      },
    });
    const ctx = liveContext(channelList(3), 1);
    const answers = [
      [404, 'TITLE_REMOVED'],
      [500, 'PROVIDER_DOWN'],
      [502, 'PROVIDER_DOWN'],
      [503, 'PROVIDER_DOWN'],
      [520, 'PROVIDER_DOWN'],
      [599, 'PROVIDER_DOWN'],
    ] as const;
    for (const [httpStatus, code] of answers) {
      const error = await classify(
        { phase: 'playing', engine: { kind: 'http', httpStatus } },
        ctx,
        new AbortController().signal,
      );
      expect(error.code).toBe(code);
      expect(FALLBACK_TRIGGERS).toContain(code);
      expect(ACCOUNT_WIDE_FAILURES).not.toContain(code);
    }
    expect(asked).toEqual([]);
  });

  it('tries at most 3 copies, 2 per account; skips a busy account 5 min; an account is out 10 min', () => {
    expect(OTHER_SOURCES_LIMITS).toEqual({
      maxTries: 3,
      maxTriesPerAccount: 2,
      busySkipMs: 300_000,
      accountOutMs: 600_000,
      noticeMs: 4_000,
      maxOffers: 3,
    });
  });
});

describe('the shapes PLY-28 writes to (ADR-0020 §3)', () => {
  it('the state and the notice name accounts by id only; screens read nicknames themselves', () => {
    expectTypeOf<OtherSourcesState['s']>().toEqualTypeOf<
      'idle' | 'looking' | 'trying' | 'offers' | 'none'
    >();
    expectTypeOf<OtherSources['notice']>().toEqualTypeOf<ReadableStore<AccountId | null>>();
    expect(true).toBe(true);
  });

  it('every try goes through PlaybackController.play: no engine, no secrets, no Data API, no pool', () => {
    expectTypeOf<OtherSourcesDeps['playback']>().toEqualTypeOf<
      Pick<PlaybackController, 'state' | 'position' | 'play'>
    >();
    expectTypeOf<OtherSourcesDeps>().not.toHaveProperty('secrets');
    expectTypeOf<OtherSourcesDeps>().not.toHaveProperty('data');
    // The copy's session is PlayHolds' (ADR-0020 §1.1), around the controller's resolver.
    expectTypeOf<OtherSourcesDeps>().not.toHaveProperty('pool');
    expect(true).toBe(true);
  });

  it("every state but idle carries the run's failure: the failed state it started from (§3.3 item 6)", () => {
    expectTypeOf<FailedPlay['ctx']>().toEqualTypeOf<PlayContext>();
    expectTypeOf<FailedPlay['error']>().toEqualTypeOf<AppError>();
    expectTypeOf<FailedPlay['external']>().toEqualTypeOf<readonly ExternalKind[]>();
    expectTypeOf<FailedPlay>().not.toHaveProperty('s');
    expectTypeOf<
      Extract<OtherSourcesState, { s: 'looking' }>['failure']
    >().toEqualTypeOf<FailedPlay>();
    expectTypeOf<
      Extract<OtherSourcesState, { s: 'trying' }>['failure']
    >().toEqualTypeOf<FailedPlay>();
    expectTypeOf<
      Extract<OtherSourcesState, { s: 'offers' }>['failure']
    >().toEqualTypeOf<FailedPlay>();
    expectTypeOf<
      Extract<OtherSourcesState, { s: 'none' }>['failure']
    >().toEqualTypeOf<FailedPlay>();
    expectTypeOf<Extract<OtherSourcesState, { s: 'idle' }>>().not.toHaveProperty('failure');
    expect(true).toBe(true);
  });

  it('the controller asks refuse before a start: an error or null, synchronously (§3.3 item 8)', () => {
    expectTypeOf<OtherSources['refuse']>().toEqualTypeOf<RefuseStart>();
    expectTypeOf<RefuseStart>().parameter(0).toEqualTypeOf<PlayContext>();
    expectTypeOf<RefuseStart>().returns.toEqualTypeOf<AppError | null>();
    expect(true).toBe(true);
  });
});

describe('Switch automatically (ADR-0020 §3.3; PLY-28)', () => {
  it.todo(
    "A1: a live channel fails after US-24's three tries (STREAM_FAILED): looking, then trying the first exact copy of the next account in saved order; it plays: the notice names that account for 4 s, state idle",
  );
  it.todo(
    "A2: the try is PlaybackController.play: accountId, item, itemKey, seriesId and langHint are the candidate's (the copy's series in its own account, the copy's category tags); zapList is the origin's (same entries and index); origin = the chosen item's accountId, itemKey, item, seriesId and langHint",
  );
  it.todo(
    "A3: a film fails at 42:10: the copy starts at 42:10 (startAtSec), the origin's resume point is saved first",
  );
  it.todo(
    'A4: the copy answers ACCOUNT_BUSY: no busy retry (the context has an origin), the next candidate at once; that account is in `busy` for 5 min and left out of automatic tries',
  );
  it.todo(
    "A5: at most 2 tries per account and 3 per failure; then state none with the tried accounts and `failure` = the origin's failed state (ctx, error, external) recorded when the run started, while the controller's failed state holds the last copy's (account C's ACCOUNT_BUSY)",
  );
  it.todo(
    "A5b: looking, trying and offers carry the same `failure` from the run's start to its end; a copy's failure during the run never replaces it",
  );
  it.todo('A6: only exact candidates are tried; likely and differs are left to the list');
  it.todo(
    'A7: accounts expired, banned or disabled by their last status are not tried; an unknown status is (OD-10)',
  );
  it.todo(
    'A8: a zap, Back, a newer play or stop during looking or a try cancels the run: no request and no play follow, state idle',
  );
  it.todo(
    "A9: ACCOUNT_EXPIRED on the origin marks its account out for 10 min: refuse(ctx) of that account answers ACCOUNT_EXPIRED, so the next zap from it requests nothing from its provider (E6) and the run starts on that failed state at once; an out account is left out of other runs' tries",
  );
  it.todo(
    'A9b: the out mark ends after 10 min, when a check answers Active, on retryOrigin() for that account, or on choose() of one of its candidates; refuse then answers null',
  );
  it.todo('A9c: ask and off modes mark nothing out: refuse always answers null');
  it.todo(
    "A9d: a live channel answering 503 to US-24's three tries (hls.js: PROVIDER_DOWN from the stream's status, no account check): its account is not out, refuse answers null; the run for that failure goes on as for any trigger; then CH+ requests the next channel from that account",
  );
  it.todo(
    'A10: DEVICE_OFFLINE, UNKNOWN or a failure of another app (VLC, Copy link) start nothing',
  );
  it.todo(
    'A11: a failure during US-24 or US-46 recovery tries starts nothing; only the failed state after them does',
  );
  it.todo(
    "A12: a grouped Live TV row: its other sources (sourcesOf) are tried at once, in the row's order, with no lookup",
  );
  it.todo('A13: one account saved: the policy does nothing, whatever the mode');
  it.todo(
    'A14: Try again (retryOrigin) after state none plays the origin (failure.ctx.origin, else failure.ctx) from its own account without an origin; if it fails again, a new run starts as for any failure',
  );
  it.todo(
    "A15: a copy that played fails later (after US-24's tries, or replayed by previous channel): failure.ctx is the copy's; the find goes from ctx.origin, which leaves out the origin's account, with the copy's account in `exclude`; Try again plays the origin (A14)",
  );
});

describe('Ask me and Do nothing (ADR-0020 §3.4, §3.5)', () => {
  it.todo(
    'B1: ask: on a trigger, looking, then offers with up to 3 candidates (exact first, then likely, then differs); nothing plays by itself',
  );
  it.todo('B2: ask: nothing found: state none with no tried account');
  it.todo('B3: ask: choose(offer) plays it like an automatic try (lease, origin, position)');
  it.todo('B4: off: no find on a failure, so no request to another account; state stays idle');
  it.todo(
    'B5: setMode applies at once and stores the Setting; a failed write restores and rejects',
  );
  it.todo("B6: a stored value that isn't a mode is ignored: Ask me");
  it.todo(
    "B7: ask: a chosen offer that fails brings state offers back without it, with the run's `failure` unchanged; no new find starts",
  );
});

describe('the manual list (ADR-0020 §3.7)', () => {
  it.todo(
    "C1: list(signal) while a copy or the origin plays runs an `all` find for the origin; the sheet's close aborts it",
  );
  it.todo('C2: list() is null while nothing plays or failed');
  it.todo(
    "C3: choose(row) plays the copy from where the film is and ends its account's out mark; choosing the origin's own account is retryOrigin(): the origin without an origin",
  );
  it.todo('C4: a busy account is still offered (try first); its row says In use elsewhere');
  it.todo(
    "C5: list() on a grouped Live TV row gives the row's sources (sourcesOf) as found rows, with no find",
  );
});

describe('one stream and the library (ADR-0020 §3.8, §3.9)', () => {
  it.todo(
    "D1: after every scenario maxOpen ≤ 1: the failed or playing stream is detached before the copy's first request (G1)",
  );
  it.todo(
    "D2: the policy takes no hold: a copy's session is held by PlayHolds at each resolve (sources.test.ts H1-H4), released when playback leaves that account",
  );
  it.todo(
    "D3: the classifier checks the copy's account (ctx.accountId) through SessionService.refreshStatus(id, 'play-refused')",
  );
  it.todo(
    'D4: logs carry tries and codes only: no nickname, host, title, AccountId, provider.example, USER or PASS',
  );
});

describe('the controller with an origin (ADR-0020 §6; PLY-28, after CORE-01b)', () => {
  it.todo('E1: a start whose context has an origin gets no busy retry (DESIGN.md §6.5)');
  it.todo(
    "E2: while a copy plays the resume saver writes under origin.itemKey (its libraryKey, origin.item.kind), seriesId = origin.seriesId, snapshot of origin.item with origin.langHint and origin.seriesId; never the copy's series ID or tags",
  );
  it.todo(
    "E3: the next episode of a copy is read from origin.seriesId through CatalogueService (an episode's origin is the account in use's) and plays from the origin's account with origin.langHint and no origin; an origin of another account gives no next episode; its own failure goes through the policy again",
  );
  it.todo(
    "E4: a zap from a copy builds the next context from the zap list with no origin, from entry.accountId ?? the list's account (ctx.origin?.accountId ?? ctx.accountId); CH+ then CH- after the settle delay comes back to the origin's own account (previous channel is no zap: E7)",
  );
  it.todo(
    'E5: a grouped zap list whose entries name other accounts plays each from its own account, each resolve through PlayHolds: a CH+ to a row of account B 15 min after the list was read resolves (H2); previous channel crosses accounts',
  );
  it.todo(
    'E6: refuse(ctx) answering an error makes a start (play(), a settled zap, previous channel) request nothing (no resolve, no lease, no engine): failed with that error as a resolve failure (T2, T17 or T19), no busy retry; recovery tries, reopens and the busy retry never ask refuse',
  );
  it.todo(
    "E7: the previous-channel history keeps each live context that reached starting whole, and compares (origin?.accountId ?? accountId, origin?.itemKey ?? itemKey): a copy that starts takes its failed origin's place, so previous channel goes to the channel before the failed one; previous channel back to the copy's channel replays the copy's context whole (its account, its origin), never the failed origin; a burst of presses back to the channel a copy plays requests nothing",
  );
  it.todo(
    "E8: the banner's now/next for an entry or a copy of another account is asked with that account (NowNextLookup gets the account; GroupedLive.nowNext, also with grouped Live TV off), never from the account in use's catalogue",
  );
});
