// Which Live TV shows (US-67 AC7; ADR-0020 §4.1, §12.2; US-69 AC8), without a view: the accounts
// together, or the account in use's as before, its nickname under All accounts, and the change of
// one for the other while the screen is open.
import { writable } from '@salon/core/ports';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppContext, RouteParams } from '../../shell/types.ts';
import { manualClock } from '../player/test-support.tsx';
import { BACKUP, fakeAccounts, group, MONDAY, type FakeAccounts } from './grouped.test-support.ts';
import { createLiveHost, type LiveHost } from './live-host.ts';
import {
  cached,
  categories,
  channels,
  fakeCatalogue,
  type FakeCatalogue,
} from './test-support.tsx';
import type { HostShared } from './salon-part.ts';
import type { LiveAccount } from './types.ts';

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const hosts: LiveHost[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.dispose();
});

interface Setup {
  readonly host: LiveHost;
  readonly shared: HostShared;
  readonly catalogue: FakeCatalogue;
}

async function setup(
  accounts: FakeAccounts | undefined,
  options: { readonly params?: RouteParams; readonly saved?: unknown; readonly lists?: null } = {},
): Promise<Setup> {
  const catalogue = fakeCatalogue();
  catalogue.categories.mockResolvedValue(cached(categories(3)));
  catalogue.items.mockResolvedValue(cached(channels(2)));
  accounts?.lists.rail.mockResolvedValue({
    groups: [group('News', 1, [MONDAY, BACKUP]), group('Sports', 2, [MONDAY, BACKUP])],
    notes: [],
  });
  accounts?.lists.channels.mockResolvedValue({ rows: [], notes: [] });
  const shared: HostShared = {
    session: { active: writable<LiveAccount | null>(MONDAY) },
    player: { play: () => true, lastChannel: () => null },
    visit: null,
    salon: null,
    chosen: null,
    lists: accounts === undefined || options.lists === null ? null : accounts.lists,
    ...(accounts === undefined ? {} : { accounts: accounts.live }),
  };
  const ctx = {
    clock: manualClock(),
    ui: { mode: writable('desktop') },
    services: { catalogue },
    navigation: { navigate: () => true, back: () => true },
    ...(accounts === undefined ? {} : { accounts: accounts.pages }),
  } as unknown as AppContext;
  const host = createLiveHost(ctx, shared, options.params ?? {});
  if (options.saved !== undefined) host.restore?.(options.saved);
  hosts.push(host);
  await flush();
  return { host, shared, catalogue };
}

const selected = (host: LiveHost): string | undefined => host.live.get().model.selected.get()?.name;

describe('which Live TV', () => {
  it('one saved account: its own, as before, with no line', async () => {
    const { host } = await setup(undefined);
    expect(host.live.get().s).toBe('one');
    expect(host.from.get()).toBeNull();
  });

  it('All accounts and grouped: together, and nothing says one account', async () => {
    const { host, catalogue } = await setup(fakeAccounts());
    expect(host.live.get().s).toBe('grouped');
    expect(host.from.get()).toBeNull();
    // The account in use's list is not read by itself.
    expect(catalogue.categories).not.toHaveBeenCalled();
  });

  it('the setting off, or one account only taking part: the account in use’s, named; one chosen: no line', async () => {
    const accounts = fakeAccounts([MONDAY, BACKUP], { grouped: false });
    const { host } = await setup(accounts);
    expect(host.live.get().s).toBe('one');
    expect(host.from.get()).toBe('Trial Monday');
    accounts.view.set('one');
    expect(host.from.get()).toBeNull();
    accounts.view.set('all');
    // The other account is removed: as before several.
    accounts.saved.set(accounts.saved.get().slice(0, 1));
    expect(host.from.get()).toBeNull();
  });

  it('the lists didn’t load: the account in use’s, named', async () => {
    const { host } = await setup(fakeAccounts(), { lists: null });
    expect(host.live.get().s).toBe('one');
    expect(host.from.get()).toBe('Trial Monday');
  });
});

describe('while the screen is open', () => {
  it('an account that leaves changes it in place, and back', async () => {
    const accounts = fakeAccounts([MONDAY, BACKUP]);
    const { host } = await setup(accounts);
    const first = host.live.get().model;
    accounts.grouped.set(false);
    expect(host.live.get().s).toBe('one');
    expect(host.from.get()).toBe('Trial Monday');
    await flush();
    expect(selected(host)).toBe('Category 1');
    // The first one reads nothing any more.
    accounts.lists.change({ what: 'rail' });
    expect(accounts.lists.rail).toHaveBeenCalledTimes(1);
    accounts.grouped.set(true);
    expect(host.live.get().s).toBe('grouped');
    expect(host.live.get().model).not.toBe(first);
    expect(accounts.lists.rail).toHaveBeenCalledTimes(2);
  });
});

describe('a route that names an account (§12.2)', () => {
  it('alone, the account in use opens its own category, and no other account’s', async () => {
    const accounts = fakeAccounts([MONDAY, BACKUP], { grouped: false });
    const own = await setup(accounts, { params: { catId: '101', acc: MONDAY.id } });
    expect(selected(own.host)).toBe('Category 2');
    // Another provider's 101 is another category.
    const others = await setup(accounts, { params: { catId: '101', acc: BACKUP.id } });
    expect(selected(others.host)).toBe('Category 1');
  });
});

describe('Back', () => {
  it('gives back the entry, to the same kind of Live TV only', async () => {
    const first = await setup(fakeAccounts());
    const { model } = first.host.live.get();
    model.select('en sports');
    const place = first.host.snapshot?.();
    const again = await setup(fakeAccounts(), { saved: place });
    expect(selected(again.host)).toBe('Sports');
    const alone = await setup(fakeAccounts([MONDAY, BACKUP], { grouped: false }), { saved: place });
    expect(selected(alone.host)).toBe('Category 1');
  });
});
