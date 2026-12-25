// Export and Import (US-41 AC1 to AC3, US-63 AC13; docs/briefs/US-41.md §3) over the real account
// services and `salon-library` on the in-memory storage. The merge's rules one by one are
// backup-merge.test.ts's, the format's core/schemas/backup.test.ts's, IndexedDB's own behaviour
// apps/web/src/backup.browser.test.ts's.
import { describe, expect, it } from 'vitest';
import { flush as settle } from '../../data/catalogue.test-support.ts';
import { BACKUP_MAX_BYTES } from '../../schemas/index.ts';
import {
  fail,
  itemKeyOf,
  type Favourite,
  type ItemSummary,
  type Progress,
} from '../../domain/index.ts';
import type { Db } from '../../ports/index.ts';
import { progressInputOf } from '../playback/resume.ts';
import { joinRecords } from '../sources/cards/index.ts';
import {
  NOW,
  OTHER_SERVER,
  SERVER,
  failingWrites,
  form,
  saveAccount,
} from '../accounts/accounts.test-support.ts';
import { UNCHECKED } from '../accounts/records.ts';
import { createContentLanguageService } from '../languages/content-language-service.ts';
import {
  AUTOPLAY,
  LANGUAGE,
  bytesOf,
  fileOf,
  fullLibrary,
  openDevice,
  reportOf,
  type BackupDevice,
} from './backup.test-support.ts';
import { utf8Length } from './backup-export.ts';
import { createLibraryRepository, type StoredRecords } from './library-repository.ts';
import { createLibraryService } from './library-service.ts';
import { ACCOUNT, LIBRARY, OTHER_LIBRARY, episodeAt, snapshotOf } from './library.test-support.ts';
import { itemOfRecord } from './snapshot.ts';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const star = (id: string, at = NOW - DAY, extra: Partial<Favourite> = {}): Favourite => ({
  ...snapshotOf('movie', id),
  addedAt: at,
  updatedAt: at,
  ...extra,
});

const position = (id: string, sec: number, at = NOW - DAY): Progress => ({
  ...episodeAt(id, sec),
  watched: sec >= 950,
  updatedAt: at,
});

/** One record of each kind the file carries, and the settings. */
const ROWS = {
  favourites: [star('1'), star('2', NOW - 2 * DAY)],
  progress: [position('3', 120), position('4', 990)],
  categoryPrefs: [
    {
      libraryKey: LIBRARY,
      kind: 'movie',
      categoryId: '10',
      visibility: 'hide',
      nameSnapshot: 'example category',
      reason: 'user',
      updatedAt: NOW - DAY,
    },
  ],
  sourcePrefs: [
    {
      libraryKey: LIBRARY,
      contentLanguages: { fr: true, ar: true, en: false, sub: false },
      sort: { movie: 'a-z' },
      showAdult: true,
      updatedAt: NOW - DAY,
    },
  ],
  itemPrefs: [
    {
      itemKey: itemKeyOf(LIBRARY, 'movie', '1'),
      audioTrack: { index: 1, lang: 'fr' },
      textTrack: null,
      updatedAt: NOW - DAY,
    },
  ],
  settings: [
    { key: AUTOPLAY, value: false, updatedAt: NOW - DAY },
    { key: LANGUAGE, value: 'fr', updatedAt: NOW - DAY },
    { key: 'display.uiMode', value: 'tv', updatedAt: NOW - DAY },
    { key: 'live.lastChannel', value: { title: 'Example' }, updatedAt: NOW - DAY },
  ],
} as const;

const parse = (text: string): Record<string, unknown> =>
  JSON.parse(text) as Record<string, unknown>;

/** The file of a device that has {@link ROWS}, as an object a test can alter. */
async function exported(accounts = false): Promise<Record<string, unknown>> {
  const from = await openDevice();
  if (accounts) await saveAccount(from);
  await from.seed(ROWS);
  return parse((await from.backup.exportFile({ accounts })).text);
}

/** What the household has, whatever ids and dates of accounts the device gave. */
const library = (device: BackupDevice) => {
  const { favourites, progress, categoryPrefs, sourcePrefs, itemPrefs, settings } = device.rows();
  return { favourites, progress, categoryPrefs, sourcePrefs, itemPrefs, settings };
};

describe('the export (US-41 AC1)', () => {
  it('writes the documented file: version, date, build, and each list without its library key', async () => {
    const file = await exported();
    expect(file).toEqual({
      format: 'salon-export',
      schemaVersion: 1,
      exportedAt: new Date(NOW).toISOString(),
      app: { buildId: '20261223-1200-abcdef0' },
      settings: {
        [AUTOPLAY]: { value: false, updatedAt: NOW - DAY },
        [LANGUAGE]: { value: 'fr', updatedAt: NOW - DAY },
      },
      sourcePrefs: [
        {
          libraryKey: LIBRARY,
          contentLanguages: { fr: true, ar: true, en: false, sub: false },
          sort: { movie: 'a-z' },
          updatedAt: NOW - DAY,
        },
      ],
      categoryPrefs: [
        {
          libraryKey: LIBRARY,
          kind: 'movie',
          categoryId: '10',
          visibility: 'hide',
          nameSnapshot: 'example category',
          updatedAt: NOW - DAY,
        },
      ],
      itemPrefs: ROWS.itemPrefs,
      // In the order they were added; positions from the newest.
      favourites: ['2', '1'].map((id) => ({
        itemKey: itemKeyOf(LIBRARY, 'movie', id),
        kind: 'movie',
        addedAt: NOW - Number(id) * DAY,
        updatedAt: NOW - Number(id) * DAY,
        snapshot: { title: `Example ${id}` },
      })),
      progress: [position('3', 120), position('4', 990)].map((one) => ({
        ...one,
        libraryKey: undefined,
      })),
    });
  });

  it('leaves out what was removed, and a record that is not one any more', async () => {
    const t = await openDevice();
    await t.seed({
      favourites: [
        star('1'),
        star('2', NOW, { deletedAt: NOW }),
        { itemKey: itemKeyOf(LIBRARY, 'movie', '3'), kind: 'movie' },
      ],
    });
    const made = await t.backup.exportFile();
    expect(made).toMatchObject({ favourites: 1, progress: 0, accounts: 0 });
    expect(t.log.find('export: records left out')).toMatchObject([{ fields: { unreadable: 1 } }]);
  });

  it('has the accounts, with their passwords, only when asked', async () => {
    const t = await openDevice();
    await saveAccount(t, 'Example');
    const without = await t.backup.exportFile();
    expect(without.accounts).toBe(0);
    expect(parse(without.text)).not.toHaveProperty('accounts');
    expect(without.text).not.toMatch(/USER|PASS|Example/);
    const withThem = await t.backup.exportFile({ accounts: true });
    expect(withThem.accounts).toBe(1);
    expect(parse(withThem.text).accounts).toEqual([
      {
        sourceType: 'xtream',
        nickname: 'Example',
        config: { baseUrl: SERVER },
        secrets: { username: 'USER', password: 'PASS' },
        libraryKey: LIBRARY,
      },
    ]);
  });

  it.each([
    ['as they are', 'http://img.example/USER/PASS/1.jpg'],
    ['in another case', 'http://img.example/user/pass/1.jpg'],
    ['percent-encoded', 'http://img.example/%55SER/1.jpg'],
    ['encoded twice', 'http://img.example/%2555SER/1.jpg'],
    ['inside a longer word', 'http://img.example/xUSERx.jpg'],
    ['in a parameter', 'http://img.example/1.jpg?u=PASS'],
    ['of an account this device forgot', 'http://img.example/live/OLD/GONE/1.jpg'],
    ['of an account this device forgot, in a parameter', 'http://img.example/?password=GONE'],
    ['before the host', 'http://OLD:GONE@img.example/1.jpg'],
  ])(
    'leaves out a picture whose address holds a login %s, accounts asked or not',
    async (_, bad) => {
      const t = await openDevice();
      await saveAccount(t);
      const snapshot = { title: 'Example', image: bad, backdrop: 'http://img.example/2.jpg' };
      await t.seed({
        favourites: [star('1', NOW - DAY, { snapshot })],
        progress: [{ ...position('3', 120), snapshot }],
      });
      for (const accounts of [false, true]) {
        const file = parse((await t.backup.exportFile({ accounts })).text);
        const kept = { title: 'Example', backdrop: 'http://img.example/2.jpg' };
        expect(file.favourites).toMatchObject([{ snapshot: kept }]);
        expect(file.progress).toMatchObject([{ snapshot: kept }]);
        expect(JSON.stringify([file.favourites, file.progress])).not.toContain('"image"');
      }
    },
  );

  it('makes no file when the logins can not be read: the pictures could not be checked', async () => {
    const t = await openDevice(({ secrets }) => ({
      secrets: { ...secrets, get: () => Promise.reject(fail('UNKNOWN', 'load-library')) },
    }));
    await saveAccount(t);
    await expect(t.backup.exportFile()).rejects.toMatchObject({
      error: { code: 'UNKNOWN', op: 'export' },
    });
  });

  it('never passes 5 MB: pictures go first, then the oldest positions; the import takes it', async () => {
    const t = await openDevice();
    await t.seed(fullLibrary(5_000, 10_000, NOW));
    const made = await t.backup.exportFile();
    expect(made.bytes).toBeLessThanOrEqual(BACKUP_MAX_BYTES);
    expect(made.bytes).toBe(bytesOf(made.text));
    expect(made).toMatchObject({ favourites: 5_000, progress: 10_000 });
    expect(made.leftOut).toMatchObject({ favourites: 0, progress: 0 });
    expect(made.leftOut.pictures).toBeGreaterThan(0);

    const to = await openDevice();
    const report = reportOf(await to.backup.importFile(fileOf(made.text)));
    expect(report).toMatchObject({ favourites: 5_000, progress: { added: 10_000, updated: 0 } });
    // Every favourite kept its poster: the room went to those first.
    const stored = to.rows().favourites as readonly Favourite[];
    expect(stored.every(({ snapshot }) => snapshot.image !== undefined)).toBe(true);

    const more = await openDevice();
    await more.seed(fullLibrary(10_000, 20_000, NOW));
    const full = await more.backup.exportFile();
    expect(full.bytes).toBeLessThanOrEqual(BACKUP_MAX_BYTES);
    expect(full.favourites).toBe(10_000);
    expect(full.progress + full.leftOut.progress).toBe(20_000);
    const kept = parse(full.text).progress as readonly Progress[];
    expect(kept[0]?.updatedAt).toBe(NOW - MINUTE);
  }, 120_000); // It only ends a hang: 48 s on a busy machine (CHORE-FLAKE-21).

  it('counts the bytes of UTF-8', () => {
    for (const text of ['', 'abc', 'é', 'العربية', '€', '\u{1f600}', 'a\u{1f600}é']) {
      expect(utf8Length(text), text).toBe(bytesOf(text));
    }
  });
});

describe('the import (US-41 AC2, AC3)', () => {
  it('fills an empty device, and the same file again changes nothing', async () => {
    const file = await exported();
    const t = await openDevice();
    const first = reportOf(await t.backup.importFile(fileOf(file)));
    expect(first).toEqual({
      favourites: 2,
      progress: { added: 2, updated: 0, watched: 1 },
      choices: 3,
      settings: [AUTOPLAY, LANGUAGE],
      accounts: { added: [], same: 0, otherPassword: [], opened: null, openError: null },
      waiting: { servers: 1, favourites: 2, progress: 2 },
      clocksApart: false,
    });
    const rows = library(t);
    expect(rows).toEqual({
      ...ROWS,
      // Never opened by a file (US-49).
      sourcePrefs: [{ ...ROWS.sourcePrefs[0], showAdult: false }],
      settings: [ROWS.settings[1], ROWS.settings[0]],
    });
    expect(t.read).toEqual([AUTOPLAY, LANGUAGE]);

    t.clock.advance(DAY);
    const second = reportOf(await t.backup.importFile(fileOf(file)));
    expect(second).toMatchObject({
      favourites: 0,
      progress: { added: 0, updated: 0, watched: 0 },
      choices: 0,
      settings: [],
    });
    expect(library(t)).toEqual(rows);
    expect(t.read).toHaveLength(2);
  });

  it('joins the favourites and keeps the newest position, ticks and settings', async () => {
    const file = await exported();
    const t = await openDevice();
    await t.seed({
      favourites: [star('1', NOW - 5 * DAY), star('9')],
      progress: [position('3', 600, NOW - 2 * DAY), position('4', 200, NOW - MINUTE)],
      categoryPrefs: [{ ...ROWS.categoryPrefs[0], visibility: 'show', updatedAt: NOW }],
      settings: [
        { key: AUTOPLAY, value: true, updatedAt: NOW },
        { key: LANGUAGE, value: 'en', updatedAt: NOW - 2 * DAY },
      ],
    });
    const report = reportOf(await t.backup.importFile(fileOf(file)));
    expect(report).toMatchObject({
      favourites: 1,
      progress: { added: 0, updated: 1, watched: 0 },
      settings: [LANGUAGE],
    });
    const rows = library(t);
    expect(rows.favourites).toEqual([
      star('1', NOW - 5 * DAY),
      star('2', NOW - 2 * DAY),
      star('9'),
    ]);
    expect(rows.progress).toMatchObject([{ positionSec: 120 }, { positionSec: 200 }]);
    expect(rows.categoryPrefs).toMatchObject([{ visibility: 'show' }]);
    expect(rows.settings).toMatchObject([{ value: 'fr' }, { value: true }]);
  });

  it('tells the open screens, once per library, as imported', async () => {
    const file = await exported();
    const t = await openDevice();
    const told: StoredRecords[] = [];
    t.repo.onStored((stored) => told.push(stored));
    await t.backup.importFile(fileOf(file));
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ libraryKey: LIBRARY, imported: true });
    expect(told[0]?.favourites).toHaveLength(2);
    expect(told[0]?.progress).toHaveLength(2);
  });

  it.each([
    ['not JSON', 'hello', 'not-salon'],
    ['another JSON', { favourites: [] }, 'not-salon'],
    ['a list', [], 'not-salon'],
    ['null', 'null', 'not-salon'],
    ['cut short', '{"format":"salon-export","schemaVersion":1,"favou', 'damaged'],
    ['of a newer Salon', { format: 'salon-export', schemaVersion: 2, anything: true }, 'newer'],
    ['without a version', { format: 'salon-export' }, 'damaged'],
    ['without a date', { format: 'salon-export', schemaVersion: 1 }, 'damaged'],
  ])('refuses a file %s, with nothing changed', async (_, content, why) => {
    const t = await openDevice();
    await t.seed(ROWS);
    const before = t.rows();
    expect(await t.backup.importFile(fileOf(content))).toEqual({ kind: 'refused', why });
    expect(t.rows()).toEqual(before);
  });

  it('refuses a file over 5 MB without reading it', async () => {
    const t = await openDevice();
    const text = () => Promise.reject(new Error('read'));
    const outcome = await t.backup.importFile({ size: BACKUP_MAX_BYTES + 1, text });
    expect(outcome).toEqual({ kind: 'refused', why: 'too-large' });
    // A size that isn't the text's.
    const long = 'x'.repeat(BACKUP_MAX_BYTES + 1);
    const lying = await t.backup.importFile({ size: 1, text: () => Promise.resolve(long) });
    expect(lying).toEqual({ kind: 'refused', why: 'too-large' });
  });

  it('refuses the whole file for one wrong record, and logs where, never what', async () => {
    const file = await exported();
    const t = await openDevice();
    const favourites = [...(file.favourites as unknown[]), { itemKey: 'SECRET-VALUE' }];
    const outcome = await t.backup.importFile(fileOf({ ...file, favourites }));
    expect(outcome).toEqual({ kind: 'refused', why: 'damaged' });
    expect(library(t).favourites).toEqual([]);
    const logged = JSON.stringify(t.log.lines);
    expect(logged).toContain('favourites.2.itemKey');
    expect(logged).not.toContain('SECRET-VALUE');
  });

  it('answers a file that can not be read as a failure', async () => {
    const t = await openDevice();
    const text = () => Promise.reject(new Error('NotReadableError'));
    const outcome = await t.backup.importFile({ size: 10, text });
    expect(outcome).toMatchObject({ kind: 'failed', error: { op: 'import' } });
  });

  it('ignores a setting or a field it does not know, and names no prototype', async () => {
    const file = await exported();
    const text = JSON.stringify({
      ...file,
      later: { anything: 1 },
      settings: {
        ...(file.settings as object),
        [LANGUAGE]: { value: 42, updatedAt: NOW - DAY },
        'display.uiMode': { value: 'tv', updatedAt: NOW - DAY },
      },
    }).replace(
      '"settings":{',
      '"__proto__":{"polluted":1},"settings":{"__proto__":{"polluted":1},',
    );
    expect(text.match(/__proto__/g)).toHaveLength(2);
    const t = await openDevice();
    const report = reportOf(await t.backup.importFile(fileOf(text)));
    expect(report.settings).toEqual([AUTOPLAY]);
    expect(library(t).settings).toEqual([ROWS.settings[0]]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('takes no picture that holds a login of this device or of the file', async () => {
    const t = await openDevice();
    await saveAccount(t);
    const file = await exported();
    const image = 'http://img.example/USER/1.jpg';
    const favourites = [{ ...star('5'), snapshot: { title: 'Example', image } }];
    await t.backup.importFile(fileOf({ ...file, favourites }));
    expect(library(t).favourites).toEqual([{ ...star('5'), snapshot: { title: 'Example' } }]);
  });

  it('fills gaps only from a file of this device’s future, and says so', async () => {
    const from = await openDevice();
    from.clock.advance(3 * DAY);
    await from.seed({
      favourites: [star('1', NOW + 2 * DAY)],
      progress: [position('3', 600, NOW + 2 * DAY), position('5', 60, NOW + 3 * DAY)],
      settings: [{ key: AUTOPLAY, value: false, updatedAt: NOW + 2 * DAY }],
    });
    const { text } = await from.backup.exportFile();
    const t = await openDevice();
    await t.seed({
      progress: [position('3', 100, NOW - DAY)],
      settings: [{ key: AUTOPLAY, value: true, updatedAt: 1 }],
    });
    const report = reportOf(await t.backup.importFile(fileOf(text)));
    expect(report).toMatchObject({
      favourites: 1,
      progress: { added: 1, updated: 0 },
      settings: [],
      clocksApart: true,
    });
    expect(library(t).progress).toMatchObject([
      { positionSec: 100, updatedAt: NOW - DAY },
      // The day before the export, by this device's clock; never in the future.
      { positionSec: 60, updatedAt: NOW },
    ]);
    expect(library(t).favourites).toMatchObject([{ addedAt: NOW - DAY, updatedAt: NOW - DAY }]);
    const rows = t.rows();
    t.clock.advance(2 * DAY);
    await t.backup.importFile(fileOf(text));
    expect(t.rows()).toEqual(rows);
  });

  it('is all or nothing: a write that fails leaves every store and login as it was', async () => {
    const file = await exported(true);
    const t = await openDevice();
    await t.seed({ favourites: [star('9')] });
    const before = t.rows();
    // The disk fills at the last write of the transaction. It runs once: this repository has no
    // cache to free. The second try is library-repository.test.ts's.
    let runs = 0;
    const broken = await openDevice(({ library: repo }) => ({
      library: {
        runImport: (fn) =>
          repo.runImport(async (tx) => {
            await fn(tx);
            runs += 1;
            throw fail('STORAGE_FULL', 'save-library');
          }),
      },
    }));
    await broken.seed({ favourites: [star('9')] });
    const outcome = await broken.backup.importFile(fileOf(file));
    expect(outcome).toEqual({
      kind: 'failed',
      error: { code: 'STORAGE_FULL', op: 'import' },
    });
    expect(runs).toBe(1);
    expect(broken.rows()).toEqual(before);
    expect(broken.session.accounts.get()).toEqual([]);
    expect(broken.read).toEqual([]);
  });

  it('takes the new logins out again when the records are refused', async () => {
    const file = await exported(true);
    const t = await openDevice(({ db, clock, log }) => ({
      library: createLibraryRepository({ db: failingWrites(db as Db, 'favourites'), clock, log }),
    }));
    const outcome = await t.backup.importFile(fileOf(file));
    expect(outcome).toEqual({ kind: 'failed', error: { code: 'STORAGE_FULL', op: 'import' } });
    expect(Object.values(library(t)).flat()).toEqual([]);
    expect(t.rows()).toMatchObject({ accounts: [], secrets: [] });
    expect(t.session.accounts.get()).toEqual([]);
  });

  it('once stored it is imported, whoever of the open screens throws: the logins stay', async () => {
    const file = await exported(true);
    const t = await openDevice();
    t.repo.onStored(() => {
      throw new Error('a screen that fails');
    });
    const report = reportOf(await t.backup.importFile(fileOf(file)));
    expect(report.favourites).toBe(2);
    const [id] = report.accounts.added;
    expect(t.session.accounts.get().map((view) => view.id)).toEqual([id]);
    expect(await t.secretStore.get(id as never)).toEqual({ username: 'USER', password: 'PASS' });
    expect(t.rows()).toMatchObject({ accounts: [{ id }], secrets: [{ accountId: id }] });
  });

  it('writes no record when a login can not be stored', async () => {
    const file = await exported(true);
    const t = await openDevice(({ secrets }) => ({
      secrets: { ...secrets, set: () => Promise.reject(fail('STORAGE_FULL', 'save-library')) },
    }));
    const outcome = await t.backup.importFile(fileOf(file));
    expect(outcome).toMatchObject({ kind: 'failed', error: { code: 'STORAGE_FULL' } });
    expect(Object.values(library(t)).flat()).toEqual([]);
    expect(t.rows().secrets).toEqual([]);
  });
});

describe('a position still waiting for its paced write (03 §4.6)', () => {
  /**
   * A film just left, a second after its first position: that one (60 s) is stored, and the last
   * one (600 s) waits in the app's own LibraryService, whose `flush` the backup has.
   */
  async function justWatched(): Promise<BackupDevice> {
    let flush = (): Promise<void> => Promise.reject(new Error('not started'));
    const t = await openDevice(() => ({ flush: () => flush() }));
    await saveAccount(t);
    const { active } = t.session;
    const { repo: stored, clock, log } = t;
    const languages = createContentLanguageService({
      active,
      library: stored,
      catalogue: { categories: () => Promise.reject(new Error('no provider')) },
      clock,
      log,
    });
    const service = createLibraryService({ active, library: stored, languages, clock, log });
    flush = () => service.flush();
    await service.ready();
    service.recordProgress(episodeAt('3', 60));
    await settle();
    clock.advance(1_000);
    service.recordProgress(episodeAt('3', 600));
    await settle();
    expect(library(t).progress).toMatchObject([{ positionSec: 60, updatedAt: NOW }]);
    return t;
  }

  it('is in the file that is exported', async () => {
    const t = await justWatched();
    const { text } = await t.backup.exportFile();
    expect(parse(text).progress).toMatchObject([{ positionSec: 600, updatedAt: NOW + 1_000 }]);
  });

  it('is stored before the file’s are compared: an older one never wins over it', async () => {
    const t = await justWatched();
    // Newer than what was stored when the import began, older than what waited.
    const file = {
      format: 'salon-export',
      schemaVersion: 1,
      exportedAt: new Date(NOW + 500).toISOString(),
      progress: [position('3', 300, NOW + 500)],
    };
    const report = reportOf(await t.backup.importFile(fileOf(file)));
    expect(report.progress).toEqual({ added: 0, updated: 0, watched: 0 });
    expect(library(t).progress).toMatchObject([{ positionSec: 600, updatedAt: NOW + 1_000 }]);
  });
});

describe('the accounts of a file (brief §3)', () => {
  it('joins them last, unchecked, and opens the first when none is in use', async () => {
    const from = await openDevice();
    await saveAccount(from, 'One');
    await saveAccount(from, 'Two', OTHER_SERVER);
    await from.seed({ favourites: [star('1')] });
    const { text } = await from.backup.exportFile({ accounts: true });

    const t = await openDevice();
    const report = reportOf(await t.backup.importFile(fileOf(text)));
    const views = t.session.accounts.get();
    expect(views.map(({ nickname }) => nickname)).toEqual(['One', 'Two']);
    expect(report.accounts).toMatchObject({
      added: views.map(({ id }) => id),
      opened: views[0]?.id,
      openError: null,
    });
    expect(report.waiting).toEqual({ servers: 0, favourites: 0, progress: 0 });
    expect(t.session.active.get()?.libraryKey).toBe(LIBRARY);
    expect(t.rows().accounts).toHaveLength(2);
    expect(await t.secretStore.get(views[1]?.id as never)).toEqual({
      username: 'USER',
      password: 'PASS',
    });
    expect(t.noted).toContain(true);
    // Masked in every log line from now on.
    expect(t.redacted[t.redacted.length - 1]).toEqual(expect.arrayContaining(['USER', 'PASS']));

    const again = reportOf(await t.backup.importFile(fileOf(text)));
    expect(again.accounts).toMatchObject({ added: [], same: 2, otherPassword: [], opened: null });
    expect(t.rows().accounts).toHaveLength(2);
  });

  it('never replaces a saved account’s password: it names the account', async () => {
    const file = await exported(true);
    const t = await openDevice();
    const id = await t.accounts.save(
      {
        sourceType: 'xtream',
        config: { baseUrl: SERVER },
        secrets: { username: 'USER', password: 'NEW' },
      },
      UNCHECKED,
      'Mine',
    );
    const report = reportOf(await t.backup.importFile(fileOf(file)));
    expect(report.accounts).toMatchObject({ added: [], same: 0, otherPassword: [id] });
    expect((await t.secretStore.get(id))?.password).toBe('NEW');
    expect(t.session.accounts.get()).toHaveLength(1);
  });

  it('adds an account beside the one in use, which stays', async () => {
    const file = await exported(true);
    const t = await openDevice();
    const mine = await saveAccount(t, 'Mine', OTHER_SERVER);
    const report = reportOf(await t.backup.importFile(fileOf(file)));
    expect(report.accounts.opened).toBeNull();
    expect(t.session.active.get()?.id).toBe(mine);
    expect(t.rows().accounts).toMatchObject(
      expect.arrayContaining([expect.objectContaining({ order: 1, status: UNCHECKED })]) as never,
    );
  });

  it('takes an account written twice once', async () => {
    const file = await exported(true);
    const accounts = [...(file.accounts as unknown[]), ...(file.accounts as unknown[])];
    const t = await openDevice();
    const report = reportOf(await t.backup.importFile(fileOf({ ...file, accounts })));
    expect(report.accounts).toMatchObject({ same: 1 });
    expect(report.accounts.added).toHaveLength(1);
  });

  it.each([
    ['another scheme', { ...form(), baseUrl: 'ftp://provider.example' }],
    ['no user name', { ...form(), username: ' ' }],
    ['a password that is too long', { ...form(), password: 'x'.repeat(300) }],
  ])('refuses the file for an account the login form would refuse: %s', async (_, bad) => {
    const file = await exported(true);
    const { baseUrl, ...secrets } = bad;
    const account = { sourceType: 'xtream', nickname: 'Example', config: { baseUrl }, secrets };
    const t = await openDevice();
    const outcome = await t.backup.importFile(fileOf({ ...file, accounts: [account] }));
    expect(outcome).toEqual({ kind: 'refused', why: 'damaged' });
    expect(library(t).favourites).toEqual([]);
  });

  it('keeps the records of a server without an account, and counts them', async () => {
    const file = await exported();
    const t = await openDevice();
    await saveAccount(t, 'Mine', OTHER_SERVER);
    const other = { ...snapshotOf('movie', '7', OTHER_LIBRARY), addedAt: 1, updatedAt: 1 };
    const favourites = [...(file.favourites as unknown[]), other];
    const report = reportOf(await t.backup.importFile(fileOf({ ...file, favourites })));
    expect(report.favourites).toBe(3);
    expect(report.waiting).toEqual({ servers: 1, favourites: 2, progress: 2 });
    expect(library(t).favourites).toHaveLength(3);
  });
});

describe('an episode’s place and its series’ year (CORE-20)', () => {
  /** A file written by Salon as it was before CORE-20 (commit ea51390), one episode in it. */
  const OLD = {
    format: 'salon-export',
    schemaVersion: 1,
    exportedAt: new Date(NOW - DAY).toISOString(),
    app: { buildId: '20261223-1200-abcdef0' },
    settings: {},
    sourcePrefs: [],
    categoryPrefs: [],
    itemPrefs: [],
    favourites: [],
    progress: [
      {
        itemKey: 'xtream:http://provider.example:8080|episode|624',
        kind: 'episode',
        positionSec: 600,
        watched: false,
        updatedAt: NOW - DAY,
        snapshot: {
          title: 'Larkhollow · S02E04',
          seriesId: '60',
          durationSec: 2400,
          container: 'mkv',
          categoryIds: ['7'],
          langTags: ['fr'],
        },
        durationSec: 2400,
        seriesId: '60',
      },
    ],
  };
  const itemKey = itemKeyOf(LIBRARY, 'episode', '624');
  const progressOf = (device: BackupDevice): Progress => {
    const [record] = device.rows().progress ?? [];
    if (record === undefined) throw new Error('no record');
    return record as Progress;
  };
  /** The episode of the file saved at `current` from Continue watching, as Home plays it. */
  async function replays(device: BackupDevice, current: number): Promise<void> {
    const item: ItemSummary | null = itemOfRecord(progressOf(device));
    if (item === null) throw new Error('no item');
    const input = progressInputOf(
      { accountId: ACCOUNT, itemKey, item, seriesId: '60', langHint: ['fr'] },
      { current, duration: 2400 },
      { season: 2, number: 4, year: 2021 },
    );
    if (input === null) throw new Error('no input');
    await device.repo.saveProgress(input);
  }

  it('a file made before is taken as it is; its episode is whole once it plays again', async () => {
    const t = await openDevice();
    const report = reportOf(await t.backup.importFile(fileOf(OLD)));
    expect(report.progress).toEqual({ added: 1, updated: 0, watched: 0 });
    const older = progressOf(t);
    expect(older).toEqual({ ...OLD.progress[0], libraryKey: LIBRARY });
    // As it is, it already joins what another account wrote with the place and the year.
    const other: Progress = {
      ...older,
      itemKey: itemKeyOf(OTHER_LIBRARY, 'episode', '91'),
      libraryKey: OTHER_LIBRARY,
      season: 2,
      episode: 4,
      snapshot: { ...older.snapshot, year: 2021 },
    };
    const own = [older, other].map((record) => ({ ...record, accountId: ACCOUNT }));
    expect(joinRecords(own)).toHaveLength(1);

    await replays(t, 900);
    const whole = { positionSec: 900, season: 2, episode: 4, snapshot: { year: 2021 } };
    expect(progressOf(t)).toMatchObject(whole);
    // The older file again takes nothing back.
    await t.backup.importFile(fileOf(OLD));
    expect(progressOf(t)).toMatchObject(whole);
  });

  it('the file takes both and gives them back', async () => {
    const from = await openDevice();
    await from.backup.importFile(fileOf(OLD));
    await replays(from, 900);
    const { text } = await from.backup.exportFile({ accounts: false });
    expect(parse(text).progress).toMatchObject([
      { season: 2, episode: 4, seriesId: '60', snapshot: { year: 2021 } },
    ]);
    const to = await openDevice();
    await to.backup.importFile(fileOf(text));
    expect(progressOf(to)).toEqual(progressOf(from));
  });
});
