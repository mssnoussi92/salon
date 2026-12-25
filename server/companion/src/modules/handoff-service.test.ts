// The two ends of the handoff against this companion (CORE-17 with CMP-02; ADR-0012 §1–§3): the
// device's HandoffService as the TV and as the phone, its requests through the real routes, guards
// and schema. What it proves is that both sides mean the same thing: the methods, the headers, the
// version 2 envelope and each refusal. Each side has its own tests for the rest. Every value is
// invented.
import {
  createHandoffCalls,
  createHandoffService,
  xtreamAccountSource,
  type AccountToKeep,
  type AccountView,
  type HandoffService,
} from '@salon/core/app';
import {
  accountIdFromBytes,
  libraryKeyOf,
  type Account,
  type AccountId,
  type AccountStatus,
  type SourceSecrets,
} from '@salon/core/domain';
import { writable, type Clock, type HttpTransport, type Logger } from '@salon/core/ports';
import { HANDOFF_MAX_ACCOUNTS } from '@salon/core/schemas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LAN_CLIENT, TAILNET_CLIENT, ask, testApp, type TestApp } from '../test-support.ts';
import { MAX_WRONG_CODES } from './handoff.ts';

/** Vitest's 1 s is short for the first request of a companion on a busy machine. */
const SOON = { timeout: 20_000 };
const ACTIVE: AccountStatus = { state: 'active', expiresAt: null, checkedAt: 1 };

let test: TestApp;
beforeEach(async () => {
  test = await testApp();
});
afterEach(() => test.app.close());

/** The platform's transport on a device at `from`, through Caddy. */
const transport = (from: string): Pick<HttpTransport, 'send'> => ({
  async send({ url, method = 'GET', headers = {}, body }) {
    const answer = await ask(test.app, {
      url,
      method,
      from,
      headers: { ...headers },
      ...(body === undefined ? {} : { payload: body }),
    });
    return {
      status: answer.statusCode,
      finalUrl: url,
      text: () => Promise.resolve(answer.payload),
    };
  },
});

interface Device {
  readonly service: HandoffService;
  readonly ids: readonly AccountId[];
  readonly kept: AccountToKeep[];
  readonly logged: string[];
  /** Runs what the device's clock waits for: its next poll. */
  tick(): void;
}

const idOf = (n: number): AccountId =>
  accountIdFromBytes(Array.from({ length: 16 }, (_, i) => (i === 15 ? n : 1)));

/** A device whose saved accounts are `users`, all on one provider. */
function device(from: string, users: readonly string[] = []): Device {
  const records = new Map<AccountId, Account>();
  const secrets = new Map<AccountId, SourceSecrets>();
  for (const [i, username] of users.entries()) {
    const split = xtreamAccountSource.split({
      baseUrl: 'http://provider.example:8080',
      username,
      password: `quiet-otter-${String(i)}`,
    });
    if (!split.ok) throw new Error('bad placeholder form');
    const read = xtreamAccountSource.read(split.value.config);
    if (read === null) throw new Error('bad placeholder form');
    const id = idOf(i);
    secrets.set(id, split.value.secrets);
    records.set(id, {
      ...read,
      id,
      sourceType: 'xtream',
      nickname: `Trial ${String(i)}`,
      libraryKey: libraryKeyOf(read.sourceKey),
      order: i,
      isActive: i === 0,
      status: ACTIVE,
      createdAt: 1,
      updatedAt: 1,
    });
  }
  const views = [...records.values()].map(
    ({ id, sourceType, nickname, order, isActive, status }): AccountView => ({
      id,
      sourceType,
      nickname,
      order,
      isActive,
      status,
      maskedHost: 'http://pro•••:8080',
      countdown: { band: 'never', minutesLeft: null },
      checkError: null,
      checking: false,
    }),
  );
  let timers: { readonly fn: () => void }[] = [];
  const clock: Clock = {
    now: () => 1,
    monotonic: () => 1,
    after(_ms, fn) {
      const timer = { fn };
      timers.push(timer);
      return () => {
        timers = timers.filter((each) => each !== timer);
      };
    },
  };
  const logged: string[] = [];
  const line = (message: string, fields?: unknown): void => {
    logged.push(JSON.stringify([message, fields]));
  };
  const log: Logger = { debug: line, info: line, warn: line, error: line };
  const kept: AccountToKeep[] = [];
  const service = createHandoffService({
    calls: createHandoffCalls({ http: transport(from), baseUrl: '/api/v1' }),
    accounts: {
      draft(sourceType, form) {
        const split = xtreamAccountSource.split(form);
        return split.ok ? { ok: true, value: { sourceType, ...split.value } } : split;
      },
      validate: () => Promise.resolve(ACTIVE),
      keepAll(accounts) {
        kept.push(...accounts);
        return Promise.resolve({
          kept: accounts.map((_, i) => ({ ok: true as const, value: idOf(100 + i) })),
          opened: null,
          openError: null,
        });
      },
    },
    session: { accounts: writable<readonly AccountView[]>(views) },
    account: (id) => records.get(id),
    secrets: { get: (id) => Promise.resolve(secrets.get(id)) },
    clock,
    log,
  });
  return {
    service,
    ids: views.map((view) => view.id),
    kept,
    logged,
    tick() {
      const due = timers;
      timers = [];
      for (const { fn } of due) fn();
    },
  };
}

/** A TV with its code on the screen. */
async function tvWaiting() {
  const tv = device(LAN_CLIENT);
  const receiver = tv.service.receive();
  const code = await vi.waitFor(() => {
    const state = receiver.state.get();
    if (state.phase !== 'waiting') throw new Error(state.phase);
    return state.code;
  }, SOON);
  return { tv, receiver, code };
}

describe('the device and this companion', () => {
  it('a phone’s accounts reach the TV in one go, and the code is dead then', async () => {
    const { tv, receiver, code } = await tvWaiting();
    const phone = device(TAILNET_CLIENT, ['blue-heron', 'grey-heron']);
    // Nothing yet: the TV asks, and goes on waiting.
    tv.tick();
    await vi.waitFor(() => expect(test.requests()).toHaveLength(2), SOON);
    expect(receiver.state.get()).toEqual({ phase: 'waiting', code });

    await expect(phone.service.send(code, phone.ids)).resolves.toEqual({ kind: 'sent', count: 2 });
    // Not read yet, and used: the same words.
    await expect(phone.service.send(code, phone.ids)).resolves.toMatchObject({
      why: 'code',
      error: { httpStatus: 410 },
    });
    tv.tick();
    await vi.waitFor(
      () =>
        expect(receiver.state.get()).toMatchObject({
          phase: 'received',
          counts: { total: 2, answered: 2, ticked: 2 },
        }),
      SOON,
    );
    await expect(phone.service.send(code, phone.ids)).resolves.toMatchObject({
      why: 'code',
      error: { httpStatus: 404 },
    });

    await expect(receiver.keep()).resolves.toMatchObject({ saved: 2, failed: 0 });
    expect(tv.kept.map(({ draft, nickname }) => ({ draft, nickname }))).toEqual([
      {
        nickname: 'Trial 0',
        draft: {
          sourceType: 'xtream',
          config: { baseUrl: 'http://provider.example:8080' },
          secrets: { username: 'blue-heron', password: 'quiet-otter-0' },
        },
      },
      {
        nickname: 'Trial 1',
        draft: {
          sourceType: 'xtream',
          config: { baseUrl: 'http://provider.example:8080' },
          secrets: { username: 'grey-heron', password: 'quiet-otter-1' },
        },
      },
    ]);
    receiver.dispose();
    // US-05 AC6, both ends and the companion between them.
    const lines = [...test.lines, ...tv.logged, ...phone.logged].join('\n');
    expect(lines).not.toMatch(/heron|otter|provider\.example|Trial/);
    expect(lines).not.toContain(code);
  });

  it('takes the most a phone sends', async () => {
    const { tv, receiver, code } = await tvWaiting();
    const users = Array.from({ length: HANDOFF_MAX_ACCOUNTS }, (_, i) => `heron-${String(i)}`);
    const phone = device(TAILNET_CLIENT, users);
    await expect(phone.service.send(code, phone.ids)).resolves.toMatchObject({ kind: 'sent' });
    tv.tick();
    await vi.waitFor(
      () => expect(receiver.state.get()).toMatchObject({ counts: { total: HANDOFF_MAX_ACCOUNTS } }),
      SOON,
    );
    receiver.dispose();
  });

  it('five wrong codes, then a minute’s wait (US-05 AC5)', async () => {
    const { receiver, code } = await tvWaiting();
    const phone = device(TAILNET_CLIENT, ['blue-heron']);
    const wrong = code === '000000' ? '000001' : '000000';
    for (let i = 0; i < MAX_WRONG_CODES; i += 1) {
      await expect(phone.service.send(wrong, phone.ids)).resolves.toMatchObject({ why: 'code' });
    }
    await expect(phone.service.send(code, phone.ids)).resolves.toMatchObject({
      why: 'limited',
      error: { code: 'HANDOFF_RATE_LIMITED', httpStatus: 429 },
    });
    receiver.dispose();
  });
});
