// "Live TV from every account" (CORE-19d; ADR-0020 §4.1, §9.8; US-66 AC2, US-67 AC7): the device
// setting `live.allAccounts`, whether Live TV is grouped, and whose lists it shows. A module apart
// from ./grouped-live.ts, so Settings and the root read it without the lists. Main thread.
//
// - The record is salon-library's (03 §5.2): a boolean only, never an account. Logs carry codes.
// - Grouped: AccountsView's `together`, and the setting on, which is the default. With one account alone
//   left and the account in use ended, whatever the setting: there is one Live TV to show, the one left's.
import { toAppError } from '../../domain/index.ts';
import { derived, writable } from '../../ports/index.ts';
import { failAs } from '../accounts/rules.ts';
import type { LIBRARY_STORES } from '../library/library-db.ts';
import { DEFAULT_GROUPED_LIVE, GROUPED_LIVE_SETTING } from './limits.ts';
import type { GroupedLiveSetting, GroupedLiveSettingDeps } from './types.ts';

/** A device `Setting` record (03 §5.2). */
interface SettingRecord {
  readonly key: string;
  readonly value: unknown;
  readonly updatedAt: number;
}

/** salon-library's `settings` store, checked by its type only (as ./accounts-view.ts does). */
const SETTINGS_STORE: typeof LIBRARY_STORES.settings = 'settings';

export function createGroupedLiveSetting(deps: GroupedLiveSettingDeps): GroupedLiveSetting {
  const { view, accounts, db, clock, log } = deps;
  const setting = writable<boolean>(DEFAULT_GROUPED_LIVE);
  /** What the device keeps, as far as this page knows: a failed write goes back to it. */
  let kept = DEFAULT_GROUPED_LIVE;
  /** Counts `setSetting`: a stored value read after one, or an older write that fails, sets none. */
  let writes = 0;
  const enabled = derived(
    [view.together, view.takingPart, setting],
    ([together, ids, on]) => together && (on || ids.length === 1),
  );
  const shows = derived([enabled, accounts], ([grouped, views]) =>
    grouped ? 'all' : (views.find((account) => account.isActive)?.id ?? null),
  );

  return {
    setting,
    enabled,
    shows,

    setSetting(on) {
      writes += 1;
      const mine = writes;
      setting.set(on);
      const record: SettingRecord = {
        key: GROUPED_LIVE_SETTING,
        value: on,
        updatedAt: clock.now(),
      };
      return new Promise<void>((resolve) => {
        resolve(db.put<SettingRecord>(SETTINGS_STORE, record));
      }).then(
        () => {
          kept = on;
        },
        (caught: unknown) => {
          const failure = failAs(caught, 'save-settings');
          log.warn('grouped live: the setting was not saved', { code: failure.error.code });
          if (mine === writes) setting.set(kept);
          throw failure;
        },
      );
    },

    async load() {
      const before = writes;
      try {
        const record = await db.get<SettingRecord>(SETTINGS_STORE, GROUPED_LIVE_SETTING);
        const value = record?.value;
        if (writes === before && typeof value === 'boolean') {
          kept = value;
          setting.set(value);
        }
      } catch (caught) {
        log.warn('grouped live: the setting was not read', {
          code: toAppError(caught, 'load-library').code,
        });
      }
    },
  };
}
