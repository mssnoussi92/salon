// Whose index is asked for, and when (CORE-16; DESIGN.md §4; US-37 AC3, ADR-0011 §1).
import { describe, expect, it } from 'vitest';
import { appError, parseIndexId, type ErrorCode, type IndexId } from '../../domain/index.ts';
import type { IndexStatus, PlaybackState } from '../../ports/index.ts';
import {
  afterAnswer,
  afterEnsureFailed,
  afterGone,
  afterStatusFailed,
  afterStopped,
  isPlaying,
  mayHaveStarted,
  nextCall,
  planOf,
  refOfStatus,
} from './builds.ts';
import { SEARCH_LIMITS as LIMITS } from './limits.ts';
import { A, B, C } from './search.test-support.ts';
import type { BuildPlan } from './types.ts';

const HOUR = 3_600_000;
const NOW = 1_000 * HOUR;
const INDEX = parseIndexId('0123456789abcdef0123456789abcdef') as IndexId;
const ref = (hoursAgo: number) => ({ indexId: INDEX, builtAt: NOW - hoursAgo * HOUR });
const building: IndexStatus = { indexId: INDEX, state: 'building', step: 'movie' };
const ready: IndexStatus = { indexId: INDEX, state: 'ready', builtAt: NOW };
const failedWith = (error: ErrorCode): IndexStatus => ({ indexId: INDEX, state: 'failed', error });
/** What the companion says of a build that a device stopped less than 5 minutes ago. */
const stopped: IndexStatus = { indexId: INDEX, state: 'failed' };

const fresh = (accountId = A) => ({ accountId, ref: ref(23), mayBuild: true });
const missing = (accountId = A) => ({ accountId, ref: null, mayBuild: true });
const plan = (...facts: Parameters<typeof planOf>[0]): BuildPlan => planOf(facts, NOW, LIMITS);
const phases = (given: BuildPlan): string[] => given.map(({ phase }) => phase.at);

describe('who needs a build (US-37 AC3)', () => {
  it.each([
    ['none yet', missing(), 'waiting'],
    ['23 h old', fresh(), 'rest'],
    ['25 h old', { ...fresh(), ref: ref(25) }, 'waiting'],
    ['from a day in the future: a clock is wrong', { ...fresh(), ref: ref(-25) }, 'waiting'],
    ['an account that is expired, or disabled', { ...missing(), mayBuild: false }, 'rest'],
  ] as const)('%s', (_, facts, at) => {
    expect(phases(plan(facts))).toEqual([at]);
  });

  it('one that this device stopped is asked for at once too: it may have been over', () => {
    const [one] = plan({ ...missing(), stoppedAt: NOW - 60_000 });
    expect(one?.phase).toEqual({ at: 'waiting', from: NOW });
    expect(one?.restsUntil).toBe(NOW + LIMITS.stoppedRestMs - 60_000);
  });

  it('its accounts change while Search is open: what is known of those that stay is kept', () => {
    let current = plan(missing(A), missing(B), fresh(C));
    current = afterAnswer(current, A, failedWith('AUTH_REFUSED'), NOW, LIMITS);
    current = afterAnswer(current, B, building, NOW, LIMITS);
    const next = planOf(
      [{ ...missing(C), ref: ref(25) }, missing(A), missing(B)],
      NOW,
      LIMITS,
      current,
    );
    expect(phases(next)).toEqual(['waiting', 'gave-up', 'running']);
    expect(next.slice(1)).toEqual(current.slice(0, 2));
  });
});

describe('one at a time, the account in use first', () => {
  it('asks for the first, then only how it goes, then for the next', () => {
    let now = NOW;
    let current = plan(missing(A), fresh(B), missing(C));
    expect(nextCall(current, now)).toEqual({ call: 'ensure', accountId: A, at: NOW });
    current = afterAnswer(current, A, building, now, LIMITS);
    expect(nextCall(current, now)).toEqual({
      call: 'status',
      accountId: A,
      indexId: INDEX,
      at: NOW + LIMITS.pollMs,
    });
    now += LIMITS.pollMs;
    current = afterAnswer(current, A, ready, now, LIMITS);
    expect(nextCall(current, now)).toEqual({ call: 'ensure', accountId: C, at: now });
    current = afterAnswer(current, C, ready, now, LIMITS);
    expect(nextCall(current, now)).toBeNull();
  });

  it('passes over an account that still has to wait, and comes back to it', () => {
    const both = plan({ ...missing(A), stoppedAt: NOW }, missing(B));
    const current = afterAnswer(both, A, stopped, NOW, LIMITS);
    expect(nextCall(current, NOW)?.accountId).toBe(B);
    expect(nextCall(current, NOW + 6 * 60_000)?.accountId).toBe(A);
  });

  it('remembers when it first heard of a build, for the line that stops promising', () => {
    const later = NOW + 9_000;
    const once = afterAnswer(plan(missing()), A, building, NOW, LIMITS);
    const [one] = afterAnswer(once, A, { ...building, step: 'saving' }, later, LIMITS);
    expect(one?.phase).toMatchObject({ step: 'saving', since: NOW, askAt: later + LIMITS.pollMs });
  });
});

describe('what an answer changes', () => {
  it('keeps the index of every answer that has one, whatever its state', () => {
    expect(refOfStatus(ready)).toEqual({ indexId: INDEX, builtAt: NOW });
    expect(refOfStatus({ ...building, builtAt: 5 })).toEqual({ indexId: INDEX, builtAt: 5 });
    expect(refOfStatus(building)).toBeNull();
  });

  it('a build that failed, or that another screen stopped, is not asked for again', () => {
    const [refused] = afterAnswer(plan(missing()), A, failedWith('AUTH_REFUSED'), NOW, LIMITS);
    expect(refused?.phase).toEqual({ at: 'gave-up', error: 'AUTH_REFUSED' });
    const [elsewhere] = afterAnswer(plan(missing()), A, stopped, NOW, LIMITS);
    expect(elsewhere?.phase).toEqual({ at: 'gave-up' });
  });

  it('a build that this device stopped rests for 5 minutes and some seconds, then has its turn', () => {
    const own = plan({ ...missing(), stoppedAt: NOW - 60_000 });
    const rests = { at: 'waiting', from: NOW + LIMITS.stoppedRestMs - 60_000 };
    expect(afterAnswer(own, A, stopped, NOW, LIMITS)[0]?.phase).toEqual(rests);
    // Its worker was still there at the first question, and gone at the next.
    const running = afterAnswer(own, A, building, NOW, LIMITS);
    expect(phases(running)).toEqual(['running']);
    expect(afterAnswer(running, A, stopped, NOW, LIMITS)[0]?.phase).toEqual(rests);
    // It was over, or its provider refused it: neither is a stop.
    expect(phases(afterAnswer(own, A, ready, NOW, LIMITS))).toEqual(['rest']);
    expect(phases(afterAnswer(own, A, failedWith('AUTH_REFUSED'), NOW, LIMITS))).toEqual([
      'gave-up',
    ]);
    // Stopped once more since, by another screen.
    const later = NOW + LIMITS.stoppedRestMs;
    expect(phases(afterAnswer(own, A, stopped, later, LIMITS))).toEqual(['gave-up']);
  });

  it('"later" is later for every account: one build runs for the whole house', () => {
    const later = appError('COMPANION_UNAVAILABLE', 'search', {
      httpStatus: 503,
      retryAfterMs: 15_000,
    });
    const now = afterEnsureFailed(plan(missing(A), fresh(B), missing(C)), A, later, NOW, LIMITS);
    expect(nextCall(now, NOW)).toEqual({ call: 'ensure', accountId: A, at: NOW + 15_000 });
    expect(phases(now)).toEqual(['waiting', 'rest', 'waiting']);
  });

  it.each([
    ['no answer', appError('COMPANION_UNAVAILABLE', 'search')],
    ['a 502 in its place', appError('COMPANION_UNAVAILABLE', 'search', { httpStatus: 502 })],
    ['the device is offline', appError('DEVICE_OFFLINE', 'search')],
  ])('no companion (%s) ends it for all of them, until Search opens again', (_, error) => {
    const now = afterEnsureFailed(plan(missing(A), missing(B)), A, error, NOW, LIMITS);
    expect(phases(now)).toEqual(['gave-up', 'gave-up']);
    expect(nextCall(now, NOW)).toBeNull();
  });

  it.each([
    ['its login is lost', appError('STORAGE_LOST', 'search')],
    ['the companion refuses it', appError('COMPANION_UNAVAILABLE', 'search', { httpStatus: 400 })],
  ])('one account that can’t be asked for (%s) leaves the turn to the next', (_, error) => {
    const now = afterEnsureFailed(plan(missing(A), missing(B)), A, error, NOW, LIMITS);
    expect(phases(now)).toEqual(['gave-up', 'waiting']);
    expect(nextCall(now, NOW)?.accountId).toBe(B);
  });

  it.each([
    ['no answer', appError('COMPANION_UNAVAILABLE', 'search'), { mayHaveStarted: true }],
    ['a 502', appError('COMPANION_UNAVAILABLE', 'search', { httpStatus: 502 }), {}],
    ['the device is offline', appError('DEVICE_OFFLINE', 'search'), {}],
  ])('after %s the build may have started: only without any answer', (_, error, may) => {
    const before = plan(missing(A), missing(B));
    const [asked, other] = afterEnsureFailed(before, A, error, NOW, LIMITS);
    const gaveUp = { at: 'gave-up', error: error.code };
    expect(asked?.phase).toEqual({ ...gaveUp, ...may });
    expect(other?.phase).toEqual(gaveUp);
  });

  it('a server that had its build of the day is that account’s alone, and says for how long', () => {
    const used = appError('COMPANION_UNAVAILABLE', 'search', {
      httpStatus: 409,
      retryAfterMs: 3_600_000,
    });
    const now = afterEnsureFailed(plan(missing(A), missing(B)), A, used, NOW, LIMITS);
    expect(now[0]?.phase).toMatchObject({ at: 'gave-up', dayLeftMs: 3_600_000 });
    expect(nextCall(now, NOW)?.accountId).toBe(B);
  });

  it('an index that is gone is asked for once more, not twice', () => {
    const gone = appError('COMPANION_UNAVAILABLE', 'search', { httpStatus: 404 });
    const running = afterAnswer(plan(missing()), A, building, NOW, LIMITS);
    const once = afterStatusFailed(running, A, gone, NOW, LIMITS);
    expect(nextCall(once, NOW)).toEqual({ call: 'ensure', accountId: A, at: NOW });
    const twice = afterStatusFailed(
      afterAnswer(once, A, building, NOW, LIMITS),
      A,
      gone,
      NOW,
      LIMITS,
    );
    expect(phases(twice)).toEqual(['gave-up']);
    // The same when a search finds out (AccountIndexes.gone).
    expect(phases(afterGone(plan(fresh()), A, NOW))).toEqual(['waiting']);
  });

  it('an index that is gone is not asked for before its rest, nor when it was given up', () => {
    const own = plan({ ...missing(), stoppedAt: NOW });
    const resting = afterAnswer(own, A, stopped, NOW, LIMITS);
    expect(afterGone(resting, A, NOW + 1_000)[0]?.phase).toEqual(resting[0]?.phase);
    const refused = afterAnswer(plan(missing()), A, failedWith('AUTH_REFUSED'), NOW, LIMITS);
    expect(afterGone(refused, A, NOW)).toEqual(refused);
  });

  it('a build stopped here waits for its turn; one that isn’t asked for any more is left as it is', () => {
    const running = afterAnswer(plan(missing(A), missing(B)), A, building, NOW, LIMITS);
    const [one, other] = afterStopped(running, A, NOW, LIMITS);
    const waiting = { at: 'waiting', from: NOW };
    expect([one?.phase, one?.restsUntil]).toEqual([waiting, NOW + LIMITS.stoppedRestMs]);
    expect([other?.phase, other?.restsUntil]).toEqual([waiting, undefined]);
    const over = afterAnswer(running, A, failedWith('AUTH_REFUSED'), NOW, LIMITS);
    expect(afterStopped(over, A, NOW, LIMITS)).toEqual(over);
  });

  it.each([
    ['no answer', undefined, true],
    ['a page in place of the answer', 200, true],
    ['the server’s own 502', 502, true],
    ['a 504', 504, true],
    ['an error of the companion', 500, true],
    ['another account’s build runs', 503, false],
    ['too many calls', 429, false],
    ['a body it refuses', 400, false],
  ])('%s: the build may run all the same, %s: %s', (_, httpStatus, may) => {
    const extra = httpStatus === undefined ? {} : { httpStatus };
    expect(mayHaveStarted(appError('COMPANION_UNAVAILABLE', 'search', extra))).toBe(may);
  });

  it('a build that is said to run after its longest time is not followed for ever', () => {
    const running = afterAnswer(plan(missing()), A, building, NOW, LIMITS);
    const last = NOW + LIMITS.longestBuildMs;
    expect(phases(afterAnswer(running, A, building, last, LIMITS))).toEqual(['running']);
    const [over] = afterAnswer(running, A, building, last + 1, LIMITS);
    expect(over?.phase).toEqual({ at: 'gave-up', error: 'UNKNOWN' });
  });

  it('one question without an answer is asked again, until no build could still run', () => {
    const lost = appError('COMPANION_UNAVAILABLE', 'search');
    const running = afterAnswer(plan(missing()), A, building, NOW, LIMITS);
    const again = afterStatusFailed(running, A, lost, NOW + 3_000, LIMITS);
    expect(nextCall(again, NOW)?.at).toBe(NOW + 3_000 + LIMITS.pollMs);
    const slower = afterStatusFailed(running, A, { ...lost, retryAfterMs: 9_000 }, NOW, LIMITS);
    expect(nextCall(slower, NOW)?.at).toBe(NOW + 9_000);
    const over = afterStatusFailed(running, A, lost, NOW + LIMITS.longestBuildMs + 1, LIMITS);
    expect(phases(over)).toEqual(['gave-up']);
    expect(afterStatusFailed(over, A, lost, NOW, LIMITS)).toEqual(over);
  });
});

it.each([
  ['idle', false],
  ['failed', false],
  ['starting', true],
  ['playing', true],
  ['recovering', true],
  ['releasing', true],
] as const)('%s: something plays, %s (AGENTS.md rule 4)', (s, playing) => {
  expect(isPlaying({ s } as PlaybackState)).toBe(playing);
});
