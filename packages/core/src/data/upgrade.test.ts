// upgradeInSteps (03 §5.7) against a recording fake; the real version-change transaction is tested
// in the browser with the idb adapter (platform-web/db, CORE-07a).
import { describe, expect, it } from 'vitest';
import { AppFailure, toAppError } from '../domain/index.ts';
import type { DbSchema, DbTx } from '../ports/index.ts';
import { upgradeInSteps, type UpgradeStep } from './upgrade.ts';

function fakeTx(): DbTx & DbSchema {
  const unused = (): never => {
    throw new Error('not used by these tests');
  };
  return {
    storeNames: [],
    createStore: unused,
    deleteStore: unused,
    createIndex: unused,
    deleteIndex: unused,
    get: unused,
    put: unused,
    delete: unused,
    query: unused,
    clear: unused,
  };
}

function recordingSteps(count: number): { steps: UpgradeStep[]; ran: number[] } {
  const ran: number[] = [];
  const steps = Array.from({ length: count }, (_, index): UpgradeStep => async () => {
    await Promise.resolve();
    ran.push(index + 1);
  });
  return { steps, ran };
}

describe('upgradeInSteps (03 §5.7: ordered migrations)', () => {
  it('builds a new database with every step, in order', async () => {
    const { steps, ran } = recordingSteps(3);
    await upgradeInSteps(steps)(fakeTx(), 0, 3);
    expect(ran).toEqual([1, 2, 3]);
  });

  it('runs only the steps an existing database lacks', async () => {
    const { steps, ran } = recordingSteps(3);
    await upgradeInSteps(steps)(fakeTx(), 1, 3);
    expect(ran).toEqual([2, 3]);
  });

  it('stops at the version asked for', async () => {
    const { steps, ran } = recordingSteps(3);
    await upgradeInSteps(steps)(fakeTx(), 0, 2);
    expect(ran).toEqual([1, 2]);
  });

  it('passes the version-change transaction to every step', async () => {
    const tx = fakeTx();
    const seen: unknown[] = [];
    const step: UpgradeStep = async (t) => {
      await Promise.resolve();
      seen.push(t);
    };
    await upgradeInSteps([step, step])(tx, 0, 2);
    expect(seen).toEqual([tx, tx]);
  });

  it('refuses a version it has no step for, before running any step', async () => {
    const { steps, ran } = recordingSteps(2);
    const failure = await upgradeInSteps(steps)(fakeTx(), 0, 3).catch((caught: unknown) => caught);
    expect(failure).toBeInstanceOf(AppFailure);
    expect(toAppError(failure, 'load-library')).toEqual({
      code: 'UNKNOWN',
      op: 'start',
      details: 'No upgrade step to version 3',
    });
    expect(ran).toEqual([]);
  });

  it('refuses a hole in the steps', async () => {
    const { steps } = recordingSteps(1);
    const holed: UpgradeStep[] = [];
    holed[1] = steps[0] ?? (() => Promise.resolve());
    const failure = await upgradeInSteps(holed)(fakeTx(), 0, 2).catch((caught: unknown) => caught);
    expect(toAppError(failure, 'load-library')).toMatchObject({
      code: 'UNKNOWN',
      details: 'No upgrade step to version 1',
    });
  });

  it('rejects with what a step rejected with, and runs no later step', async () => {
    const { steps, ran } = recordingSteps(3);
    const broken = new AppFailure({ code: 'STORAGE_FULL', op: 'save-library' });
    steps[1] = () => Promise.reject(broken);
    await expect(upgradeInSteps(steps)(fakeTx(), 0, 3)).rejects.toBe(broken);
    expect(ran).toEqual([1]);
  });
});
