// The account changes are a lazy part (CHORE-BUDGET-3; docs/04 B7): what a press gives when the part
// doesn't load, and that the next one asks for it again. What each change does is in
// account-service.test.ts. Placeholders only (rule 2).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Changes from './account-changes.ts';
import { NOW, draftOf, saveAccount, setupAccounts } from './accounts.test-support.ts';
import { UNCHECKED } from './index.ts';

/** The part as a server that is gone gives it. */
const part = vi.hoisted(() => ({ gone: false, asked: 0 }));
vi.mock('./account-changes.ts', async (original) => {
  const real = await original<typeof Changes>();
  const createAccountChanges: typeof real.createAccountChanges = (...given) => {
    part.asked += 1;
    if (part.gone) throw new TypeError('Failed to fetch dynamically imported module');
    return real.createAccountChanges(...given);
  };
  return { ...real, createAccountChanges };
});

beforeEach(() => {
  part.gone = false;
  part.asked = 0;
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
});
