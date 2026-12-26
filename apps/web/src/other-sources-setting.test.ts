// When a stream fails' setting on its own (US-66; other-sources-setting.ts): the policy's record,
// read and written as PLY-28's `createOtherSources` does, so the policy reads the choice made in
// Settings once US-65 wires it. An in-memory `salon-library` settings store; the real policy.
import {
  createOtherSources,
  LIBRARY_STORES,
  OTHER_SOURCES_SETTING,
  type AccountView,
} from '@salon/core/app';
import { appError, AppFailure } from '@salon/core/domain';
import { writable, type Db, type Logger, type PlaybackState } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import { createOtherSourcesSetting } from './other-sources-setting.ts';

const KEY = `${LIBRARY_STORES.settings}/${OTHER_SOURCES_SETTING}`;
const NOW = 1_766_000_000_000;

/** `salon-library`'s settings store in memory, keyed `<store>/<key>`. */
function memoryDb() {
  const rows = new Map<string, unknown>();
  const box = { rows, failReads: false, failWrites: false };
  const db: Pick<Db, 'get' | 'put'> = {
    get: <T>(store: string, key: unknown) =>
      box.failReads
        ? Promise.reject(new AppFailure(appError('STORAGE_LOST', 'load-library')))
        : Promise.resolve(rows.get(`${store}/${String(key)}`) as T | undefined),
    put: <T>(store: string, value: T) => {
      if (box.failWrites) {
        return Promise.reject(new AppFailure(appError('STORAGE_FULL', 'save-settings')));
      }
      rows.set(`${store}/${(value as { readonly key: string }).key}`, value);
      return Promise.resolve();
    },
  };
  return Object.assign(box, { db: db as Db });
}

function logger() {
  return { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } satisfies Logger;
}

const clock = { now: () => NOW };

describe('createOtherSourcesSetting', () => {
  it('is Switch automatically until the stored choice is read, then that choice, kept (J9)', async () => {
    const memory = memoryDb();
    memory.rows.set(KEY, { key: OTHER_SOURCES_SETTING, value: 'ask', updatedAt: 0 });
    const setting = createOtherSourcesSetting({ db: memory.db, clock, log: logger() });
    expect(setting.mode.get()).toBe('auto');
    await setting.load();
    expect(setting.mode.get()).toBe('ask');
  });

  it('ignores a stored value that isn’t a choice, and a read that fails logs its code only', async () => {
    const memory = memoryDb();
    memory.rows.set(KEY, { key: OTHER_SOURCES_SETTING, value: 'sometimes', updatedAt: 0 });
    const log = logger();
    const setting = createOtherSourcesSetting({ db: memory.db, clock, log });
    await setting.load();
    expect(setting.mode.get()).toBe('auto');
    memory.failReads = true;
    await expect(setting.load()).resolves.toBeUndefined();
    expect(log.warn).toHaveBeenCalledWith('other sources: the setting was not read', {
      code: 'STORAGE_LOST',
    });
  });

  it('applies a choice at once and stores it; a choice made before the read wins', async () => {
    const memory = memoryDb();
    memory.rows.set(KEY, { key: OTHER_SOURCES_SETTING, value: 'auto', updatedAt: 0 });
    const setting = createOtherSourcesSetting({ db: memory.db, clock, log: logger() });
    const saved = setting.setMode('off');
    expect(setting.mode.get()).toBe('off');
    await saved;
    await setting.load();
    expect(setting.mode.get()).toBe('off');
    expect(memory.rows.get(KEY)).toEqual({
      key: 'playback.otherSources',
      value: 'off',
      updatedAt: NOW,
    });
  });

  it('a write that fails puts the old choice back and rejects with save-settings', async () => {
    const memory = memoryDb();
    memory.failWrites = true;
    const log = logger();
    const setting = createOtherSourcesSetting({ db: memory.db, clock, log });
    const saved = setting.setMode('ask');
    expect(setting.mode.get()).toBe('ask');
    await expect(saved).rejects.toMatchObject({
      error: { code: 'STORAGE_FULL', op: 'save-settings' },
    });
    expect(setting.mode.get()).toBe('auto');
    expect(log.warn).toHaveBeenCalledWith('other sources: the setting was not saved', {
      code: 'STORAGE_FULL',
    });
  });

  it('without salon-library (the page session) a choice lasts for the page', async () => {
    const setting = createOtherSourcesSetting({ clock, log: logger() });
    await setting.load();
    await setting.setMode('off');
    expect(setting.mode.get()).toBe('off');
  });

  it('writes the record the policy reads, and reads the one the policy writes (PLY-28)', async () => {
    const memory = memoryDb();
    const policy = () =>
      createOtherSources({
        playback: {
          state: writable<PlaybackState>({ s: 'idle' }),
          position: writable({ current: 0 }),
          play: () => Promise.resolve(),
        },
        intents: writable(0),
        finder: {
          find: () => {
            throw new Error('nothing plays here');
          },
        },
        accounts: writable<readonly AccountView[]>([]),
        db: memory.db,
        clock: { now: () => NOW, monotonic: () => 0, after: () => () => undefined },
        log: logger(),
      });
    await createOtherSourcesSetting({ db: memory.db, clock, log: logger() }).setMode('auto');
    const first = policy();
    await first.load();
    expect(first.mode.get()).toBe('auto');
    await first.setMode('off');
    first.dispose();
    const setting = createOtherSourcesSetting({ db: memory.db, clock, log: logger() });
    await setting.load();
    expect(setting.mode.get()).toBe('off');
  });
});
