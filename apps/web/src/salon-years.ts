// Whether this device had films by language and by year the last time (US-74): yes or no, and nothing else
// of the film database's is on its disk (ADR-0024 §9). A lazy chunk, read before the rail is made: a device
// that had them waits a little longer for its home server, and says so when that doesn't answer.
import {
  createStoredSetting,
  type StoredSetting,
  type StoredSettingDeps,
} from './stored-setting.ts';

/** Never rejects once it is loaded. */
export async function openYears(deps: StoredSettingDeps): Promise<StoredSetting<boolean>> {
  const years = createStoredSetting(deps, {
    key: 'salon.years',
    name: 'films by year',
    initial: false,
    is: (value): value is boolean => typeof value === 'boolean',
  });
  await years.load();
  return years;
}
