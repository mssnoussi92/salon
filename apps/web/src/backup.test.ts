// Export and import in the root (US-41): the slot that loads the lazy part at each call and answers
// for a chunk that doesn't load, and the settings the part carries, each with its owner's own check
// and re-read. The service itself is proven in core/app/library/backup.test.ts, and the whole over
// IndexedDB in backup.browser.test.ts. Placeholders only.
import {
  GROUPED_LIVE_SETTING,
  LIBRARY_STORES,
  OTHER_SOURCES_SETTING,
  SMART_CATEGORIES_SETTING,
  TRACK_PREFS_SETTING,
  type BackupService,
} from '@salon/core/app';
import type { Db } from '@salon/core/ports';
import { parseLanguageChoice } from '@salon/ui';
import { describe, expect, it, vi } from 'vitest';
import type { WebBackupDeps } from './backup-service.ts';
import { createBackupSlot } from './backup.ts';
import { AUTOPLAY_SETTING, LANGUAGE_SETTING } from './setting-keys.ts';

const NOW = 1_766_000_000_000;

/** The settings store alone, in memory: every other store is empty. */
function device() {
  const settings = new Map<unknown, unknown>();
  const tx = {
    query: (store: string) =>
      Promise.resolve(store === LIBRARY_STORES.settings ? [...settings.values()] : []),
    put: (_store: string, record: { readonly key: string }) => {
      settings.set(record.key, record);
      return Promise.resolve();
    },
  };
  const reload = {
    tracks: vi.fn(() => Promise.resolve()),
    autoplay: vi.fn(() => Promise.resolve()),
    otherSources: vi.fn(() => Promise.resolve()),
    groupedLive: vi.fn(() => Promise.resolve()),
    language: vi.fn(() => Promise.resolve()),
    salonCategories: vi.fn(() => Promise.resolve()),
  };
  const deps = {
    stored: {
      db: { tx: (_stores, _mode, fn) => fn(tx as never) } as Pick<Db, 'tx'> as Db,
      library: {
        runImport: async (fn: (t: never) => Promise<{ readonly result: unknown }>) =>
          (await fn(tx as never)).result,
      },
      secrets: {},
    },
    services: {
      accounts: {
        join: async (write: () => Promise<{ readonly result: unknown }>) => ({
          result: (await write()).result,
          opened: null,
          openError: null,
        }),
      },
      session: { accounts: { get: () => [] } },
      account: () => undefined,
    },
    flush: () => Promise.resolve(),
    reload,
    parseLanguage: parseLanguageChoice,
    buildId: null,
    randomBytes: () => new Uint8Array(16),
    clock: { now: () => NOW, monotonic: () => 0, after: () => () => undefined },
    log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  } as unknown as WebBackupDeps;
  return { deps, settings, reload };
}

const asFile = (text: string) => ({ size: text.length, text: () => Promise.resolve(text) });

describe('the slot (US-41)', () => {
  it('a chunk that doesn’t load: the export rejects, the import failed, and the next call asks again', async () => {
    const load = vi
      .fn<NonNullable<Parameters<typeof createBackupSlot>[1]>>()
      .mockRejectedValue(new TypeError('Failed to fetch dynamically imported module'));
    const slot = createBackupSlot(device().deps, load);
    await expect(slot.exportFile()).rejects.toMatchObject({ error: { op: 'export' } });
    expect(await slot.importFile(asFile('{}'))).toMatchObject({
      kind: 'failed',
      error: { op: 'import' },
    });
    const made = { text: '{}' };
    const service = { exportFile: vi.fn(() => Promise.resolve(made)) };
    load.mockResolvedValue({ webBackupService: () => service as unknown as BackupService });
    expect(await slot.exportFile({ accounts: true })).toBe(made);
    expect(service.exportFile).toHaveBeenCalledWith({ accounts: true });
    expect(load).toHaveBeenCalledTimes(3);
  });
});

describe('the settings a file carries (docs/briefs/US-41.md §3)', () => {
  const VALUES = {
    [TRACK_PREFS_SETTING]: {
      audio: ['ar', 'fr', 'en'],
      subtitles: ['fr', 'en', 'ar'],
      autoSubtitles: true,
    },
    [AUTOPLAY_SETTING]: false,
    [OTHER_SOURCES_SETTING]: 'auto',
    [GROUPED_LIVE_SETTING]: false,
    [LANGUAGE_SETTING]: 'fr',
    [SMART_CATEGORIES_SETTING]: {
      own: [{ id: 'own-a', name: 'Evenings', filter: { v: 1, kind: 'movie', ratingMin: 7 } }],
      hidden: ['series-top'],
    },
  };

  it('the six of the household leave, those of the device stay; each owner reads its own again', async () => {
    const from = device();
    for (const [key, value] of Object.entries({
      ...VALUES,
      'display.uiMode': 'tv',
      'live.lastChannel': { itemKey: 'x' },
    })) {
      from.settings.set(key, { key, value, updatedAt: NOW - 1 });
    }
    const { text } = await createBackupSlot(from.deps).exportFile();
    const kept = (JSON.parse(text) as { settings: Record<string, { value: unknown }> }).settings;
    expect(Object.fromEntries(Object.entries(kept).map(([k, { value }]) => [k, value]))).toEqual(
      VALUES,
    );

    const to = device();
    const outcome = await createBackupSlot(to.deps).importFile(asFile(text));
    expect(outcome).toMatchObject({
      kind: 'imported',
      report: { settings: Object.keys(VALUES) },
    });
    for (const read of Object.values(to.reload)) expect(read).toHaveBeenCalledOnce();
    expect([...to.settings.keys()].sort()).toEqual(Object.keys(VALUES).sort());
  });

  it('a value that isn’t one of the setting’s is ignored, and its owner isn’t asked', async () => {
    const wrong = {
      [TRACK_PREFS_SETTING]: { audio: ['fr'] },
      [AUTOPLAY_SETTING]: 'off',
      [OTHER_SOURCES_SETTING]: 'always',
      [GROUPED_LIVE_SETTING]: 1,
      [LANGUAGE_SETTING]: 'xx',
      [SMART_CATEGORIES_SETTING]: ['movies-top'],
    };
    const to = device();
    const text = JSON.stringify({
      format: 'salon-export',
      schemaVersion: 1,
      exportedAt: new Date(NOW).toISOString(),
      settings: Object.fromEntries(
        Object.entries(wrong).map(([key, value]) => [key, { value, updatedAt: 1 }]),
      ),
    });
    expect(await createBackupSlot(to.deps).importFile(asFile(text))).toMatchObject({
      kind: 'imported',
      report: { settings: [] },
    });
    expect(to.settings.size).toBe(0);
    for (const read of Object.values(to.reload)) expect(read).not.toHaveBeenCalled();
  });
});
