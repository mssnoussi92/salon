// The device's count of zaps that carried the live banner's key hint (US-23a; 05 §4.11.3): kept as
// a `Setting` record in salon-library (03 §5.2), read once, written at each zap that carried it
// and no more after the 10th; without the library, or when it refuses, the count lives in memory.
import { LIBRARY_STORES } from '@salon/core/app';
import { describe, expect, it, vi } from 'vitest';
import { createKeyHintCount, KEY_HINT_ZAPS } from './hint-count.ts';
import { KEY_HINT_SETTING, readKeyHint, type SettingsStore } from './hint-read.ts';

/** A settings store holding `stored` (undefined: no record), answering when the test says. */
function fakeSettings(stored: unknown) {
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const get = vi.fn((store: string, key: unknown) => {
    expect([store, key]).toEqual([LIBRARY_STORES.settings, KEY_HINT_SETTING]);
    return answered.then(() =>
      stored === undefined ? undefined : { key: KEY_HINT_SETTING, value: stored, updatedAt: 1 },
    );
  });
  const put = vi.fn<(store: string, value: unknown) => Promise<void>>(() => Promise.resolve());
  const settings = { get, put } as unknown as SettingsStore;
  return {
    settings,
    get,
    put,
    async answer() {
      answer();
      await answered;
      await Promise.resolve();
    },
  };
}

/** Zaps until the count says no more; how many carried the hint. */
function zapAll(count: ReturnType<typeof createKeyHintCount>, now = 0): number {
  let carried = 0;
  for (let zap = 0; zap < 2 * KEY_HINT_ZAPS; zap += 1) if (count.zap(now)) carried += 1;
  return carried;
}

describe('the key hint’s count (US-23a)', () => {
  it('without the library: the first 10 zaps carry it, in memory', () => {
    const count = createKeyHintCount();
    expect(count.due()).toBe(true);
    expect(zapAll(count)).toBe(KEY_HINT_ZAPS);
    expect(count.due()).toBe(false);
  });

  it('reads the stored count once and goes on from it; each zap that carries it is stored', async () => {
    const store = fakeSettings(7);
    const count = createKeyHintCount(store.settings);
    await store.answer();
    expect(store.get).toHaveBeenCalledOnce();
    expect(count.due()).toBe(true);
    expect(zapAll(count, 1_000)).toBe(3);
    expect(count.due()).toBe(false);
    // The 8th, 9th and 10th, then never again.
    expect(store.put.mock.calls).toEqual(
      [8, 9, 10].map((value) => [
        LIBRARY_STORES.settings,
        { key: KEY_HINT_SETTING, value, updatedAt: 1_000 },
      ]),
    );
  });

  it('goes on from the record asked for as the app started, not asked for again (CHORE-SIZE-18)', async () => {
    const store = fakeSettings(9);
    const stored = readKeyHint(store.settings);
    await store.answer();
    const count = createKeyHintCount(store.settings, stored);
    await Promise.resolve();
    expect(store.get).toHaveBeenCalledOnce();
    expect(zapAll(count)).toBe(1);
  });

  it('a device that used its 10 zaps: no hint from the start, nothing written', async () => {
    const store = fakeSettings(KEY_HINT_ZAPS);
    const count = createKeyHintCount(store.settings);
    await store.answer();
    expect(count.due()).toBe(false);
    expect(count.zap(0)).toBe(false);
    expect(store.put).not.toHaveBeenCalled();
  });

  it('zaps before the answer: the larger count wins', async () => {
    const store = fakeSettings(4);
    const count = createKeyHintCount(store.settings);
    expect(count.zap(0)).toBe(true);
    expect(count.zap(0)).toBe(true);
    await store.answer();
    expect(zapAll(count)).toBe(KEY_HINT_ZAPS - 4);
  });

  it.each([
    ['no record', undefined],
    ['a value that is no count', 'ten'],
    ['a value below 0', -3],
  ])('%s counts from 0', async (_label, stored) => {
    const store = fakeSettings(stored);
    const count = createKeyHintCount(store.settings);
    await store.answer();
    expect(zapAll(count)).toBe(KEY_HINT_ZAPS);
  });

  it('a library that refuses the read or the writes: the count goes on in memory', async () => {
    const settings = {
      get: vi.fn(() => Promise.reject(new Error('refused'))),
      put: vi.fn(() => Promise.reject(new Error('refused'))),
    } as unknown as SettingsStore;
    const count = createKeyHintCount(settings);
    await Promise.resolve();
    expect(zapAll(count)).toBe(KEY_HINT_ZAPS);
    await Promise.resolve();
    expect(count.due()).toBe(false);
  });
});
