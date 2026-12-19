// The stream-link warning's "Don't show this again" (US-45 AC4; 05 §4.16): a `Setting` record in
// salon-library, read once; without the library, or when it refuses, the warning keeps showing.
import { LIBRARY_STORES } from '@salon/core/app';
import { describe, expect, it, vi } from 'vitest';
import { createLinkWarning, LINK_WARNING_SETTING, type LinkSettings } from './link-warning.ts';

/** A settings store holding `stored` (undefined: no record), answering when the test says. */
function fakeSettings(stored: unknown, refuse = false) {
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const get = vi.fn((store: string, key: unknown) => {
    expect([store, key]).toEqual([LIBRARY_STORES.settings, LINK_WARNING_SETTING]);
    return answered.then(() => {
      if (refuse) throw new Error('the library refused');
      return stored === undefined
        ? undefined
        : { key: LINK_WARNING_SETTING, value: stored, updatedAt: 1 };
    });
  });
  const put = vi.fn<(store: string, value: unknown) => Promise<void>>(() =>
    refuse ? Promise.reject(new Error('the library refused')) : Promise.resolve(),
  );
  return {
    settings: { get, put } as unknown as LinkSettings,
    get,
    put,
    async answer() {
      answer();
      await answered.catch(() => undefined);
      await Promise.resolve();
    },
  };
}

describe('the stream-link warning (US-45 AC4)', () => {
  it('without the library: due until dismissed, for the page', () => {
    const warning = createLinkWarning();
    expect(warning.due()).toBe(true);
    expect(warning.due()).toBe(true);
    warning.dismiss(1_000);
    expect(warning.due()).toBe(false);
  });

  it('a device that ticked the box before: not due once the record is read, read once', async () => {
    const store = fakeSettings(true);
    const warning = createLinkWarning(store.settings);
    // Until the answer comes, it shows: once too often, never once too few.
    expect(warning.due()).toBe(true);
    await store.answer();
    expect(warning.due()).toBe(false);
    expect(warning.due()).toBe(false);
    expect(store.get).toHaveBeenCalledOnce();
  });

  it('no record, or one that isn’t `true`: due', async () => {
    for (const stored of [undefined, false, 'true', 1, null]) {
      const store = fakeSettings(stored);
      const warning = createLinkWarning(store.settings);
      await store.answer();
      expect(warning.due(), String(stored)).toBe(true);
    }
  });

  it('dismissed: kept as a boolean record with its time, nothing else', async () => {
    const store = fakeSettings(undefined);
    const warning = createLinkWarning(store.settings);
    await store.answer();
    warning.dismiss(1_234);
    expect(warning.due()).toBe(false);
    expect(store.put).toHaveBeenCalledWith(LIBRARY_STORES.settings, {
      key: LINK_WARNING_SETTING,
      value: true,
      updatedAt: 1_234,
    });
  });

  it('dismissed before the record was read: an older record doesn’t bring it back', async () => {
    const store = fakeSettings(false);
    const warning = createLinkWarning(store.settings);
    warning.dismiss(1_000);
    await store.answer();
    expect(warning.due()).toBe(false);
  });

  it('a library that refuses: due, and a dismissal still holds for the page', async () => {
    const store = fakeSettings(true, true);
    const warning = createLinkWarning(store.settings);
    await store.answer();
    expect(warning.due()).toBe(true);
    warning.dismiss(1_000);
    await Promise.resolve();
    expect(warning.due()).toBe(false);
  });
});
