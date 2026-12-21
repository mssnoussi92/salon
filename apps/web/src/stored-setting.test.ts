// Autoplay next episode's device setting (US-35 AC2; stored-setting.ts): on until the stored choice
// is read; a choice at once, then its record; a value that isn't a choice ignored; a failed write
// put back. The read and write rules shared with When a stream fails are proven in
// other-sources-setting.test.ts. An in-memory `salon-library` settings store.
import { LIBRARY_STORES } from '@salon/core/app';
import { appError, AppFailure } from '@salon/core/domain';
import type { Db, Logger } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import { AUTOPLAY_SETTING, createAutoplaySetting } from './stored-setting.ts';

const NOW = 1_766_000_000_000;
const clock = { now: () => NOW };

function logger() {
  return { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } satisfies Logger;
}

/** `salon-library`'s settings store in memory, with `value` stored for the setting. */
function memoryDb(value?: unknown) {
  const rows = new Map<unknown, unknown>();
  if (value !== undefined) rows.set(AUTOPLAY_SETTING, { key: AUTOPLAY_SETTING, value });
  const put = vi.fn((_store: string, record: unknown) => {
    rows.set((record as { readonly key: string }).key, record);
    return Promise.resolve();
  });
  const get = (_store: string, key: unknown) => Promise.resolve(rows.get(key));
  return { db: { get, put } as unknown as Db, put, rows };
}

describe('createAutoplaySetting', () => {
  it('is on for a new device, and until the stored choice is read', async () => {
    const fresh = createAutoplaySetting({ db: memoryDb().db, clock, log: logger() });
    await fresh.load();
    expect(fresh.value.get()).toBe(true);
    const off = createAutoplaySetting({ db: memoryDb(false).db, clock, log: logger() });
    expect(off.value.get()).toBe(true);
    await off.load();
    expect(off.value.get()).toBe(false);
  });

  it('a choice applies at once, and is kept under `playback.autoplayNext`', async () => {
    const { db, put, rows } = memoryDb();
    const setting = createAutoplaySetting({ db, clock, log: logger() });
    const saved = setting.set(false);
    expect(setting.value.get()).toBe(false);
    await saved;
    expect(put).toHaveBeenCalledExactlyOnceWith(LIBRARY_STORES.settings, expect.anything());
    expect(rows.get('playback.autoplayNext')).toEqual({
      key: 'playback.autoplayNext',
      value: false,
      updatedAt: NOW,
    });
  });

  it('ignores a stored value that isn’t on or off', async () => {
    const setting = createAutoplaySetting({ db: memoryDb('off').db, clock, log: logger() });
    await setting.load();
    expect(setting.value.get()).toBe(true);
  });

  it('a write that fails puts it back and rejects; the log carries the code only', async () => {
    const { db, put } = memoryDb();
    put.mockRejectedValueOnce(new AppFailure(appError('STORAGE_FULL', 'save-settings')));
    const log = logger();
    const setting = createAutoplaySetting({ db, clock, log });
    await expect(setting.set(false)).rejects.toMatchObject({ error: { code: 'STORAGE_FULL' } });
    expect(setting.value.get()).toBe(true);
    expect(log.warn).toHaveBeenCalledExactlyOnceWith('autoplay: the setting was not saved', {
      code: 'STORAGE_FULL',
    });
  });
});
