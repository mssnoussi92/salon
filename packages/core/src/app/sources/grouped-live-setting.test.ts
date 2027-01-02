// "Live TV from every account" (CORE-19d; ADR-0020 §4.1, §9.8): G1, G13, and whose lists Live TV
// shows. Over AccountsView, a fake session and a real salon-library. Placeholders only (AGENTS.md
// rule 2).
import { describe, expect, it } from 'vitest';
import { failureOf, NOW, RecordingLogger } from '../../data/catalogue.test-support.ts';
import { fail } from '../../domain/index.ts';
import type { Db } from '../../ports/index.ts';
import { LIBRARY_STORES } from '../library/library-db.ts';
import { openTestLibrary } from '../library/library.test-support.ts';
import {
  EXPIRED,
  fakeSession,
  LATER,
  logged,
  type FakeSession,
} from './accounts-view.test-support.ts';
import { createAccountsView } from './accounts-view.ts';
import { createGroupedLiveSetting } from './grouped-live-setting.ts';
import { GROUPED_LIVE_SETTING } from './limits.ts';
import type { GroupedLiveSetting } from './types.ts';

interface Setup {
  /** How many accounts are saved; the first is in use. Default 3. */
  readonly accounts?: number;
  /** The device's record, stored before the page starts. */
  readonly stored?: unknown;
  readonly db?: (db: Db) => Db;
}

async function setup({ accounts = 3, stored, db }: Setup = {}) {
  const library = await openTestLibrary();
  if (stored !== undefined) {
    await library.db.put(LIBRARY_STORES.settings, { key: GROUPED_LIVE_SETTING, value: stored });
  }
  const session = fakeSession();
  session.save(Array.from({ length: accounts }, (_, i) => ({ n: i + 1 })));
  const view = createAccountsView({
    session,
    account: (id) => session.records.get(id),
    db: library.db,
    clock: library.clock,
    log: library.log,
  });
  const log = new RecordingLogger();
  const live = createGroupedLiveSetting({
    view,
    accounts: session.accounts,
    db: db?.(library.db) ?? library.db,
    clock: library.clock,
    log,
  });
  return { library, session, view, log, live };
}

/** Whose lists Live TV shows, as `all`, the account's number or `none`. */
function shownBy(live: GroupedLiveSetting, session: FakeSession): string {
  const shows = live.shows.get();
  if (shows === null || shows === 'all') return shows ?? 'none';
  return String([1, 2, 3].find((n) => session.id(n) === shows));
}

describe('when Live TV is grouped (ADR-0020 §4.1)', () => {
  it('G1: enabled under the view all, with the setting on and two accounts or more taking part', async () => {
    const { session, view, live } = await setup();
    const seen: boolean[] = [];
    live.enabled.subscribe((on) => seen.push(on));
    expect(live.enabled.get()).toBe(true);
    await view.setView('one');
    await view.setView('all');
    await live.setSetting(false);
    await live.setSetting(true);
    // Two of the three accounts out: the one left is alone.
    session.answer(2, EXPIRED);
    session.answer(3, EXPIRED);
    expect(seen).toEqual([false, true, false, true, false]);
  });

  it('the account in use has ended and one other is left: that one’s, whatever the setting; not with the last one gone', async () => {
    const { session, live } = await setup();
    await live.setSetting(false);
    session.answer(1, EXPIRED);
    // Two are left, and the household asked for the account in use's alone.
    expect(live.enabled.get()).toBe(false);
    session.answer(3, EXPIRED);
    expect([live.enabled.get(), shownBy(live, session)]).toEqual([true, 'all']);
    session.answer(2, EXPIRED);
    expect([live.enabled.get(), shownBy(live, session)]).toEqual([false, '1']);
  });

  it('G1: with one saved account it is never enabled, whatever the setting', async () => {
    const { live } = await setup({ accounts: 1 });
    expect(live.setting.get()).toBe(true);
    expect(live.enabled.get()).toBe(false);
  });
});

describe('whose lists it shows (ADR-0020 §9.8: the focus memory belongs to one of them)', () => {
  it('`all` while grouped, else the account in use; it moves only when the lists do', async () => {
    const { session, view, live } = await setup();
    const seen: string[] = [];
    live.shows.subscribe(() => seen.push(shownBy(live, session)));
    expect(shownBy(live, session)).toBe('all');
    // Still every account: another one in use, one that is out, a check that changed nothing.
    await session.activate(session.id(2));
    session.answer(3, EXPIRED);
    session.answer(3, LATER);
    expect(seen).toEqual([]);

    await view.setView('one');
    await session.activate(session.id(3));
    await view.setView('all');
    await live.setSetting(false);
    session.save([]);
    expect(seen).toEqual(['2', '3', 'all', '3', 'none']);
  });
});

describe('its setting on the device (US-66 AC2, US-67 AC7)', () => {
  it('G13: setSetting applies at once and stores the Setting record, which load reads', async () => {
    const { library, live } = await setup();
    const saved = live.setSetting(false);
    expect(live.setting.get()).toBe(false);
    await saved;
    expect(await library.db.get(LIBRARY_STORES.settings, GROUPED_LIVE_SETTING)).toEqual({
      key: 'live.allAccounts',
      value: false,
      updatedAt: NOW,
    });

    const seeded = await setup({ stored: false });
    expect(seeded.live.setting.get()).toBe(true);
    await seeded.live.load();
    expect(seeded.live.setting.get()).toBe(false);
  });

  it('load reads the record again after an import, also once a choice was made (US-41)', async () => {
    const { library, live } = await setup();
    await live.setSetting(false);
    await library.db.put(LIBRARY_STORES.settings, {
      key: GROUPED_LIVE_SETTING,
      value: true,
      updatedAt: NOW,
    });
    await live.load();
    expect(live.setting.get()).toBe(true);
  });

  it('G13: a failed write puts the stored value back and rejects; a newer choice stays', async () => {
    const refused: (() => void)[] = [];
    const { live, log, session } = await setup({
      db: (db): Db => ({
        ...db,
        put: () =>
          new Promise((_, reject) => {
            refused.push(() => reject(fail('STORAGE_FULL', 'save-settings')));
          }),
      }),
    });
    const older = failureOf(live.setSetting(false));
    const newer = failureOf(live.setSetting(false));
    refused[0]?.();
    expect(await older).toMatchObject({ code: 'STORAGE_FULL', op: 'save-settings' });
    expect(live.setting.get()).toBe(false);
    refused[1]?.();
    await newer;
    expect(live.setting.get()).toBe(true);
    // P1: a code, never an account.
    expect(log.lines.map(({ fields }) => fields)).toEqual([
      { code: 'STORAGE_FULL' },
      { code: 'STORAGE_FULL' },
    ]);
    expect(logged(log)).not.toContain(session.id(1));
  });

  it('load: a choice made meanwhile wins; an odd value and a failed read leave it on', async () => {
    const { live } = await setup({ stored: false });
    const loading = live.load();
    await live.setSetting(true);
    await loading;
    expect(live.setting.get()).toBe(true);

    const odd = await setup({ stored: 'no' });
    await odd.live.load();
    expect(odd.live.setting.get()).toBe(true);

    const broken = await setup({
      db: (db): Db => ({ ...db, get: () => Promise.reject(fail('STORAGE_LOST', 'load-library')) }),
    });
    await broken.live.load();
    expect(broken.live.setting.get()).toBe(true);
    expect(broken.log.lines.map(({ fields }) => fields)).toEqual([{ code: 'STORAGE_LOST' }]);
  });
});
