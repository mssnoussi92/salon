// Ordered schema migrations (03 §5.7; ADR-0007 §1), the runner both versioned databases share:
// `salon-library` migrates its data step by step and never deletes it (CORE-08); `salon-cache`
// drops and rebuilds its stores in its step (CORE-07b). The idb adapter (platform-web/db,
// CORE-07a) runs the result inside `onupgradeneeded`, all or nothing.
import { fail } from '../domain/index.ts';
import type { DbSchema, DbTx, UpgradeFn } from '../ports/index.ts';

/**
 * Brings the database from version `n` to `n + 1`, inside the version-change transaction: schema
 * changes, then data moves through the DbTx calls. It awaits only DbTx calls (ports/storage.ts).
 */
export type UpgradeStep = (tx: DbTx & DbSchema) => Promise<void>;

/**
 * An UpgradeFn that runs `steps[oldVersion]` up to `steps[newVersion - 1]`, in order (03 §5.7:
 * "ordered migration functions `migrations[n](tx)`"). `steps[0]` builds version 1 from nothing,
 * so a new database runs every step and an existing one only those it lacks. A version without a
 * step rejects with UNKNOWN, op `start`, before any step runs; a rejected step rejects the
 * upgrade. Either way the database keeps its old version.
 */
export function upgradeInSteps(steps: readonly UpgradeStep[]): UpgradeFn {
  return async (tx, oldVersion, newVersion) => {
    if (newVersion > steps.length) {
      throw fail('UNKNOWN', 'start', { details: `No upgrade step to version ${newVersion}` });
    }
    for (let version = oldVersion; version < newVersion; version += 1) {
      const step = steps[version];
      if (step === undefined) {
        throw fail('UNKNOWN', 'start', { details: `No upgrade step to version ${version + 1}` });
      }
      await step(tx);
    }
  };
}
