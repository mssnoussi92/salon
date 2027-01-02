// Who asks the companion for an index, when, and what stops it (CORE-16; DESIGN.md §4; US-37 AC3,
// OD-23 item 2, AGENTS.md rules 4 and 12). I13 is in ../accounts/account-service.test.ts, I15 in
// ../../schemas/companion.test.ts.
import { describe, expect, it } from 'vitest';
import { flush } from '../playback/testing/fake-clock.ts';
import { recordOf } from '../sources/accounts-view.test-support.ts';
import {
  DOES_NOT_SEARCH,
  HOUR,
  id,
  IDLE,
  indexOf,
  MINUTE,
  PLAYING,
  SEARCHES,
  SECOND,
  setupIndexes,
} from './account-indexes.test-support.ts';
import { SEARCH_LIMITS } from './limits.ts';

const ALL = [id(1), id(2), id(3)];
/** A build, and the question that finds it done. */
const BUILT = MINUTE + 5 * SECOND;

describe('whose index is asked for, and when (US-37 AC3)', () => {
  it('I1 asks nothing before Search opens: not at start, not when an account changes', async () => {
    const t = setupIndexes();
    t.status(2, { state: 'expired', checkedAt: 0 });
    t.remove(3);
    t.playback.set(PLAYING);
    t.playback.set(IDLE);
    t.capabilities.set(null);
    t.capabilities.set(SEARCHES);
    await t.time.run(24 * HOUR);
    expect([t.companion.calls, t.read, t.whether.at]).toEqual([[], [], []]);
    expect(t.time.pending()).toBe(0);
  });

  it('I2 asks for the account in use first, for the next one when that build has ended', async () => {
    const t = setupIndexes();
    t.indexes.follow(ALL);
    await t.time.run(MINUTE);
    expect(t.companion.asked).toEqual(['ensure 1']);
    expect(t.phases()).toEqual(['running', 'waiting', 'waiting']);
    await t.time.run(5 * SECOND);
    expect(t.companion.asked).toEqual(['ensure 1', 'ensure 2']);
    expect(t.phases()).toEqual(['rest', 'running', 'waiting']);
    await t.time.run(2 * BUILT);
    expect(t.companion.asked).toEqual(['ensure 1', 'ensure 2', 'ensure 3']);
    expect(t.phases()).toEqual(['rest', 'rest', 'rest']);
    expect(ALL.map((one) => t.indexes.refOf(one)?.indexId)).toEqual([1, 2, 3].map(indexOf));
    // `status` every 3 s, and never two calls at once.
    const asks = t.companion.calls.filter(({ what }) => what === 'status 1').map(({ at }) => at);
    expect(asks).toHaveLength(20);
    expect((asks[19] ?? 0) - (asks[0] ?? 0)).toBeGreaterThanOrEqual(19 * 3 * SECOND);
    expect(t.companion.mostAtOnce).toBe(1);
    const calls = t.companion.calls.length;
    await t.time.run(HOUR);
    expect(t.companion.calls).toHaveLength(calls);
  });

  it('asks for a missing index and one of more than 24 h, not for a fresh one', async () => {
    const t = setupIndexes();
    t.built(1, 23 * HOUR);
    t.built(2, 25 * HOUR);
    t.indexes.follow(ALL);
    expect(t.phases()).toEqual(['rest', 'waiting', 'waiting']);
    // The old one is searched until the new one is there.
    expect(t.indexes.refOf(id(2))?.indexId).toBe(indexOf(2));
    await t.time.run(2 * BUILT);
    expect(t.companion.asked).toEqual(['ensure 2', 'ensure 3']);
  });

  it('leaves out an account that takes no part, or a source the companion can’t read', async () => {
    const t = setupIndexes();
    t.status(1, { state: 'expired', checkedAt: 0 });
    t.records.set(id(2), { ...recordOf(2), sourceType: 'm3u' });
    t.indexes.follow(ALL);
    expect(t.phases()).toEqual(['rest', 'rest', 'waiting']);
    // It expires while it waits for its turn.
    t.status(3, { state: 'expired', checkedAt: 0 });
    await t.time.run(BUILT);
    expect(t.phases()).toEqual(['rest', 'rest', 'rest']);
    expect(t.companion.calls).toEqual([]);
  });

  it('I3 sends one login at a time, reads it for that call and keeps it nowhere', async () => {
    const t = setupIndexes();
    t.indexes.follow(ALL);
    await t.time.run(MINUTE);
    expect(t.read).toEqual(['1']);
    expect(t.companion.logins).toEqual([{ username: 'USER1', password: 'PASS1' }]);
    await t.time.run(2 * BUILT);
    expect(t.read).toEqual(['1', '2', '3']);
    const said = JSON.stringify([t.indexes.plan.get(), t.kept, t.log.lines]);
    expect(said).not.toMatch(/USER|PASS/);
  });

  it('I4 asks for no build without `features.searchIndex`', async () => {
    const t = setupIndexes({ capabilities: DOES_NOT_SEARCH });
    t.indexes.follow(ALL);
    await t.time.run(HOUR);
    expect(t.indexes.available.get()).toBe(false);
    // It is there and says no: that isn't asked again either.
    expect([t.companion.calls, t.read, t.whether.at]).toEqual([[], [], []]);
  });

  it('I14 an account whose login is lost gives up, and the next one is asked', async () => {
    const t = setupIndexes();
    t.secrets.delete(id(1));
    t.secrets.set(id(2), { username: '', password: '' });
    t.indexes.follow(ALL);
    await t.time.run(SECOND);
    expect(t.companion.asked).toEqual(['ensure 3']);
    const lost = { at: 'gave-up', error: 'STORAGE_LOST' };
    expect(t.indexes.plan.get().map(({ phase }) => phase)).toMatchObject([
      lost,
      lost,
      { at: 'running' },
    ]);
  });
});

describe('what an answer changes', () => {
  it('"later" (Retry-After): waits so long, then asks for the same account', async () => {
    const t = setupIndexes();
    // Another device's build runs, for an account that isn't here.
    t.companion.buildMs = 15 * SECOND;
    void t.companion.ensure({ type: 'xtream', config: {}, secrets: { username: 'USER9' } });
    await t.time.run(SECOND);
    t.indexes.follow(ALL);
    await t.time.run(14 * SECOND);
    expect(t.companion.asked).toEqual(['ensure 9', 'ensure 1']);
    expect(t.phases()).toEqual(['waiting', 'waiting', 'waiting']);
    await t.time.run(16 * SECOND);
    expect(t.companion.asked).toEqual(['ensure 9', 'ensure 1', 'ensure 1']);
    expect(t.phases()).toEqual(['running', 'waiting', 'waiting']);
  });

  it('a refusal isn’t asked again while Search is open, also when its accounts change', async () => {
    const t = setupIndexes();
    t.companion.refusals.set(1, 'AUTH_REFUSED');
    t.indexes.follow(ALL);
    await t.time.run(10 * SECOND);
    const refused = { at: 'gave-up', error: 'AUTH_REFUSED' };
    expect(t.indexes.plan.get()[0]?.phase).toEqual(refused);
    expect(t.companion.asked).toEqual(['ensure 1', 'ensure 2']);
    t.indexes.follow([id(1)]);
    await t.time.run(HOUR);
    t.indexes.follow(ALL);
    await t.time.run(HOUR);
    expect(t.indexes.plan.get()[0]?.phase).toEqual(refused);
    expect(t.companion.started).toEqual([1, 2, 3]);
    // The next time Search opens, it is.
    t.indexes.leave();
    t.indexes.follow([id(1)]);
    await t.time.run(SECOND / 2);
    expect(t.companion.started).toEqual([1, 2, 3, 1]);
  });

  it('a build that another screen stopped isn’t asked for again until Search opens again', async () => {
    const t = setupIndexes();
    t.indexes.follow(ALL);
    await t.time.run(10 * SECOND);
    void t.companion.cancel(indexOf(1));
    await t.time.run(5 * SECOND);
    expect(t.indexes.plan.get()[0]?.phase).toEqual({ at: 'gave-up' });
    await t.time.run(HOUR);
    expect(t.companion.started).toEqual([1, 2, 3]);
  });

  it('five minutes at most: a companion that says `building` for ever, or nothing more', async () => {
    const t = setupIndexes({ accounts: [1] });
    t.companion.buildMs = HOUR;
    t.indexes.follow([id(1)]);
    await t.time.run(5 * MINUTE);
    expect(t.phases()).toEqual(['running']);
    await t.time.run(10 * SECOND);
    expect(t.indexes.plan.get()[0]?.phase).toEqual({ at: 'gave-up', error: 'UNKNOWN' });

    const gone = setupIndexes({ accounts: [1] });
    gone.indexes.follow([id(1)]);
    await gone.time.run(10 * SECOND);
    gone.companion.isAway = true;
    await gone.time.run(4 * MINUTE);
    expect(gone.phases()).toEqual(['running']);
    await gone.time.run(2 * MINUTE);
    expect(gone.phases()).toEqual(['gave-up']);
    const calls = gone.companion.calls.length;
    await gone.time.run(HOUR);
    expect(gone.companion.calls).toHaveLength(calls);
  });

  it('a question without an answer is asked again, and the build is found done', async () => {
    const t = setupIndexes({ accounts: [1] });
    t.indexes.follow([id(1)]);
    await t.time.run(10 * SECOND);
    t.companion.isAway = true;
    await t.time.run(30 * SECOND);
    t.companion.isAway = false;
    await t.time.run(MINUTE);
    expect(t.phases()).toEqual(['rest']);
    expect(t.companion.started).toEqual([1]);
  });

  it('I10 writes `indexRef` when an answer has `builtAt`, and once for the same answer', async () => {
    const t = setupIndexes({ accounts: [1] });
    t.built(1, 25 * HOUR);
    t.indexes.follow([id(1)]);
    await t.time.run(30 * SECOND);
    // Each answer of the build has the old file's date: it is written already.
    expect(t.kept).toEqual([]);
    await t.time.run(MINUTE);
    const builtAt = t.companion.files.get(indexOf(1));
    expect(t.kept).toEqual([['1', { indexId: indexOf(1), builtAt }]]);
    t.indexes.leave();
    t.indexes.follow([id(1)]);
    await t.time.run(MINUTE);
    expect(t.kept).toHaveLength(1);
  });

  it('has a reference as soon as the plan says so, however long the accounts’ queue takes', async () => {
    const t = setupIndexes({ accounts: [1], keep: () => new Promise(() => undefined) });
    const seen: (string | undefined)[] = [];
    t.indexes.plan.subscribe(([one]) => {
      if (one?.phase.at === 'rest') seen.push(t.indexes.refOf(id(1))?.indexId);
    });
    t.indexes.follow([id(1)]);
    await t.time.run(BUILT);
    expect(seen).toEqual([indexOf(1)]);
    t.indexes.gone(id(1), indexOf(1));
    expect(t.indexes.refOf(id(1))).toBeNull();
  });

  it('I11 forgets an index that is gone, and asks for it once more', async () => {
    const t = setupIndexes({ accounts: [1] });
    t.built(1, HOUR);
    t.indexes.follow([id(1)]);
    expect(t.phases()).toEqual(['rest']);
    // A search answered 404 (another account's index changes nothing here).
    t.indexes.gone(id(1), indexOf(2));
    expect(t.kept).toEqual([]);
    t.companion.files.clear();
    t.indexes.gone(id(1), indexOf(1));
    expect(t.indexes.refOf(id(1))).toBeNull();
    expect(t.kept).toEqual([['1', null]]);
    await t.time.run(BUILT);
    expect(t.companion.started).toEqual([1]);
    expect(t.indexes.refOf(id(1))?.indexId).toBe(indexOf(1));
    // Gone again in the same visit: not a third time.
    t.companion.files.clear();
    t.indexes.gone(id(1), indexOf(1));
    await t.time.run(HOUR);
    expect([t.phases(), t.companion.started]).toEqual([['gave-up'], [1]]);
  });

  it('forgets one that is gone when Search has closed meanwhile, or when its account takes no part', async () => {
    const t = setupIndexes({ accounts: [1] });
    t.built(1, 25 * HOUR);
    t.indexes.follow([id(1)]);
    await t.time.run(5 * SECOND);
    t.companion.files.clear();
    t.companion.restart();
    // The second question how it goes has left, and has no answer yet.
    await t.time.run(SECOND + 22);
    expect(t.companion.calls.map(({ what }) => what)).toEqual(['ensure 1', 'status 1', 'status 1']);
    t.indexes.leave();
    await t.time.run(MINUTE);
    expect([t.indexes.refOf(id(1)), t.companion.asked]).toEqual([null, ['ensure 1']]);

    const expired = setupIndexes({ accounts: [1] });
    expired.built(1, HOUR);
    expired.status(1, { state: 'expired', checkedAt: 0 });
    expired.indexes.follow([id(1)]);
    expired.indexes.gone(id(1), indexOf(1));
    expect([expired.phases(), expired.kept]).toEqual([['rest'], [['1', null]]]);
    await expired.time.run(MINUTE);
    expect([expired.read, expired.companion.calls]).toEqual([[], []]);
  });

  it('asks once more after a restart of the companion in the middle, for a 404 of `status`', async () => {
    const t = setupIndexes({ accounts: [1] });
    t.indexes.follow([id(1)]);
    await t.time.run(20 * SECOND);
    t.companion.restart();
    await t.time.run(5 * SECOND);
    expect(t.companion.asked).toEqual(['ensure 1', 'ensure 1']);
    t.companion.restart();
    await t.time.run(HOUR);
    expect([t.phases(), t.companion.started]).toEqual([['gave-up'], [1, 1]]);
  });

  it('a 404 for a build that failed while the device slept: the provider is asked once more', async () => {
    const t = setupIndexes({ accounts: [1] });
    t.companion.refusals.set(1, 'AUTH_REFUSED');
    t.companion.tripMs = 6 * MINUTE;
    t.indexes.follow([id(1)]);
    await t.time.run(15 * MINUTE);
    t.companion.tripMs = 5;
    await t.time.run(HOUR);
    expect([t.phases(), t.companion.started]).toEqual([['gave-up'], [1, 1]]);
  });

  it('I12 an account removed in the middle: nothing is written, nothing more is asked', async () => {
    const t = setupIndexes({ accounts: [1] });
    t.indexes.follow([id(1)]);
    await t.time.run(MINUTE - SECOND);
    const calls = t.companion.calls.length;
    t.remove(1);
    await t.time.run(HOUR);
    expect(t.companion.calls).toHaveLength(calls);
    expect(t.kept).toEqual([]);
    // Its `ensure` was in the air: the answer has a date, and nobody to keep it for.
    const later = setupIndexes({ accounts: [1] });
    later.companion.files.set(indexOf(1), later.time.clock.now());
    later.indexes.follow([id(1)]);
    await flush();
    later.remove(1);
    await later.time.run(HOUR);
    expect([later.companion.asked, later.kept]).toEqual([['ensure 1'], []]);
  });

  it('keeps an index with the time its login was read, for a login replaced meanwhile', async () => {
    const kept: number[] = [];
    const t = setupIndexes({
      accounts: [1],
      keep: (_id, _ref, loginAt) => {
        kept.push(loginAt);
        return Promise.resolve();
      },
    });
    await t.time.run(7 * SECOND);
    t.indexes.follow([id(1)]);
    await t.time.run(BUILT);
    expect(kept).toEqual([7 * SECOND]);
  });
});

describe('a film or a channel starts here (AGENTS.md rule 4, OD-23 item 2)', () => {
  it('I5 asks nothing while something plays here, and goes on when it has stopped', async () => {
    const t = setupIndexes();
    t.playback.set(PLAYING);
    t.indexes.follow(ALL);
    await t.time.run(HOUR);
    expect([t.companion.calls, t.read]).toEqual([[], []]);
    t.playback.set(IDLE);
    await t.time.run(SECOND);
    expect(t.companion.asked).toEqual(['ensure 1']);
  });

  it('I6 a start sends `cancel` for the build it asked for, and the start waits for nothing', async () => {
    const t = setupIndexes();
    t.indexes.follow(ALL);
    await t.time.run(10 * SECOND);
    t.companion.isAway = true;
    t.playback.set(PLAYING);
    // Sent before the change of state returns, and its answer never comes.
    expect(t.companion.asked).toEqual(['ensure 1', 'cancel 1']);
    expect(t.phases()).toEqual(['waiting', 'waiting', 'waiting']);
    await t.time.run(HOUR);
    expect(t.companion.asked).toEqual(['ensure 1', 'cancel 1']);
  });

  it('then the others go first, and that one once it has rested: the companion starts it again', async () => {
    const t = setupIndexes({ accounts: [1, 2] });
    t.companion.stopMs = 3 * SECOND;
    t.indexes.follow([id(1), id(2)]);
    await t.time.run(10 * SECOND);
    t.playback.set(PLAYING);
    await t.time.run(MINUTE);
    expect(t.companion.running).toBeUndefined();
    t.playback.set(IDLE);
    await t.time.run(3 * MINUTE + 50 * SECOND);
    expect(t.companion.started).toEqual([1, 2]);
    // The companion's five minutes began 3 s after ours: asked before, it says "stopped" and this
    // device would take it for another screen's stop.
    await t.time.run(30 * SECOND);
    expect(t.companion.started).toEqual([1, 2, 1]);
    expect(t.phases()).toEqual(['running', 'rest']);
  });

  it('the rest is the same when Search opens again meanwhile', async () => {
    const t = setupIndexes({ accounts: [1] });
    t.indexes.follow([id(1)]);
    await t.time.run(10 * SECOND);
    t.indexes.leave();
    t.playback.set(PLAYING);
    await t.time.run(MINUTE);
    t.playback.set(IDLE);
    t.indexes.follow([id(1)]);
    await t.time.run(4 * MINUTE);
    // Asked for once, in case it was over when the film started: it wasn't, and nobody insists.
    expect(t.companion.asked).toEqual(['ensure 1', 'cancel 1', 'ensure 1']);
    expect([t.phases(), t.companion.started]).toEqual([['waiting'], [1]]);
    await t.time.run(15 * SECOND);
    expect([t.phases(), t.companion.started]).toEqual([['running'], [1, 1]]);
  });

  describe('I22 a build that was over when the film started, unseen, is there after the film', () => {
    it('with Search closed since', async () => {
      const t = setupIndexes({ accounts: [1] });
      t.indexes.follow([id(1)]);
      await t.time.run(20 * SECOND);
      t.indexes.leave();
      await t.time.run(2 * MINUTE);
      t.playback.set(PLAYING);
      await t.time.run(MINUTE);
      t.playback.set(IDLE);
      expect(t.companion.asked).toEqual(['ensure 1', 'cancel 1']);
      t.indexes.follow([id(1)]);
      expect(t.indexes.refOf(id(1))).toBeNull();
      await t.time.run(SECOND);
      // Not five minutes later: it can be searched now, and no second build was needed.
      const builtAt = t.companion.files.get(indexOf(1));
      expect(t.indexes.refOf(id(1))).toEqual({ indexId: indexOf(1), builtAt });
      expect([t.phases(), t.companion.started]).toEqual([['rest'], [1]]);
    });

    it('with Search open, between two questions', async () => {
      const t = setupIndexes({ accounts: [1] });
      t.companion.buildMs = 10 * SECOND;
      t.indexes.follow([id(1)]);
      await t.time.run(10 * SECOND + 500);
      expect(t.phases()).toEqual(['running']);
      t.playback.set(PLAYING);
      await t.time.run(MINUTE);
      expect(t.companion.asked).toEqual(['ensure 1', 'cancel 1']);
      t.playback.set(IDLE);
      await t.time.run(SECOND);
      expect([t.phases(), t.companion.started]).toEqual([['rest'], [1]]);
      expect(t.indexes.refOf(id(1))).not.toBeNull();
    });

    it('and one that `cancel` didn’t reach is followed again, and stopped by the next film', async () => {
      const t = setupIndexes({ accounts: [1] });
      t.companion.buildMs = 3 * MINUTE;
      t.indexes.follow([id(1)]);
      await t.time.run(10 * SECOND);
      t.companion.isAway = true;
      t.playback.set(PLAYING);
      await t.time.run(15 * SECOND);
      t.companion.isAway = false;
      t.playback.set(IDLE);
      await t.time.run(5 * SECOND);
      expect([t.phases(), t.companion.started]).toEqual([['running'], [1]]);
      t.playback.set(PLAYING);
      await t.time.run(SECOND);
      expect(t.companion.running).toBeUndefined();
      expect(t.companion.asked).toEqual(['ensure 1', 'cancel 1', 'ensure 1', 'cancel 1']);
    });

    it('one whose worker was still ending is no other screen’s stop: it rests, and is built', async () => {
      const t = setupIndexes({ accounts: [1] });
      t.companion.stopMs = 3 * SECOND;
      t.indexes.follow([id(1)]);
      await t.time.run(10 * SECOND);
      t.playback.set(PLAYING);
      await t.time.run(SECOND);
      t.playback.set(IDLE);
      await t.time.run(SECOND);
      expect(t.phases()).toEqual(['running']);
      await t.time.run(5 * SECOND);
      expect([t.phases(), t.companion.running]).toEqual([['waiting'], undefined]);
      await t.time.run(5 * MINUTE + 5 * SECOND);
      expect([t.phases(), t.companion.started]).toEqual([['running'], [1, 1]]);
    });
  });

  it('I7 the same after Search has closed, for 5 minutes; not for a build it never asked for', async () => {
    const t = setupIndexes({ accounts: [1] });
    t.companion.buildMs = 5 * MINUTE;
    t.indexes.follow([id(1)]);
    await t.time.run(20 * SECOND);
    t.indexes.leave();
    await t.time.run(4 * MINUTE);
    t.playback.set(PLAYING);
    await t.time.run(SECOND);
    expect(t.companion.asked).toEqual(['ensure 1', 'cancel 1']);
    t.playback.set(IDLE);
    t.playback.set(PLAYING);
    expect(t.companion.asked).toHaveLength(2);

    const later = setupIndexes({ accounts: [1] });
    later.indexes.follow([id(1)]);
    await later.time.run(20 * SECOND);
    later.indexes.leave();
    await later.time.run(5 * MINUTE + SECOND);
    later.playback.set(PLAYING);
    expect(later.companion.asked).toEqual(['ensure 1']);

    const other = setupIndexes({ accounts: [1] });
    other.built(1, HOUR);
    other.indexes.follow([id(1)]);
    void other.companion.ensure({ type: 'xtream', config: {}, secrets: { username: 'USER2' } });
    await other.time.run(SECOND);
    other.playback.set(PLAYING);
    await other.time.run(SECOND);
    expect(other.companion.asked).toEqual(['ensure 2']);
  });

  it('a build that has ended isn’t cancelled', async () => {
    const t = setupIndexes({ accounts: [1] });
    t.indexes.follow([id(1)]);
    await t.time.run(BUILT);
    t.playback.set(PLAYING);
    expect(t.companion.asked).toEqual(['ensure 1']);
  });

  it('a `cancel` without an answer is sent again by the next start', async () => {
    const t = setupIndexes({ accounts: [1] });
    t.indexes.follow([id(1)]);
    await t.time.run(10 * SECOND);
    t.companion.isAway = true;
    t.playback.set(PLAYING);
    await t.time.run(15 * SECOND);
    t.companion.isAway = false;
    t.playback.set(IDLE);
    t.playback.set(PLAYING);
    await t.time.run(SECOND);
    expect(t.companion.asked).toEqual(['ensure 1', 'cancel 1', 'cancel 1']);
    expect(t.companion.running).toBeUndefined();
  });

  it('an answer about a build that was stopped meanwhile starts nothing again', async () => {
    const t = setupIndexes({ accounts: [1] });
    t.companion.tripMs = SECOND;
    t.indexes.follow([id(1)]);
    // `status` is on its way back, and says `building`.
    await t.time.run(2 * SECOND + 3 * SECOND + 1_500);
    t.playback.set(PLAYING);
    await t.time.run(5 * SECOND);
    expect(t.companion.asked).toEqual(['ensure 1', 'cancel 1']);
    expect(t.phases()).toEqual(['waiting']);
    t.playback.set(IDLE);
    t.playback.set(PLAYING);
    expect(t.companion.asked).toHaveLength(2);
  });
});

describe('something starts while `ensure` is in the air (DESIGN.md §4)', () => {
  it('I17 its answer sends `cancel` at once, and nothing is followed', async () => {
    const t = setupIndexes();
    t.companion.tripMs = SECOND;
    t.indexes.follow(ALL);
    const seen: string[] = [];
    t.indexes.plan.subscribe(([one]) => seen.push(one?.phase.at ?? ''));
    await t.time.run(500);
    t.playback.set(PLAYING);
    // Nobody knows its ID yet.
    expect(t.companion.asked).toEqual(['ensure 1']);
    await t.time.run(1_500);
    expect(t.companion.asked).toEqual(['ensure 1', 'cancel 1']);
    await t.time.run(5 * SECOND);
    expect(t.companion.running).toBeUndefined();
    expect(seen).toEqual(['waiting']);
    expect(t.companion.calls).toHaveLength(2);
    // Asked for once more, it rests like any build that this device stopped.
    t.playback.set(IDLE);
    await t.time.run(2 * SECOND + SECOND / 2);
    expect(t.indexes.plan.get()[0]?.phase).toMatchObject({ at: 'waiting' });
    expect(t.companion.asked).toEqual(['ensure 1', 'cancel 1', 'ensure 1', 'ensure 2']);
  });

  it('the same when Search has closed too', async () => {
    const t = setupIndexes({ accounts: [1] });
    t.companion.tripMs = SECOND;
    t.indexes.follow([id(1)]);
    await t.time.run(500);
    t.indexes.leave();
    t.playback.set(PLAYING);
    await t.time.run(5 * SECOND);
    expect(t.companion.asked).toEqual(['ensure 1', 'cancel 1']);
    expect(t.companion.running).toBeUndefined();
  });

  it('a film that has stopped before the answer: the build is followed as usual', async () => {
    const t = setupIndexes({ accounts: [1] });
    t.companion.tripMs = SECOND;
    t.indexes.follow([id(1)]);
    await t.time.run(500);
    t.playback.set(PLAYING);
    t.playback.set(IDLE);
    await t.time.run(5 * SECOND);
    expect([t.companion.asked, t.phases()]).toEqual([['ensure 1'], ['running']]);
  });

  describe('I18 no answer to `ensure` in 10 s', () => {
    it('and something plays: `cancel` for the ID of `indexRef`; `ensure` is not sent again', async () => {
      const t = setupIndexes();
      t.built(1, 25 * HOUR);
      t.companion.losesAnswers = true;
      t.indexes.follow(ALL);
      await t.time.run(5 * SECOND);
      t.playback.set(PLAYING);
      await t.time.run(4 * SECOND);
      expect(t.companion.asked).toEqual(['ensure 1']);
      await t.time.run(SECOND);
      expect(t.companion.asked).toEqual(['ensure 1', 'cancel 1']);
      await t.time.run(MINUTE);
      expect(t.companion.running).toBeUndefined();
      expect(t.phases()).toEqual(['gave-up', 'gave-up', 'gave-up']);
      t.playback.set(IDLE);
      await t.time.run(HOUR);
      expect(t.companion.asked).toEqual(['ensure 1', 'cancel 1']);
    });

    it('and something starts within 5 minutes: the same; later, nothing', async () => {
      const lost = async (after: number) => {
        const t = setupIndexes({ accounts: [1] });
        t.built(1, 25 * HOUR);
        t.companion.losesAnswers = true;
        t.indexes.follow([id(1)]);
        await t.time.run(10 * SECOND);
        expect([t.companion.asked, t.phases()]).toEqual([['ensure 1'], ['gave-up']]);
        t.indexes.leave();
        await t.time.run(after);
        t.playback.set(PLAYING);
        await t.time.run(SECOND);
        return t.companion;
      };
      const soon = await lost(30 * SECOND);
      expect(soon.asked).toEqual(['ensure 1', 'cancel 1']);
      expect(soon.running).toBeUndefined();
      expect((await lost(4 * MINUTE + 59 * SECOND)).asked).toEqual(['ensure 1', 'cancel 1']);
      expect((await lost(5 * MINUTE + SECOND)).asked).toEqual(['ensure 1']);
    });

    it('nothing without one, and nobody else is asked until Search opens again: it joins', async () => {
      const t = setupIndexes();
      t.companion.losesAnswers = true;
      t.indexes.follow(ALL);
      await t.time.run(5 * SECOND);
      t.playback.set(PLAYING);
      await t.time.run(10 * SECOND);
      expect([t.companion.asked, t.phases()]).toEqual([
        ['ensure 1'],
        ['gave-up', 'gave-up', 'gave-up'],
      ]);
      t.playback.set(IDLE);
      t.companion.losesAnswers = false;
      t.indexes.leave();
      t.indexes.follow(ALL);
      await t.time.run(SECOND);
      expect(t.companion.asked).toEqual(['ensure 1', 'ensure 1']);
      expect([t.phases()[0], t.companion.started]).toEqual(['running', [1]]);
    });

    it('a refusal of the companion’s own started nothing: no `cancel`', async () => {
      const t = setupIndexes({ accounts: [1] });
      t.built(1, 25 * HOUR);
      void t.companion.ensure({ type: 'xtream', config: {}, secrets: { username: 'USER9' } });
      await t.time.run(SECOND);
      t.indexes.follow([id(1)]);
      await t.time.run(SECOND);
      t.playback.set(PLAYING);
      await t.time.run(SECOND);
      expect(t.companion.asked).toEqual(['ensure 9', 'ensure 1']);
    });
  });

  it('I19 looks at the playback once more after the login is read, right before `ensure`', async () => {
    const t = setupIndexes({ accounts: [1] });
    t.store.ms = 200;
    t.indexes.follow([id(1)]);
    await t.time.run(100);
    t.playback.set(PLAYING);
    await t.time.run(MINUTE);
    expect([t.read, t.companion.calls]).toEqual([['1'], []]);
    t.playback.set(IDLE);
    await t.time.run(SECOND);
    expect([t.read, t.companion.asked]).toEqual([['1', '1'], ['ensure 1']]);
    // The same for a Search that has closed.
    const closed = setupIndexes({ accounts: [1] });
    closed.store.ms = 200;
    closed.indexes.follow([id(1)]);
    await closed.time.run(100);
    closed.indexes.leave();
    await closed.time.run(MINUTE);
    expect(closed.companion.calls).toEqual([]);
  });
});

describe('Search closes, and opens again', () => {
  it('I8 `leave` asks for no other account, and lets the running build go on', async () => {
    const t = setupIndexes();
    t.indexes.follow(ALL);
    await t.time.run(10 * SECOND);
    t.indexes.leave();
    const calls = t.companion.calls.length;
    expect(t.indexes.plan.get()).toEqual([]);
    expect(t.companion.running?.indexId).toBe(indexOf(1));
    await t.time.run(HOUR);
    expect(t.companion.calls).toHaveLength(calls);
    expect(t.companion.files.has(indexOf(1))).toBe(true);
  });

  it('I9 `follow` again joins that build: `ensure`, not a second one beside it', async () => {
    const t = setupIndexes();
    t.indexes.follow(ALL);
    await t.time.run(10 * SECOND);
    t.indexes.leave();
    await t.time.run(20 * SECOND);
    t.indexes.follow(ALL);
    await t.time.run(SECOND);
    expect(t.companion.asked).toEqual(['ensure 1', 'ensure 1']);
    expect([t.companion.started, t.phases()[0]]).toEqual([[1], 'running']);
    // Closed while it is built, opened once it is there: `ready`, and the next one's turn.
    t.indexes.leave();
    await t.time.run(MINUTE);
    t.indexes.follow(ALL);
    await t.time.run(SECOND);
    expect(t.companion.started).toEqual([1, 2]);
    expect(t.indexes.refOf(id(1))?.indexId).toBe(indexOf(1));
  });

  it('closed and opened while `ensure` is in the air: its answer counts, once', async () => {
    const t = setupIndexes({ accounts: [1] });
    t.companion.tripMs = SECOND;
    t.indexes.follow([id(1)]);
    await t.time.run(500);
    t.indexes.leave();
    t.indexes.follow([id(1)]);
    await t.time.run(2 * SECOND);
    expect([t.companion.asked, t.phases()]).toEqual([['ensure 1'], ['running']]);
    expect(t.companion.mostAtOnce).toBe(1);
  });

  it('`dispose` ends it: no timer, no question, no `cancel`', async () => {
    const t = setupIndexes({ capabilities: null });
    t.indexes.follow(ALL);
    await t.time.run(3 * SECOND);
    t.indexes.dispose();
    t.capabilities.set(SEARCHES);
    t.playback.set(PLAYING);
    t.playback.set(IDLE);
    await t.time.run(HOUR);
    expect([t.companion.calls, t.whether.at]).toEqual([[], [0]]);
    expect(t.time.pending()).toBe(0);
  });
});

describe('a smart category asks too, by the same rules (US-64, OD-27)', () => {
  it('one screen at a time: the one that closes late stops nothing of the other’s', async () => {
    const t = setupIndexes();
    t.indexes.follow([id(3)], { by: 'smart' });
    await t.time.run(SECOND);
    // Search opens before the category has closed.
    t.indexes.follow(ALL);
    t.indexes.leave('smart');
    await t.time.run(3 * BUILT);
    // The one that ran goes on; the companion says "later" until it has ended.
    expect(t.companion.started).toEqual([3, 1, 2]);
    expect(t.companion.asked).not.toContain('cancel 3');
    expect(t.companion.mostAtOnce).toBe(1);
    // And back: a new opening, for which nothing is left to ask.
    t.indexes.follow([id(1)], { by: 'smart' });
    t.indexes.leave();
    expect(t.phases()).toEqual(['rest']);
    t.indexes.leave('smart');
    expect(t.indexes.plan.get()).toEqual([]);
    expect(t.time.pending()).toBe(0);
  });

  it('for an index that has no filters a build is asked, as if there were none; Search keeps it', async () => {
    const t = setupIndexes({ accounts: [1, 2] });
    t.built(1, HOUR);
    t.built(2, HOUR);
    t.companion.withoutFilters.add(indexOf(2));
    t.indexes.follow([id(1), id(2)]);
    await t.time.run(HOUR);
    expect(t.companion.calls).toEqual([]);
    t.indexes.follow([id(1), id(2)], { by: 'smart', without: new Set([id(2)]) });
    await t.time.run(SECOND);
    expect(t.companion.asked).toEqual(['ensure 2']);
    expect(t.indexes.refOf(id(2))).toMatchObject({ indexId: indexOf(2) });
    await t.time.run(BUILT);
    expect(t.phases()).toEqual(['rest', 'rest']);
    // The new one's, and never `null`.
    expect(t.kept).toEqual([['2', { indexId: indexOf(2), builtAt: expect.any(Number) as number }]]);
  });
});

describe('the server had its build of the day (US-72, OD-30)', () => {
  /** The day of the server of all three accounts is used. */
  function setupUsed() {
    const t = setupIndexes();
    t.companion.serverOf = () => 1;
    t.companion.days.set(1, t.time.clock.now());
    t.companion.tripMs = SECOND;
    return t;
  }

  it.each(['search', 'smart'] as const)(
    'a section’s refusal that comes once a person asks (%s) isn’t theirs: their own goes',
    async (by) => {
      const t = setupUsed();
      t.indexes.follow([id(1)], { by: 'section' });
      await t.time.run(SECOND / 2);
      t.indexes.follow([id(1), id(2)], { by });
      await t.time.run(3 * BUILT);
      expect(t.companion.asked).toEqual(['ensure 1', 'ensure 1', 'ensure 2']);
      expect(t.companion.onceADay).toEqual([1]);
      expect(t.companion.started).toEqual([1, 2]);
      expect(t.phases()).toEqual(['rest', 'rest']);
    },
  );

  it('nor when a film has started in between: their own goes after it', async () => {
    const t = setupUsed();
    t.indexes.follow([id(1)], { by: 'section' });
    await t.time.run(SECOND / 2);
    t.indexes.follow([id(1)]);
    t.playback.set(PLAYING);
    await t.time.run(MINUTE);
    expect(t.companion.asked).toEqual(['ensure 1']);
    t.playback.set(IDLE);
    await t.time.run(2 * BUILT);
    expect(t.companion.started).toEqual([1]);
  });

  it('the other way round, a person’s request on its way builds, and the section follows it', async () => {
    const t = setupUsed();
    t.indexes.follow([id(1)]);
    await t.time.run(SECOND / 2);
    t.indexes.leave();
    t.indexes.follow([id(1)], { by: 'section' });
    await t.time.run(2 * BUILT);
    expect(t.companion.asked).toEqual(['ensure 1']);
    expect(t.companion.onceADay).toEqual([]);
    expect(t.phases()).toEqual(['rest']);
  });

  it('a section that still asks is refused, and asks no more', async () => {
    const t = setupUsed();
    t.indexes.follow([id(1)], { by: 'section' });
    await t.time.run(10 * MINUTE);
    expect(t.companion.asked).toEqual(['ensure 1']);
    expect(t.phases()).toEqual(['gave-up']);
  });
});

describe('whether an account’s index can be made (US-75)', () => {
  const canBe = (t: ReturnType<typeof setupIndexes>): boolean[] =>
    ALL.map((one) => t.indexes.canBeMade(one));

  it('nobody has refused it: also before anybody asks, and while a film plays', async () => {
    const t = setupIndexes();
    expect(canBe(t)).toEqual([true, true, true]);
    expect(t.indexes.canBeMade(id(9))).toBe(false);
    t.indexes.follow(ALL);
    await t.time.run(10 * SECOND);
    t.playback.set(PLAYING);
    await t.time.run(SECOND);
    expect(canBe(t)).toEqual([true, true, true]);
  });

  it('a refused one can’t, after the screen has closed too, until it is asked for again', async () => {
    const t = setupIndexes();
    t.companion.refusals.set(1, 'AUTH_REFUSED');
    t.indexes.follow(ALL);
    await t.time.run(10 * SECOND);
    expect(canBe(t)).toEqual([false, true, true]);
    t.indexes.leave();
    expect(canBe(t)).toEqual([false, true, true]);
    t.companion.refusals.clear();
    await t.time.run(HOUR);
    t.indexes.follow(ALL);
    await t.time.run(2 * BUILT);
    expect(canBe(t)).toEqual([true, true, true]);
  });

  it('a silent home server has refused nothing; a server that had its build of the day has', async () => {
    const silent = setupIndexes();
    silent.companion.losesAnswers = true;
    silent.indexes.follow(ALL);
    await silent.time.run(MINUTE);
    expect(silent.phases()).toEqual(['gave-up', 'gave-up', 'gave-up']);
    expect(canBe(silent)).toEqual([true, true, true]);

    const used = setupIndexes();
    used.companion.serverOf = () => 1;
    used.companion.days.set(1, used.time.clock.now());
    used.indexes.follow([id(1)], { by: 'section' });
    await used.time.run(MINUTE);
    expect(canBe(used)).toEqual([false, true, true]);
  });
});

describe('is there a companion? (DESIGN.md §4)', () => {
  it('I20 is asked when Search opens while it is null, then 30 s after each answer; never while Search is closed, never two at once', async () => {
    const t = setupIndexes({ capabilities: null });
    await t.time.run(HOUR);
    expect(t.whether.at).toEqual([]);
    t.indexes.follow(ALL);
    // An answer takes 2 s here.
    await t.time.run(70 * SECOND);
    const asks = [0, 32 * SECOND, 64 * SECOND].map((ms) => HOUR + ms);
    expect(t.whether.at).toEqual(asks);
    // The accounts change: that opens nothing.
    t.indexes.follow([id(1)]);
    expect(t.whether.at).toEqual(asks);
    t.indexes.leave();
    await t.time.run(HOUR);
    expect(t.whether.at).toEqual(asks);
    // Opened, closed and opened within one answer.
    t.whether.at.length = 0;
    t.indexes.follow(ALL);
    t.indexes.leave();
    t.indexes.follow(ALL);
    expect([t.whether.at.length, t.whether.atOnce]).toEqual([1, 1]);
    await t.time.run(33 * SECOND);
    expect(t.whether.at).toHaveLength(2);
    expect(t.companion.calls).toEqual([]);
  });

  it.each([
    ['before the answer', SECOND],
    ['after it', 5 * SECOND],
  ])(
    'closed %s and opened again: one question at a time, 30 s after the last answer',
    async (_, ms) => {
      const t = setupIndexes({ capabilities: null });
      t.indexes.follow(ALL);
      await t.time.run(ms);
      t.indexes.leave();
      await t.time.run(10 * SECOND - ms);
      t.indexes.follow(ALL);
      await t.time.run(50 * SECOND);
      expect(t.whether.at).toEqual([0, 10 * SECOND, 42 * SECOND]);
    },
  );

  it('I21 a companion that comes while Search is open: `available`, then the first build', async () => {
    const t = setupIndexes({ capabilities: null });
    const seen: boolean[] = [];
    t.indexes.available.subscribe((is) => seen.push(is));
    t.indexes.follow(ALL);
    expect(t.phases()).toEqual(['waiting', 'waiting', 'waiting']);
    await t.time.run(10 * SECOND);
    t.whether.says = SEARCHES;
    await t.time.run(30 * SECOND);
    expect(seen).toEqual([true]);
    expect(t.companion.asked).toEqual(['ensure 1']);
    await t.time.run(10 * MINUTE);
    expect(t.whether.at).toHaveLength(2);
  });
});

it('I16 logs counts, codes and times: no index ID, no host, no login', async () => {
  const t = setupIndexes();
  t.companion.refusals.set(2, 'AUTH_REFUSED');
  t.indexes.follow(ALL);
  await t.time.run(BUILT + 20 * SECOND);
  t.companion.isAway = true;
  t.playback.set(PLAYING);
  await t.time.run(MINUTE);
  expect(t.log.lines).toEqual([
    { level: 'info', message: 'search: a build is ready', fields: { ms: 60_200 } },
    { level: 'warn', message: 'search: a build is given up', fields: { code: 'AUTH_REFUSED' } },
    {
      level: 'warn',
      message: 'search: a build may run on',
      fields: { code: 'COMPANION_UNAVAILABLE' },
    },
  ]);
});

it('is stopped by nothing a fetch can throw', async () => {
  const t = setupIndexes({ accounts: [1, 2] });
  const ensure = t.companion.ensure.bind(t.companion);
  t.companion.ensure = (source) =>
    source.secrets.username === 'USER1'
      ? Promise.reject(new TypeError('http://provider.example:8080 PASS1'))
      : ensure(source);
  t.indexes.follow([id(1), id(2)]);
  await t.time.run(SECOND);
  expect(t.phases()).toEqual(['gave-up', 'running']);
  expect(JSON.stringify(t.log.lines)).not.toMatch(/provider|PASS/);
});

it('rests longer than the companion’s five minutes, by some seconds', () => {
  expect(SEARCH_LIMITS.stoppedRestMs - 5 * MINUTE).toBeGreaterThanOrEqual(10 * SECOND);
});
