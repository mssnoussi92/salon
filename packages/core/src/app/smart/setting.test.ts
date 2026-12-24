// The setting `smart.categories` of a device (US-64 AC9; DESIGN.md §8), over a real salon-library.
// The schema's own rules are core/schemas/smart.test.ts's. Placeholders and invented names only.
import { describe, expect, it } from 'vitest';
import { flush } from '../../data/catalogue.test-support.ts';
import type { SmartCategories } from '../../domain/index.ts';
import type { Db } from '../../ports/index.ts';
import { deferred, failingWrites } from '../accounts/accounts.test-support.ts';
import { LIBRARY_STORES } from '../library/library-db.ts';
import { openTestLibrary } from '../library/library.test-support.ts';
import { logged } from '../sources/accounts-view.test-support.ts';
import { createSmartSetting, SMART_CATEGORIES_SETTING } from './setting.ts';
import { ownOf } from './smart.test-support.ts';

const NONE: SmartCategories = { own: [], hidden: [] };
const MINE: SmartCategories = {
  own: [ownOf('a', { leaveOut: ['FR | Concerts'] })],
  hidden: ['series-top'],
  home: ['own-a'],
};
/** As a newer Salon wrote it: a condition, a preset and a field that this one doesn't know. */
const NEWER = {
  own: [
    ...MINE.own,
    { id: 'own-b', name: 'In 4K', filter: { v: 1, kind: 'movie', quality: '4k' } },
  ],
  hidden: ['series-top', 'movies-of-tomorrow'],
  home: ['own-b', 'own-a'],
  sort: 'rating',
};

async function setup() {
  const lib = await openTestLibrary();
  const store = (value: unknown, updatedAt = 1) =>
    lib.db.put(LIBRARY_STORES.settings, { key: SMART_CATEGORIES_SETTING, value, updatedAt });
  return {
    ...lib,
    setting: createSmartSetting(lib),
    store,
    stored: () => lib.db.get(LIBRARY_STORES.settings, SMART_CATEGORIES_SETTING),
  };
}

describe('the setting', () => {
  it('is empty until something is stored, and the next start finds what was saved', async () => {
    const t = await setup();
    await t.setting.load();
    expect(t.setting.value.get()).toEqual(NONE);
    await t.setting.save(MINE);
    expect(await t.stored()).toEqual({
      key: SMART_CATEGORIES_SETTING,
      value: MINE,
      updatedAt: t.clock.now(),
    });
    const next = createSmartSetting(t);
    await next.load();
    expect(next.value.get()).toEqual(MINE);
  });

  it('shows what it can read of a newer Salon’s, and writes nothing until the household changes something', async () => {
    const t = await setup();
    await t.store(NEWER);
    await t.setting.load();
    expect(t.setting.value.get()).toEqual(MINE);
    expect(await t.stored()).toMatchObject({ value: NEWER });

    await t.setting.save({ ...t.setting.value.get(), home: [] });
    expect(await t.stored()).toMatchObject({ value: { ...MINE, home: [] } });
  });

  it('keeps what it has when what is stored is no setting', async () => {
    const t = await setup();
    await t.setting.save(MINE);
    await t.store('movies-top');
    await t.setting.load();
    expect(t.setting.value.get()).toEqual(MINE);
  });

  it('refuses what the next start couldn’t read back: a 21st, a name too long', async () => {
    const t = await setup();
    await t.setting.save(MINE);
    const many = Array.from({ length: 21 }, (_, n) => ownOf(String(n)));
    const long = { ...ownOf('b'), name: 'a'.repeat(61) };
    for (const own of [many, [long]]) {
      await expect(t.setting.save({ own, hidden: [] })).rejects.toMatchObject({
        error: { op: 'save-settings' },
      });
    }
    expect(t.setting.value.get()).toEqual(MINE);
    expect(await t.stored()).toMatchObject({ value: MINE });
  });

  it('forgets a row of Home whose smart category is deleted', async () => {
    const t = await setup();
    await t.setting.save({ ...MINE, own: [] });
    expect(t.setting.value.get()).toEqual({ own: [], hidden: ['series-top'], home: [] });
  });
});

describe('T4 a change that couldn’t be stored', () => {
  it('rejects, and the value is the stored one; the log names nothing', async () => {
    const t = await setup();
    await t.store(MINE);
    const full = createSmartSetting({ ...t, db: failingWrites(t.db, LIBRARY_STORES.settings) });
    await full.load();
    const saved = full.save({ own: [ownOf('b')], hidden: [] });
    expect(full.value.get().own.map(({ id }) => id)).toEqual(['own-b']);
    await expect(saved).rejects.toMatchObject({
      error: { code: 'STORAGE_FULL', op: 'save-settings' },
    });
    expect(full.value.get()).toEqual(MINE);
    expect(t.log.find('not saved')).toHaveLength(1);
    expect(logged(t.log)).not.toMatch(/Evenings|Concerts|own-/);
  });

  it('never undoes a newer one, and goes back to the last that was', async () => {
    const t = await setup();
    const writes = [deferred<void>(), deferred<void>(), deferred<void>()];
    let at = -1;
    const db: Pick<Db, 'get' | 'put'> = {
      get: (store, key) => t.db.get(store, key),
      put: () => (writes[(at += 1)] as (typeof writes)[0]).promise,
    };
    const setting = createSmartSetting({ ...t, db });
    const saves = ['a', 'b', 'c'].map((id) => setting.save({ own: [ownOf(id)], hidden: [] }));
    const failure = new Error('full');
    const all = Promise.allSettled(saves);
    writes[0]?.resolve();
    writes[1]?.reject(failure);
    await expect(saves[1]).rejects.toThrow();
    expect(setting.value.get().own[0]?.id).toBe('own-c');
    writes[2]?.reject(failure);
    await all;
    expect(setting.value.get().own[0]?.id).toBe('own-a');
  });

  it('two quick ones land in the order they were made', async () => {
    const t = await setup();
    const slow = deferred<void>();
    let puts = 0;
    const setting = createSmartSetting({
      ...t,
      db: {
        get: (store, key) => t.db.get(store, key),
        put: async (store, record) => {
          puts += 1;
          if (puts === 1) await slow.promise;
          await t.db.put(store, record);
        },
      },
    });
    const saves = ['a', 'b'].map((id) => setting.save({ own: [ownOf(id)], hidden: [] }));
    await flush();
    slow.resolve();
    await Promise.all(saves);
    expect(await t.stored()).toMatchObject({ value: { own: [{ id: 'own-b' }] } });
  });

  it('a failed read keeps the value and says its code', async () => {
    const t = await setup();
    const db = { ...failingWrites(t.db, ''), get: () => Promise.reject(new Error('closed')) };
    const setting = createSmartSetting({ ...t, db });
    await setting.load();
    expect(setting.value.get()).toEqual(NONE);
    expect(t.log.find('not read')).toHaveLength(1);
  });

  it('a read finds the change made just before it, and never replaces one made meanwhile', async () => {
    const t = await setup();
    await t.store(MINE);
    const first = t.setting.save({ own: [ownOf('b')], hidden: [] });
    await t.setting.load();
    expect(t.setting.value.get().own[0]?.id).toBe('own-b');
    await first;
    const loading = t.setting.load();
    await t.setting.save({ own: [ownOf('c')], hidden: [] });
    await loading;
    expect(t.setting.value.get().own[0]?.id).toBe('own-c');
  });
});

describe('a change after a read that failed: what is stored is the only copy', () => {
  const HIDDEN: SmartCategories = { own: [], hidden: ['movies-top'] };
  const refused = { error: { code: 'UNKNOWN', op: 'save-settings' } };
  /** The first `failures` reads fail, on a connection that works again; `onRead` gets each one's number. */
  async function failedOnce(kept?: SmartCategories, failures = 1, onRead?: (n: number) => void) {
    const t = await setup();
    if (kept !== undefined) await t.store(kept);
    let reads = 0;
    const get: Db['get'] = (store, key) => {
      reads += 1;
      onRead?.(reads);
      return reads <= failures ? Promise.reject(new Error('closed')) : t.db.get(store, key);
    };
    const db = { get, put: t.db.put.bind(t.db) };
    const setting = createSmartSetting({ ...t, db });
    await setting.load();
    expect(setting.value.get()).toEqual(NONE);
    return { ...t, setting };
  }

  it('is refused when more is stored than it was made from; it shows then, and the next one is kept', async () => {
    const t = await failedOnce(MINE);
    await expect(t.setting.save(HIDDEN)).rejects.toMatchObject(refused);
    expect(t.setting.value.get()).toEqual(MINE);
    expect(await t.stored()).toMatchObject({ value: MINE });
    expect(logged(t.log)).not.toMatch(/Evenings|Concerts|own-/);

    const next = { ...t.setting.value.get(), hidden: [] };
    await t.setting.save(next);
    expect(await t.stored()).toMatchObject({ value: next });
  });

  it('so are the ones made right after it, from the same value', async () => {
    const t = await failedOnce(MINE);
    const saves = [HIDDEN, NONE].map((one) => t.setting.save(one));
    const ends = await Promise.allSettled(saves);
    expect(ends.map(({ status }) => status)).toEqual(['rejected', 'rejected']);
    expect(t.setting.value.get()).toEqual(MINE);
    expect(await t.stored()).toMatchObject({ value: MINE });
  });

  it('one made while they are being refused starts from what is stored, and is kept with it', async () => {
    const late: Promise<void>[] = [];
    // Read 1 is the start's, 2 the first change's, 3 the second's: the third change is made then.
    const t = await failedOnce(MINE, 1, (n) => {
      if (n !== 3) return;
      late.push(t.setting.save({ ...t.setting.value.get(), hidden: ['movies-top'] }));
    });
    const ends = await Promise.allSettled([HIDDEN, NONE].map((one) => t.setting.save(one)));
    expect(ends.map(({ status }) => status)).toEqual(['rejected', 'rejected']);
    expect(late).toHaveLength(1);
    await Promise.all(late);
    const both = { ...MINE, hidden: ['movies-top'] };
    expect(t.setting.value.get()).toEqual(both);
    expect(await t.stored()).toMatchObject({ value: both });
  });

  it('is refused while the store still can’t be read, and nothing is written', async () => {
    const t = await failedOnce(MINE, 2);
    await expect(t.setting.save(HIDDEN)).rejects.toMatchObject(refused);
    expect(t.setting.value.get()).toEqual(NONE);
    expect(await t.stored()).toMatchObject({ value: MINE });
    // The next one reads again too.
    await expect(t.setting.save(HIDDEN)).rejects.toMatchObject(refused);
    expect(t.setting.value.get()).toEqual(MINE);
  });

  it('is kept when nothing else is stored', async () => {
    for (const stored of [undefined, NONE]) {
      const t = await failedOnce(stored);
      await t.setting.save(HIDDEN);
      expect(t.setting.value.get()).toEqual(HIDDEN);
      expect(await t.stored()).toMatchObject({ value: HIDDEN });
    }
  });

  it('is kept after a read that went well', async () => {
    const t = await failedOnce(MINE);
    await t.setting.load();
    expect(t.setting.value.get()).toEqual(MINE);
    await t.setting.save(HIDDEN);
    expect(await t.stored()).toMatchObject({ value: HIDDEN });
  });
});
