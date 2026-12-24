// The error table (US-51a, US-51b; 03 §6.1; 05 §4.14.2): every code has a row, every condition is
// reachable, the actions follow the place and what the screen knows, and the automatic parts (the
// busy retry, the offline wait) are where 03 §6.1 puts them.
import { describe, expect, it } from 'vitest';
import {
  appError,
  ERROR_CODES,
  OPERATION_IDS,
  type ErrorCode,
  type OperationId,
} from '../../domain/index.ts';
import {
  describeError,
  ERROR_ACTIONS,
  ERROR_CONDITIONS,
  ERROR_TABLE,
  placeOf,
  type ErrorCondition,
  type ErrorContext,
} from './index.ts';

const actionsOf = (code: ErrorCode, op: OperationId, context?: ErrorContext) =>
  describeError(appError(code, op), context).actions;

describe('the table (03 §6.1: one row per code)', () => {
  it('has a row for every code, each with at least one action wherever it shows', () => {
    expect(Object.keys(ERROR_TABLE).sort()).toEqual([...ERROR_CODES].sort());
    for (const code of ERROR_CODES) {
      for (const op of OPERATION_IDS) {
        expect(actionsOf(code, op).length, `${code} · ${op}`).toBeGreaterThan(0);
      }
    }
  });

  it('names only known conditions and actions', () => {
    for (const row of Object.values(ERROR_TABLE)) {
      expect(ERROR_CONDITIONS).toContain(row.condition);
      for (const action of [...row.actions, ...(row.check ?? [])]) {
        expect(ERROR_ACTIONS).toContain(action);
      }
    }
  });

  it('reaches every condition from some code and context', () => {
    const reached = new Set<ErrorCondition>();
    const contexts: ErrorContext[] = [
      {},
      { live: true },
      { afterPlay: true },
      { live: true, afterPlay: true },
    ];
    for (const code of ERROR_CODES) {
      for (const context of contexts) {
        reached.add(describeError(appError(code, 'play'), context).condition);
      }
    }
    const noPicture = appError('FORMAT_UNSUPPORTED', 'play', { details: 'no picture' });
    reached.add(describeError(noPicture).condition);
    expect([...reached].sort()).toEqual([...ERROR_CONDITIONS].sort());
  });
});

describe('placeOf (05 §4.14.1)', () => {
  it('puts the account check on the check card, playback in the player, the rest in place', () => {
    expect(placeOf('check-account')).toBe('check');
    expect(placeOf('save-account')).toBe('check');
    expect(placeOf('replace-account')).toBe('check');
    expect(placeOf('play')).toBe('play');
    expect(placeOf('open-external')).toBe('play');
    expect(placeOf('load-category')).toBe('area');
    expect(placeOf('load-categories')).toBe('area');
    expect(placeOf('start')).toBe('area');
  });
});

describe('describeError: the account check (US-04)', () => {
  it('keeps the form for a refused login, never offering Try again (US-04 AC2)', () => {
    expect(actionsOf('AUTH_REFUSED', 'check-account')).toEqual(['edit-details']);
  });

  it('offers Try again and Save anyway when the provider did not answer (US-04 AC4)', () => {
    for (const code of ['PROVIDER_UNREACHABLE', 'PROVIDER_DOWN'] as const) {
      expect(actionsOf(code, 'check-account')).toEqual(['retry', 'save-anyway', 'edit-details']);
    }
  });

  it('sends a server that is not Xtream back to its address (US-04 AC5)', () => {
    expect(actionsOf('NOT_XTREAM', 'check-account')).toEqual(['edit-address']);
  });

  it('says expired and disabled apart, the form kept (US-04 AC3)', () => {
    const expired = describeError(appError('ACCOUNT_EXPIRED', 'check-account'), {
      expiresAt: 1_000,
    });
    expect(expired.condition).toBe('account-expired');
    expect(expired.facts.expiresAt).toBe(1_000);
    expect(expired.actions).toEqual(['edit-details']);
    expect(describeError(appError('ACCOUNT_DISABLED', 'check-account')).condition).toBe(
      'account-disabled',
    );
  });

  it('words too many connections with the streams allowed', () => {
    const busy = describeError(appError('ACCOUNT_BUSY', 'check-account'), { maxConnections: 1 });
    expect(busy.condition).toBe('account-busy');
    expect(busy.facts.maxConnections).toBe(1);
    expect(busy.actions[0]).toBe('retry');
  });
});

describe('describeError: Switch account (US-51 AC2)', () => {
  it('shows only when another saved account is Active', () => {
    expect(actionsOf('ACCOUNT_EXPIRED', 'play')).not.toContain('switch-account');
    expect(actionsOf('ACCOUNT_EXPIRED', 'play', { canSwitch: true })).toContain('switch-account');
    expect(actionsOf('ACCOUNT_BUSY', 'play', { canSwitch: true })).toEqual([
      'retry',
      'switch-account',
      'back',
    ]);
    expect(actionsOf('ACCOUNT_BUSY', 'load-category', { canSwitch: true })).toEqual([
      'retry',
      'switch-account',
    ]);
    expect(actionsOf('AUTH_REFUSED', 'check-account', { canSwitch: true })).toEqual([
      'edit-details',
      'switch-account',
    ]);
  });

  it('offers Receive from phone on a TV with the companion only (v0.2)', () => {
    expect(actionsOf('ACCOUNT_EXPIRED', 'play', { tv: true })).not.toContain('receive-from-phone');
    expect(actionsOf('ACCOUNT_EXPIRED', 'play', { tv: true, companion: true })).toContain(
      'receive-from-phone',
    );
    expect(actionsOf('ACCOUNT_EXPIRED', 'play', { companion: true })).not.toContain(
      'receive-from-phone',
    );
  });
});

describe('describeError: playback', () => {
  it('words a stream that stopped after its first frame apart from one that never started (BUG-SEEK-1)', () => {
    const failed = appError('STREAM_FAILED', 'play');
    expect(describeError(failed).condition).toBe('stream-failed');
    expect(describeError(failed, { afterPlay: true }).condition).toBe('stream-stopped');
    expect(describeError(failed, { live: true }).condition).toBe('channel-failed');
    expect(describeError(failed, { live: true, afterPlay: true }).condition).toBe(
      'channel-stopped',
    );
  });

  it('offers Next channel for a channel only (05 §4.14.2)', () => {
    expect(actionsOf('STREAM_FAILED', 'play')).toEqual(['retry', 'back']);
    expect(actionsOf('STREAM_FAILED', 'play', { live: true })).toEqual([
      'retry',
      'next-channel',
      'back',
    ]);
  });

  it('never offers Try again where it cannot help', () => {
    expect(actionsOf('TITLE_REMOVED', 'play')).toEqual(['back']);
    expect(actionsOf('CATEGORY_TOO_LARGE', 'load-category')).toEqual(['back']);
  });

  it('offers another app first for a format, then Try here anyway, then Back (US-28 AC3, AC4)', () => {
    expect(actionsOf('FORMAT_UNSUPPORTED', 'play')).toEqual(['open-external', 'retry', 'back']);
  });

  it('keeps busy’s one automatic retry after 3 s (the controller’s), and none elsewhere', () => {
    expect(describeError(appError('ACCOUNT_BUSY', 'play')).autoRetry).toEqual({
      afterMs: 3000,
      times: 1,
    });
    expect(describeError(appError('AUTH_REFUSED', 'play')).autoRetry).toBeNull();
  });

  it('waits for the device to be back online where it is offline, never on the check (03 §6.1, §6.2)', () => {
    const waiting = ERROR_CODES.filter(
      (code) => describeError(appError(code, 'load-category')).whenOnline,
    );
    expect(waiting).toEqual(['DEVICE_OFFLINE']);
    expect(describeError(appError('DEVICE_OFFLINE', 'play')).whenOnline).toBe(true);
    expect(describeError(appError('DEVICE_OFFLINE', 'load-detail')).whenOnline).toBe(true);
    for (const op of ['check-account', 'save-account', 'replace-account'] as const) {
      expect(describeError(appError('DEVICE_OFFLINE', op)).whenOnline, op).toBe(false);
    }
  });

  it('carries the facts its words need, and only those it has', () => {
    const down = describeError(appError('PROVIDER_DOWN', 'load-category', { httpStatus: 521 }), {
      tv: true,
    });
    expect(down.facts).toEqual({ place: 'area', tv: true, live: false, httpStatus: 521 });
    const format = describeError(appError('FORMAT_UNSUPPORTED', 'play'), {
      container: 'mkv',
      expiresAt: null,
      maxConnections: 0,
    });
    expect(format.facts).toEqual({ place: 'play', tv: false, live: false, container: 'mkv' });
  });

  it('a sound without a picture is a condition of its own, with a format’s actions (CHORE-CARDS-18)', () => {
    const error = appError('FORMAT_UNSUPPORTED', 'play', { details: 'no picture' });
    expect(describeError(error)).toMatchObject({
      condition: 'no-picture',
      actions: actionsOf('FORMAT_UNSUPPORTED', 'play'),
      details: 'FORMAT_UNSUPPORTED · play · no picture',
    });
    expect(describeError(appError('FORMAT_UNSUPPORTED', 'play')).condition).toBe(
      'format-unsupported',
    );
  });
});

describe('describeError: a panel in place', () => {
  it('offers Try again for what the provider did not answer; UNKNOWN adds Back (03 §6.1)', () => {
    expect(actionsOf('PROVIDER_UNREACHABLE', 'load-category')).toEqual(['retry']);
    expect(actionsOf('PROVIDER_DOWN', 'load-categories')).toEqual(['retry']);
    expect(actionsOf('DEVICE_OFFLINE', 'load-detail')).toEqual(['retry']);
    expect(actionsOf('UNKNOWN', 'load-detail')).toEqual(['retry', 'back']);
  });

  it('gives the player’s panel Back last, whatever the code', () => {
    expect(actionsOf('PROVIDER_DOWN', 'play')).toEqual(['retry', 'back']);
    expect(actionsOf('AUTH_REFUSED', 'play')).toEqual([
      'replace',
      'check-account',
      'retry',
      'back',
    ]);
    expect(actionsOf('TITLE_REMOVED', 'play')).toEqual(['back']);
  });

  it('puts an account’s own steps before Try again', () => {
    expect(actionsOf('AUTH_REFUSED', 'load-categories')).toEqual([
      'replace',
      'check-account',
      'retry',
    ]);
  });

  it('carries the Details line', () => {
    expect(describeError(appError('STREAM_FAILED', 'play')).details).toBe('STREAM_FAILED · play');
  });
});
