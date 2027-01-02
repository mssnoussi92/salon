// Helpers for the handoff's tests (CORE-17), imported by tests only. Placeholders only (AGENTS.md
// rule 2). A companion in memory (one code at a time is enough), and the account services over the
// real `salon-library` with a DataClient the test answers per user name.
import { flush } from '../../data/catalogue.test-support.ts';
import { fail, type AccountId, type AccountStatus } from '../../domain/index.ts';
import type { HandoffAccount, HandoffEnvelope, Lifecycle } from '../../ports/index.ts';
import {
  ACTIVE,
  SERVER,
  deferred,
  form,
  setupAccounts,
  type Deferred,
  type TestAccounts,
} from '../accounts/accounts.test-support.ts';
import type { AccountView } from '../accounts/index.ts';
import type { HandoffCalls } from './calls.ts';
import { createHandoffService, type HandoffReceiver, type HandoffService } from './index.ts';
import type { ReceivedAccount, ReceiveState } from './types.ts';

export const TOKEN = 'poll-token-placeholder';

/** The companion's handoff module as its clients see it (CMP-02). */
class FakeCompanion implements HandoffCalls {
  /** Codes given, in order; the last one is open. */
  readonly codes: string[] = [];
  /** What the phone sent to the open code. */
  waiting: HandoffEnvelope | null = null;
  readonly sent: { readonly code: string; readonly envelope: HandoffEnvelope }[] = [];
  /** `Clock.monotonic()` of each poll. */
  readonly polls: number[] = [];
  /** The next calls reject with it. */
  failure: Error | null = null;
  /** The next polls wait for it. */
  gate: Deferred<void> | null = null;
  private readonly now: () => number;

  constructor(now: () => number) {
    this.now = now;
  }

  open: HandoffCalls['open'] = () => {
    if (this.failure !== null) return Promise.reject(this.failure);
    const code = String(482_913 + this.codes.length);
    this.codes.push(code);
    this.waiting = null;
    // The companion's own clock, hours away from the TV's.
    return Promise.resolve({ code, pollToken: TOKEN, expiresAt: 1 });
  };

  poll: HandoffCalls['poll'] = async (code, pollToken) => {
    this.polls.push(this.now());
    if (this.gate !== null) await this.gate.promise;
    if (this.failure !== null) throw this.failure;
    if (pollToken !== TOKEN || code !== this.codes[this.codes.length - 1]) {
      throw fail('HANDOFF_CODE_EXPIRED', 'receive-handoff', { httpStatus: 404 });
    }
    const envelope = this.waiting;
    this.waiting = null;
    return envelope;
  };

  send: HandoffCalls['send'] = (code, envelope) => {
    if (this.failure !== null) return Promise.reject(this.failure);
    this.sent.push({ code, envelope });
    this.waiting = envelope;
    return Promise.resolve();
  };
}

/** What a check answers, by user name; `null` waits for the test (`checks`). */
type Answers = Readonly<Record<string, AccountStatus | Error | null>>;

export interface TestHandoff {
  readonly t: TestAccounts;
  readonly companion: FakeCompanion;
  readonly service: HandoffService;
  /** What the providers answer; a user name that isn't there: what it was saved with, or ACTIVE. */
  answers: Answers;
  /** Checks waiting for the test, by user name. */
  readonly checks: Map<string, Deferred<AccountStatus>>;
  /** The app is hidden (`lifecycle`, AND-03e), then back in front; how many receivers heard it. */
  hide(): number;
  comeBack(): number;
  /** Moves the clock a second at a time, letting what falls due run. */
  pass(ms: number): Promise<void>;
  /** Saves an account of `username` beside the others; the first one saved is in use. */
  save(
    nickname: string,
    username: string,
    server?: string,
    status?: AccountStatus,
  ): Promise<AccountId>;
  view(id: AccountId): AccountView;
}

export async function setupHandoff(): Promise<TestHandoff> {
  const t = await setupAccounts();
  const companion = new FakeCompanion(() => t.clock.monotonic());
  const checks = new Map<string, Deferred<AccountStatus>>();
  const saved: Record<string, AccountStatus> = {};
  const heard = { hidden: new Set<() => void>(), visible: new Set<() => void>() };
  const lifecycle: Pick<Lifecycle, 'on'> = {
    on(event, listener) {
      if (event !== 'hidden' && event !== 'visible') return () => undefined;
      heard[event].add(listener);
      return () => void heard[event].delete(listener);
    },
  };
  const tell = (event: keyof typeof heard): number => {
    for (const listener of [...heard[event]]) listener();
    return heard[event].size;
  };
  const h: TestHandoff = {
    t,
    companion,
    service: createHandoffService({
      calls: companion,
      accounts: t.accounts,
      session: t.session,
      noAccounts: () => t.session.accounts.get().length === 0,
      account: t.account,
      secrets: t.secretStore,
      clock: t.clock,
      lifecycle,
      log: t.log,
    }),
    answers: {},
    checks,
    hide: () => tell('hidden'),
    comeBack: () => tell('visible'),
    async pass(ms) {
      await flush();
      for (let left = ms; left > 0; left -= 1000) {
        t.clock.advance(Math.min(left, 1000));
        await flush();
      }
    },
    async save(nickname, username, server = SERVER, status = ACTIVE) {
      saved[username] = status;
      const made = t.accounts.draft('xtream', form(server, username, `PASS-${username}`));
      if (!made.ok) throw new Error('bad placeholder form');
      const { kept } = await t.accounts.keepAll([{ draft: made.value, status, nickname }]);
      const [one] = kept;
      if (one?.ok !== true) throw new Error('not saved');
      await flush();
      return one.value;
    },
    view(id) {
      const view = t.session.accounts.get().find((each) => each.id === id);
      if (view === undefined) throw new Error('not saved');
      return view;
    },
  };
  t.data.answer = (call) => {
    // The account in use is checked through its open session, without its secrets.
    const secrets = call.id === undefined ? call.secrets : t.data.open.get(call.id)?.secrets;
    const username = secrets?.username ?? '';
    const answer = h.answers[username];
    if (answer === null) {
      const held = deferred<AccountStatus>();
      checks.set(username, held);
      return held.promise;
    }
    return answer instanceof Error
      ? Promise.reject(answer)
      : Promise.resolve(answer ?? saved[username] ?? ACTIVE);
  };
  return h;
}

/** An account as a phone sends it. */
export function sentAccount(username: string, server = SERVER, nickname?: string): HandoffAccount {
  return {
    sourceType: 'xtream',
    ...(nickname === undefined ? {} : { nickname }),
    config: { baseUrl: server },
    secrets: { username, password: `NEW-${username}` },
  };
}

export const envelopeOf = (...accounts: readonly HandoffAccount[]): HandoffEnvelope => ({
  v: 2,
  enc: 'none',
  accounts,
});

/** A receiver whose accounts have arrived; their checks have run as far as the answers let them. */
export async function received(
  h: TestHandoff,
  ...accounts: readonly HandoffAccount[]
): Promise<HandoffReceiver> {
  const receiver = h.service.receive();
  await flush();
  h.companion.waiting = envelopeOf(...accounts);
  await h.pass(2_000);
  return receiver;
}

type Received = Extract<ReceiveState, { readonly phase: 'received' }>;

export function listOf(receiver: HandoffReceiver): Received {
  const state = receiver.state.get();
  if (state.phase !== 'received') throw new Error(`the screen shows ${state.phase}`);
  return state;
}

export function rowOf(receiver: HandoffReceiver, index: number): ReceivedAccount {
  const row = listOf(receiver).accounts[index];
  if (row === undefined) throw new Error('no such row');
  return row;
}
