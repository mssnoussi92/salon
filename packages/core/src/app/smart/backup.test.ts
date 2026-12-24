// The smart categories in the backup file (US-64 AC9, US-41; DESIGN.md §8; PR 4 of §12: T5, T6):
// the real BackupService and the real setting, on devices over a real salon-library. Beside them, the
// files of other builds: one made before there were smart categories, and one made by a newer Salon.
// Placeholders and invented names only.
import { describe, expect, it } from 'vitest';
import type { SmartCategories } from '../../domain/index.ts';
import { NOW } from '../accounts/accounts.test-support.ts';
import {
  AUTOPLAY,
  fileOf,
  LANGUAGE,
  openDevice,
  reportOf,
} from '../library/backup.test-support.ts';
import type { PortableSetting } from '../library/backup-types.ts';
import { LIBRARY } from '../library/library.test-support.ts';
import { createSmartSetting, readSmartCategories, SMART_CATEGORIES_SETTING } from './setting.ts';
import { ownOf } from './smart.test-support.ts';

/** Before the files below were made. */
const AT = NOW - 2 * 86_400_000;

const MINE: SmartCategories = {
  own: [ownOf('a', { languages: ['fr'], years: { last: 3 }, leaveOut: ['FR | Concerts'] })],
  hidden: ['series-top'],
  home: ['own-a', 'movies-top'],
};
const THEIRS: SmartCategories = { own: [ownOf('b'), ownOf('c')], hidden: [] };

/** A device whose Salon has smart categories, or one of before them. */
async function deviceOf(salon: 'today' | 'older' = 'today') {
  const settings: PortableSetting[] = [];
  const device = await openDevice((deps) => {
    settings.push(...deps.settings);
    return { settings };
  });
  const setting = createSmartSetting(device);
  if (salon === 'today') {
    settings.push({
      key: SMART_CATEGORIES_SETTING,
      read: readSmartCategories,
      changed: () => setting.load(),
    });
  }
  /** Keeps `value` as a build of Salon left it. */
  const keep = async (value: unknown, updatedAt = AT): Promise<void> => {
    await device.seed({ settings: [{ key: SMART_CATEGORIES_SETTING, value, updatedAt }] });
    await setting.load();
  };
  return { ...device, setting, keep };
}

const settingsOf = (text: string): Record<string, unknown> =>
  (JSON.parse(text) as { settings: Record<string, unknown> }).settings;

/** What the build before the smart categories wrote. */
const BEFORE =
  '{"format":"salon-export","schemaVersion":1,"exportedAt":"2026-12-07T09:00:00.000Z",' +
  '"app":{"buildId":"20261207-0830-0abcdef"},"settings":{' +
  '"playback.autoplayNext":{"value":false,"updatedAt":1796600000000},' +
  '"display.uiLanguage":{"value":"fr","updatedAt":1796600000000}},' +
  '"sourcePrefs":[],"categoryPrefs":[],"itemPrefs":[],' +
  `"favourites":[{"itemKey":"${LIBRARY}|movie|1","kind":"movie","addedAt":1796600000000,` +
  '"updatedAt":1796600000000,"snapshot":{"title":"Larkhollow","year":2025}}],"progress":[]}';

/** What a later one may write: conditions, a preset, fields and a setting that this one doesn't know. */
const LATER = {
  ...(JSON.parse(BEFORE) as object),
  settings: {
    [LANGUAGE]: { value: 'fr', updatedAt: AT },
    'smart.tonight': { value: true, updatedAt: AT },
    [SMART_CATEGORIES_SETTING]: {
      value: {
        own: [
          { ...ownOf('4k'), filter: { ...ownOf('4k').filter, quality: '4k' } },
          { ...ownOf('b'), icon: 'moon' },
          { ...ownOf('short'), filter: { v: 2, kind: 'movie', minutes: 90 } },
        ],
        hidden: ['movies-of-tomorrow', 'movies-top'],
        home: ['own-4k', 'own-b'],
        order: ['own-b', 'own-4k'],
      },
      updatedAt: AT,
    },
  },
};

describe('T5 the backup carries the setting, and an older Salon ignores it', () => {
  it('leaves with the other settings, and is there on another device without a reload', async () => {
    const from = await deviceOf();
    await from.setting.save(MINE);
    const { text } = await from.backup.exportFile();
    expect(settingsOf(text)).toEqual({
      [SMART_CATEGORIES_SETTING]: { value: MINE, updatedAt: from.clock.now() },
    });

    const to = await deviceOf();
    const report = reportOf(await to.backup.importFile(fileOf(text)));
    expect(report.settings).toEqual([SMART_CATEGORIES_SETTING]);
    expect(to.setting.value.get()).toEqual(MINE);
    // The same file again changes nothing.
    expect(reportOf(await to.backup.importFile(fileOf(text))).settings).toEqual([]);
  });

  it('isn’t in the file of a household that touched nothing', async () => {
    const { text } = await (await deviceOf()).backup.exportFile();
    expect(settingsOf(text)).toEqual({});
  });

  it('an older Salon takes the rest of the file, and stores nothing of it', async () => {
    const from = await deviceOf();
    await from.backup.importFile(fileOf(BEFORE));
    await from.setting.save(MINE);
    const { text } = await from.backup.exportFile();

    const older = await deviceOf('older');
    const report = reportOf(await older.backup.importFile(fileOf(text)));
    expect(report).toMatchObject({ favourites: 1, settings: [AUTOPLAY, LANGUAGE] });
    expect(older.rows().settings).toHaveLength(2);
  });

  it('a backup made before them still imports, and this device’s own stay', async () => {
    const t = await deviceOf();
    await t.setting.save(MINE);
    const report = reportOf(await t.backup.importFile(fileOf(BEFORE)));
    expect(report).toMatchObject({ favourites: 1, settings: [AUTOPLAY, LANGUAGE] });
    expect(t.setting.value.get()).toEqual(MINE);
  });

  it('of a newer Salon’s file it takes what it knows, and refuses nothing else for the rest', async () => {
    const t = await deviceOf();
    const report = reportOf(await t.backup.importFile(fileOf(LATER)));
    expect(report).toMatchObject({
      favourites: 1,
      settings: [LANGUAGE, SMART_CATEGORIES_SETTING],
    });
    // "In 4K, 7 and more" isn't shown as "7 and more".
    expect(t.setting.value.get()).toEqual({
      own: [ownOf('b')],
      hidden: ['movies-top'],
      home: ['own-b'],
    });
  });
});

describe('T6 a file’s setting replaces this device’s, as its other settings do', () => {
  it('the newest of the two, whole: nothing of the older one is mixed in', async () => {
    const from = await deviceOf();
    await from.keep(THEIRS, AT + 1);
    const { text } = await from.backup.exportFile();

    const older = await deviceOf();
    await older.keep(MINE, AT);
    expect(reportOf(await older.backup.importFile(fileOf(text))).settings).toEqual([
      SMART_CATEGORIES_SETTING,
    ]);
    expect(older.setting.value.get()).toEqual(THEIRS);

    const newer = await deviceOf();
    await newer.keep(MINE, AT + 2);
    expect(reportOf(await newer.backup.importFile(fileOf(text))).settings).toEqual([]);
    expect(newer.setting.value.get()).toEqual(MINE);
  });

  it('one that is no setting leaves this device’s', async () => {
    const t = await deviceOf();
    await t.keep(MINE, 1);
    const settings = { [SMART_CATEGORIES_SETTING]: { value: ['movies-top'], updatedAt: AT } };
    const file = { ...(JSON.parse(BEFORE) as object), settings };
    expect(reportOf(await t.backup.importFile(fileOf(file))).settings).toEqual([]);
    expect(t.setting.value.get()).toEqual(MINE);
  });
});
