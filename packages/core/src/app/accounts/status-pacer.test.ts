// The account-check pacing on its own (US-06 AC4, US-55 AC4; 03 §6.3): a fake `send` the test
// answers, the test clock. Placeholders only.
import { describe, expect, it } from 'vitest';
import { ACCOUNT, OTHER_ACCOUNT, flush, testClock } from '../../data/catalogue.test-support.ts';
import { AppFailure, fail, type AccountId, type AccountStatus } from '../../domain/index.ts';
import { ACTIVE, deferred, type Deferred } from './accounts.test-support.ts';
import { STATUS_MIN_INTERVAL_MS } from './index.ts';
import { createStatusPacer } from './status-pacer.ts';

function setup() {
  const clock = testClock();
  const sent: { id: AccountId; signal: AbortSignal; answer: Deferred<AccountStatus> }[] = [];
  const answered: AccountStatus[] = [];
  let changes = 0;
  const pacer = createStatusPacer({
    clock,
    send(id, signal) {
      const answer = deferred<AccountStatus>();
      sent.push({ id, signal, answer });
      return answer.promise;
    },
    onAnswer: (_id, status) => answered.push(status),
    onChange: () => {
      changes += 1;
    },
  });
  /** Answers the last check sent. */
  const answer = async (outcome: AccountStatus | Error = ACTIVE): Promise<void> => {
    const last = sent[sent.length - 1];
    if (last === undefined) throw new Error('nothing sent');
    if (outcome instanceof Error) last.answer.reject(outcome);
    else last.answer.resolve(outcome);
    await flush();
  };
  return { clock, sent, answered, pacer, answer, changes: () => changes };
}

const WINDOW = STATUS_MIN_INTERVAL_MS;

describe('createStatusPacer', () => {
  it('sends the first check, shares it while it runs, and answers with it', async () => {
    const t = setup();
    const first = t.pacer.refresh(ACCOUNT, 'start');
    const second = t.pacer.refresh(ACCOUNT, 'user');
    expect(t.sent).toHaveLength(1);
    expect(t.pacer.checking(ACCOUNT)).toBe(true);
    await t.answer();
    await expect(first).resolves.toBe(ACTIVE);
    await expect(second).resolves.toBe(ACTIVE);
    expect(t.answered).toEqual([ACTIVE]);
    expect(t.pacer.checking(ACCOUNT)).toBe(false);
    expect(t.changes()).toBe(2);
  });

  it('sends at most one check per 30 s per account (US-06 AC4, US-55 AC4)', async () => {
    const t = setup();
    void t.pacer.refresh(ACCOUNT, 'start');
    await t.answer();
    t.clock.advance(WINDOW - 1);
    await expect(t.pacer.refresh(ACCOUNT, 'user')).resolves.toBe(ACTIVE);
    await expect(t.pacer.refresh(ACCOUNT, 'timer')).resolves.toBe(ACTIVE);
    expect(t.sent).toHaveLength(1);
    // Another account has its own window.
    void t.pacer.refresh(OTHER_ACCOUNT, 'user');
    expect(t.sent.map((s) => s.id)).toEqual([ACCOUNT, OTHER_ACCOUNT]);
    t.clock.advance(1);
    void t.pacer.refresh(ACCOUNT, 'user');
    expect(t.sent).toHaveLength(3);
  });

  it('gives a failure again within the window: a refused login is never sent again by itself', async () => {
    const t = setup();
    const first = t.pacer.refresh(ACCOUNT, 'start');
    await t.answer(fail('AUTH_REFUSED', 'check-account', { httpStatus: 401 }));
    await expect(first).rejects.toMatchObject({ error: { code: 'AUTH_REFUSED' } });
    expect(t.pacer.error(ACCOUNT)).toEqual({
      code: 'AUTH_REFUSED',
      op: 'check-account',
      httpStatus: 401,
    });
    const again = t.pacer.refresh(ACCOUNT, 'user');
    await expect(again).rejects.toBeInstanceOf(AppFailure);
    await expect(again).rejects.toMatchObject({ error: { code: 'AUTH_REFUSED' } });
    expect(t.sent).toHaveLength(1);
  });

  it('turns any failure into an AppFailure of the check, with no message', async () => {
    const t = setup();
    const first = t.pacer.refresh(ACCOUNT, 'user');
    await t.answer(new TypeError('http://provider.example:8080/player_api.php?password=PASS'));
    await expect(first).rejects.toMatchObject({ error: { code: 'UNKNOWN', op: 'check-account' } });
    expect(JSON.stringify(t.pacer.error(ACCOUNT))).not.toContain('PASS');
    // A check that answers clears it.
    t.clock.advance(WINDOW);
    void t.pacer.refresh(ACCOUNT, 'user');
    await t.answer();
    expect(t.pacer.error(ACCOUNT)).toBeNull();
  });

  it('lets the classifier through once per window (03 §6.3)', async () => {
    const t = setup();
    void t.pacer.refresh(ACCOUNT, 'start');
    await t.answer();
    t.clock.advance(5_000);
    const bypass = t.pacer.refresh(ACCOUNT, 'play-refused');
    expect(t.sent).toHaveLength(2);
    const expired: AccountStatus = { ...ACTIVE, state: 'expired' };
    await t.answer(expired);
    await expect(bypass).resolves.toBe(expired);
    // A second refusal within 30 s of the bypass gets its answer.
    t.clock.advance(WINDOW - 1);
    await expect(t.pacer.refresh(ACCOUNT, 'play-refused')).resolves.toBe(expired);
    expect(t.sent).toHaveLength(2);
    t.clock.advance(1);
    void t.pacer.refresh(ACCOUNT, 'play-refused');
    expect(t.sent).toHaveLength(3);
  });

  it('measures the provider’s time from the check, by the monotonic clock (US-09 AC3)', async () => {
    const t = setup();
    expect(t.pacer.serverNow(ACCOUNT)).toBeUndefined();
    void t.pacer.refresh(ACCOUNT, 'start');
    // The provider is 10 minutes ahead of the device.
    await t.answer({ ...ACTIVE, checkedAt: t.clock.now(), clockOffsetMs: 600_000 });
    const at = t.clock.now();
    t.clock.advance(60_000);
    // The device's clock is set an hour back: the provider's time doesn't move with it.
    t.clock.setWall(at - 3_600_000);
    expect(t.pacer.serverNow(ACCOUNT)).toBe(at + 600_000 + 60_000);
  });

  it('has no provider time from a check without one, or one that failed', async () => {
    const t = setup();
    const noOffset: AccountStatus = { state: 'active', expiresAt: null, checkedAt: 1 };
    void t.pacer.refresh(ACCOUNT, 'start');
    await t.answer(noOffset);
    expect(t.pacer.serverNow(ACCOUNT)).toBeUndefined();
    void t.pacer.refresh(OTHER_ACCOUNT, 'start').catch(() => undefined);
    await t.answer(new Error('down'));
    expect(t.pacer.serverNow(OTHER_ACCOUNT)).toBeUndefined();
  });

  it('counts a check made elsewhere', async () => {
    const t = setup();
    t.clock.advance(1_000);
    t.pacer.seed(ACCOUNT, { status: ACTIVE, sentAt: 500, answeredAt: 900 });
    expect(t.pacer.sentAt(ACCOUNT)).toBe(500);
    await expect(t.pacer.refresh(ACCOUNT, 'start')).resolves.toBe(ACTIVE);
    expect(t.sent).toHaveLength(0);
  });

  it('aborts and drops the check of an account it forgets', async () => {
    const t = setup();
    const running = t.pacer.refresh(ACCOUNT, 'user');
    const [check] = t.sent;
    t.pacer.forget(ACCOUNT);
    expect(check?.signal.aborted).toBe(true);
    await t.answer();
    await expect(running).rejects.toMatchObject({ error: { code: 'UNKNOWN' } });
    expect(t.answered).toEqual([]);
    expect(t.pacer.sentAt(ACCOUNT)).toBeUndefined();
    // A failure of a forgotten check isn't kept either.
    const next = t.pacer.refresh(ACCOUNT, 'user');
    t.pacer.forget(ACCOUNT);
    await t.answer(fail('PROVIDER_DOWN', 'check-account'));
    await expect(next).rejects.toMatchObject({ error: { code: 'PROVIDER_DOWN' } });
    expect(t.pacer.error(ACCOUNT)).toBeNull();
  });

  it('aborts every check at dispose', () => {
    const t = setup();
    void t.pacer.refresh(ACCOUNT, 'user').catch(() => undefined);
    void t.pacer.refresh(OTHER_ACCOUNT, 'user').catch(() => undefined);
    t.pacer.dispose();
    expect(t.sent.map((s) => s.signal.aborted)).toEqual([true, true]);
    expect(t.pacer.checking(ACCOUNT)).toBe(false);
  });
});
