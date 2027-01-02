// The TV's side of the handoff (CORE-17; ADR-0012 §1, §8–§10; US-05 AC2, AC3, AC7, AC9–AC11): the
// code and its polling, then the accounts received, their checks, ticks and offers, and Keep. A
// companion in memory, the account services over the real salon-library, the test clock.
import { describe, expect, it } from 'vitest';
import { flush } from '../../data/catalogue.test-support.ts';
import { fail, type AccountId, type AccountStatus } from '../../domain/index.ts';
import { HANDOFF_MAX_ACCOUNTS } from '../../schemas/index.ts';
import {
  ACTIVE,
  HOUR,
  MINUTE,
  NOW,
  OTHER_SERVER,
  SERVER,
  failingWrites,
} from '../accounts/accounts.test-support.ts';
import { STATUS_MIN_INTERVAL_MS } from '../accounts/index.ts';
import type { HandoffReceiver } from './index.ts';
import {
  TOKEN,
  envelopeOf,
  listOf,
  received,
  rowOf,
  sentAccount,
  setupHandoff,
  type TestHandoff,
} from './handoff.test-support.ts';

const EXPIRED: AccountStatus = { ...ACTIVE, state: 'expired', expiresAt: NOW - HOUR };
const NO_ANSWER = fail('PROVIDER_UNREACHABLE', 'check-account', { details: 'timeout' });
const REFUSED = fail('AUTH_REFUSED', 'check-account', { httpStatus: 401 });
const THIRD_SERVER = 'http://third.provider.example:8080';

/** The checks sent to the providers, by user name, in order. */
const asked = (h: TestHandoff) => h.t.data.checks.map((call) => call.secrets?.username);

/** "Trial Monday", saved while it was Active, whose last check says `answer`. */
async function savedThen(h: TestHandoff, answer: AccountStatus | Error): Promise<AccountId> {
  const id = await h.save('Trial Monday', 'OLD');
  h.answers = { OLD: answer };
  h.t.clock.advance(STATUS_MIN_INTERVAL_MS);
  await h.t.session.refreshStatus(id, 'user').catch(() => undefined);
  return id;
}

describe('the code (ADR-0012 §1; 03 §6.2)', () => {
  it('asks for one at once, shows it with its ten minutes, and polls every 2 s', async () => {
    const h = await setupHandoff();
    const receiver = h.service.receive();
    expect(receiver.state.get()).toEqual({ phase: 'opening' });
    await flush();
    expect(receiver.state.get()).toEqual({ phase: 'waiting', code: '482913' });
    expect(receiver.secondsLeft.get()).toBe(600);
    await h.pass(1_000);
    expect(receiver.secondsLeft.get()).toBe(599);
    expect(h.companion.polls).toEqual([]);
    await h.pass(5_000);
    expect(h.companion.polls).toEqual([2_000, 4_000, 6_000]);
    receiver.dispose();
  });

  it('sends one poll at a time: a slow one delays the next, never doubles it', async () => {
    const h = await setupHandoff();
    const receiver = h.service.receive();
    let open: () => void = () => undefined;
    h.companion.gate = {
      promise: new Promise<void>((resolve) => (open = resolve)),
      resolve: () => undefined,
      reject: () => undefined,
    };
    await h.pass(5_000);
    expect(h.companion.polls).toEqual([2_000]);
    h.companion.gate = null;
    open();
    // Late already: at once, then every 2 s again.
    await h.pass(1);
    expect(h.companion.polls).toEqual([2_000, 5_001]);
    await h.pass(2_000);
    expect(h.companion.polls).toEqual([2_000, 5_001, 7_001]);
    receiver.dispose();
  });

  it('stops at the end of the ten minutes, whatever the TV’s wall clock says', async () => {
    const h = await setupHandoff();
    const receiver = h.service.receive();
    await h.pass(4 * MINUTE);
    h.t.clock.setWall(NOW + 48 * HOUR);
    await h.pass(6 * MINUTE - 1_000);
    expect(receiver.state.get().phase).toBe('waiting');
    expect(receiver.secondsLeft.get()).toBe(1);
    await h.pass(1_000);
    expect(receiver.state.get()).toEqual({ phase: 'expired' });
    expect(receiver.secondsLeft.get()).toBe(0);
    const polls = h.companion.polls.length;
    expect(polls).toBe(300);
    await h.pass(10_000);
    expect(h.companion.polls).toHaveLength(polls);

    receiver.newCode();
    await flush();
    expect(receiver.state.get()).toEqual({ phase: 'waiting', code: '482914' });
    expect(receiver.secondsLeft.get()).toBe(600);
    receiver.dispose();
  });

  it('still takes what came in the code’s last second', async () => {
    const h = await setupHandoff();
    const receiver = h.service.receive();
    await h.pass(10 * MINUTE - 1_000);
    h.companion.waiting = envelopeOf(sentAccount('USER1'));
    await h.pass(1_000);
    expect(receiver.state.get().phase).toBe('received');
    receiver.dispose();
  });

  it('says the code is over when the companion says so', async () => {
    const h = await setupHandoff();
    const receiver = h.service.receive();
    await flush();
    h.companion.failure = fail('HANDOFF_CODE_EXPIRED', 'receive-handoff', { httpStatus: 404 });
    await h.pass(2_000);
    expect(receiver.state.get()).toEqual({ phase: 'expired' });
    receiver.dispose();
  });

  it('stops when the screen closes: no poll, no countdown, no state after it', async () => {
    const h = await setupHandoff();
    const receiver = h.service.receive();
    await h.pass(2_000);
    receiver.dispose();
    const last = receiver.state.get();
    await h.pass(10_000);
    receiver.newCode();
    receiver.retry();
    await flush();
    expect(h.companion.polls).toHaveLength(1);
    expect(h.companion.codes).toHaveLength(1);
    expect(receiver.state.get()).toBe(last);
  });

  it('drops what a poll brings after the screen closed', async () => {
    const h = await setupHandoff();
    const receiver = h.service.receive();
    await h.pass(1_000);
    h.companion.waiting = envelopeOf(sentAccount('USER1'));
    h.t.clock.advance(1_000);
    receiver.dispose();
    await flush();
    expect(receiver.state.get().phase).toBe('waiting');
    expect(h.t.data.checks).toEqual([]);
  });
});

describe('the companion stops answering (US-05 AC7; 03 §6.2)', () => {
  const DOWN = fail('COMPANION_UNAVAILABLE', 'receive-handoff', { httpStatus: 502 });

  it('says so after 3 failed polls in a row, goes on, and shows the code again', async () => {
    const h = await setupHandoff();
    const receiver = h.service.receive();
    await flush();
    h.companion.failure = DOWN;
    await h.pass(4_000);
    expect(receiver.state.get().phase).toBe('waiting');
    await h.pass(2_000);
    expect(receiver.state.get()).toEqual({ phase: 'unavailable', error: DOWN.error });
    // The accounts may be there by the time it answers again.
    h.companion.failure = null;
    h.companion.waiting = envelopeOf(sentAccount('USER1'));
    await h.pass(2_000);
    expect(receiver.state.get().phase).toBe('received');
    receiver.dispose();
  });

  it('forgets a failed poll once one is answered', async () => {
    const h = await setupHandoff();
    const receiver = h.service.receive();
    await flush();
    for (let i = 0; i < 3; i += 1) {
      h.companion.failure = DOWN;
      await h.pass(4_000);
      h.companion.failure = null;
      await h.pass(2_000);
      expect(receiver.state.get().phase).toBe('waiting');
    }
    receiver.dispose();
  });

  it('Try again asks for the same code at once, and says so again if it still fails', async () => {
    const h = await setupHandoff();
    const receiver = h.service.receive();
    await flush();
    h.companion.failure = DOWN;
    await h.pass(6_000);
    const polls = h.companion.polls.length;
    receiver.retry();
    expect(receiver.state.get()).toEqual({ phase: 'waiting', code: '482913' });
    await flush();
    expect(h.companion.polls).toHaveLength(polls + 1);
    expect(receiver.state.get().phase).toBe('unavailable');
    h.companion.failure = null;
    receiver.retry();
    await flush();
    expect(receiver.state.get()).toEqual({ phase: 'waiting', code: '482913' });
    expect(h.companion.codes).toEqual(['482913']);
    receiver.dispose();
  });

  it('no code at all: says so, and Try again asks for one', async () => {
    const h = await setupHandoff();
    h.companion.failure = DOWN;
    const receiver = h.service.receive();
    await flush();
    expect(receiver.state.get()).toEqual({ phase: 'unavailable', error: DOWN.error });
    h.companion.failure = null;
    receiver.retry();
    expect(receiver.state.get()).toEqual({ phase: 'opening' });
    await flush();
    expect(receiver.state.get()).toEqual({ phase: 'waiting', code: '482913' });
    receiver.dispose();
  });

  it('still silent when the code ends: Try again then asks for a new one', async () => {
    const h = await setupHandoff();
    const receiver = h.service.receive();
    await h.pass(9 * MINUTE);
    h.companion.failure = DOWN;
    await h.pass(2 * MINUTE);
    expect(receiver.state.get().phase).toBe('unavailable');
    expect(receiver.secondsLeft.get()).toBe(0);
    h.companion.failure = null;
    receiver.retry();
    await flush();
    expect(receiver.state.get()).toEqual({ phase: 'waiting', code: '482914' });
    receiver.dispose();
  });
});

// The same phone types the code in its browser meanwhile: the app is hidden, its timers late or stopped
// (`clock.advance` once: what fell due runs once, as it does when a page wakes up).
describe('the app comes back in front (AND-03e)', () => {
  /** The companion has no session for the receiver's code any more: its next poll gets a 404. */
  const forget = (h: TestHandoff) => void h.companion.codes.push('000000');

  it('asks for the same code at once: what was sent meanwhile is there, without a wait', async () => {
    const h = await setupHandoff();
    const receiver = h.service.receive();
    await h.pass(2_500);
    h.companion.waiting = envelopeOf(sentAccount('USER1'), sentAccount('USER2'));
    h.comeBack();
    await flush();
    expect(h.companion.polls).toEqual([2_000, 2_500]);
    expect(h.companion.codes).toHaveLength(1);
    expect(listOf(receiver).accounts).toHaveLength(2);
    // Received: coming back again changes nothing.
    h.comeBack();
    await flush();
    expect(listOf(receiver).accounts).toHaveLength(2);
    receiver.dispose();
  });

  it('keeps the code that nothing came on, and its two seconds', async () => {
    const h = await setupHandoff();
    const receiver = h.service.receive();
    await h.pass(3_000);
    h.comeBack();
    await flush();
    expect(receiver.state.get()).toEqual({ phase: 'waiting', code: '482913' });
    await h.pass(2_000);
    expect(h.companion.polls).toEqual([2_000, 3_000, 5_000]);
    receiver.dispose();
  });

  it('leaves the poll under way alone: it may hold the accounts', async () => {
    const h = await setupHandoff();
    const receiver = h.service.receive();
    let open: () => void = () => undefined;
    h.companion.gate = {
      promise: new Promise<void>((resolve) => (open = resolve)),
      resolve: () => undefined,
      reject: () => undefined,
    };
    await h.pass(2_000);
    h.comeBack();
    await flush();
    expect(h.companion.polls).toEqual([2_000]);
    h.companion.waiting = envelopeOf(sentAccount('USER1'));
    h.companion.gate = null;
    open();
    await flush();
    expect(receiver.state.get().phase).toBe('received');
    receiver.dispose();
  });

  it('a code that ended while nobody looked gives way to a new one by itself', async () => {
    const h = await setupHandoff();
    const receiver = h.service.receive();
    await h.pass(2_000);
    await h.pass(10 * MINUTE);
    expect(receiver.state.get()).toEqual({ phase: 'expired' });
    h.comeBack();
    await flush();
    // It says that it is another one.
    expect(receiver.state.get()).toEqual({ phase: 'waiting', code: '482914', renewed: true });
    expect(receiver.secondsLeft.get()).toBe(600);
    // One that the person asks for needs no word.
    receiver.newCode();
    await flush();
    expect(receiver.state.get()).toEqual({ phase: 'waiting', code: '482915' });
    receiver.dispose();
  });

  it('so does one that the companion has forgotten, when the sleeping device’s clock gives it time', async () => {
    const h = await setupHandoff();
    const receiver = h.service.receive();
    await h.pass(2_000);
    forget(h);
    h.comeBack();
    await flush();
    expect(receiver.state.get()).toEqual({ phase: 'waiting', code: '482915', renewed: true });
    expect(receiver.secondsLeft.get()).toBe(600);
    receiver.dispose();
  });

  it('a code that ends in sight says so, as on a TV, long after the app came back', async () => {
    const h = await setupHandoff();
    const receiver = h.service.receive();
    await h.pass(2_000);
    h.comeBack();
    await h.pass(2_000);
    forget(h);
    await h.pass(2_000);
    expect(receiver.state.get()).toEqual({ phase: 'expired' });
    await h.pass(10_000);
    expect(receiver.state.get()).toEqual({ phase: 'expired' });
    receiver.dispose();
  });

  it('a network that wakes up after the app: the code shows meanwhile, and one that is over is still replaced', async () => {
    const h = await setupHandoff();
    const receiver = h.service.receive();
    await flush();
    h.companion.failure = fail('COMPANION_UNAVAILABLE', 'receive-handoff');
    await h.pass(8_000);
    expect(receiver.state.get().phase).toBe('unavailable');
    h.comeBack();
    await flush();
    expect(receiver.state.get()).toEqual({ phase: 'waiting', code: '482913' });
    h.companion.failure = null;
    forget(h);
    await h.pass(2_000);
    expect(receiver.state.get()).toEqual({ phase: 'waiting', code: '482915', renewed: true });
    receiver.dispose();
  });

  it('no code for want of a network: one is asked for again; closed, nothing is', async () => {
    const h = await setupHandoff();
    h.companion.failure = fail('DEVICE_OFFLINE', 'receive-handoff');
    const receiver = h.service.receive();
    await flush();
    expect(receiver.state.get().phase).toBe('unavailable');
    h.companion.failure = null;
    h.comeBack();
    await flush();
    expect(receiver.state.get()).toEqual({ phase: 'waiting', code: '482913' });
    receiver.dispose();
    expect([h.hide(), h.comeBack()]).toEqual([0, 0]);
  });
});

// Android may cut what a hidden app asks: a check then gets no answer, which says nothing of its server.
describe('checks while the app is hidden (AND-03e)', () => {
  const on = (n: number) => `http://p${String(n)}.example:8080`;
  const results = (receiver: HandoffReceiver) => listOf(receiver).accounts.map((row) => row.result);

  it('twenty accounts on two servers: those cut are made again by themselves, one at a time per server', async () => {
    const h = await setupHandoff();
    const users = Array.from({ length: 20 }, (_, i) => `USER${String(i + 1)}`);
    h.answers = { USER5: null, USER6: null };
    const receiver = await received(h, ...users.map((user, i) => sentAccount(user, on(i % 2))));
    expect(asked(h)).toEqual(users.slice(0, 6));
    expect(h.hide()).toBe(1);
    h.answers = { USER7: NO_ANSWER };
    for (const user of ['USER5', 'USER6']) h.checks.get(user)?.reject(NO_ANSWER);
    await flush();
    // The others went on, and one that began while the app was hidden got no answer either.
    expect(asked(h)).toHaveLength(20);
    expect(listOf(receiver).counts).toMatchObject({ answered: 17, noAnswer: 0, waiting: true });
    h.answers = { USER5: null, USER6: null, USER7: null };
    h.comeBack();
    await flush();
    expect(asked(h).slice(20)).toEqual(['USER5', 'USER6']);
    h.checks.get('USER5')?.resolve(ACTIVE);
    await flush();
    expect(asked(h).slice(22)).toEqual(['USER7']);
    for (const user of ['USER6', 'USER7']) h.checks.get(user)?.resolve(ACTIVE);
    await flush();
    expect(listOf(receiver).counts).toMatchObject({ answered: 20, ticked: 20, waiting: false });
    await receiver.keep();
    expect(h.t.session.accounts.get()).toHaveLength(20);
    receiver.dispose();
  });

  it('one still under way as the app comes back: made again once it has failed, and then it is said', async () => {
    const h = await setupHandoff();
    h.answers = { USER1: null };
    const receiver = await received(h, sentAccount('USER1'));
    h.hide();
    h.comeBack();
    await flush();
    expect(asked(h)).toEqual(['USER1']);
    h.answers = { USER1: NO_ANSWER };
    h.checks.get('USER1')?.reject(NO_ANSWER);
    await flush();
    // Once: this time the app was in front, so nobody answers there.
    expect(asked(h)).toEqual(['USER1', 'USER1']);
    expect(rowOf(receiver, 0)).toMatchObject({ result: 'no-answer', ticked: false });
    receiver.dispose();
  });

  it('a no for a reason is left alone, and so is one that got no answer in front of the person', async () => {
    const h = await setupHandoff();
    h.answers = { USER1: NO_ANSWER, USER2: null, USER3: null, USER4: null };
    const receiver = await received(
      h,
      ...['USER1', 'USER2', 'USER3', 'USER4'].map((user, i) => sentAccount(user, on(i))),
    );
    h.hide();
    h.checks.get('USER2')?.reject(REFUSED);
    h.checks.get('USER3')?.resolve(EXPIRED);
    h.checks.get('USER4')?.resolve(ACTIVE);
    await flush();
    h.comeBack();
    await flush();
    expect(asked(h)).toHaveLength(4);
    expect(results(receiver)).toEqual(['no-answer', 'refused', 'expired', 'active']);
    receiver.dispose();
  });

  it('hidden again before the next try, it waits again; one the person unticked stays so', async () => {
    const h = await setupHandoff();
    h.answers = { USER1: null, USER2: null };
    const receiver = await received(h, sentAccount('USER1'), sentAccount('USER2', on(2)));
    receiver.tick('1', false);
    h.hide();
    h.answers = {};
    for (const user of ['USER1', 'USER2']) h.checks.get(user)?.reject(NO_ANSWER);
    await flush();
    h.hide();
    await flush();
    expect(asked(h)).toHaveLength(2);
    h.comeBack();
    await flush();
    expect(results(receiver)).toEqual(['active', 'active']);
    expect(listOf(receiver).accounts.map((row) => row.ticked)).toEqual([true, false]);
    receiver.dispose();
  });

  it('a TV without any account still keeps them by itself: a check that was cut isn’t a no', async () => {
    const h = await setupHandoff();
    h.answers = { USER1: null };
    const receiver = await received(h, sentAccount('USER1'));
    h.hide();
    h.answers = {};
    h.checks.get('USER1')?.reject(NO_ANSWER);
    await flush();
    await expect(receiver.keepByItself()).resolves.toBeNull();
    h.comeBack();
    await flush();
    await expect(receiver.keepByItself()).resolves.toMatchObject({ saved: 1 });
    receiver.dispose();
  });
});

describe('what came can’t be read (ADR-0012 §3)', () => {
  it('says so and keeps nothing, and a new code works', async () => {
    const h = await setupHandoff();
    const receiver = h.service.receive();
    await flush();
    h.companion.failure = fail('UNKNOWN', 'receive-handoff', { details: 'v' });
    await h.pass(2_000);
    expect(receiver.state.get()).toEqual({ phase: 'unreadable' });
    h.companion.failure = null;
    receiver.newCode();
    await flush();
    expect(receiver.state.get().phase).toBe('waiting');
    receiver.dispose();
  });

  it.each([
    ['a source type this build has no form for', { ...sentAccount('USER2'), sourceType: 'm3u' }],
    ['an address that isn’t one', { ...sentAccount('USER2'), config: { baseUrl: '' } }],
    ['a config that isn’t an object', { ...sentAccount('USER2'), config: 'provider' }],
    ['no password', { ...sentAccount('USER2'), secrets: { username: 'USER2' } }],
  ] as const)('refuses the whole list for %s', async (_, account) => {
    const h = await setupHandoff();
    const receiver = await received(h, sentAccount('USER1'), account);
    expect(receiver.state.get()).toEqual({ phase: 'unreadable' });
    expect(h.t.data.checks).toEqual([]);
    receiver.dispose();
  });
});

describe('the accounts received: checks and ticks (US-05 AC9; ADR-0012 §8)', () => {
  it('lists them at once in the phone’s order, ticked and checking, nothing saved', async () => {
    const h = await setupHandoff();
    h.answers = { USER1: null, USER2: null };
    const receiver = await received(
      h,
      sentAccount('USER1', SERVER, 'provider.example USER1'),
      sentAccount('USER2', OTHER_SERVER),
    );
    const { accounts, counts, saving } = listOf(receiver);
    expect(accounts[0]).toEqual({
      key: '0',
      // Masked as a saved account's (US-10): its host and its user name.
      nickname: 'pro••• •••',
      maskedHost: 'http://pro•••:8080',
      result: 'checking',
      status: null,
      countdown: null,
      error: null,
      updates: null,
      canKeep: true,
      ticked: true,
      offer: null,
      kept: false,
      saveError: null,
    });
    // No nickname from the phone: the host, partly hidden.
    expect(accounts[1]?.nickname).toBe('oth•••');
    expect(counts).toEqual({
      total: 2,
      answered: 0,
      ticked: 2,
      canKeep: 2,
      waiting: true,
      noAnswer: 0,
    });
    expect(saving).toBe(false);
    expect(receiver.secondsLeft.get()).toBe(0);
    expect(h.t.session.accounts.get()).toEqual([]);
    receiver.dispose();
  });

  it('checks 4 at a time, one at a time per server, in order, each once', async () => {
    const h = await setupHandoff();
    const on = (n: number) => `http://p${String(n)}.example:8080`;
    h.answers = Object.fromEntries(
      ['A1', 'A2', 'B', 'C', 'D', 'E'].map((username) => [username, null]),
    );
    const receiver = await received(
      h,
      sentAccount('A1', on(1)),
      sentAccount('A2', on(1)),
      sentAccount('B', on(2)),
      sentAccount('C', on(3)),
      sentAccount('D', on(4)),
      sentAccount('E', on(5)),
    );
    expect(asked(h)).toEqual(['A1', 'B', 'C', 'D']);
    h.checks.get('B')?.resolve(ACTIVE);
    await flush();
    // A2 waits for its server; E's is free.
    expect(asked(h).slice(4)).toEqual(['E']);
    h.checks.get('A1')?.reject(NO_ANSWER);
    await flush();
    expect(asked(h).slice(5)).toEqual(['A2']);
    for (const username of ['A2', 'C', 'D', 'E']) h.checks.get(username)?.resolve(ACTIVE);
    await flush();
    expect(asked(h)).toHaveLength(6);
    expect(listOf(receiver).counts).toMatchObject({ answered: 6, ticked: 5, waiting: false });
    receiver.dispose();
  });

  it.each([
    ['active', ACTIVE, { ticked: true, canKeep: true }],
    [
      'unknown',
      { ...ACTIVE, state: 'unknown', rawState: 'Trial' },
      { ticked: false, canKeep: true },
    ],
    ['expired', EXPIRED, { ticked: false, canKeep: false }],
    ['expired', { ...ACTIVE, expiresAt: NOW - 1 }, { ticked: false, canKeep: false }],
    ['disabled', { ...ACTIVE, state: 'banned' }, { ticked: false, canKeep: false }],
    ['disabled', { ...ACTIVE, state: 'disabled' }, { ticked: false, canKeep: false }],
    ['refused', REFUSED, { ticked: false, canKeep: false }],
    ['not-xtream', fail('NOT_XTREAM', 'check-account'), { ticked: false, canKeep: false }],
    ['no-answer', NO_ANSWER, { ticked: false, canKeep: true }],
    ['no-answer', fail('PROVIDER_DOWN', 'check-account'), { ticked: false, canKeep: true }],
  ] as const)('%s decides the tick of a new account (%#)', async (result, answer, row) => {
    const h = await setupHandoff();
    h.answers = { USER1: answer };
    const receiver = await received(h, sentAccount('USER1'));
    const said =
      answer instanceof Error
        ? { error: answer.error, status: null, countdown: null }
        : { error: null, status: answer };
    expect(rowOf(receiver, 0)).toMatchObject({ result, ...row, ...said, updates: null });
    receiver.dispose();
  });

  it('leaves a row the person unticked as it is, and stops waiting for it', async () => {
    const h = await setupHandoff();
    h.answers = { USER1: ACTIVE, USER2: null };
    const receiver = await received(h, sentAccount('USER1'), sentAccount('USER2', OTHER_SERVER));
    expect(listOf(receiver).counts.waiting).toBe(true);
    await expect(receiver.keep()).resolves.toBeNull();
    receiver.tick('1', false);
    expect(listOf(receiver).counts).toMatchObject({ waiting: false, ticked: 1, answered: 1 });
    h.checks.get('USER2')?.resolve(ACTIVE);
    await flush();
    expect(rowOf(receiver, 1)).toMatchObject({ result: 'active', ticked: false, canKeep: true });
    receiver.dispose();
  });

  it('All ticks every account that can be kept, and no other', async () => {
    const h = await setupHandoff();
    h.answers = { USER2: EXPIRED, USER3: NO_ANSWER };
    const receiver = await received(
      h,
      sentAccount('USER1'),
      sentAccount('USER2'),
      sentAccount('USER3'),
    );
    const ticks = () => listOf(receiver).accounts.map((row) => row.ticked);
    expect(ticks()).toEqual([true, false, false]);
    receiver.tickAll(true);
    expect(ticks()).toEqual([true, false, true]);
    expect(listOf(receiver).counts).toMatchObject({ ticked: 2, canKeep: 2 });
    receiver.tickAll(false);
    expect(ticks()).toEqual([false, false, false]);
    receiver.tick('1', true);
    expect(ticks()).toEqual([false, false, false]);
    await expect(receiver.keep()).resolves.toBeNull();
    receiver.dispose();
  });

  it('Check again asks only for those that didn’t answer', async () => {
    const h = await setupHandoff();
    h.answers = { USER1: ACTIVE, USER2: NO_ANSWER, USER3: NO_ANSWER, USER4: REFUSED };
    const receiver = await received(
      h,
      sentAccount('USER1'),
      sentAccount('USER2'),
      sentAccount('USER3'),
      sentAccount('USER4'),
    );
    expect(listOf(receiver).counts.noAnswer).toBe(2);
    receiver.tick('2', true);
    h.answers = { USER2: ACTIVE, USER3: NO_ANSWER };
    const before = asked(h).length;
    receiver.checkAgain();
    expect(listOf(receiver).counts).toMatchObject({ answered: 2, waiting: true });
    await flush();
    expect(asked(h).slice(before)).toEqual(['USER2', 'USER3']);
    // Active now: ticked as an Active one is. No answer still: as the person had left it.
    expect(rowOf(receiver, 1)).toMatchObject({ result: 'active', ticked: true });
    expect(rowOf(receiver, 2)).toMatchObject({ result: 'no-answer', ticked: true });
    receiver.dispose();
  });

  it('shows an account sent twice once, the first', async () => {
    const h = await setupHandoff();
    const receiver = await received(
      h,
      sentAccount('USER1', SERVER, 'First'),
      sentAccount(' USER1 ', 'http://PROVIDER.example:8080/', 'Second'),
      sentAccount('USER1', OTHER_SERVER, 'Elsewhere'),
    );
    expect(listOf(receiver).accounts.map((row) => row.nickname)).toEqual(['First', 'Elsewhere']);
    receiver.dispose();
  });

  it('drops the list and its checks when another code is asked for, or the screen closes', async () => {
    const h = await setupHandoff();
    h.answers = { USER1: null };
    const receiver = await received(h, sentAccount('USER1'));
    const [call] = h.t.data.checks;
    expect(call?.signal?.aborted).toBe(false);
    receiver.newCode();
    expect(call?.signal?.aborted).toBe(true);
    await flush();
    expect(receiver.state.get()).toEqual({ phase: 'waiting', code: '482914' });
    h.companion.waiting = envelopeOf(sentAccount('USER1'));
    await h.pass(2_000);
    receiver.dispose();
    expect(h.t.data.checks[1]?.signal?.aborted).toBe(true);
    expect(h.t.session.accounts.get()).toEqual([]);
  });
});

describe('an account already on this TV (US-05 AC3; ADR-0012 §9)', () => {
  it('is matched by server and exact user name, first in Accounts’ order', async () => {
    const h = await setupHandoff();
    const a = await h.save('Trial Monday', 'USER1');
    await h.save('Its double', 'USER1');
    const c = await h.save('Backup', 'USER1', OTHER_SERVER);
    const receiver = await received(
      h,
      sentAccount('USER1'),
      sentAccount('user1'),
      sentAccount('USER1', OTHER_SERVER),
      sentAccount('USER1', THIRD_SERVER),
    );
    expect(listOf(receiver).accounts.map((row) => row.updates)).toEqual([a, null, c, null]);
    receiver.dispose();
  });

  it('one whose login is lost is nobody’s match, whoever is received (AND-03b)', async () => {
    const h = await setupHandoff();
    const papa = await h.save('Papa', 'USER1');
    const maman = await h.save('Maman', 'USER2');
    await h.t.secretStore.delete(papa);
    for (const user of ['USER1', 'USER3']) {
      const receiver = await received(h, sentAccount('USER2'), sentAccount(user));
      expect(listOf(receiver).accounts.map((row) => row.updates)).toEqual([maman, null]);
      receiver.dispose();
    }
  });

  it.each([
    ['no-answer', NO_ANSWER],
    ['refused', REFUSED],
    ['expired', EXPIRED],
  ] as const)('stays as it is when the check says %s', async (result, answer) => {
    const h = await setupHandoff();
    const a = await h.save('Trial Monday', 'USER1');
    h.answers = { USER1: answer };
    const receiver = await received(h, sentAccount('USER1'));
    expect(rowOf(receiver, 0)).toMatchObject({ result, updates: a, canKeep: false, ticked: false });
    receiver.tick('0', true);
    receiver.tickAll(true);
    await expect(receiver.keep()).resolves.toBeNull();
    expect((await h.t.secretStore.get(a))?.password).toBe('PASS-USER1');
    receiver.dispose();
  });

  it('is updated in place by Keep, never copied', async () => {
    const h = await setupHandoff();
    const a = await h.save('Trial Monday', 'USER1');
    const b = await h.save('Backup', 'USER2');
    const receiver = await received(h, sentAccount('USER2', SERVER, 'The phone’s name'));
    const done = await receiver.keep();
    expect(done).toEqual({
      saved: 0,
      updated: 1,
      replaced: 0,
      failed: 0,
      first: b,
      opened: null,
      openError: null,
    });
    expect(h.t.session.accounts.get().map((view) => view.nickname)).toEqual([
      'Trial Monday',
      'Backup',
    ]);
    expect((await h.t.secretStore.get(b))?.password).toBe('NEW-USER2');
    expect(h.t.session.active.get()?.id).toBe(a);
    receiver.dispose();
  });
});

describe('the offer to replace an account that is out (US-05 AC10; ADR-0012 §10)', () => {
  const SOON: AccountStatus = { ...ACTIVE, expiresAt: NOW + 5 * HOUR };

  it.each([
    ['refused', REFUSED],
    ['expired', EXPIRED],
    ['disabled', { ...ACTIVE, state: 'disabled' }],
    ['expiring', SOON],
  ] as const)('is made, unticked, when it is %s', async (why, answer) => {
    const h = await setupHandoff();
    const id = await savedThen(h, answer);
    const receiver = await received(h, sentAccount('USER1'));
    expect(rowOf(receiver, 0).offer).toEqual({
      id,
      nickname: 'Trial Monday',
      why,
      countdown: h.view(id).countdown,
      ticked: false,
    });
    receiver.dispose();
  });

  it('is never made with more time left, on another server, or to a row that isn’t Active', async () => {
    const h = await setupHandoff();
    await h.save('Fine', 'OLD1');
    await h.save('Nearly out', 'OLD2', OTHER_SERVER, SOON);
    h.answers = { USER2: NO_ANSWER, USER3: { ...ACTIVE, state: 'unknown' } };
    const receiver = await received(
      h,
      sentAccount('USER1'),
      sentAccount('USER2', OTHER_SERVER),
      sentAccount('USER3', OTHER_SERVER),
    );
    receiver.tickAll(true);
    expect(listOf(receiver).accounts.map((row) => row.offer)).toEqual([null, null, null]);
    receiver.dispose();
  });

  it('gives each account to one row, in the phone’s order, and never one that a row updates', async () => {
    const h = await setupHandoff();
    // OLD1 comes back from the phone, refused: its row can't be kept, and it is still not offered.
    await h.save('Matched', 'OLD1', SERVER, SOON);
    const second = await h.save('Second', 'OLD2', SERVER, SOON);
    const third = await h.save('Third', 'OLD3', SERVER, SOON);
    h.answers = { OLD1: REFUSED, USER1: NO_ANSWER };
    const receiver = await received(
      h,
      sentAccount('USER1'),
      sentAccount('USER2'),
      sentAccount('OLD1'),
      sentAccount('USER3'),
      sentAccount('USER4'),
    );
    const offers = () => listOf(receiver).accounts.map((row) => row.offer?.id ?? null);
    expect(offers()).toEqual([null, second, null, third, null]);
    // An offer doesn't move when an earlier row answers later.
    h.answers = {};
    receiver.checkAgain();
    await flush();
    expect(rowOf(receiver, 0).result).toBe('active');
    expect(offers()).toEqual([null, second, null, third, null]);
    receiver.dispose();
  });

  it('ticked, takes the account’s place; unticked, keeps both', async () => {
    const h = await setupHandoff();
    const old = await h.save('Trial Monday', 'OLD1', SERVER, SOON);
    const other = await h.save('Trial Sunday', 'OLD2', SERVER, SOON);
    const receiver = await received(
      h,
      sentAccount('USER1', SERVER, 'Trial Tuesday'),
      sentAccount('USER2', SERVER, 'Trial Wednesday'),
    );
    receiver.tickOffer('0', true);
    const done = await receiver.keep();
    expect(done).toMatchObject({ saved: 1, updated: 0, replaced: 1, first: old, opened: null });
    expect(h.t.session.accounts.get().map((view) => view.nickname)).toEqual([
      'Trial Monday',
      'Trial Sunday',
      'Trial Wednesday',
    ]);
    expect((await h.t.secretStore.get(old))?.username).toBe('USER1');
    expect((await h.t.secretStore.get(other))?.username).toBe('OLD2');
    receiver.dispose();
  });

  describe('a saved account whose login is lost (AND-03b)', () => {
    /** Papa's login can't be read for now, and Maman's is fine; both have months left. */
    async function papaLost() {
      const h = await setupHandoff();
      const papa = await h.save('Papa', 'USER1');
      const maman = await h.save('Maman', 'USER2');
      const read = h.t.secretStore.get.bind(h.t.secretStore);
      h.t.secretStore.get = (id) =>
        id === papa ? Promise.reject(fail('STORAGE_LOST', 'start')) : read(id);
      return { h, papa, maman, userOf: async (id: AccountId) => (await read(id))?.username };
    }

    it('is offered by its name, unticked; left so, somebody else’s account goes beside it', async () => {
      const { h, papa, maman, userOf } = await papaLost();
      const receiver = await received(h, sentAccount('USER3', SERVER, 'Nour'));
      expect(rowOf(receiver, 0)).toMatchObject({
        nickname: 'Nour',
        updates: null,
        ticked: true,
        offer: { id: papa, nickname: 'Papa', why: 'lost', ticked: false },
      });
      expect(await receiver.keep()).toMatchObject({ saved: 1, updated: 0, replaced: 0, failed: 0 });
      expect(h.t.session.accounts.get().map((view) => view.nickname)).toEqual([
        'Papa',
        'Maman',
        'Nour',
      ]);
      // It could be read again: nothing was lost.
      expect(await Promise.all([papa, maman].map(userOf))).toEqual(['USER1', 'USER2']);
      receiver.dispose();
    });

    it('ticked, takes the login received, and keeps its name', async () => {
      const { h, papa, userOf } = await papaLost();
      const receiver = await received(h, sentAccount('USER1', SERVER, 'Sent'));
      receiver.tickOffer('0', true);
      expect(await receiver.keep()).toMatchObject({ saved: 0, replaced: 1, failed: 0 });
      expect(h.t.session.accounts.get().map((view) => view.nickname)).toEqual(['Papa', 'Maman']);
      expect(await userOf(papa)).toBe('USER1');
      receiver.dispose();
    });

    it('when several are, each is offered on one row; never on another server', async () => {
      const { h, papa, maman } = await papaLost();
      await h.t.secretStore.delete(maman);
      const receiver = await received(
        h,
        sentAccount('USER3', OTHER_SERVER),
        sentAccount('USER3'),
        sentAccount('USER4'),
        sentAccount('USER5'),
      );
      const offers = listOf(receiver).accounts.map((row) => row.offer?.id ?? null);
      expect(offers).toEqual([null, papa, maman, null]);
      receiver.dispose();
    });
  });

  it('is ticked with its row, and unticked with it for good', async () => {
    const h = await setupHandoff();
    await h.save('Trial Monday', 'OLD1', SERVER, SOON);
    const receiver = await received(h, sentAccount('USER1'));
    receiver.tick('0', false);
    receiver.tickOffer('0', true);
    expect(rowOf(receiver, 0)).toMatchObject({ ticked: true, offer: { ticked: true } });
    receiver.tick('0', false);
    receiver.tick('0', true);
    expect(rowOf(receiver, 0)).toMatchObject({ ticked: true, offer: { ticked: false } });
    receiver.tickOffer('0', true);
    receiver.tickOffer('0', false);
    expect(rowOf(receiver, 0)).toMatchObject({ ticked: true, offer: { ticked: false } });
    receiver.dispose();
  });
});

describe('Keep (US-05 AC11; ADR-0012 §8)', () => {
  it('saves the ticked accounts in one go, with the phone’s names, and opens the first Active', async () => {
    const h = await setupHandoff();
    h.answers = { USER1: NO_ANSWER, USER3: EXPIRED };
    const receiver = await received(
      h,
      sentAccount('USER1', SERVER, 'Anyway'),
      sentAccount('USER2', OTHER_SERVER, 'Trial Tuesday'),
      sentAccount('USER3', SERVER, 'Old trial'),
      sentAccount('USER4', SERVER, 'Spare'),
    );
    receiver.tick('0', true);
    receiver.tick('3', false);
    const done = await receiver.keep();
    await flush();
    const [anyway, tuesday] = h.t.session.accounts.get();
    expect(h.t.session.accounts.get().map((view) => view.nickname)).toEqual([
      'Anyway',
      'Trial Tuesday',
    ]);
    expect(done).toMatchObject({ saved: 2, failed: 0, first: anyway?.id, opened: tuesday?.id });
    expect(h.t.session.active.get()?.id).toBe(tuesday?.id);
    expect(anyway?.status.state).toBe('unknown');
    expect(await h.t.secretStore.get(tuesday?.id as never)).toEqual({
      username: 'USER2',
      password: 'NEW-USER2',
    });
    receiver.dispose();
  });

  it('is one save at a time, and nothing changes under it', async () => {
    const h = await setupHandoff();
    const receiver = await received(h, sentAccount('USER1'), sentAccount('USER2'));
    const first = receiver.keep();
    expect(listOf(receiver).saving).toBe(true);
    await expect(receiver.keep()).resolves.toBeNull();
    receiver.tick('0', false);
    receiver.newCode();
    receiver.checkAgain();
    expect(rowOf(receiver, 0).ticked).toBe(true);
    await expect(first).resolves.toMatchObject({ saved: 2 });
    expect(listOf(receiver)).toMatchObject({
      saving: false,
      counts: { ticked: 0, canKeep: 0 },
      accounts: [{ kept: true }, { kept: true }],
    });
    expect(h.t.session.accounts.get()).toHaveLength(2);
    receiver.dispose();
  });

  it('keeps the rows it couldn’t save, says why, and saves them the next time', async () => {
    const h = await setupHandoff();
    const receiver = await received(h, sentAccount('USER1'), sentAccount('USER2'));
    const { db, secretStore } = h.t;
    const set = secretStore.set.bind(secretStore);
    const full = failingWrites(db, 'secrets');
    secretStore.set = (id, secrets) =>
      secrets.username === 'USER1' ? full.put('secrets', {}) : set(id, secrets);
    await expect(receiver.keep()).resolves.toMatchObject({ saved: 1, failed: 1 });
    expect(rowOf(receiver, 0)).toMatchObject({
      kept: false,
      ticked: true,
      saveError: { code: 'STORAGE_FULL', op: 'save-account' },
    });
    expect(rowOf(receiver, 1)).toMatchObject({ kept: true, ticked: false, canKeep: false });
    secretStore.set = set;
    await expect(receiver.keep()).resolves.toMatchObject({ saved: 1, failed: 0 });
    expect(rowOf(receiver, 0)).toMatchObject({ kept: true, saveError: null });
    expect(h.t.session.accounts.get()).toHaveLength(2);
    receiver.dispose();
  });

  it('finishes when the screen closes during it', async () => {
    const h = await setupHandoff();
    const receiver = await received(h, sentAccount('USER1'));
    const keeping = receiver.keep();
    receiver.dispose();
    await expect(keeping).resolves.toMatchObject({ saved: 1 });
    expect(h.t.session.accounts.get()).toHaveLength(1);
  });
});

describe('a TV without any account keeps them without a press (US-05 AC9; ADR-0012 §8.1)', () => {
  const many = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      sentAccount(`USER${String(i)}`, i % 2 === 0 ? SERVER : OTHER_SERVER, `Phone ${String(i)}`),
    );

  for (const n of [1, 3, HANDOFF_MAX_ACCOUNTS]) {
    it(`${String(n)}: once each has answered Active, all are kept and the first is in use`, async () => {
      const h = await setupHandoff();
      const receiver = await received(h, ...many(n));
      await h.pass(1_000);
      expect(listOf(receiver)).toMatchObject({ byItself: true, counts: { answered: n } });
      expect(h.t.session.accounts.get()).toEqual([]);
      const done = await receiver.keepByItself();
      expect(done).toMatchObject({ saved: n, updated: 0, failed: 0, openError: null });
      expect(h.t.session.accounts.get()).toHaveLength(n);
      expect(h.t.session.active.get()?.id).toBe(done?.first);
      await expect(receiver.keepByItself()).resolves.toBeNull();
      receiver.dispose();
    });
  }

  it('keeps nothing before the last answer, nor once the screen has closed', async () => {
    const h = await setupHandoff();
    h.answers = { USER1: null };
    const receiver = await received(h, ...many(2));
    expect(listOf(receiver).byItself).toBe(true);
    await expect(receiver.keepByItself()).resolves.toBeNull();
    receiver.dispose();
    h.checks.get('USER1')?.resolve(ACTIVE);
    await flush();
    await expect(receiver.keepByItself()).resolves.toBeNull();
    expect(h.t.session.accounts.get()).toEqual([]);
  });

  it('waits for Keep when one needs a decision, also after Check again', async () => {
    const odd: AccountStatus = { ...ACTIVE, state: 'unknown', rawState: 'Paused' };
    for (const answer of [EXPIRED, REFUSED, NO_ANSWER, odd]) {
      const h = await setupHandoff();
      h.answers = { USER1: answer };
      const receiver = await received(h, ...many(3));
      await h.pass(1_000);
      expect(listOf(receiver)).toMatchObject({ byItself: false, counts: { answered: 3 } });
      h.answers = {};
      receiver.checkAgain();
      await h.pass(1_000);
      expect(listOf(receiver).byItself).toBe(false);
      await expect(receiver.keepByItself()).resolves.toBeNull();
      expect(h.t.session.accounts.get()).toEqual([]);
      receiver.dispose();
    }
  });

  it('waits for Keep once a tick was changed, or Back asked its question', async () => {
    for (const decide of ['tick', 'back'] as const) {
      const h = await setupHandoff();
      h.answers = { USER1: null };
      const receiver = await received(h, ...many(2));
      if (decide === 'back') receiver.waitForKeep();
      else {
        receiver.tick('0', false);
        receiver.tick('0', true);
      }
      h.checks.get('USER1')?.resolve(ACTIVE);
      await flush();
      expect(listOf(receiver)).toMatchObject({ byItself: false, counts: { ticked: 2 } });
      await expect(receiver.keepByItself()).resolves.toBeNull();
      await expect(receiver.keep()).resolves.toMatchObject({ saved: 2 });
      receiver.dispose();
    }
  });

  it('a TV that has an account asks, as before', async () => {
    const h = await setupHandoff();
    await h.save('Trial Monday', 'OLD');
    const receiver = await received(h, ...many(1));
    expect(listOf(receiver).byItself).toBe(false);
    await expect(receiver.keepByItself()).resolves.toBeNull();
    expect(h.t.session.accounts.get()).toHaveLength(1);
    receiver.dispose();
  });

  it('an account saved meanwhile: nothing is kept, and the list says which one it is', async () => {
    const h = await setupHandoff();
    const receiver = await received(h, ...many(2));
    await h.pass(1_000);
    expect(listOf(receiver).byItself).toBe(true);
    const id = await h.save('Typed here', 'USER0');
    await expect(receiver.keepByItself()).resolves.toBeNull();
    expect(h.t.session.accounts.get()).toHaveLength(1);
    expect(listOf(receiver)).toMatchObject({ byItself: false, saving: false });
    expect(rowOf(receiver, 0).updates).toBe(id);
    expect(rowOf(receiver, 1).updates).toBeNull();
    await expect(receiver.keep()).resolves.toMatchObject({ saved: 1, updated: 1 });
    receiver.dispose();
  });
});

describe('privacy (AGENTS.md rules 2 and 12; US-05 AC6)', () => {
  it('no state and no log line holds a credential, the token, a whole host or the code', async () => {
    const h = await setupHandoff();
    await h.save('Trial Monday', 'OLD1', SERVER, { ...ACTIVE, expiresAt: NOW + HOUR });
    h.answers = { USER2: REFUSED, USER3: NO_ANSWER };
    const receiver = h.service.receive();
    const states: unknown[] = [];
    receiver.state.subscribe((state) => states.push(state));
    await flush();
    h.companion.waiting = envelopeOf(
      sentAccount('USER1', SERVER, 'USER1 at provider.example'),
      sentAccount('USER2', OTHER_SERVER),
      sentAccount('USER3', THIRD_SERVER),
    );
    await h.pass(2_000);
    receiver.tickAll(true);
    await receiver.keep();
    expect(states.length).toBeGreaterThan(5);
    expect(JSON.stringify(states)).not.toMatch(/USER\d|NEW-|PASS|provider\.example|token/);
    const lines = JSON.stringify(h.t.log.lines);
    expect(lines).toContain('handoff: accounts received');
    expect(lines).not.toMatch(new RegExp(`USER|NEW-|PASS|provider\\.example|482913|${TOKEN}`));
    // Every credential received is on the logger's list before anything is sent with it.
    expect(h.t.redacted[h.t.redacted.length - 1]).toEqual(
      expect.arrayContaining(['USER1', 'NEW-USER1', 'USER2', 'NEW-USER2']),
    );
    receiver.dispose();
  });
});
