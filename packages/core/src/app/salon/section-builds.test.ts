// Who starts the preparation of an index when Movies or Series opens (US-72 PR 6c; OD-30 item 2;
// ADR-0024 §6), over the search's real service and its fake companion
// (../search/account-indexes.test-support.ts). Invented accounts only.
import { describe, expect, it } from 'vitest';
import { appError, type AccountId, type SourceKey } from '../../domain/index.ts';
import {
  derived,
  writable,
  type LifecycleEvent,
  type ServerCapabilities,
} from '../../ports/index.ts';
import {
  HOUR,
  id,
  IDLE,
  indexOf,
  MINUTE,
  PLAYING,
  SEARCHES,
  SECOND,
  setupIndexes,
} from '../search/account-indexes.test-support.ts';
import { createSectionBuilds } from './section-builds.ts';

const SALON: ServerCapabilities = {
  ...SEARCHES,
  features: { ...SEARCHES.features, titles: true, salonTitles: true },
};
const DAY = 24 * HOUR;

/** `servers`: account numbers to the account whose server they are on. */
function setup(
  accounts: readonly number[],
  servers: Readonly<Record<number, number>> = {},
  same: readonly (readonly [number, number])[] = [],
) {
  const t = setupIndexes({ accounts, capabilities: SALON });
  const together = writable(true);
  const move = (): void => {
    for (const [n, other] of Object.entries(servers)) {
      const one = t.records.get(id(Number(n)));
      const sourceKey = t.records.get(id(other))?.sourceKey as SourceKey;
      if (one !== undefined) t.records.set(one.id, { ...one, sourceKey });
    }
  };
  move();
  const listeners: { readonly event: LifecycleEvent; readonly run: () => void }[] = [];
  const again = () =>
    createSectionBuilds({
      accounts: t.accounts,
      account: t.account,
      view: { together, takingPart: derived([t.accounts], ([all]) => all.map((one) => one.id)) },
      indexes: t.indexes,
      capabilities: t.capabilities,
      playback: t.playback,
      lifecycle: {
        on(event, run) {
          listeners.push({ event, run });
          return () => undefined;
        },
      },
      haveSameLists: (a: AccountId, b: AccountId) =>
        same.some(([one, other]) => [a, b].includes(id(one)) && [a, b].includes(id(other))),
      clock: t.time.clock,
      log: t.log,
    });
  const builds = again();
  /** The section is opened for `ms` (3 s: long enough to be noted) and left; then `quietMs` go by. */
  async function visit(ms = 3 * SECOND, quietMs = 0): Promise<void> {
    const leave = builds.open();
    await t.time.run(ms);
    leave();
    await t.time.run(quietMs);
  }
  return {
    ...t,
    builds,
    /** As after a new start of the app: it knows nothing of what was begun. */
    again,
    together,
    visit,
    fire(event: LifecycleEvent): void {
      for (const one of listeners) if (one.event === event) one.run();
    },
    built(n: number, msAgo: number): void {
      t.built(n, msAgo);
      move();
    },
  };
}

describe('opening Movies or Series', () => {
  it('only notes it, after 2 s; two quiet minutes later one index after another', async () => {
    const t = setup([1, 2]);
    await t.visit(1_900, 10 * MINUTE);
    expect(t.companion.calls).toEqual([]);
    await t.visit(3 * SECOND, 2 * MINUTE - 2 * SECOND);
    expect(t.companion.calls).toEqual([]);
    // The section was left long ago: the quiet counts on any screen.
    await t.time.run(3 * MINUTE);
    expect(t.companion.started).toEqual([1, 2]);
    expect(t.companion.mostAtOnce).toBe(1);
    expect(t.indexes.refOf(id(2))).not.toBeNull();
    expect(t.indexes.plan.get()).toEqual([]);
  });

  it('a film started within the two minutes costs nothing: the build comes after it', async () => {
    const t = setup([1]);
    await t.visit(MINUTE);
    t.playback.set(PLAYING);
    await t.time.run(2 * HOUR);
    expect(t.companion.calls).toEqual([]);
    t.playback.set(IDLE);
    await t.time.run(MINUTE);
    // Another one, soon after: the two minutes start again.
    t.playback.set(PLAYING);
    await t.time.run(MINUTE);
    t.playback.set(IDLE);
    await t.time.run(2 * MINUTE - SECOND);
    expect(t.companion.calls).toEqual([]);
    await t.time.run(2 * MINUTE);
    expect(t.companion.asked).toEqual(['ensure 1']);
    expect(t.companion.files.has(indexOf(1))).toBe(true);
  });

  it('a film stops the build that runs, which isn’t taken up again; the next server is', async () => {
    const t = setup([1, 2]);
    await t.visit(3 * SECOND, 2 * MINUTE + 10 * SECOND);
    expect(t.companion.started).toEqual([1]);
    t.playback.set(PLAYING);
    await t.time.run(HOUR);
    expect(t.companion.asked).toEqual(['ensure 1', 'cancel 1']);
    t.playback.set(IDLE);
    await t.time.run(10 * MINUTE);
    await t.visit(3 * SECOND, 10 * MINUTE);
    expect(t.companion.started).toEqual([1, 2]);
  });

  it('a film that starts while the question is on its way uses the day: it isn’t asked twice', async () => {
    const t = setup([1]);
    t.companion.tripMs = 2 * SECOND;
    await t.visit(2 * SECOND, 2 * MINUTE + SECOND);
    expect(t.companion.asked).toEqual(['ensure 1']);
    t.playback.set(PLAYING);
    await t.time.run(MINUTE);
    expect(t.companion.asked).toEqual(['ensure 1', 'cancel 1']);
    t.playback.set(IDLE);
    await t.visit(3 * SECOND, 10 * MINUTE);
    expect(t.companion.started).toEqual([1]);
  });

  it('an app that is hidden begins nothing; what runs goes on, and is known', async () => {
    const t = setup([1, 2]);
    await t.visit();
    t.fire('hidden');
    await t.time.run(HOUR);
    expect(t.companion.calls).toEqual([]);
    t.fire('visible');
    await t.time.run(2 * MINUTE + 10 * SECOND);
    expect(t.companion.started).toEqual([1]);
    t.fire('hidden');
    await t.time.run(HOUR);
    expect(t.companion.started).toEqual([1]);
    expect(t.indexes.refOf(id(1))).not.toBeNull();
    t.fire('visible');
    await t.time.run(4 * MINUTE);
    expect(t.companion.started).toEqual([1, 2]);
  });

  it('asks nothing of a companion that can’t answer Salon’s questions, or that is away', async () => {
    const t = setup([1]);
    t.capabilities.set(SEARCHES);
    await t.visit(3 * SECOND, 5 * MINUTE);
    expect(t.companion.calls).toEqual([]);
    t.capabilities.set(SALON);
    t.built(1, 2 * DAY);
    t.companion.isAway = true;
    await t.visit(3 * SECOND, HOUR);
    expect(t.companion.asked).toEqual([]);
    expect(t.companion.calls).toHaveLength(1);
    // Nothing was begun: the next opening asks.
    t.companion.isAway = false;
    await t.visit(3 * SECOND, 5 * MINUTE);
    expect(t.companion.started).toEqual([1]);
  });
});

describe('once it is disposed of', () => {
  it('an opening that wasn’t noted yet comes to nothing', async () => {
    const t = setup([1]);
    t.builds.open();
    await t.time.run(SECOND);
    t.builds.dispose();
    await t.time.run(10 * MINUTE);
    expect(t.companion.calls).toEqual([]);
  });

  it('a first question that is on its way begins nothing', async () => {
    const t = setup([1]);
    t.built(1, 2 * DAY);
    t.companion.tripMs = 2 * SECOND;
    await t.visit(2 * SECOND, 2 * MINUTE + SECOND);
    expect(t.companion.calls.map(({ what }) => what)).toEqual(['status 1']);
    t.builds.dispose();
    await t.time.run(10 * MINUTE);
    expect(t.companion.asked).toEqual([]);
    expect(t.indexes.plan.get()).toEqual([]);
  });
});

describe('once a day a server', () => {
  it.each([
    ['a 502', appError('COMPANION_UNAVAILABLE', 'search', { httpStatus: 502 })],
    ['a device that is offline', appError('DEVICE_OFFLINE', 'search')],
  ])('%s began nothing, and the next opening asks', async (_, error) => {
    const t = setup([1, 2]);
    t.companion.notReached = error;
    await t.visit(3 * SECOND, 10 * MINUTE);
    expect(t.companion.asked).toEqual(['ensure 1']);
    t.companion.notReached = undefined;
    await t.visit(3 * SECOND, 5 * MINUTE);
    expect(t.companion.started).toEqual([1, 2]);
  });

  it('a build whose answer is lost is the day’s', async () => {
    const t = setup([1]);
    t.companion.losesAnswers = true;
    await t.visit(3 * SECOND, 5 * MINUTE);
    expect(t.companion.started).toEqual([1]);
    expect(t.indexes.refOf(id(1))).toBeNull();
    t.companion.losesAnswers = false;
    await t.time.run(7 * HOUR);
    await t.visit(3 * SECOND, 5 * MINUTE);
    expect(t.companion.started).toEqual([1]);
    await t.time.run(DAY);
    await t.visit(3 * SECOND, 5 * MINUTE);
    expect(t.companion.started).toEqual([1, 1]);
  });

  it('one account of it a day, however often the section opens', async () => {
    const t = setup([1, 2, 3], { 2: 1, 3: 1 });
    for (let at = 0; at < 5; at += 1) await t.visit(3 * SECOND, 5 * MINUTE);
    expect(t.companion.started).toEqual([1]);
    // Those without an index first, then the oldest.
    for (let day = 0; day < 3; day += 1) {
      await t.time.run(DAY);
      await t.visit(3 * SECOND, 5 * MINUTE);
      await t.visit(3 * SECOND, 5 * MINUTE);
    }
    expect(t.companion.started).toEqual([1, 2, 3, 1]);
  });

  it('an index that Search or another account made today is the day’s', async () => {
    const t = setup([1, 2], { 2: 1 });
    t.built(2, 23 * HOUR);
    await t.visit(3 * SECOND, 5 * MINUTE);
    expect(t.companion.calls).toEqual([]);
    // Also when the one account that is chosen isn't that one.
    t.together.set(false);
    await t.visit(3 * SECOND, 5 * MINUTE);
    expect(t.companion.calls).toEqual([]);
  });

  it('accounts with the same lists are one: the other one’s turn comes first', async () => {
    const t = setup([1, 2, 3], { 2: 1, 3: 1 }, [[1, 2]]);
    t.built(1, 2 * DAY);
    t.built(3, 3 * DAY);
    // The second has none, and the first one's serves it.
    await t.visit(3 * SECOND, 5 * MINUTE);
    expect(t.companion.started).toEqual([3]);
  });

  it('a provider that refuses is asked once', async () => {
    const t = setup([1]);
    t.companion.refusals.set(1, 'PROVIDER_DOWN');
    await t.visit(3 * SECOND, 3 * MINUTE);
    await t.time.run(10 * MINUTE);
    await t.visit(3 * SECOND, 3 * MINUTE);
    expect(t.companion.started).toEqual([1]);
    await t.time.run(DAY);
    await t.visit(3 * SECOND, 3 * MINUTE);
    expect(t.companion.started).toEqual([1, 1]);
  });
});

describe('the other devices', () => {
  it('an index that one of them has built since counts, and this device knows it then', async () => {
    const t = setup([1]);
    t.built(1, 2 * DAY);
    t.companion.files.set(indexOf(1), t.time.clock.now() - 10 * HOUR);
    await t.visit(3 * SECOND, 3 * MINUTE);
    expect(t.companion.asked).toEqual([]);
    expect(t.indexes.refOf(id(1))?.builtAt).toBe(
      t.time.clock.now() - 10 * HOUR - 3 * MINUTE - 3 * SECOND,
    );
  });

  it('a server that one of them used has had its day here too, for as long as is left of it', async () => {
    const t = setup([1, 2, 3], { 2: 1 });
    t.companion.serverOf = (n) => (n === 3 ? 3 : 1);
    // Another device's section, for the second account; a film stopped it there.
    void t.companion.ensure({
      ...{ type: 'xtream', config: {}, secrets: { username: 'USER2', password: 'PASS2' } },
      onceADay: true,
    });
    await t.time.run(SECOND);
    void t.companion.cancel(indexOf(2));
    await t.time.run(HOUR);
    // The next server has its turn at once.
    await t.visit(3 * SECOND, 5 * MINUTE);
    expect(t.companion.started).toEqual([2, 3]);
    expect(t.companion.asked.filter((what) => what === 'ensure 1')).toHaveLength(1);
    // Not asked again while it lasts, and at once after it.
    await t.visit(3 * SECOND, 5 * MINUTE);
    expect(t.companion.asked.filter((what) => what === 'ensure 1')).toHaveLength(1);
    await t.time.run(23 * HOUR - 5 * MINUTE);
    await t.visit(3 * SECOND, 5 * MINUTE);
    expect(t.companion.started).toEqual([2, 3, 1]);
  });

  it('after a new start of the app too; what a person asks for in Search is never refused', async () => {
    const t = setup([1]);
    t.companion.serverOf = () => 1;
    await t.visit(3 * SECOND, 2 * MINUTE + 10 * SECOND);
    t.playback.set(PLAYING);
    await t.time.run(HOUR);
    expect(t.companion.asked).toEqual(['ensure 1', 'cancel 1']);
    t.playback.set(IDLE);
    t.builds.dispose();
    const next = t.again();
    next.open();
    await t.time.run(10 * MINUTE);
    expect(t.companion.started).toEqual([1]);
    expect(t.companion.onceADay).toEqual([1, 1]);
    t.indexes.follow([id(1)]);
    await t.time.run(2 * MINUTE);
    expect(t.companion.started).toEqual([1, 1]);
    expect(t.companion.onceADay).toEqual([1, 1]);
  });

  it('a server whose build runs for one of them is left alone, and another one isn’t', async () => {
    const t = setup([1, 2, 3], { 2: 1 });
    t.built(1, 2 * DAY);
    t.built(2, 3 * DAY);
    await t.visit(3 * SECOND, MINUTE);
    // Another device's, for the first account.
    t.companion.buildMs = 2 * MINUTE;
    void t.companion.ensure({
      type: 'xtream',
      config: {},
      secrets: { username: 'USER1', password: 'PASS1' },
    });
    await t.time.run(6 * MINUTE);
    expect(t.companion.started).toEqual([1, 3]);
  });

  it('a smart category that asks for builds keeps its place, and the sections’ turn comes after', async () => {
    const t = setup([1, 2]);
    t.indexes.follow([id(2)], { by: 'smart' });
    await t.visit(3 * SECOND, 10 * MINUTE);
    expect(t.companion.started).toEqual([2]);
    t.indexes.leave('smart');
    await t.time.run(5 * MINUTE);
    expect(t.companion.started).toEqual([2, 1]);
  });

  it('Search takes over: the build goes on for it, and isn’t asked for again', async () => {
    const t = setup([1, 2]);
    await t.visit(3 * SECOND, 2 * MINUTE + 10 * SECOND);
    t.indexes.follow([id(1), id(2)]);
    expect(t.phases()).toEqual(['waiting', 'waiting']);
    await t.time.run(5 * MINUTE);
    t.indexes.leave();
    await t.time.run(10 * MINUTE);
    expect(t.companion.started).toEqual([1, 2]);
  });
});
