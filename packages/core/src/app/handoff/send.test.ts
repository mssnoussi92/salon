// The phone's side of the handoff (CORE-17; ADR-0012 §7; US-05 AC2, AC5, AC7; 05 §4.3.2): saved
// accounts and a new one, and what each failure means. A companion in memory, the account
// services over the real salon-library.
import { describe, expect, it } from 'vitest';
import { flush } from '../../data/catalogue.test-support.ts';
import { fail, type AccountId, type AppErrorExtra, type ErrorCode } from '../../domain/index.ts';
import { HANDOFF_MAX_ACCOUNTS } from '../../schemas/index.ts';
import { ACTIVE, OTHER_SERVER, SERVER, form } from '../accounts/accounts.test-support.ts';
import type { AccountDraft } from '../accounts/index.ts';
import { setupHandoff, type TestHandoff } from './handoff.test-support.ts';

const CODE = '482913';

function draftOf(h: TestHandoff, username: string, server = SERVER): AccountDraft {
  const made = h.t.accounts.draft('xtream', form(server, username, `PASS-${username}`));
  if (!made.ok) throw new Error('bad placeholder form');
  return made.value;
}

describe('saved accounts (ADR-0012 §7)', () => {
  it('sends the chosen ones in Accounts’ order, with their stored names, asking no provider', async () => {
    const h = await setupHandoff();
    const a = await h.save('Trial Monday', 'USER1');
    await h.save('Not chosen', 'USER2');
    const c = await h.save('Backup', 'USER3', OTHER_SERVER);
    h.t.data.checks.length = 0;
    await expect(h.service.send(CODE, [c, a])).resolves.toEqual({ kind: 'sent', count: 2 });
    expect(h.companion.sent).toEqual([
      {
        code: CODE,
        envelope: {
          v: 2,
          enc: 'none',
          accounts: [
            {
              sourceType: 'xtream',
              nickname: 'Trial Monday',
              config: { baseUrl: SERVER },
              secrets: { username: 'USER1', password: 'PASS-USER1' },
            },
            {
              sourceType: 'xtream',
              nickname: 'Backup',
              config: { baseUrl: OTHER_SERVER },
              secrets: { username: 'USER3', password: 'PASS-USER3' },
            },
          ],
        },
      },
    ]);
    expect(h.t.data.checks).toEqual([]);
  });

  it('sends the same server and user name once, the first', async () => {
    const h = await setupHandoff();
    const a = await h.save('First', 'USER1');
    const b = await h.save('Its double', 'USER1');
    await expect(h.service.send(CODE, [a, b])).resolves.toEqual({ kind: 'sent', count: 1 });
    expect(h.companion.sent[0]?.envelope.accounts.map((one) => one.nickname)).toEqual(['First']);
  });

  it('sends nothing when one can’t be read, and says which', async () => {
    const h = await setupHandoff();
    const a = await h.save('Trial Monday', 'USER1');
    const b = await h.save('Backup', 'USER2');
    await h.t.secretStore.delete(b);
    const gone = '0'.repeat(32) as AccountId;
    await expect(h.service.send(CODE, [a, b, gone])).resolves.toEqual({
      kind: 'failed',
      why: 'accounts',
      error: { code: 'STORAGE_LOST', op: 'send-handoff' },
      ids: [b, gone],
    });
    await expect(h.service.send(CODE, [])).resolves.toMatchObject({ why: 'accounts', ids: [] });
    expect(h.companion.sent).toEqual([]);
  });

  it('sends 40 at most', async () => {
    const h = await setupHandoff();
    const ids: AccountId[] = [];
    for (let i = 0; i <= HANDOFF_MAX_ACCOUNTS; i += 1) {
      ids.push(await h.save(`Trial ${String(i)}`, `USER${String(i)}`));
    }
    await expect(h.service.send(CODE, ids)).resolves.toMatchObject({ why: 'too-many' });
    expect(h.companion.sent).toEqual([]);
    await expect(h.service.send(CODE, ids.slice(1))).resolves.toEqual({ kind: 'sent', count: 40 });
  });
});

describe('what a failure means (05 §4.3.2; 03 §6.2)', () => {
  it.each<[string, ErrorCode, AppErrorExtra]>([
    ['code', 'HANDOFF_CODE_EXPIRED', { httpStatus: 404 }],
    ['code', 'HANDOFF_CODE_EXPIRED', { httpStatus: 410 }],
    ['limited', 'HANDOFF_RATE_LIMITED', { httpStatus: 429 }],
    ['refused', 'COMPANION_UNAVAILABLE', { httpStatus: 404 }],
    ['refused', 'COMPANION_UNAVAILABLE', { httpStatus: 413 }],
    ['refused', 'COMPANION_UNAVAILABLE', { httpStatus: 503 }],
    ['unsure', 'COMPANION_UNAVAILABLE', { httpStatus: 502 }],
    ['unsure', 'COMPANION_UNAVAILABLE', { httpStatus: 504 }],
    ['unsure', 'COMPANION_UNAVAILABLE', { details: 'timeout' }],
    ['unsure', 'DEVICE_OFFLINE', {}],
  ])('%s: %s %o', async (why, code, extra) => {
    const h = await setupHandoff();
    const a = await h.save('Trial Monday', 'USER1');
    h.companion.failure = fail(code, 'send-handoff', extra);
    await expect(h.service.send(CODE, [a])).resolves.toEqual({
      kind: 'failed',
      why,
      error: { code, op: 'send-handoff', ...extra },
    });
  });

  it.each(['', '48291', '4829130', '48291a', '../482'])(
    'never asks with “%s”: it isn’t a code',
    async (code) => {
      const h = await setupHandoff();
      const a = await h.save('Trial Monday', 'USER1');
      await expect(h.service.send(code, [a])).resolves.toMatchObject({ why: 'code' });
      expect(h.companion.sent).toEqual([]);
    },
  );
});

describe('a new account (ONB-06 first)', () => {
  it('checks it, then sends it; saved here only when asked', async () => {
    const h = await setupHandoff();
    const draft = draftOf(h, 'USER1');
    const account = { draft, nickname: ' Trial\tTuesday ', save: false };
    await expect(h.service.sendNew(CODE, account)).resolves.toEqual({
      send: { kind: 'sent', count: 1 },
      saveError: null,
    });
    expect(h.t.data.checks).toHaveLength(1);
    expect(h.companion.sent[0]?.envelope.accounts).toEqual([
      { ...draft, nickname: 'Trial Tuesday' },
    ]);
    expect(h.t.session.accounts.get()).toEqual([]);

    await h.service.sendNew(CODE, { ...account, save: true });
    expect(h.t.session.accounts.get().map((view) => view.nickname)).toEqual(['Trial Tuesday']);
  });

  it.each([
    [fail('AUTH_REFUSED', 'check-account'), 'AUTH_REFUSED', undefined],
    [fail('PROVIDER_UNREACHABLE', 'check-account'), 'PROVIDER_UNREACHABLE', undefined],
    [{ ...ACTIVE, state: 'expired' }, 'ACCOUNT_EXPIRED', { ...ACTIVE, state: 'expired' }],
    [{ ...ACTIVE, state: 'banned' }, 'ACCOUNT_DISABLED', { ...ACTIVE, state: 'banned' }],
  ] as const)('sends and saves nothing when the check fails (%#)', async (answer, code, status) => {
    const h = await setupHandoff();
    h.answers = { USER1: answer };
    const account = { draft: draftOf(h, 'USER1'), nickname: 'Trial', save: true };
    await expect(h.service.sendNew(CODE, account)).resolves.toEqual({
      send: {
        kind: 'failed',
        why: 'check',
        error: { code, op: 'check-account' },
        ...(status === undefined ? {} : { status }),
      },
      saveError: null,
    });
    expect(h.companion.sent).toEqual([]);
    expect(h.t.session.accounts.get()).toEqual([]);
  });

  it('saves it whatever becomes of the send, and neither checks nor saves it twice', async () => {
    const h = await setupHandoff();
    const account = { draft: draftOf(h, 'USER1'), nickname: 'Trial', save: true };
    h.companion.failure = fail('HANDOFF_CODE_EXPIRED', 'send-handoff', { httpStatus: 404 });
    await expect(h.service.sendNew('482914', account)).resolves.toMatchObject({
      send: { why: 'code' },
      saveError: null,
    });
    await flush();
    const [saved] = h.t.session.accounts.get();
    expect(saved?.nickname).toBe('Trial');
    const { events } = h.t;
    events.length = 0;
    h.companion.failure = null;
    await expect(h.service.sendNew(CODE, account)).resolves.toMatchObject({
      send: { kind: 'sent' },
    });
    expect(events).toEqual([]);
    expect(h.t.session.accounts.get()).toHaveLength(1);
  });

  it('updates the saved account it repeats', async () => {
    const h = await setupHandoff();
    const a = await h.save('Trial Monday', 'USER1');
    const made = h.t.accounts.draft('xtream', form(SERVER, 'USER1', 'PASS2'));
    if (!made.ok) throw new Error('bad placeholder form');
    await h.service.sendNew(CODE, { draft: made.value, nickname: 'Other name', save: true });
    expect(h.t.session.accounts.get().map((view) => view.nickname)).toEqual(['Trial Monday']);
    expect((await h.t.secretStore.get(a))?.password).toBe('PASS2');
  });

  it('goes beside a saved account whose login can’t be read, never in its place (AND-03b)', async () => {
    const h = await setupHandoff();
    const papa = await h.save('Papa', 'USER1');
    const read = h.t.secretStore.get.bind(h.t.secretStore);
    h.t.secretStore.get = (id) =>
      id === papa ? Promise.reject(fail('STORAGE_LOST', 'start')) : read(id);
    const account = { draft: draftOf(h, 'USER3'), nickname: 'Nour', save: true };
    await expect(h.service.sendNew(CODE, account)).resolves.toMatchObject({ saveError: null });
    expect(h.t.session.accounts.get().map((view) => view.nickname)).toEqual(['Papa', 'Nour']);
    expect((await read(papa))?.username).toBe('USER1');
  });

  it('is sent all the same when it can’t be saved here, and says so', async () => {
    const h = await setupHandoff();
    h.t.secretStore.set = () => Promise.reject(fail('STORAGE_FULL', 'save-library'));
    const account = { draft: draftOf(h, 'USER1'), nickname: 'Trial', save: true };
    await expect(h.service.sendNew(CODE, account)).resolves.toMatchObject({
      send: { kind: 'sent', count: 1 },
      saveError: { code: 'STORAGE_FULL', op: 'save-account' },
    });
  });
});

describe('privacy (AGENTS.md rules 2 and 12)', () => {
  it('no outcome and no log line holds a credential, a host, a name or the code', async () => {
    const h = await setupHandoff();
    const a = await h.save('Trial Monday', 'USER1');
    const outcomes: unknown[] = [await h.service.send(CODE, [a])];
    h.companion.failure = fail('COMPANION_UNAVAILABLE', 'send-handoff', { httpStatus: 503 });
    outcomes.push(await h.service.send(CODE, [a]));
    const account = { draft: draftOf(h, 'USER2'), nickname: 'Trial Tuesday', save: true };
    outcomes.push(await h.service.sendNew(CODE, account));
    const said = JSON.stringify([outcomes, h.t.log.lines]);
    expect(said).toContain('handoff: not sent');
    expect(said).not.toMatch(/USER|PASS|provider\.example|Trial|482913/);
  });
});
