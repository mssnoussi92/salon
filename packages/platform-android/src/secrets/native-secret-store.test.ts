import { describe, expect, it } from 'vitest';
import { createFakeSalonNative } from '@salon/test-fixtures/salon-native';
import { createLibrarySecretStore } from '@salon/core/app';
import type { AppMessageType, Db } from '@salon/core/ports';
import { LOGIN, ONE, TWO, accountOf, device } from '../kept.test-support.ts';
import { SECRETS, flush, greeted } from '../page.test-support.ts';
import { createNativeSecretStore, moveLogins } from './index.ts';

const plainly = (db: Db) => createLibrarySecretStore({ db });

describe('the SecretStore of the Android app', () => {
  it('keeps a login in the app only: the page’s database has the account’s id', async () => {
    const app = createFakeSalonNative();
    const on = device(app);
    const { db, secrets } = await on.start();
    expect(secrets.protection).toBe('os-keystore');
    expect(await secrets.get(ONE)).toBeUndefined();
    await db.put('accounts', accountOf(ONE, 0));
    await secrets.set(ONE, LOGIN);
    await secrets.set(TWO, { mac: 'MAC' });
    expect(await secrets.get(ONE)).toEqual(LOGIN);
    expect(app.secrets.get(TWO)).toEqual({ mac: 'MAC' });
    expect(on.rows('secrets')).toEqual([]);
    expect(JSON.stringify(on.rows('accounts'))).not.toMatch(/USER|PASS/);

    await secrets.delete(ONE);
    expect(await secrets.get(ONE)).toBeUndefined();
    expect(await secrets.get(TWO)).toEqual({ mac: 'MAC' });
    await secrets.clear();
    expect(app.secrets.size).toBe(0);
  });

  it('says that a login can’t be read, which isn’t that there is none, and it can be written again', async () => {
    const app = createFakeSalonNative();
    const on = device(app);
    const { secrets, log } = await on.start();
    await secrets.set(ONE, LOGIN);
    await secrets.set(TWO, LOGIN);
    on.refused.add('secrets.get');
    const refused = await secrets.get(ONE).catch((caught: unknown) => caught);
    expect(refused).toMatchObject({
      error: { code: 'STORAGE_LOST', op: 'load-library', details: 'SalonNative: failed' },
    });
    // Nothing was removed by that.
    expect(app.secrets.size).toBe(2);
    on.refused.clear();
    await secrets.set(ONE, { ...LOGIN, password: 'PASS2' });
    expect(await secrets.get(ONE)).toEqual({ ...LOGIN, password: 'PASS2' });
    expect(`${String(refused)} ${log.text()}`).not.toMatch(SECRETS);
  });

  it('never falls back to plain text: a login the app refuses isn’t written at all', async () => {
    const on = device(createFakeSalonNative());
    const { secrets } = await on.start();
    for (const type of ['secrets.set', 'secrets.delete', 'secrets.clear'] as const) {
      on.refused.add(type);
    }
    const error = { code: 'UNKNOWN', op: 'save-library' };
    await expect(secrets.set(ONE, LOGIN)).rejects.toMatchObject({ error });
    await expect(secrets.delete(ONE)).rejects.toMatchObject({ error });
    await expect(secrets.clear()).rejects.toMatchObject({ error });
    expect(on.rows('secrets')).toEqual([]);
  });
});

describe('logins that an older build left in plain storage', () => {
  it('are moved at the start, once, and the plain ones go', async () => {
    const app = createFakeSalonNative();
    const on = device(app);
    const before = await on.olderBuild();
    await before.put('accounts', accountOf(ONE, 0));
    await plainly(before).set(ONE, LOGIN);
    await plainly(before).set(TWO, { username: 'USER2', password: '' });
    const { secrets, log } = await on.start();
    expect(on.rows('secrets')).toEqual([]);
    expect(Object.fromEntries(app.secrets)).toEqual({
      [ONE]: LOGIN,
      [TWO]: { username: 'USER2', password: '' },
    });
    expect(await secrets.get(ONE)).toEqual(LOGIN);
    expect(log.text()).toContain('logins: moved to the Keystore {"moved":2,"left":0}');
    expect(log.text()).not.toMatch(SECRETS);

    on.asked.length = 0;
    await on.start();
    expect(on.asked).not.toContain('secrets.set');
  });

  it('stay, and are used from there, until the app has taken them', async () => {
    const app = createFakeSalonNative();
    const on = device(app);
    const before = await on.olderBuild();
    await before.put('accounts', accountOf(ONE, 0));
    await plainly(before).set(ONE, LOGIN);
    on.refused.add('secrets.set');
    const { secrets } = await on.start();
    expect(on.rows('secrets')).toHaveLength(1);
    expect(await secrets.get(ONE)).toEqual(LOGIN);

    // Written, and not readable: the plain one isn't removed on the app's word alone.
    on.refused.clear();
    on.refused.add('secrets.get');
    await on.start();
    expect(app.secrets.get(ONE)).toEqual(LOGIN);
    expect(on.rows('secrets')).toHaveLength(1);

    on.refused.clear();
    const last = await on.start();
    expect(on.rows('secrets')).toEqual([]);
    expect(await last.secrets.get(ONE)).toEqual(LOGIN);
  });

  it('stay when the app gives back something else', async () => {
    const { bridge, log } = await greeted(createFakeSalonNative());
    const db = await device(createFakeSalonNative()).olderBuild();
    await plainly(db).set(ONE, LOGIN);
    await moveLogins({
      db,
      log,
      bridge: {
        ...bridge,
        ask: async (message, o) => {
          const answer = await bridge.ask(message, o);
          const { type } = answer as { readonly type: AppMessageType };
          return type === 'secrets.value' ? { ...answer, secrets: { username: 'U' } } : answer;
        },
      },
    });
    expect(await plainly(db).get(ONE)).toEqual(LOGIN);
  });

  it('win over the Keystore’s: only an older build writes them, after a rollback', async () => {
    const app = createFakeSalonNative();
    const on = device(app);
    const first = await on.start();
    await first.secrets.set(ONE, LOGIN);
    const back = await on.olderBuild();
    await plainly(back).set(ONE, { ...LOGIN, password: 'PASS2' });
    const again = await on.start();
    expect(await again.secrets.get(ONE)).toEqual({ ...LOGIN, password: 'PASS2' });
    expect(app.secrets.get(ONE)).toEqual({ ...LOGIN, password: 'PASS2' });
    expect(on.rows('secrets')).toEqual([]);
  });

  it('a library that can’t be read moves nothing and breaks nothing', async () => {
    const { bridge, log } = await greeted(createFakeSalonNative());
    const on = device(createFakeSalonNative());
    const db = await on.olderBuild();
    on.memory.failReads = true;
    await moveLogins({ db, bridge, log });
    await flush();
    expect(log.text()).toContain('logins: the library could not be read');
    await expect(createNativeSecretStore({ bridge, db }).get(ONE)).rejects.toMatchObject({
      error: { op: 'load-library' },
    });
  });
});
