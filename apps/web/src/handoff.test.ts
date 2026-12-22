// The TV's side of the handoff in the composition root (US-05a; ADR-0012; CORE-17 open point 5):
// when Receive from my phone shows, the QR code's origin, the receiver from its lazy chunk, and
// what Keep does after the browser deleted Salon's data. Fakes only: placeholder origins, no
// credential.
import type { AccountServices, AccountView, AppLogger, KeptAccounts } from '@salon/core/app';
import type { AccountChange, WelcomeProblem } from '@salon/ui';
import { appError } from '@salon/core/domain';
import { writable, type ServerCapabilities } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import { handoffParts, keepingAfterLoss, matchable, type HandoffAccounts } from './handoff.ts';

const CAPABILITIES: ServerCapabilities = {
  apiVersion: 1,
  buildId: 'test',
  serverTime: 0,
  features: {
    handoff: true,
    searchIndex: false,
    relay: false,
    sync: false,
    catalogueCache: false,
    qaSink: false,
  },
  appOrigins: { lan: 'http://lan.example:8080', tailnet: 'http://salon.tailnet.example' },
};

const PATHS = { form: '/accounts/new', welcome: '/welcome', accounts: '/accounts' };

const view = (n: number) => ({ id: `id-${String(n)}` }) as unknown as AccountView;

function fakeAccounts(problem: WelcomeProblem | null, saved: number) {
  const list = writable<readonly AccountView[]>(Array.from({ length: saved }, (_, i) => view(i)));
  const kept: KeptAccounts = { kept: [], opened: null, openError: null };
  const keepAll = vi.fn(() => Promise.resolve(kept));
  const removeAll = vi.fn((): Promise<AccountChange> => {
    list.set([]);
    return Promise.resolve({ kind: 'done' });
  });
  const services = {
    session: { accounts: list },
    accounts: {
      draft: vi.fn(),
      validate: vi.fn(),
      keepAll,
    },
    account: () => undefined,
  } as unknown as AccountServices;
  const accounts: HandoffAccounts = {
    services,
    secrets: { get: () => Promise.resolve(undefined) } as unknown as HandoffAccounts['secrets'],
    session: {
      problem: writable(problem),
      saved: { removeAll } as unknown as HandoffAccounts['session']['saved'],
    },
  };
  return { accounts, keepAll, removeAll, list };
}

function partsWith(capabilities: ServerCapabilities | null, accounts?: HandoffAccounts) {
  const store = writable<ServerCapabilities | null>(capabilities);
  const send = vi.fn(() => new Promise<never>(() => undefined));
  const parts = handoffParts({
    companion: { capabilities: store },
    http: { kind: 'fetch', canSetRestrictedHeaders: false, send },
    baseUrl: '/api/v1',
    accounts,
    clock: { now: () => 0, monotonic: () => 0, after: () => () => undefined },
    log: {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    } as unknown as AppLogger,
  });
  return { parts, store, send };
}

describe('when Receive from my phone shows (US-05 AC7)', () => {
  it('only while the companion offers the handoff and accounts can be saved here', () => {
    const { accounts } = fakeAccounts(null, 1);
    const { parts, store } = partsWith(null, accounts);
    expect(parts.entry.available.get()).toBe(false);
    store.set(CAPABILITIES);
    expect(parts.entry.available.get()).toBe(true);
    expect(parts.formEntry.available.get()).toBe(true);
    store.set({ ...CAPABILITIES, features: { ...CAPABILITIES.features, handoff: false } });
    expect(parts.entry.available.get()).toBe(false);
    expect(partsWith(CAPABILITIES).parts.entry.available.get()).toBe(false);
  });

  it('opens S04 from its route, or from the form’s', () => {
    const { parts } = partsWith(null);
    expect(parts.entry.path).toBe('/receive');
    expect(parts.formEntry.path).toBe('/receive?from=form');
  });

  it('gives the QR code the tailnet origin, none without one', () => {
    const { parts, store } = partsWith(CAPABILITIES);
    const deps = parts.deps(PATHS);
    expect(deps.tailnet.get()).toBe('http://salon.tailnet.example');
    expect(deps.form).toBe('/accounts/new');
    store.set({ ...CAPABILITIES, appOrigins: {} });
    expect(deps.tailnet.get()).toBeNull();
  });
});

describe('the receiver', () => {
  it('comes from the lazy chunk and asks the companion for a code at once', async () => {
    const { accounts } = fakeAccounts(null, 0);
    const { parts, send } = partsWith(CAPABILITIES, accounts);
    const receiver = await parts.deps(PATHS).receive();
    expect(receiver.state.get().phase).toBe('opening');
    await vi.waitFor(() => {
      expect(send).toHaveBeenCalled();
    });
    receiver.dispose();
  });

  it('isn’t made without saved accounts', async () => {
    const { parts } = partsWith(CAPABILITIES);
    await expect(parts.deps(PATHS).receive()).rejects.toThrow('COMPANION_UNAVAILABLE');
  });
});

describe('after the browser deleted Salon’s data (CORE-17 open point 5)', () => {
  it('matches no received account with the leftovers', () => {
    const lost = fakeAccounts('storage-lost', 2);
    expect(matchable(lost.accounts).accounts.get()).toEqual([]);
    const fine = fakeAccounts(null, 2);
    expect(matchable(fine.accounts).accounts.get()).toHaveLength(2);
  });

  it('removes the leftovers before Keep, as the form’s save does', async () => {
    const lost = fakeAccounts('storage-lost', 2);
    await keepingAfterLoss(lost.accounts)([]);
    expect(lost.removeAll).toHaveBeenCalledTimes(1);
    expect(lost.keepAll).toHaveBeenCalledTimes(1);
    const fine = fakeAccounts(null, 2);
    await keepingAfterLoss(fine.accounts)([]);
    expect(fine.removeAll).not.toHaveBeenCalled();
    expect(fine.keepAll).toHaveBeenCalledTimes(1);
  });

  it('keeps nothing when the leftovers can’t be removed, saying why on every row', async () => {
    const lost = fakeAccounts('storage-lost', 1);
    const error = appError('STORAGE_FULL', 'remove-all-accounts');
    lost.removeAll.mockResolvedValue({ kind: 'failed', error });
    const chosen = [{ draft: {}, status: {}, nickname: 'Phone 1' }] as unknown as Parameters<
      ReturnType<typeof keepingAfterLoss>
    >[0];
    const result = await keepingAfterLoss(lost.accounts)(chosen);
    expect(result.kept).toEqual([{ ok: false, error }]);
    expect(lost.keepAll).not.toHaveBeenCalled();
    expect(result.opened).toBeNull();
  });
});
