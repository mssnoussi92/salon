// The phone-to-TV login's slot in the root (US-05b; ./handoff.ts): the companion's answer turns
// Send to TV on or keeps it hidden, the new account's fields go through the account service's
// draft, the nickname is the login's, and the HandoffService comes from its lazy chunk once.
// Stand-ins for the services; placeholders only.
import type { AccountView, HandoffService } from '@salon/core/app';
import { accountIdFromBytes } from '@salon/core/domain';
import { writable, type ServerCapabilities } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import { createHandoffSlot, type HandoffSlotDeps } from './handoff.ts';

/** 2026-12-10, noon UTC. */
const NOW = Date.UTC(2026, 11, 10, 12);

const capabilities = (handoff: boolean): ServerCapabilities => ({
  apiVersion: 1,
  buildId: '20261219-0900-abc1234',
  serverTime: NOW,
  features: {
    handoff,
    searchIndex: false,
    relay: false,
    sync: false,
    catalogueCache: false,
    qaSink: false,
  },
  appOrigins: {},
});

function slotDeps() {
  const draft = vi.fn(() => ({
    ok: true as const,
    value: { sourceType: 'xtream', config: {}, secrets: { username: 'USER', password: 'PASS' } },
  }));
  const parsePaste = vi.fn(() => null);
  const cleanServer = vi.fn((text: string) => ({
    ok: true as const,
    server: text,
    changes: [],
    https: false,
  }));
  const deps = {
    services: {
      accounts: { draft, validate: vi.fn(), keepAll: vi.fn() },
      session: { accounts: writable<readonly AccountView[]>([]) },
      account: vi.fn(),
    },
    secrets: { get: vi.fn() },
    session: { parsePaste, cleanServer },
    http: { kind: 'fetch', canSetRestrictedHeaders: false, send: vi.fn() },
    baseUrl: '/api/v1',
    clock: { now: () => NOW, monotonic: () => 0, after: () => () => undefined },
    log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  } as unknown as HandoffSlotDeps;
  return { deps, draft, parsePaste, cleanServer };
}

describe('the handoff slot (US-05b; ADR-0012 §11)', () => {
  it('unknown until the companion answers; yes only when it offers the handoff', () => {
    const slot = createHandoffSlot(slotDeps().deps);
    expect(slot.available.get()).toBe('unknown');
    expect(slot.entry.shown.get()).toBe(false);
    slot.settle(capabilities(true));
    expect(slot.available.get()).toBe('yes');
    expect(slot.send.available.get()).toBe('yes');
    expect(slot.entry.shown.get()).toBe(true);
    // v0.1's 404 or no answer, and a companion without the handoff: hidden.
    slot.settle(null);
    expect(slot.available.get()).toBe('no');
    expect(slot.entry.shown.get()).toBe(false);
    const other = createHandoffSlot(slotDeps().deps);
    other.settle(capabilities(false));
    expect(other.available.get()).toBe('no');
  });

  it('the route: an account’s random ID, never a credential; Accounts and Welcome to go back to', () => {
    const slot = createHandoffSlot(slotDeps().deps);
    const id = accountIdFromBytes(new Uint8Array(16).fill(7));
    expect(slot.entry.path()).toBe('/send');
    expect(slot.entry.path(id)).toBe(`/send?id=${id}`);
    expect(slot.send.manage).toBe('/accounts');
    expect(slot.send.welcome).toBe('/welcome');
  });

  it('a new account: the account service’s draft, the login’s paste and clean-up, the login’s nickname', () => {
    const { deps, draft, parsePaste, cleanServer } = slotDeps();
    const { form } = createHandoffSlot(deps).send;
    const fields = { server: 'http://provider.example:8080', username: 'USER', password: 'PASS' };
    expect(form.draft(fields).ok).toBe(true);
    expect(draft).toHaveBeenCalledWith('xtream', {
      baseUrl: 'http://provider.example:8080',
      username: 'USER',
      password: 'PASS',
    });
    form.parsePaste('text');
    expect(parsePaste).toHaveBeenCalledWith('text');
    form.cleanServer('provider.example:8080');
    expect(cleanServer).toHaveBeenCalledWith('provider.example:8080');
    // The host partly hidden and the date: never a user name.
    expect(form.nickname('http://provider.example:8080')).toMatch(/^pro•+.* 2026-12-10$/);
  });

  it('the HandoffService: made from its lazy chunk at the first ask, then the same one', async () => {
    const slot = createHandoffSlot(slotDeps().deps);
    const first: HandoffService = await slot.load();
    expect(typeof first.send).toBe('function');
    expect(typeof first.sendNew).toBe('function');
    expect(await slot.send.sender()).toBe(first);
  });
});
