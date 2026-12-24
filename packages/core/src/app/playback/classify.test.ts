// The failure classifier (PLY-01b; 03 §6.3; ADR-0005 §5; DESIGN.md §6.5): every branch of 03 §6.3's
// flow, the account check as the only request it makes, and its rules as data. The controller's
// side (classified only after the release; the busy retry) is in controller.test.ts and
// recovery.test.ts.
import { describe, expect, it } from 'vitest';
import {
  AppFailure,
  appError,
  type AccountId,
  type AccountState,
  type AppError,
} from '../../domain/index.ts';
import { writable } from '../../ports/index.ts';
import { FAILURE_RULES, createFailureClassifier, type AccountCheck } from './classify.ts';
import { ACCOUNT, film, vodContext } from './testing/fixtures.ts';
import type { SoundAlone, StartFailure } from './types.ts';

const FILM = vodContext(film());
const NETWORK: StartFailure = { phase: 'start', engine: { kind: 'network', mediaErrorCode: 4 } };

/** A check that answers `state` (or rejects with `code`), recording who it was asked for. */
function checker(answer: AccountState | AppError) {
  const asked: { accountId: AccountId; aborted: boolean }[] = [];
  const check: AccountCheck = (accountId, signal) => {
    asked.push({ accountId, aborted: signal.aborted });
    return typeof answer === 'string'
      ? Promise.resolve({ state: answer })
      : Promise.reject(new AppFailure(answer));
  };
  return { asked, check };
}

function classify(failure: StartFailure, check?: AccountCheck, online = true): Promise<AppError> {
  const run = createFailureClassifier({
    online: writable(online),
    ...(check === undefined ? {} : { check }),
  });
  return run(failure, FILM, new AbortController().signal);
}

describe('before the account check (03 §6.3)', () => {
  it('offline, a resolve error, 404, 5xx and 52x decide alone: no check is sent', async () => {
    const { asked, check } = checker('active');
    expect(await classify(NETWORK, check, false)).toEqual(appError('DEVICE_OFFLINE', 'play'));
    expect(
      await classify(
        { phase: 'resolve', error: appError('ACCOUNT_EXPIRED', 'check-account') },
        check,
      ),
    ).toEqual(appError('ACCOUNT_EXPIRED', 'play'));
    expect(
      await classify({ phase: 'start', engine: { kind: 'http', httpStatus: 404 } }, check),
    ).toEqual(appError('TITLE_REMOVED', 'play', { httpStatus: 404 }));
    for (const status of [500, 503, 520, 526]) {
      expect(
        await classify({ phase: 'start', engine: { kind: 'http', httpStatus: status } }, check),
      ).toEqual(appError('PROVIDER_DOWN', 'play', { httpStatus: status }));
    }
    expect(asked).toEqual([]);
  });
});

describe('the account check (03 §6.3; bypasses the 30 s pacing once, through the session)', () => {
  it('is asked for the attempt’s account, with the attempt’s signal', async () => {
    const { asked, check } = checker('active');
    await classify(NETWORK, check);
    expect(asked).toEqual([{ accountId: ACCOUNT, aborted: false }]);
  });

  it('expired, banned, disabled and an unknown word decide; its own failures are kept', async () => {
    const cases: [AccountState | AppError, AppError][] = [
      ['expired', appError('ACCOUNT_EXPIRED', 'play')],
      ['banned', appError('ACCOUNT_DISABLED', 'play')],
      ['disabled', appError('ACCOUNT_DISABLED', 'play')],
      ['unknown', appError('STREAM_FAILED', 'play')],
      [appError('AUTH_REFUSED', 'check-account'), appError('AUTH_REFUSED', 'play')],
      [appError('PROVIDER_UNREACHABLE', 'check-account'), appError('PROVIDER_UNREACHABLE', 'play')],
      [appError('PROVIDER_DOWN', 'check-account'), appError('PROVIDER_DOWN', 'play')],
      [appError('DEVICE_OFFLINE', 'check-account'), appError('DEVICE_OFFLINE', 'play')],
      [appError('NOT_XTREAM', 'check-account'), appError('STREAM_FAILED', 'play')],
    ];
    for (const [answer, expected] of cases) {
      expect(await classify(NETWORK, checker(answer).check)).toEqual(expected);
    }
    // Anything else it throws (not an AppFailure) is no answer.
    const odd: AccountCheck = () => Promise.reject(new Error('odd'));
    expect(await classify(NETWORK, odd)).toEqual(appError('STREAM_FAILED', 'play'));
  });

  it('Active: format or decode → FORMAT_UNSUPPORTED; a stream refused by its status → ACCOUNT_BUSY', async () => {
    const { check } = checker('active');
    expect(await classify({ phase: 'start', engine: { kind: 'format' } }, check)).toEqual(
      appError('FORMAT_UNSUPPORTED', 'play'),
    );
    expect(await classify({ phase: 'playing', engine: { kind: 'decode' } }, check)).toEqual(
      appError('FORMAT_UNSUPPORTED', 'play'),
    );
    for (const status of [400, 401, 403, 407, 429, 456, 499]) {
      expect(
        await classify({ phase: 'start', engine: { kind: 'http', httpStatus: status } }, check),
      ).toEqual(appError('ACCOUNT_BUSY', 'play', { httpStatus: status }));
    }
  });

  it('the sound without a picture says so; its code, and what follows it, are a format’s (CHORE-CARDS-18)', async () => {
    const engine: SoundAlone = { kind: 'decode', soundAlone: true };
    const error = appError('FORMAT_UNSUPPORTED', 'play', { details: 'no picture' });
    expect(await classify({ phase: 'start', engine }, checker('active').check)).toEqual(error);
    // The device or the account explains it first, as any failure.
    expect(await classify({ phase: 'start', engine }, checker('expired').check)).toEqual(
      appError('ACCOUNT_EXPIRED', 'play'),
    );
  });

  it('Active, a start that failed with no status to see: this title isn’t playing, never “in use”, and it may be tried once more (BUG-PLY-13)', async () => {
    const { check } = checker('active');
    // html5 tells a broken film, a dead host and a refusal the same way: MediaError 4, no status.
    const unseen: StartFailure[] = [
      NETWORK,
      { phase: 'start', engine: { kind: 'network' } },
      { phase: 'start', engine: { kind: 'cors' } },
      { phase: 'start', engine: { kind: 'timeout' } },
      { phase: 'start', timedOut: true },
    ];
    for (const failure of unseen) {
      expect(await classify(failure, check)).toEqual({
        ...appError('STREAM_FAILED', 'play'),
        maybeRefused: true,
      });
    }
    // Not worth a second try: a status that is no refusal, a format, an account not known Active.
    const once: [StartFailure, AccountState][] = [
      [{ phase: 'start', engine: { kind: 'http', httpStatus: 302 } }, 'active'],
      [{ phase: 'start', engine: { kind: 'format' } }, 'active'],
      [{ phase: 'playing', engine: { kind: 'network' } }, 'active'],
      [NETWORK, 'unknown'],
      [NETWORK, 'expired'],
    ];
    for (const [failure, state] of once) {
      expect(await classify(failure, checker(state).check)).not.toHaveProperty('maybeRefused');
    }
  });

  it('the connections the panel reports decide nothing (OD-08, OD-10): at the maximum, a broken film is still a broken film', async () => {
    // What the session's check answers with, whole: the classifier is given the state only.
    const account = { state: 'active' as const, activeConnections: 1, maxConnections: 1 };
    expect(await classify(NETWORK, () => Promise.resolve(account))).toMatchObject({
      code: 'STREAM_FAILED',
    });
  });

  it('after recovery’s three tries: busy only on a refusal’s status; anything else is STREAM_FAILED (US-24 AC2)', async () => {
    const { asked, check } = checker('active');
    // The channel stopped and didn't come back: "This channel isn’t playing", Next channel.
    const stopped: [StartFailure, AppError][] = [
      [
        { phase: 'playing', engine: { kind: 'network', mediaErrorCode: 2 } },
        appError('STREAM_FAILED', 'play'),
      ],
      [{ phase: 'playing', engine: { kind: 'cors' } }, appError('STREAM_FAILED', 'play')],
      [{ phase: 'playing', engine: { kind: 'timeout' } }, appError('STREAM_FAILED', 'play')],
      [
        { phase: 'playing', engine: { kind: 'http', httpStatus: 410 } },
        appError('STREAM_FAILED', 'play', { httpStatus: 410 }),
      ],
      [{ phase: 'playing', timedOut: true }, appError('STREAM_FAILED', 'play')],
    ];
    for (const [failure, expected] of stopped) {
      expect(await classify(failure, check)).toEqual(expected);
    }
    // The provider refused the tries (its slot taken): "Account in use".
    expect(
      await classify({ phase: 'playing', engine: { kind: 'http', httpStatus: 403 } }, check),
    ).toEqual(appError('ACCOUNT_BUSY', 'play', { httpStatus: 403 }));
    // The account check still runs: an account that expired mid-programme says so.
    expect(await classify({ phase: 'playing', timedOut: true }, checker('expired').check)).toEqual(
      appError('ACCOUNT_EXPIRED', 'play'),
    );
    expect(asked).toHaveLength(6);
  });

  it('without a check, nothing is blamed on the account (PLY-01a’s minimal classifier)', async () => {
    expect(await classify(NETWORK)).toEqual(appError('STREAM_FAILED', 'play'));
    expect(await classify({ phase: 'start', timedOut: true })).toEqual(
      appError('STREAM_FAILED', 'play'),
    );
    expect(await classify({ phase: 'start', engine: { kind: 'format' } })).toEqual(
      appError('FORMAT_UNSUPPORTED', 'play'),
    );
  });
});

describe('the rules are data (one set per provider after G0-5, GA-7)', () => {
  it('the defaults are 03 §6.3’s', () => {
    expect(FAILURE_RULES).toEqual({
      removed: [404],
      down: [[500, 599]],
      accountStates: {
        expired: 'ACCOUNT_EXPIRED',
        banned: 'ACCOUNT_DISABLED',
        disabled: 'ACCOUNT_DISABLED',
        unknown: 'STREAM_FAILED',
      },
      checkFailures: [
        'AUTH_REFUSED',
        'ACCOUNT_EXPIRED',
        'ACCOUNT_DISABLED',
        'PROVIDER_UNREACHABLE',
        'PROVIDER_DOWN',
        'DEVICE_OFFLINE',
      ],
      formatKinds: ['format', 'decode'],
      refused: 'ACCOUNT_BUSY',
      refusedAtStart: [[400, 499]],
      refusedAfterPlay: [403],
    });
  });

  it('another provider’s rules change the answers, not the code', async () => {
    const { asked, check } = checker('active');
    const strict = createFailureClassifier({
      online: writable(true),
      check,
      rules: {
        ...FAILURE_RULES,
        removed: [404, 410],
        // A panel that refuses with one status only, and whose html5 `format` hides a refusal.
        refusedAtStart: [[456, 456]],
        formatKinds: ['decode'],
      },
    });
    const signal = new AbortController().signal;
    expect(
      await strict({ phase: 'start', engine: { kind: 'http', httpStatus: 410 } }, FILM, signal),
    ).toEqual(appError('TITLE_REMOVED', 'play', { httpStatus: 410 }));
    expect(
      await strict({ phase: 'start', engine: { kind: 'format' } }, FILM, signal),
    ).toMatchObject({ code: 'STREAM_FAILED', maybeRefused: true });
    expect(
      await strict({ phase: 'start', engine: { kind: 'http', httpStatus: 403 } }, FILM, signal),
    ).toEqual(appError('STREAM_FAILED', 'play', { httpStatus: 403 }));
    expect(
      await strict({ phase: 'start', engine: { kind: 'http', httpStatus: 456 } }, FILM, signal),
    ).toEqual(appError('ACCOUNT_BUSY', 'play', { httpStatus: 456 }));
    expect(asked).toHaveLength(3);
  });
});
