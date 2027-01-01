import { describe, expect, it, vi } from 'vitest';
import { createFakeSalonNative } from '@salon/test-fixtures/salon-native';
import { itemKeyOf } from '@salon/core/domain';
import type { StorageFactory } from '@salon/core/ports';
import { createMemoryStorage } from '../../../core/src/data/memory-storage.test-support.ts';
import {
  LIBRARY,
  LOGIN,
  NEW,
  ONE,
  TWO,
  accountOf,
  device,
  settle,
  type Start,
} from '../kept.test-support.ts';
import { SECRETS, greeted } from '../page.test-support.ts';
import { LIBRARY_COPY_QUIET_MS, createKeptStorage } from './index.ts';

const QUIET = LIBRARY_COPY_QUIET_MS;
const PICTURE = 'http://img.example/w600/1.jpg';

/** A household's device, used for a while: two accounts, a favourite, a place, settings. */
async function used(on: ReturnType<typeof device>): Promise<Start> {
  const start = await on.start();
  await start.db.put('accounts', accountOf(ONE, 0));
  await start.secrets.set(ONE, LOGIN);
  await start.db.put('accounts', accountOf(TWO, 1));
  await start.secrets.set(TWO, { username: 'USER2', password: 'PASS2' });
  await start.star('1', { image: PICTURE });
  await start.repo.saveProgress({
    itemKey: itemKeyOf(LIBRARY, 'movie', '2'),
    libraryKey: LIBRARY,
    kind: 'movie',
    positionSec: 600,
    durationSec: 6000,
    snapshot: { title: 'Example 2' },
  });
  await start.db.put('settings', { key: 'display.uiLanguage', value: 'fr', updatedAt: 1 });
  await start.db.put('settings', { key: 'live.allAccounts', value: false, updatedAt: 1 });
  await start.quiet(QUIET);
  return start;
}

const copyIn = (app: { readonly library: string | null }) =>
  JSON.parse(app.library ?? 'null') as Record<string, unknown>;

describe('the library when the WebView loses its storage', () => {
  it('comes back with its favourites, places, settings and accounts, and the logins still fit', async () => {
    const app = createFakeSalonNative();
    const on = device(app);
    await used(on);
    on.memory = createMemoryStorage();
    const again = await on.start();
    expect(await again.favourites()).toEqual(['Example 1']);
    expect(await again.repo.progress(LIBRARY)).toMatchObject([{ positionSec: 600 }]);
    expect(on.rows('settings')).toMatchObject([
      { key: 'display.uiLanguage', value: 'fr' },
      { key: 'live.allAccounts', value: false },
    ]);
    const accounts = on.rows('accounts') as { id: typeof ONE; nickname: string; order: number }[];
    expect(accounts.map(({ id, nickname, order }) => [id, nickname, order])).toEqual([
      [ONE, 'Account 0', 0],
      [TWO, 'Account 1', 1],
    ]);
    expect(await again.secrets.get(ONE)).toEqual(LOGIN);
    expect(again.log.text()).toContain('library copy: given back {"accounts":2}');
    expect(again.log.text()).not.toMatch(SECRETS);
  });

  it('is given back once: what is removed after that stays removed', async () => {
    const on = device(createFakeSalonNative());
    await used(on);
    on.memory = createMemoryStorage();
    const back = await on.start();
    await back.db.clear('favourites');
    await back.db.clear('accounts');
    // The copy is older than that.
    const again = await on.start();
    expect(await again.favourites()).toEqual([]);
    expect(on.rows('accounts')).toEqual([]);
    expect(on.asked.filter((type) => type === 'library.load')).toHaveLength(2);
  });

  it('an account the person removed doesn’t come back, one whose login can’t be read does', async () => {
    const app = createFakeSalonNative();
    const on = device(app);
    const start = await used(on);
    await start.secrets.delete(TWO);
    on.memory = createMemoryStorage();
    await on.start();
    expect(on.rows('accounts')).toMatchObject([{ id: ONE }]);

    on.memory = createMemoryStorage();
    on.refused.add('secrets.get');
    await on.start();
    expect(on.rows('accounts')).toMatchObject([{ id: ONE }, { id: TWO }]);
  });

  it('a stop between the library and its mark does it again, with the same end', async () => {
    const on = device(createFakeSalonNative());
    await used(on);
    const memory = createMemoryStorage();
    let stops = true;
    on.memory = {
      ...memory,
      rows: (name, store) => memory.rows(name, store),
      async open(...o: Parameters<StorageFactory['open']>) {
        const db = await memory.open(...o);
        return {
          ...db,
          tx: (stores, mode, fn) =>
            stops && stores.join() === 'accounts,meta'
              ? Promise.reject(new Error('stopped'))
              : db.tx(stores, mode, fn),
        };
      },
    };
    const first = await on.start();
    expect(await first.favourites()).toEqual(['Example 1']);
    expect(on.rows('accounts')).toEqual([]);
    stops = false;
    const second = await on.start();
    expect(await second.favourites()).toEqual(['Example 1']);
    expect(on.rows('accounts')).toHaveLength(2);
  });
});

describe('a copy that can’t be read', () => {
  it('isn’t written over: the next start gives it back, beside what the person added meanwhile', async () => {
    const app = createFakeSalonNative();
    const on = device(app);
    await used(on);
    const copy = app.library;
    on.memory = createMemoryStorage();
    on.refused.add('library.load');
    const held = await on.start();
    await held.star('3');
    await held.quiet(QUIET);
    app.home();
    await held.quiet(QUIET);
    app.dispose();
    expect(app.library).toBe(copy);
    expect(held.log.text()).toContain('error library copy: not read {"code":"failed"}');

    on.refused.clear();
    const again = await on.start();
    expect([...(await again.favourites())].sort()).toEqual(['Example 1', 'Example 3']);
    expect(on.rows('accounts')).toHaveLength(2);
    await again.quiet(QUIET);
    expect(copyIn(app)['favourites']).toHaveLength(2);
  });

  it('is asked for again a moment later', async () => {
    const on = device(createFakeSalonNative());
    await used(on);
    on.memory = createMemoryStorage();
    on.refused.add('library.load');
    on.asked.length = 0;
    const starting = on.start();
    await vi.waitUntil(() => on.asked.includes('library.load'), { interval: 1 });
    on.refused.clear();
    const again = await starting;
    expect(await again.favourites()).toEqual(['Example 1']);
  });

  it('isn’t written over once an account was typed again either: the others come back', async () => {
    const app = createFakeSalonNative();
    const on = device(app);
    await used(on);
    const copy = app.library;
    on.memory = createMemoryStorage();
    on.refused.add('library.load');
    const held = await on.start();
    // The one in use before, typed on Welcome: a new id, the same server and user name.
    await held.db.put('accounts', accountOf(NEW, 0, { nickname: 'Typed again' }));
    await held.secrets.set(NEW, LOGIN);
    await held.quiet(QUIET);
    const still = await on.start();
    await still.quiet(QUIET);
    expect(app.library).toBe(copy);

    on.refused.clear();
    const again = await on.start();
    expect(on.rows('accounts')).toMatchObject([
      { id: NEW, nickname: 'Typed again', order: 0, isActive: true },
      { id: TWO, nickname: 'Account 1', order: 1, isActive: false },
    ]);
    expect(await again.secrets.get(TWO)).toMatchObject({ username: 'USER2' });
    // The older login of the one typed again is nobody's now.
    expect([...app.secrets.keys()].sort()).toEqual([NEW, TWO].sort());
    await again.quiet(QUIET);
    expect(copyIn(app)['appAccounts']).toHaveLength(2);
  });

  it('isn’t written over when what is in it is unknown to this build', async () => {
    const app = createFakeSalonNative();
    const on = device(app);
    for (const text of ['{"format":"salon-export","schemaVersion":1,"cut', '{"format":"other"}']) {
      on.memory = createMemoryStorage();
      const { bridge } = await greeted(app);
      await bridge.ask({ type: 'library.save', copy: text });
      for (let turn = 0; turn < 2; turn += 1) {
        const start = await on.start();
        expect(start.log.text()).toContain('library copy: not read');
        await start.db.put('accounts', accountOf(ONE, 0));
        await start.quiet(QUIET);
        expect(app.library).toBe(text);
      }
    }
  });

  it('is no copy at all on a device’s first start', async () => {
    const app = createFakeSalonNative();
    const on = device(app);
    const first = await on.start();
    expect(on.rows('meta')).toContainEqual({ key: 'appCopy', value: 1 });
    await first.quiet(QUIET);
    expect(copyIn(app)).toMatchObject({ format: 'salon-export', favourites: [], appAccounts: [] });
  });
});

describe('what the copy holds', () => {
  it('no login, whatever holds one', async () => {
    const app = createFakeSalonNative();
    const on = device(app);
    const start = await used(on);
    await start.db.put('accounts', accountOf(TWO, 1, { nickname: 'user2' }));
    await start.star('3', { image: 'http://provider.example:8080/images/USER/PASS/3.jpg' });
    const snapshot = { title: 'C', image: 'http://provider.example:8080/PASS2/c.png' };
    await start.db.put('settings', { key: 'live.lastChannel', value: { snapshot }, updatedAt: 1 });
    await start.db.put('settings', { key: 'damaged' });
    await start.quiet(QUIET);
    expect(app.library).not.toMatch(/USER|PASS/i);
    const copy = copyIn(app);
    expect(copy['favourites']).toMatchObject([
      { snapshot: { title: 'Example 1', image: PICTURE } },
      { snapshot: { title: 'Example 3' } },
    ]);
    expect(Object.keys(copy['settings'] as object)).not.toContain('live.lastChannel');
    expect(copy['appAccounts']).toEqual([
      expect.objectContaining({ id: ONE, nickname: 'Account 0' }),
      expect.objectContaining({ id: TWO, nickname: 'provider.example' }),
    ]);
    // Nor what a provider said of the account.
    expect(app.library).not.toContain('Hello');
  });

  it('no address but the servers’ own when a login can’t be read', async () => {
    const app = createFakeSalonNative();
    const on = device(app);
    const start = await used(on);
    const snapshot = { title: 'C', image: PICTURE };
    await start.db.put('settings', { key: 'live.lastChannel', value: { snapshot }, updatedAt: 1 });
    on.refused.add('secrets.get');
    await start.star('3', { image: PICTURE, backdrop: PICTURE });
    await start.quiet(QUIET);
    const copy = copyIn(app);
    expect(copy['favourites']).toHaveLength(2);
    expect(app.library).not.toContain('img.example');
    expect(copy['settings']).toHaveProperty(['display.uiLanguage']);
    expect(copy['appAccounts']).toMatchObject([{ id: ONE }, { id: TWO }]);
  });
});

describe('when the copy is written', () => {
  const saves = (on: ReturnType<typeof device>): number =>
    on.asked.filter((type) => type === 'library.save').length;

  it('once things are quiet, not in the middle of a film', async () => {
    const on = device(createFakeSalonNative());
    const start = await on.start();
    const place = { itemKey: itemKeyOf(LIBRARY, 'movie', '2'), libraryKey: LIBRARY } as const;
    for (let sec = 0; sec < 300; sec += 10) {
      await start.repo.saveProgress({
        ...place,
        kind: 'movie',
        positionSec: 600 + sec,
        durationSec: 6000,
        snapshot: { title: 'Example 2' },
      });
      await start.quiet(10_000);
    }
    expect(saves(on)).toBe(0);
    await start.quiet(QUIET);
    expect(saves(on)).toBe(1);
    await start.quiet(QUIET);
    // What the copy doesn't hold changes nothing in it.
    await start.db.put('meta', { key: 'x', value: 1 });
    await start.db.get('favourites', 'x');
    await start.quiet(QUIET);
    expect(saves(on)).toBe(1);
  });

  it('not for a zap alone: the channel goes with the next change, or when the app is hidden', async () => {
    const app = createFakeSalonNative();
    const on = device(app);
    const start = await on.start();
    await start.quiet(QUIET);
    const zap = (title: string) =>
      start.db.put('settings', { key: 'live.lastChannel', value: { title }, updatedAt: 1 });
    await zap('One');
    await start.quiet(QUIET);
    expect(saves(on)).toBe(1);
    await start.star('1');
    await zap('Two');
    await start.quiet(QUIET);
    expect(saves(on)).toBe(2);
    expect(copyIn(app)['settings']).toMatchObject({
      'live.lastChannel': { value: { title: 'Two' } },
    });
    await zap('Three');
    app.home();
    await settle();
    await start.quiet(300);
    expect(copyIn(app)['settings']).toMatchObject({
      'live.lastChannel': { value: { title: 'Three' } },
    });
    app.dispose();
  });

  it('soon after the app is hidden, when something has changed', async () => {
    const app = createFakeSalonNative();
    const on = device(app);
    const start = await on.start();
    await start.quiet(QUIET);
    app.home();
    await start.quiet(1000);
    expect(saves(on)).toBe(1);
    app.comeBack();
    await settle();
    await start.db.delete('favourites', 'x');
    app.home();
    await settle();
    await start.quiet(300);
    expect(saves(on)).toBe(2);
    // The player leaves its place a little later.
    await start.star('1');
    await start.quiet(300);
    expect(saves(on)).toBe(3);
    app.dispose();
  });

  it('again after a refusal, at the next change', async () => {
    const on = device(createFakeSalonNative());
    const start = await on.start();
    on.refused.add('library.save');
    await start.quiet(QUIET);
    await start.quiet(QUIET);
    expect(saves(on)).toBe(1);
    expect(start.log.text()).toContain('warn library copy: not kept {"code":"failed"}');
    on.refused.clear();
    await start.star('1');
    await start.quiet(QUIET);
    expect(saves(on)).toBe(2);
  });

  it('not once the library is closed', async () => {
    const on = device(createFakeSalonNative());
    const start = await on.start();
    start.db.close();
    await start.quiet(QUIET);
    expect(saves(on)).toBe(0);
  });
});

describe('Reset app', () => {
  it('takes the copy and the logins with the library: nothing comes back', async () => {
    const app = createFakeSalonNative();
    const on = device(app);
    const start = await used(on);
    await start.star('3');
    await start.storage.deleteDatabase('salon-library');
    expect([app.library, app.secrets.size]).toEqual(['', 0]);
    await start.quiet(QUIET);
    expect(app.library).toBe('');
    const next = await on.start();
    expect(await next.favourites()).toEqual([]);
    expect(on.rows('accounts')).toEqual([]);
    await next.quiet(QUIET);
    expect(copyIn(app)).toMatchObject({ favourites: [], appAccounts: [] });
  });

  it('deletes nothing when the copy can’t be emptied', async () => {
    const app = createFakeSalonNative();
    const on = device(app);
    const start = await used(on);
    on.refused.add('library.save');
    await expect(start.storage.deleteDatabase('salon-library')).rejects.toThrow('failed');
    expect(on.rows('accounts')).toHaveLength(2);
    expect(app.secrets.size).toBe(2);
  });

  it('stopped before the logins were cleared, the next start clears them', async () => {
    const app = createFakeSalonNative();
    const on = device(app);
    const start = await used(on);
    on.refused.add('secrets.clear');
    await expect(start.storage.deleteDatabase('salon-library')).rejects.toThrow('failed');
    expect(app.secrets.size).toBe(2);
    on.refused.clear();
    await on.start();
    expect(app.secrets.size).toBe(0);
  });

  it('the other databases are the web’s own', async () => {
    const memory = createMemoryStorage();
    const { bridge, clock } = await greeted(createFakeSalonNative());
    const storage = createKeptStorage({ storage: memory, bridge, clock, buildId: 'test' });
    const db = await storage.open('salon-diag', 1, (tx) => {
      tx.createStore('log', { keyPath: 'id' });
      return Promise.resolve();
    });
    await db.put('log', { id: 1 });
    await clock.advance(QUIET);
    expect(memory.rows('salon-diag', 'log')).toEqual([{ id: 1 }]);
    await storage.deleteDatabase('salon-diag');
    expect(memory.calls.deletes).toBe(1);
  });
});
