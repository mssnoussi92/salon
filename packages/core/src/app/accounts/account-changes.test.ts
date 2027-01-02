// The account changes are a lazy part (CHORE-BUDGET-3; docs/04 B7): what a press gives when the part
// doesn't load, and that the next one asks for it again. What each change does is in
// account-service.test.ts. Placeholders only (rule 2).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flush } from '../../data/catalogue.test-support.ts';
import { LIBRARY_STORES } from '../library/library-db.ts';
import type * as Changes from './account-changes.ts';
import { NOW, OTHER_SERVER, draftOf, saveAccount, setupAccounts } from './accounts.test-support.ts';
import { UNCHECKED } from './index.ts';

/** The part as a server that is gone gives it. */
const part = vi.hoisted(() => ({
  gone: false,
  asked: 0,
  /** Set: it never answers, until the test resolves it (a connection that died). */
  stalled: undefined as Promise<void> | undefined,
}));
vi.mock('./account-changes.ts', async (original) => {
  const real = await original<typeof Changes>();
  const createAccountChanges: typeof real.createAccountChanges = (...given) => {
    part.asked += 1;
    if (part.gone) throw new TypeError('Failed to fetch dynamically imported module');
    const made = real.createAccountChanges(...given);
    // The service awaits the import, so a promise stands in for an import that isn't over.
    return part.stalled === undefined ? made : (part.stalled.then(() => made) as never);
  };
  return { ...real, createAccountChanges };
});

beforeEach(() => {
  part.gone = false;
  part.asked = 0;
  part.stalled = undefined;
});

describe('the account changes, a part of their own', () => {
  it('a start asks for none; loaded ahead, a press asks for it no more', async () => {
    const t = await setupAccounts();
    expect(part.asked).toBe(0);
    await t.loadChanges();
    await saveAccount(t);
    expect(part.asked).toBe(1);
  });

  it('a press whose part doesn’t load fails for its own op, sends and writes nothing; the next one works', async () => {
    const t = await setupAccounts();
    part.gone = true;
    await expect(t.loadChanges()).resolves.toBeUndefined();
    const draft = draftOf(t.accounts);
    const refused = (op: string) => ({ error: { code: 'UNKNOWN', op } });
    await expect(t.accounts.validate(draft)).rejects.toMatchObject(refused('check-account'));
    await expect(t.accounts.save(draft, UNCHECKED, 'Example')).rejects.toMatchObject(
      refused('save-account'),
    );
    await expect(t.accounts.removeAll()).rejects.toMatchObject(refused('remove-all-accounts'));
    await expect(t.accounts.clearCache()).rejects.toMatchObject(refused('clear-cache'));
    const write = vi.fn(() => Promise.resolve({ added: [], result: 1 }));
    await expect(t.accounts.join(write)).rejects.toMatchObject(refused('import'));
    expect(write).not.toHaveBeenCalled();
    expect(t.data.checks).toEqual([]);
    expect(t.session.accounts.get()).toEqual([]);

    part.gone = false;
    const id = await saveAccount(t);
    expect(t.session.accounts.get()).toMatchObject([{ id, nickname: 'Example' }]);
  });

  it('several accounts in one go: none is kept, each says so, and nothing rejects (ADR-0012 §8)', async () => {
    const t = await setupAccounts();
    part.gone = true;
    const item = { draft: draftOf(t.accounts), status: UNCHECKED, nickname: 'Example' };
    await expect(t.accounts.keepAll([item, item])).resolves.toMatchObject({
      kept: [
        { ok: false, error: { code: 'UNKNOWN', op: 'save-account' } },
        { ok: false, error: { code: 'UNKNOWN', op: 'save-account' } },
      ],
      opened: null,
      openError: null,
    });
  });

  it('changes asked before it is there are made in the order of the presses', async () => {
    const t = await setupAccounts();
    const status = { ...UNCHECKED, checkedAt: NOW };
    const [first, second] = await Promise.all([
      t.accounts.save(draftOf(t.accounts), status, 'First'),
      t.accounts.save(draftOf(t.accounts), status, 'Second'),
    ]);
    await Promise.all([t.accounts.rename(second, 'Renamed'), t.accounts.remove(first)]);
    expect(t.session.accounts.get()).toMatchObject([{ id: second, nickname: 'Renamed' }]);
    expect(part.asked).toBe(1);
  });

  describe('a part that never answers is given up after 10 s, as one that didn’t load', () => {
    /** Two saved accounts, the first in use, and a start whose part is stalled. */
    async function stalledStart() {
      const before = await setupAccounts();
      const first = await saveAccount(before, 'First');
      const second = await saveAccount(before, 'Second', OTHER_SERVER);
      await before.session.activate(first);
      let answer = (): void => undefined;
      let refuse = (): void => undefined;
      part.stalled = new Promise((resolve, reject) => {
        answer = resolve;
        refuse = () => {
          reject(new TypeError('Failed to fetch dynamically imported module'));
        };
      });
      const t = await setupAccounts(before);
      await t.session.start();
      void t.loadChanges();
      const nicknames = () =>
        t.storage
          .rows('salon-library', LIBRARY_STORES.accounts)
          .map((row) => (row as { nickname: string }).nickname)
          .sort();
      return { t, first, second, answer, refuse, nicknames };
    }

    it('the switch of account behind a change isn’t held; the change that failed is never made late', async () => {
      const { t, first, second, answer, nicknames } = await stalledStart();
      expect(t.activeId.get()).toBe(first);
      const renamed = vi.fn();
      const failed = vi.fn();
      const switched = vi.fn();
      t.accounts.rename(first, 'Late').then(renamed, failed);
      void t.session.activate(second).then(switched);
      t.clock.advance(9_999);
      await flush();
      expect([failed, switched].map((seen) => seen.mock.calls.length)).toEqual([0, 0]);
      t.clock.advance(1);
      await flush();
      expect(failed).toHaveBeenCalledWith(
        expect.objectContaining({ error: { code: 'UNKNOWN', op: 'rename-account' } }),
      );
      expect(switched).toHaveBeenCalledTimes(1);
      expect(t.activeId.get()).toBe(second);

      // The answer comes after all: what was given up stays so, and the next press needs no wait.
      answer();
      await flush();
      expect(renamed).not.toHaveBeenCalled();
      expect(nicknames()).toEqual(['First', 'Second']);
      await t.accounts.rename(first, 'Again');
      expect(nicknames()).toEqual(['Again', 'Second']);
      expect(part.asked).toBe(2);
    });

    it('a press while it is still stalled ends the same way; once it is refused, the next one asks again', async () => {
      const { t, first, refuse, nicknames } = await stalledStart();
      for (const name of ['Late', 'Later']) {
        const failed = vi.fn();
        t.accounts.rename(first, name).catch(failed);
        t.clock.advance(10_000);
        await flush();
        expect(failed).toHaveBeenCalledTimes(1);
      }
      expect(part.asked).toBe(2);
      part.stalled = undefined;
      refuse();
      await flush();
      await t.accounts.rename(first, 'Again');
      expect(nicknames()).toEqual(['Again', 'Second']);
      expect(part.asked).toBe(3);
    });

    it('presses made together end together: each waits 10 s from its own press', async () => {
      const { t, first, second } = await stalledStart();
      const ended = vi.fn();
      const changes = [
        t.accounts.rename(first, 'One'),
        t.accounts.remove(second),
        t.accounts.clearCache(),
      ];
      for (const change of changes) change.catch(ended);
      t.clock.advance(10_000);
      await flush();
      expect(ended).toHaveBeenCalledTimes(3);
      expect(t.session.accounts.get()).toHaveLength(2);
    });

    it('a check and several accounts in one go: nothing is sent or kept, then or late', async () => {
      const { t, answer, nicknames } = await stalledStart();
      const checks = t.data.checks.length;
      const draft = draftOf(t.accounts);
      const refused = vi.fn();
      t.accounts.validate(draft).catch(refused);
      const kept = t.accounts.keepAll([{ draft, status: UNCHECKED, nickname: 'Third' }]);
      t.clock.advance(10_000);
      await expect(kept).resolves.toMatchObject({
        kept: [{ ok: false, error: { code: 'UNKNOWN', op: 'save-account' } }],
        opened: null,
      });
      expect(refused).toHaveBeenCalledWith(
        expect.objectContaining({ error: { code: 'UNKNOWN', op: 'check-account' } }),
      );
      answer();
      await flush();
      expect(t.data.checks).toHaveLength(checks);
      expect(nicknames()).toEqual(['First', 'Second']);
    });

    it('an answer within the 10 s makes the change, once, and leaves no timer that ends it', async () => {
      const { t, first, answer, nicknames } = await stalledStart();
      const done = t.accounts.rename(first, 'In time');
      t.clock.advance(9_000);
      answer();
      await done;
      t.clock.advance(60_000);
      await flush();
      expect(nicknames()).toEqual(['In time', 'Second']);
    });
  });
});
