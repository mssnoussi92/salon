// Autoplay next episode's device setting (US-35 AC2; stored-setting.ts): on until the stored choice
// is read; a choice at once, then its record; a value that isn't a choice ignored; a failed write
// put back. The read and write rules shared with When a stream fails are proven in
// other-sources-setting.test.ts. The channel watched last (CORE-11e) is kept the same way: none on a
// new device, read back with its date, and none again once cleared. An in-memory `salon-library`
// settings store.
import { LAST_CHANNEL_SETTING, LIBRARY_STORES } from '@salon/core/app';
import {
  appError,
  AppFailure,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type LastChannel,
} from '@salon/core/domain';
import type { Db, Logger } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import { AUTOPLAY_SETTING } from './setting-keys.ts';
import {
  createAutoplaySetting,
  createLastChannelSetting,
  createStartSetting,
} from './stored-setting.ts';

const NOW = 1_766_000_000_000;
const clock = { now: () => NOW };

function logger() {
  return { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } satisfies Logger;
}

/** `salon-library`'s settings store in memory, with `value` stored for the setting `key`. */
function memoryDb(value?: unknown, key: string = AUTOPLAY_SETTING) {
  const rows = new Map<unknown, unknown>();
  if (value !== undefined) rows.set(key, { key, value });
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

  it('reads the record again after an import, also once a choice was made (US-41)', async () => {
    const { db, rows } = memoryDb();
    const setting = createAutoplaySetting({ db, clock, log: logger() });
    await setting.set(true);
    rows.set(AUTOPLAY_SETTING, { key: AUTOPLAY_SETTING, value: false, updatedAt: NOW + 1 });
    await setting.load();
    expect(setting.value.get()).toBe(false);
    // A choice made while it is read wins, as at start.
    const loading = setting.load();
    void setting.set(true);
    await loading;
    expect(setting.value.get()).toBe(true);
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

describe('createStartSetting (PERS-05)', () => {
  it('Home on a new device; the last channel kept under `start.screen` and read back', async () => {
    const { db, rows } = memoryDb();
    const setting = createStartSetting({ db, clock, log: logger() });
    await setting.load();
    expect(setting.value.get()).toBe('home');
    await setting.set('last-channel');
    expect(rows.get('start.screen')).toMatchObject({ value: 'last-channel' });
    const next = createStartSetting({ db, clock, log: logger() });
    await next.load();
    expect(next.value.get()).toBe('last-channel');
  });

  it.each([true, 'movies', null, { screen: 'last-channel' }])('%j is Home', async (value) => {
    const { db } = memoryDb(value, 'start.screen');
    const setting = createStartSetting({ db, clock, log: logger() });
    await setting.load();
    expect(setting.value.get()).toBe('home');
  });
});

describe('createLastChannelSetting (CORE-11e)', () => {
  const libraryKey = libraryKeyOf(
    sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
  );
  const CHANNEL: LastChannel = {
    itemKey: itemKeyOf(libraryKey, 'live', '5'),
    libraryKey,
    kind: 'live',
    snapshot: { title: 'Example TV' },
    watchedAt: NOW - 1,
  };

  it('none on a new device; kept under `live.lastChannel`, read back with its date, and cleared', async () => {
    const { db, rows } = memoryDb();
    const setting = createLastChannelSetting({ db, clock, log: logger() });
    await setting.load();
    expect(setting.value.get()).toBeNull();
    await setting.set(CHANNEL);
    expect(rows.get('live.lastChannel')).toEqual({
      key: 'live.lastChannel',
      value: CHANNEL,
      updatedAt: NOW,
    });

    const next = createLastChannelSetting({ db, clock, log: logger() });
    await next.load();
    expect(next.value.get()).toEqual(CHANNEL);
    await next.set(null);
    const last = createLastChannelSetting({ db, clock, log: logger() });
    await last.load();
    expect(last.value.get()).toBeNull();
  });

  it('a damaged record is none', async () => {
    const damaged = { ...CHANNEL, itemKey: itemKeyOf(libraryKey, 'movie', '5') };
    const { db } = memoryDb(damaged, LAST_CHANNEL_SETTING);
    const setting = createLastChannelSetting({ db, clock, log: logger() });
    await setting.load();
    expect(setting.value.get()).toBeNull();
  });
});
