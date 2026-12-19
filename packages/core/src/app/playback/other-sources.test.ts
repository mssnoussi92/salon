// Specifications of other sources in the player (ADR-0020 §3, §6). DESIGN PR ADR-0020-SOURCES: the
// setting, the trigger tables and the limits are checked now; each `it.todo` becomes a real test in
// round 13's `PLY-28` (after the contract PR `CORE-01b`), on the controller's spec harness
// (testing/spec.ts: a fake engine, a fake clock, `maxOpen ≤ 1` after every spec), a fake finder
// and a fake pool. Placeholders only (AGENTS.md rule 2).
import { describe, expect, expectTypeOf, it } from 'vitest';
import { ERROR_CODES, type AccountId } from '../../domain/index.ts';
import type { PlaybackController, ReadableStore } from '../../ports/index.ts';
import {
  ACCOUNT_WIDE_FAILURES,
  DEFAULT_OTHER_SOURCES_MODE,
  FALLBACK_TRIGGERS,
  OTHER_SOURCES_LIMITS,
  OTHER_SOURCES_MODES,
  OTHER_SOURCES_SETTING,
  type OtherSources,
  type OtherSourcesDeps,
  type OtherSourcesState,
} from './other-sources.ts';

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

  it("counts five failures as the whole account's, each also a trigger", () => {
    expect(ACCOUNT_WIDE_FAILURES).toEqual([
      'ACCOUNT_EXPIRED',
      'ACCOUNT_DISABLED',
      'AUTH_REFUSED',
      'PROVIDER_DOWN',
      'PROVIDER_UNREACHABLE',
    ]);
    for (const code of ACCOUNT_WIDE_FAILURES) expect(FALLBACK_TRIGGERS).toContain(code);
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

  it('every try goes through PlaybackController.play: no engine, no secrets, no Data API', () => {
    expectTypeOf<OtherSourcesDeps['playback']>().toEqualTypeOf<
      Pick<PlaybackController, 'state' | 'position' | 'play'>
    >();
    expectTypeOf<OtherSourcesDeps>().not.toHaveProperty('secrets');
    expectTypeOf<OtherSourcesDeps>().not.toHaveProperty('data');
    expect(true).toBe(true);
  });
});

describe('Switch automatically (ADR-0020 §3.3; PLY-28)', () => {
  it.todo(
    "A1: a live channel fails after US-24's three tries (STREAM_FAILED): looking, then trying the first exact copy of the next account in saved order; it plays: the notice names that account for 4 s, state idle",
  );
  it.todo(
    "A2: the try is PlaybackController.play with origin = the chosen item, accountId/item/itemKey = the copy's, langHint = the copy's category tags",
  );
  it.todo(
    "A3: a film fails at 42:10: the copy starts at 42:10 (startAtSec), the origin's resume point is saved first",
  );
  it.todo(
    'A4: the copy answers ACCOUNT_BUSY: no busy retry (the context has an origin), the next candidate at once; that account is in `busy` for 5 min and left out of automatic tries',
  );
  it.todo(
    "A5: at most 2 tries per account and 3 per failure; then state none with the tried accounts, and the failed state stays the origin's",
  );
  it.todo('A6: only exact candidates are tried; likely and differs are left to the list');
  it.todo(
    'A7: accounts expired, banned or disabled by their last status are not tried; an unknown status is (OD-10)',
  );
  it.todo(
    'A8: a zap, Back, a newer play or stop during looking or a try cancels the run: no request and no play follow, state idle',
  );
  it.todo(
    'A9: ACCOUNT_EXPIRED on the origin marks it out for 10 min: the next zap from it goes to the other sources at once, without a failed start first; a check answering Active ends it',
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
});

describe('the manual list (ADR-0020 §3.7)', () => {
  it.todo(
    "C1: list(signal) while a copy or the origin plays runs an `all` find for the origin; the sheet's close aborts it",
  );
  it.todo('C2: list() is null while nothing plays or failed');
  it.todo(
    "C3: choose(row) plays the copy from where the film is; choosing the origin's own account is retryOrigin(): the origin without an origin",
  );
  it.todo('C4: a busy account is still offered (try first); its row says In use elsewhere');
});

describe('one stream and the library (ADR-0020 §3.8, §3.9)', () => {
  it.todo(
    "D1: after every scenario maxOpen ≤ 1: the failed or playing stream is detached before the copy's first request (G1)",
  );
  it.todo(
    "D2: a copy playing holds its account's session with a `play` hold, released when it stops or another source plays",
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
    "E2: the resume saver writes under origin.itemKey with the origin's snapshot while a copy plays",
  );
  it.todo(
    "E3: the next episode of a copy comes from the origin's series and account; its own failure goes through the policy again",
  );
  it.todo(
    "E4: a zap from a copy builds the next context from the zap list with no origin, from entry.accountId ?? the list's account (ctx.origin?.accountId ?? ctx.accountId)",
  );
  it.todo(
    'E5: a grouped zap list whose entries name other accounts plays each from its own account; previous channel crosses accounts',
  );
});
