import { describe, expect, it } from 'vitest';
import { AppFailure, type AppError } from '../../domain/index.ts';
import {
  accountBlockFailure,
  accountState,
  accountStateCode,
  readAccountStatus,
} from './account.ts';

// Placeholders only (AGENTS.md rule 2). The panel's time is 2026-12-08 00:00 UTC; the device's
// clock runs 90 s behind it.
const S = 1000;
const SERVER_NOW = 1_796_688_000;
const DEVICE_NOW = SERVER_NOW * S - 90_000;
const EXPIRES = 1_799_366_400;
const SECRETS = ['USER', 'PASS'];

const user = (fields: Record<string, unknown> = {}): Record<string, unknown> => ({
  username: 'USER',
  password: 'PASS',
  auth: 1,
  status: 'Active',
  exp_date: String(EXPIRES),
  ...fields,
});
const server = (fields: Record<string, unknown> = {}): Record<string, unknown> => ({
  url: 'provider.example',
  port: '8080',
  timezone: 'Europe/Paris',
  timestamp_now: SERVER_NOW,
  ...fields,
});
function without(fields: Record<string, unknown>, key: string): Record<string, unknown> {
  const copy = { ...fields };
  delete copy[key];
  return copy;
}
const read = (body: unknown) => readAccountStatus(body, 'check-account', DEVICE_NOW, SECRETS);

function errorOf(run: () => unknown): AppError {
  try {
    run();
  } catch (caught) {
    if (caught instanceof AppFailure) return caught.error;
    throw caught;
  }
  throw new Error('expected an AppFailure');
}

describe('readAccountStatus (ONB-06, US-04 AC1, US-09)', () => {
  it('reads every field of an active account, numbers sent as strings', () => {
    const status = read({
      user_info: user({
        message: 'Example notice from the panel',
        is_trial: '0',
        active_cons: '0',
        created_at: '1764547200',
        max_connections: '1',
        allowed_output_formats: ['m3u8', 'TS', 'ts', '', 7],
      }),
      server_info: server(),
    });
    expect(status).toStrictEqual({
      state: 'active',
      rawState: 'Active',
      expiresAt: EXPIRES * S,
      isTrial: false,
      maxConnections: 1,
      activeConnections: 0,
      allowedFormats: ['m3u8', 'ts', '7'],
      createdAt: 1_764_547_200 * S,
      serverTimezone: 'Europe/Paris',
      clockOffsetMs: 90_000,
      message: 'Example notice from the panel',
      checkedAt: DEVICE_NOW,
    });
  });

  it('never copies the user name or password the panel echoes back', () => {
    const text = JSON.stringify(read({ user_info: user(), server_info: server() }));
    expect(text).not.toContain('USER');
    expect(text).not.toContain('PASS');
  });

  it.each([
    [null, null],
    [0, null],
    ['0', null],
    ['', undefined],
    ['soon', undefined],
  ])('exp_date %j → expiresAt %j (US-09 AC2)', (exp, expiresAt) => {
    const status = read({ user_info: user({ exp_date: exp }), server_info: server() });
    expect(status.expiresAt).toBe(expiresAt);
    expect(status.state).toBe('active');
  });

  it('leaves expiresAt out when exp_date is missing', () => {
    const status = read({ user_info: without(user(), 'exp_date'), server_info: server() });
    expect('expiresAt' in status).toBe(false);
  });

  it('an Active account past its exp_date by the server’s time is expired (03 §6.1)', () => {
    const past = String(SERVER_NOW - 60);
    expect(read({ user_info: user({ exp_date: past }), server_info: server() })).toMatchObject({
      state: 'expired',
      rawState: 'Active',
      expiresAt: (SERVER_NOW - 60) * S,
    });
    // At the very second it expires.
    const now = String(SERVER_NOW);
    expect(read({ user_info: user({ exp_date: now }), server_info: server() }).state).toBe(
      'expired',
    );
  });

  it('without the server’s time the provider’s status stands (the device clock may be wrong)', () => {
    const past = String(SERVER_NOW - 60);
    const status = read({ user_info: user({ exp_date: past }), server_info: [] });
    expect(status.state).toBe('active');
    expect('clockOffsetMs' in status).toBe(false);
    expect('serverTimezone' in status).toBe(false);
  });

  it('a Banned account past its date stays banned', () => {
    const past = String(SERVER_NOW - 60);
    const status = read({
      user_info: user({ status: 'Banned', exp_date: past }),
      server_info: server(),
    });
    expect(status.state).toBe('banned');
  });

  it.each([
    ['Expired', 'expired'],
    ['Banned', 'banned'],
    ['Disabled', 'disabled'],
    ['Suspended', 'unknown'],
  ])('status %s → %s, with the provider’s word kept (UX §2.3)', (word, state) => {
    const status = read({ user_info: user({ status: word }), server_info: server() });
    expect(status.state).toBe(state);
    expect(status.rawState).toBe(word);
  });

  it.each(['constructor', 'Constructor', '__proto__', 'toString', 'hasOwnProperty'])(
    'status %s → unknown with the word kept, never an inherited member (plain data)',
    (word) => {
      const status = read({ user_info: user({ status: word, exp_date: null }) });
      expect(status).toStrictEqual({
        state: 'unknown',
        rawState: word,
        expiresAt: null,
        checkedAt: DEVICE_NOW,
      });
    },
  );

  it('leaves out a status word over 64 characters, or one that quotes a credential', () => {
    const long = read({ user_info: user({ status: 'x'.repeat(65) }), server_info: server() });
    expect(long.state).toBe('unknown');
    expect('rawState' in long).toBe(false);
    const fits = read({ user_info: user({ status: 'x'.repeat(64) }), server_info: server() });
    expect(fits.rawState).toBe('x'.repeat(64));
    const quoting = read({ user_info: user({ status: 'Blocked USER' }), server_info: server() });
    expect(quoting.state).toBe('unknown');
    expect('rawState' in quoting).toBe(false);
  });

  it('an account without a status word is unknown', () => {
    const status = read({ user_info: without(user(), 'status'), server_info: server() });
    expect(status.state).toBe('unknown');
    expect('rawState' in status).toBe(false);
  });

  it('leaves out what is null, empty or unreadable ([] for server_info)', () => {
    const status = read({
      user_info: user({
        exp_date: null,
        is_trial: '',
        active_cons: null,
        max_connections: '',
        allowed_output_formats: [],
        created_at: 'never',
        message: '',
      }),
      server_info: [],
    });
    expect(status).toStrictEqual({
      state: 'active',
      rawState: 'Active',
      expiresAt: null,
      checkedAt: DEVICE_NOW,
    });
  });

  it('drops a provider message that quotes a credential, and cuts a long one', () => {
    const quoting = read({ user_info: user({ message: 'Welcome USER' }), server_info: server() });
    expect('message' in quoting).toBe(false);
    const long = read({ user_info: user({ message: 'x'.repeat(600) }), server_info: server() });
    expect(long.message).toHaveLength(500);
  });

  it('drops a time zone name too long to be one', () => {
    const status = read({ user_info: user(), server_info: server({ timezone: 'x'.repeat(65) }) });
    expect('serverTimezone' in status).toBe(false);
  });

  it.each([{ auth: 0 }, { auth: '0' }, { auth: false, status: 'Active' }])(
    'user_info %j → AUTH_REFUSED (US-04 AC2)',
    (userInfo) => {
      expect(errorOf(() => read({ user_info: userInfo }))).toStrictEqual({
        code: 'AUTH_REFUSED',
        op: 'check-account',
      });
    },
  );

  it.each([
    [{}],
    [[]],
    [[{ user_info: user() }]],
    [{ user_info: [] }],
    [{ user_info: 'Active' }],
    [{ user_info: { auth: 2 } }],
    [{ server_info: server() }],
    ['text'],
  ])('%j → NOT_XTREAM (US-04 AC5)', (body) => {
    expect(errorOf(() => read(body))).toStrictEqual({
      code: 'NOT_XTREAM',
      op: 'check-account',
      details: 'shape',
    });
  });

  it('accepts an account block without auth when it names a status', () => {
    expect(read({ user_info: without(user(), 'auth'), server_info: server() }).state).toBe(
      'active',
    );
  });
});

describe('account states (research §2.3, 03 §6.1)', () => {
  it.each([
    ['Active', 'active', undefined],
    ['ACTIVE', 'active', undefined],
    ['Expired', 'expired', 'ACCOUNT_EXPIRED'],
    ['Banned', 'banned', 'ACCOUNT_DISABLED'],
    ['Disabled', 'disabled', 'ACCOUNT_DISABLED'],
    ['Suspended', 'unknown', undefined],
    ['constructor', 'unknown', undefined],
    ['__proto__', 'unknown', undefined],
    ['valueOf', 'unknown', undefined],
    [undefined, 'unknown', undefined],
  ] as const)('%s → %s (%s)', (word, state, code) => {
    expect(accountState(word)).toBe(state);
    expect(accountStateCode(state)).toBe(code);
  });

  it('accountBlockFailure gives the row of the account a list call was answered with', () => {
    const block = { user_info: user({ status: 'Disabled' }), server_info: server() };
    expect(accountBlockFailure(block, 'load-category').error).toStrictEqual({
      code: 'ACCOUNT_DISABLED',
      op: 'load-category',
    });
  });

  it('an account block whose status names an inherited member is NOT_XTREAM', () => {
    const block = { user_info: user({ status: 'Constructor' }), server_info: server() };
    expect(accountBlockFailure(block, 'load-categories').error).toStrictEqual({
      code: 'NOT_XTREAM',
      op: 'load-categories',
      details: 'shape',
    });
  });
});
