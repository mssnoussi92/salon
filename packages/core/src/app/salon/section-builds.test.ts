// Who starts the preparation of an index when Movies or Series opens (US-72 PR 6c; OD-30 item 2;
// ADR-0024 §6), over the search's real service and its fake companion
// (../search/account-indexes.test-support.ts). Invented accounts only.
import { describe, expect, it } from 'vitest';
import type { AccountId, SourceKey } from '../../domain/index.ts';
import { derived, writable, type ServerCapabilities } from '../../ports/index.ts';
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
  const builds = createSectionBuilds({
    accounts: t.accounts,
    account: t.account,
    view: { together, takingPart: derived([t.accounts], ([all]) => all.map((one) => one.id)) },
    indexes: t.indexes,
    capabilities: t.capabilities,
    playback: t.playback,
    haveSameLists: (a: AccountId, b: AccountId) =>
      same.some(([one, other]) => [a, b].includes(id(one)) && [a, b].includes(id(other))),
    clock: t.time.clock,
    log: t.log,
  });
  /** The section is opened, stays for `ms`, and is left. */
  async function visit(ms: number): Promise<void> {
    const leave = builds.open();
    await t.time.run(ms);
    leave();
  }
  return {
    ...t,
    builds,
    together,
    visit,
    built(n: number, msAgo: number): void {
      t.built(n, msAgo);
      move();
    },
  };
}

describe('opening Movies or Series', () => {
  it('asks for one index after another once it has stayed 2 s, the account in use first', async () => {
    const t = setup([1, 2]);
    await t.visit(1_900);
    expect(t.companion.calls).toEqual([]);
    await t.visit(3 * MINUTE);
    expect(t.companion.started).toEqual([1, 2]);
    expect(t.companion.mostAtOnce).toBe(1);
    expect(t.indexes.refOf(id(2))).not.toBeNull();
  });

  it('left, it asks for nothing more, and the build that runs goes on', async () => {
    const t = setup([1, 2]);
    await t.visit(5 * SECOND);
    await t.time.run(5 * MINUTE);
    expect(t.companion.started).toEqual([1]);
    expect(t.companion.asked).toEqual(['ensure 1']);
    expect(t.companion.files.has(indexOf(1))).toBe(true);
  });

  it('asks nothing beside something that plays, and what starts stops the build', async () => {
    const t = setup([1, 2]);
    t.playback.set(PLAYING);
    await t.visit(MINUTE);
    expect(t.companion.calls).toEqual([]);
    t.playback.set(IDLE);
    const leave = t.builds.open();
    await t.time.run(10 * SECOND);
    t.playback.set(PLAYING);
    await t.time.run(MINUTE);
    expect(t.companion.asked).toEqual(['ensure 1', 'cancel 1']);
    // Not taken up again that day: the other server has its turn.
    t.playback.set(IDLE);
    await t.time.run(10 * MINUTE);
    leave();
    expect(t.companion.asked).toEqual(['ensure 1', 'cancel 1']);
    await t.visit(10 * MINUTE);
    expect(t.companion.started).toEqual([1, 2]);
  });

  it('asks nothing of a companion that can’t answer Salon’s questions, or that is away', async () => {
    const t = setup([1]);
    t.capabilities.set(SEARCHES);
    await t.visit(MINUTE);
    expect(t.companion.calls).toEqual([]);
    t.capabilities.set(SALON);
    t.built(1, 2 * DAY);
    t.companion.isAway = true;
    await t.visit(MINUTE);
    expect(t.companion.asked).toEqual([]);
    // Nothing was begun: the next visit asks.
    t.companion.isAway = false;
    await t.visit(2 * MINUTE);
    expect(t.companion.started).toEqual([1]);
  });
});

describe('once a day a server', () => {
  it('one account of it a day, however often the section opens', async () => {
    const t = setup([1, 2, 3], { 2: 1, 3: 1 });
    for (let at = 0; at < 5; at += 1) await t.visit(5 * MINUTE);
    expect(t.companion.started).toEqual([1]);
    // Those without an index first, then the oldest.
    for (let day = 0; day < 3; day += 1) {
      await t.time.run(DAY);
      await t.visit(5 * MINUTE);
      await t.visit(5 * MINUTE);
    }
    expect(t.companion.started).toEqual([1, 2, 3, 1]);
  });

  it('an index that Search or another account made today is the day’s', async () => {
    const t = setup([1, 2], { 2: 1 });
    t.built(2, 23 * HOUR);
    await t.visit(5 * MINUTE);
    expect(t.companion.calls).toEqual([]);
    // Also when the one account that is chosen isn't that one.
    t.together.set(false);
    await t.visit(5 * MINUTE);
    expect(t.companion.calls).toEqual([]);
  });

  it('accounts with the same lists are one: the other one’s turn comes first', async () => {
    const t = setup([1, 2, 3], { 2: 1, 3: 1 }, [[1, 2]]);
    t.built(1, 2 * DAY);
    t.built(3, 3 * DAY);
    // The second has none, and the first one's serves it.
    await t.visit(5 * MINUTE);
    expect(t.companion.started).toEqual([3]);
  });

  it('a provider that refuses is asked once', async () => {
    const t = setup([1]);
    t.companion.refusals.set(1, 'PROVIDER_DOWN');
    await t.visit(MINUTE);
    await t.time.run(10 * MINUTE);
    await t.visit(MINUTE);
    expect(t.companion.started).toEqual([1]);
    await t.time.run(DAY);
    await t.visit(MINUTE);
    expect(t.companion.started).toEqual([1, 1]);
  });
});

describe('the other devices', () => {
  it('an index that one of them has built since counts, and this device knows it then', async () => {
    const t = setup([1]);
    t.built(1, 2 * DAY);
    t.companion.files.set(indexOf(1), t.time.clock.now() - 10 * HOUR);
    await t.visit(MINUTE);
    expect(t.companion.asked).toEqual([]);
    expect(t.indexes.refOf(id(1))?.builtAt).toBe(t.time.clock.now() - 10 * HOUR - MINUTE);
  });

  it('a server whose build runs for one of them is left alone, and another one isn’t', async () => {
    const t = setup([1, 2, 3], { 2: 1 });
    t.built(1, 2 * DAY);
    t.built(2, 3 * DAY);
    // Another device's, for the first account.
    void t.companion.ensure({
      type: 'xtream',
      config: {},
      secrets: { username: 'USER1', password: 'PASS1' },
    });
    await t.time.run(SECOND);
    await t.visit(5 * MINUTE);
    expect(t.companion.started).toEqual([1, 3]);
  });

  it('a smart category that asks for builds keeps its place', async () => {
    const t = setup([1, 2]);
    t.indexes.follow([id(2)], { by: 'smart' });
    await t.visit(30 * SECOND);
    expect(t.phases()).toEqual(['running']);
    expect(t.companion.started).toEqual([2]);
  });
});
