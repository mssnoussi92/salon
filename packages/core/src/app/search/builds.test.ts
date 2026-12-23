// Whose index is asked for, and when (CORE-16; DESIGN.md §4; US-37 AC3, ADR-0011 §1).
import { describe, expect, it } from 'vitest';
import { appError, parseIndexId, type IndexId } from '../../domain/index.ts';
import type { IndexStatus, PlaybackState } from '../../ports/index.ts';
import {
  afterAnswer,
  afterEnsureFailed,
  afterGone,
  afterStatusFailed,
  isPlaying,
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

  it('not before 5 minutes after this device stopped it: the companion would refuse', () => {
    const [one] = plan({ ...missing(), stoppedAt: NOW - 60_000 });
    expect(one?.phase).toEqual({ at: 'waiting', from: NOW + 4 * 60_000 });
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
    const current = plan({ ...missing(A), stoppedAt: NOW }, missing(B));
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
    const failed = { indexId: INDEX, state: 'failed' } as const;
    const [refused] = afterAnswer(
      plan(missing()),
      A,
      { ...failed, error: 'AUTH_REFUSED' },
      NOW,
      LIMITS,
    );
    expect(refused?.phase).toEqual({ at: 'gave-up', error: 'AUTH_REFUSED' });
    const [stopped] = afterAnswer(plan(missing()), A, failed, NOW, LIMITS);
    expect(stopped?.phase).toEqual({ at: 'gave-up' });
  });

  it('"later" is later for every account: one build runs for the whole house', () => {
    const later = appError('COMPANION_UNAVAILABLE', 'search', {
      httpStatus: 503,
      retryAfterMs: 15_000,
    });
    const now = afterEnsureFailed(plan(missing(A), fresh(B), missing(C)), A, later, NOW);
    expect(nextCall(now, NOW)).toEqual({ call: 'ensure', accountId: A, at: NOW + 15_000 });
    expect(phases(now)).toEqual(['waiting', 'rest', 'waiting']);
  });

  it.each([
    ['no answer', appError('COMPANION_UNAVAILABLE', 'search')],
    ['a 502 in its place', appError('COMPANION_UNAVAILABLE', 'search', { httpStatus: 502 })],
    ['the device is offline', appError('DEVICE_OFFLINE', 'search')],
  ])('no companion (%s) ends it for all of them, until Search opens again', (_, error) => {
    const now = afterEnsureFailed(plan(missing(A), missing(B)), A, error, NOW);
    expect(phases(now)).toEqual(['gave-up', 'gave-up']);
    expect(nextCall(now, NOW)).toBeNull();
  });

  it.each([
    ['its login is lost', appError('STORAGE_LOST', 'search')],
    ['the companion refuses it', appError('COMPANION_UNAVAILABLE', 'search', { httpStatus: 400 })],
  ])('one account that can’t be asked for (%s) leaves the turn to the next', (_, error) => {
    const now = afterEnsureFailed(plan(missing(A), missing(B)), A, error, NOW);
    expect(phases(now)).toEqual(['gave-up', 'waiting']);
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
