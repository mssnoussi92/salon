// The handoff in the composition root, both sides (ADR-0012; CORE-17 open point 5): when Receive
// from my phone (US-05a) and Send to TV (US-05b) show, the QR code's origin, the one HandoffService
// from its lazy chunk, S05's new account through the login's tools, and what Keep does after the
// browser deleted Salon's data. Fakes only: placeholder origins, no real credential.
import type { AccountServices, AccountView, AppLogger, KeptAccounts } from '@salon/core/app';
import type { AccountChange, WelcomeProblem } from '@salon/ui';
import { accountIdFromBytes, appError } from '@salon/core/domain';
import { writable, type ServerCapabilities } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  handoffParts,
  keepingAfterLoss,
  keepsNone,
  matchable,
  opensSend,
  type HandoffAccounts,
  type ServerWay,
} from './handoff.ts';

/** 2026-12-10, noon UTC. */
const NOW = Date.UTC(2026, 11, 10, 12);

const CAPABILITIES: ServerCapabilities = {
  apiVersion: 1,
  buildId: 'test',
  serverTime: 0,
  features: {
    handoff: true,
    searchIndex: false,
    titles: false,
    salonTitles: false,
    titleOrigins: false,
    people: false,
    relay: false,
    sync: false,
    catalogueCache: false,
    qaSink: false,
  },
  appOrigins: { lan: 'http://lan.example:8080', tailnet: 'http://salon.tailnet.example' },
};

const WITHOUT_HANDOFF: ServerCapabilities = {
  ...CAPABILITIES,
  features: { ...CAPABILITIES.features, handoff: false },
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
  const draft = vi.fn(() => ({
    ok: true as const,
    value: { sourceType: 'xtream', config: {}, secrets: { username: 'USER', password: 'PASS' } },
  }));
  const pasteReader = vi.fn(() => Promise.resolve(() => null));
  const cleanServer = vi.fn((text: string) => ({
    ok: true as const,
    server: text,
    changes: [],
    https: false,
  }));
  const services = {
    session: { accounts: list },
    accounts: {
      draft,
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
      pasteReader,
      cleanServer,
    },
  };
  return { accounts, keepAll, removeAll, list, draft, pasteReader, cleanServer };
}

function partsWith(
  capabilities: ServerCapabilities | null,
  accounts?: HandoffAccounts,
  server?: ServerWay,
) {
  const store = writable<ServerCapabilities | null>(capabilities);
  const send = vi.fn(() => new Promise<never>(() => undefined));
  const parts = handoffParts({
    companion: { capabilities: store },
    http: { kind: 'fetch', canSetRestrictedHeaders: false, send },
    baseUrl: '/api/v1',
    accounts,
    ...(server === undefined ? {} : { server }),
    clock: { now: () => NOW, monotonic: () => 0, after: () => () => undefined },
    log: {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    } as unknown as AppLogger,
  });
  return { parts, store, send };
}

/** Send to TV's parts: there whenever the browser keeps accounts. */
function sendOf(parts: ReturnType<typeof handoffParts>) {
  if (parts.send === null) throw new Error('no Send to TV');
  return parts.send;
}

afterEach(() => vi.unstubAllEnvs());

describe('when Receive from my phone shows (US-05 AC7)', () => {
  it('only while the companion offers the handoff and accounts can be saved here', () => {
    const { accounts } = fakeAccounts(null, 1);
    const { parts, store } = partsWith(null, accounts);
    expect(parts.entry.available.get()).toBe(false);
    store.set(CAPABILITIES);
    expect(parts.entry.available.get()).toBe(true);
    expect(parts.formEntry.available.get()).toBe(true);
    store.set(WITHOUT_HANDOFF);
    expect(parts.entry.available.get()).toBe(false);
    expect(partsWith(CAPABILITIES).parts.entry.available.get()).toBe(false);
  });

  it('opens S04 from its route, or from the form’s', () => {
    const { parts } = partsWith(null);
    expect(parts.entry.path).toBe('/receive');
    expect(parts.formEntry.path).toBe('/receive?from=form');
  });

  it('the Android app without a server: Receive leads to where its address is typed (AND-03)', () => {
    vi.stubEnv('SALON_ANDROID', '1');
    const way = (known: boolean) => ({ path: '/settings/server', known, silent: writable(false) });
    const { accounts } = fakeAccounts(null, 1);
    const none = partsWith(null, accounts, way(false)).parts;
    expect([none.entry, none.formEntry].map((e) => [e.available.get(), e.path])).toEqual([
      [true, '/settings/server'],
      [true, '/settings/server'],
    ]);
    // S04 itself asks for the handoff, never for the way to the address.
    expect(none.deps(PATHS).available.get()).toBe(false);

    const silence = way(true);
    const { parts, store } = partsWith(null, accounts, silence);
    expect(parts.entry.available.get()).toBe(false);
    silence.silent.set(true);
    expect([parts.entry.available.get(), parts.entry.path]).toEqual([true, '/settings/server']);
    silence.silent.set(false);
    store.set(CAPABILITIES);
    expect([parts.entry.path, parts.formEntry.path]).toEqual(['/receive', '/receive?from=form']);
    store.set(WITHOUT_HANDOFF);
    expect(parts.entry.available.get()).toBe(false);

    // Nothing can be saved here: nothing to receive.
    expect(partsWith(null, undefined, way(false)).parts.entry.available.get()).toBe(false);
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

describe('when Send to TV shows (US-05b; ADR-0012 §11)', () => {
  it('from the same capabilities as Receive: unknown until the answer is in, yes only with the handoff', () => {
    const { accounts } = fakeAccounts(null, 1);
    const { parts, store } = partsWith(null, accounts);
    const send = sendOf(parts);
    expect(send.deps.available.get()).toBe('unknown');
    expect(send.entry.shown.get()).toBe(false);
    store.set(CAPABILITIES);
    expect(send.deps.available.get()).toBe('yes');
    expect(send.entry.shown.get()).toBe(true);
    expect(parts.entry.available.get()).toBe(true);
    // A companion that stops offering it: hidden on both sides at once.
    store.set(WITHOUT_HANDOFF);
    expect(send.entry.shown.get()).toBe(false);
    expect(parts.entry.available.get()).toBe(false);
    expect(send.deps.available.get()).toBe('unknown');
    parts.answered();
    expect(send.deps.available.get()).toBe('no');
  });

  it('v0.1’s 404 (capabilities stay null): no once the answer is in', () => {
    const { accounts } = fakeAccounts(null, 1);
    const { parts } = partsWith(null, accounts);
    parts.answered();
    expect(sendOf(parts).deps.available.get()).toBe('no');
    expect(sendOf(parts).entry.shown.get()).toBe(false);
  });

  it('isn’t there when the browser keeps no account (the page session)', () => {
    expect(partsWith(CAPABILITIES).parts.send).toBeNull();
  });

  it('the route: an account’s random ID, never a credential; Accounts and Welcome to go back to', () => {
    const { accounts } = fakeAccounts(null, 1);
    const send = sendOf(partsWith(CAPABILITIES, accounts).parts);
    const id = accountIdFromBytes(new Uint8Array(16).fill(7));
    expect(send.entry.path()).toBe('/send');
    expect(send.entry.path(id)).toBe(`/send?id=${id}`);
    expect(send.deps.manage).toBe('/accounts');
    expect(send.deps.welcome).toBe('/welcome');
  });

  it('a load reads `#/send` and `#/send?…` only (the TV’s QR code)', () => {
    expect(opensSend('#/send')).toBe(true);
    expect(opensSend('#/send?code=482913')).toBe(true);
    expect(opensSend('#/sendx')).toBe(false);
    expect(opensSend('#/accounts')).toBe(false);
    expect(opensSend('')).toBe(false);
  });

  it('a new account: the account service’s draft, the login’s paste and clean-up, the login’s nickname', () => {
    const { accounts, draft, pasteReader, cleanServer } = fakeAccounts(null, 0);
    const { form } = sendOf(partsWith(CAPABILITIES, accounts).parts).deps;
    const fields = { server: 'http://provider.example:8080', username: 'USER', password: 'PASS' };
    expect(form.draft(fields).ok).toBe(true);
    expect(draft).toHaveBeenCalledWith('xtream', {
      baseUrl: 'http://provider.example:8080',
      username: 'USER',
      password: 'PASS',
    });
    void form.pasteReader();
    expect(pasteReader).toHaveBeenCalledOnce();
    form.cleanServer('provider.example:8080');
    expect(cleanServer).toHaveBeenCalledWith('provider.example:8080');
    // The host partly hidden and the date: never a user name.
    expect(form.nickname('http://provider.example:8080')).toMatch(/^pro•+.* 2026-12-10$/);
  });
});

describe('the page’s one HandoffService', () => {
  it('the receiver comes from the lazy chunk and asks the companion for a code at once', async () => {
    const { accounts } = fakeAccounts(null, 0);
    const { parts, send } = partsWith(CAPABILITIES, accounts);
    const receiver = await parts.deps(PATHS).receive();
    expect(receiver.state.get().phase).toBe('opening');
    await vi.waitFor(() => {
      expect(send).toHaveBeenCalled();
    });
    receiver.dispose();
  });

  it('the receiver isn’t made without saved accounts', async () => {
    const { parts } = partsWith(CAPABILITIES);
    await expect(parts.deps(PATHS).receive()).rejects.toThrow('COMPANION_UNAVAILABLE');
  });

  it('S05’s sender is the same service, made once, whichever side asked first', async () => {
    const { accounts } = fakeAccounts(null, 0);
    const { parts } = partsWith(CAPABILITIES, accounts);
    const sender = await sendOf(parts).deps.sender();
    expect(typeof sender.send).toBe('function');
    expect(typeof sender.sendNew).toBe('function');
    expect(await sendOf(parts).deps.sender()).toBe(sender);
    const receiver = await parts.deps(PATHS).receive();
    expect(typeof (sender as unknown as { receive: unknown }).receive).toBe('function');
    receiver.dispose();
  });
});

describe('after the browser deleted Salon’s data (CORE-17 open point 5)', () => {
  it('matches no received account with the leftovers', () => {
    const lost = fakeAccounts('storage-lost', 2);
    expect(matchable(lost.accounts).accounts.get()).toEqual([]);
    const fine = fakeAccounts(null, 2);
    expect(matchable(fine.accounts).accounts.get()).toHaveLength(2);
  });

  it('is never a TV without any account: the accounts received wait for Keep (ADR-0012 §8.1)', () => {
    expect(keepsNone(fakeAccounts(null, 0).accounts)).toBe(true);
    expect(keepsNone(fakeAccounts(null, 1).accounts)).toBe(false);
    expect(keepsNone(fakeAccounts('storage-lost', 2).accounts)).toBe(false);
    expect(keepsNone(fakeAccounts('storage-lost', 0).accounts)).toBe(false);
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
