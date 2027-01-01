// The saved accounts at start-up (WSK-02) over the real `salon-library` on the in-memory storage, a
// stand-in DataClient and controller: a first start, a saved account opened again (a reload), what
// the canary and a failed open make of the login, the library that doesn't open, CORE-08's
// start-up duties (prune, evictCache), and the LibraryRepository ready before the services (the
// track policy's memory, PLY-01f). Placeholders only: provider.example, USER / PASS.
import { BOOT_MARKER_KEY } from '@salon/core/app';
import {
  AppFailure,
  appError,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type ItemPrefs,
} from '@salon/core/domain';
import type { StorageFactory } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import {
  DAY,
  FIELDS,
  device,
  libraryRows,
  savedSession,
  signIn,
  startOn,
  type Device,
  type Started,
} from './accounts.test-support.ts';
import { openAccountStorage, startAccounts } from './accounts.ts';

const signal = () => new AbortController().signal;
const LIBRARY = libraryKeyOf(
  sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
);

/** Lets the background work (the start's status check, the prune) settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function marker(on: Device): Record<string, unknown> | undefined {
  const text = on.boot.items.get(BOOT_MARKER_KEY);
  return text === undefined ? undefined : (JSON.parse(text) as Record<string, unknown>);
}

/** A start, a login through the saved session, and the app stopped: the device holds one account. */
async function signedIn(on: Device): Promise<void> {
  const first = await startOn(on);
  expect(await signIn(savedSession(first, on.clock), FIELDS, signal())).toEqual({
    kind: 'signed-in',
  });
  first.accounts?.dispose();
}

const active = (started: Started) => started.accounts?.services.session.active.get() ?? null;

describe('the first start', () => {
  it('opens the library, writes salon.boot, and finds no account: the login, nothing to say', async () => {
    const on = device();
    const started = await startOn(on);
    expect(started.accounts?.problem).toBeNull();
    expect(active(started)).toBeNull();
    expect(marker(on)).toMatchObject({ v: 1, accounts: false });
    expect(started.events).toEqual([]);
    started.accounts?.dispose();
  });
});

describe('a reload with a saved account (03 §4.1)', () => {
  it('opens the saved account at start, then checks it in the background', async () => {
    const on = device();
    await signedIn(on);
    expect(marker(on)).toMatchObject({ accounts: true });

    const again = await startOn(on);
    const opened = active(again);
    expect(opened).not.toBeNull();
    expect(again.accounts?.problem).toBeNull();
    // The session opened with the stored secrets, before any check.
    expect(again.events[0]).toBe(`open:${String(opened?.id)}`);
    expect([...again.data.open.values()][0]).toMatchObject({
      config: { baseUrl: FIELDS.server },
      secrets: { username: 'USER', password: 'PASS' },
    });
    await settle();
    expect(again.events).toContain(`check:${String(opened?.id)}`);
    // Every saved credential goes to the redactor from the start (CORE-03).
    expect(again.secrets[again.secrets.length - 1]).toEqual(['USER', 'PASS']);
    again.accounts?.dispose();
  });

  it('salon.boot cleared alone (localStorage, library intact) opens the account silently', async () => {
    const on = device();
    await signedIn(on);
    on.boot.items.clear();
    const again = await startOn(on);
    expect(active(again)).not.toBeNull();
    expect(again.accounts?.problem).toBeNull();
    expect(marker(on)).toMatchObject({ accounts: true });
    again.accounts?.dispose();
  });
});

describe('what the login says when no saved account opened', () => {
  it('the library evicted while salon.boot remains: storage-lost (the canary, 03 §6.5)', async () => {
    const on = device();
    await signedIn(on);
    const evicted: Device = { ...on, memory: device().memory };
    const again = await startOn(evicted);
    expect(active(again)).toBeNull();
    expect(again.accounts?.problem).toBe('storage-lost');
    again.accounts?.dispose();
  });

  it('the accounts gone though salon.boot says there were some: storage-lost', async () => {
    const on = device();
    await signedIn(on);
    const db = await on.memory.open('salon-library', 1, () => Promise.resolve());
    await db.clear('accounts');
    db.close();
    const again = await startOn(on);
    expect(again.accounts?.problem).toBe('storage-lost');
    again.accounts?.dispose();
  });

  it('the account’s secrets gone: storage-lost, and the record stays for the login to replace', async () => {
    const on = device();
    await signedIn(on);
    const db = await on.memory.open('salon-library', 1, () => Promise.resolve());
    await db.clear('secrets');
    db.close();
    const again = await startOn(on);
    expect(active(again)).toBeNull();
    expect(again.accounts?.problem).toBe('storage-lost');
    expect(again.log.entries().map((entry) => entry.message)).toContain(
      'start: the saved account did not open',
    );

    // The login replaces it: one account on the device after.
    const session = savedSession(again, on.clock);
    expect(await signIn(session, FIELDS, signal())).toEqual({ kind: 'signed-in' });
    expect(libraryRows(on.memory)['accounts']).toHaveLength(1);
    expect(session.problem.get()).toBeNull();
    again.accounts?.dispose();
  });

  it('one account’s secrets gone: another opens; none readable: not-opened, and the others are kept', async () => {
    const on = device();
    await signedIn(on);
    const second = await startOn(on);
    const other = { ...FIELDS, server: 'http://other.provider.example:8080' };
    expect(await signIn(savedSession(second, on.clock), other)).toEqual({ kind: 'signed-in' });
    const inUse = active(second)?.id ?? '';
    await second.stored?.db.delete('secrets', inUse);
    second.accounts?.dispose();

    const again = await startOn(on);
    expect(active(again)?.id).not.toBe(inUse);
    expect(active(again)).not.toBeNull();
    expect(again.accounts?.problem).toBeNull();
    const session = savedSession(again, on.clock);
    expect(session.saved.list.get().find(({ id }) => id === inUse)?.checkError?.code).toBe(
      'STORAGE_LOST',
    );
    // Typed again, it is the same account.
    const checked = await session.check(other, signal());
    if (checked.kind !== 'checked') throw new Error(checked.kind);
    expect(await checked.replace?.replace()).toEqual({ kind: 'saved' });
    expect(active(again)?.id).toBe(inUse);
    expect(libraryRows(on.memory)['accounts']).toHaveLength(2);
    expect(libraryRows(on.memory)['secrets']).toHaveLength(2);

    // The Android app's store: each login has a key of its own, and refuses to say when it is lost.
    const { stored, accounts } = again;
    if (stored === undefined || accounts === undefined) throw new Error('no library');
    accounts.services.session.dispose();
    const refused = (): Promise<never> =>
      Promise.reject(new AppFailure(appError('STORAGE_LOST', 'load-library')));
    const lost = await startAccounts(
      { ...stored, secrets: { ...stored.secrets, get: refused } },
      {
        data: again.data,
        playback: again.playback,
        clock: on.clock,
        log: again.log,
        randomBytes: () => new Uint8Array(16),
        setSecrets: () => undefined,
      },
    );
    expect(lost.problem).toBe('not-opened');
    lost.dispose();
  });

  it('a session that doesn’t open: not-opened, the account kept', async () => {
    const on = device();
    await signedIn(on);
    const again = await startOn(on, (data) => {
      data.openFailure = new AppFailure(appError('UNKNOWN', 'start'));
    });
    expect(active(again)).toBeNull();
    expect(again.accounts?.problem).toBe('not-opened');
    expect(libraryRows(on.memory)['accounts']).toHaveLength(1);
    again.accounts?.dispose();
  });
});

describe('a browser that keeps nothing (03 §6.4)', () => {
  it('the library doesn’t open: no account storage, and a warning with its code only', async () => {
    const on = device();
    const refusing: StorageFactory = {
      open: () => Promise.reject(new AppFailure(appError('UNKNOWN', 'start'))),
    };
    const warn = vi.fn();
    const stored = await openAccountStorage({
      storage: refusing,
      boot: on.boot,
      clock: on.clock,
      log: { debug: vi.fn(), info: vi.fn(), warn, error: vi.fn() },
      randomBytes: () => new Uint8Array(16),
    });
    expect(stored).toBeUndefined();
    expect(warn).toHaveBeenCalledWith('start: salon-library did not open', { code: 'UNKNOWN' });
  });

  it('localStorage switched off: the library alone decides, and the account still opens', async () => {
    const on = device();
    await signedIn(on);
    on.boot.broken = true;
    const again = await startOn(on);
    expect(active(again)).not.toBeNull();
    expect(again.accounts?.problem).toBeNull();
    again.accounts?.dispose();
  });
});

describe('CORE-08’s start-up duties', () => {
  it('prunes the tombstones older than 90 days, behind the first screen', async () => {
    const on = device();
    const first = await startOn(on);
    const library = first.stored?.library;
    const movie = (id: string) => ({
      itemKey: itemKeyOf(LIBRARY, 'movie', id),
      libraryKey: LIBRARY,
      kind: 'movie' as const,
      snapshot: { title: `Example ${id}` },
    });
    await library?.setFavourite(movie('1'), true);
    await library?.setFavourite(movie('1'), false);
    first.accounts?.dispose();
    expect(libraryRows(on.memory)['favourites']).toMatchObject([{ deletedAt: on.clock.now() }]);

    on.clock.advance(91 * DAY);
    const later = await startOn(on);
    await settle();
    expect(libraryRows(on.memory)['favourites']).toEqual([]);
    later.accounts?.dispose();
  });

  it('a library write past the quota clears the active account’s catalogue cache, then retries', async () => {
    const on = device();
    await signedIn(on);
    const again = await startOn(on);
    const id = String(active(again)?.id);
    on.memory.quotaBytes = 0;
    const write = again.stored?.library.setFavourite(
      {
        itemKey: itemKeyOf(LIBRARY, 'movie', '1'),
        libraryKey: LIBRARY,
        kind: 'movie',
        snapshot: { title: 'Example 1' },
      },
      true,
    );
    await expect(write).rejects.toMatchObject({ error: { code: 'STORAGE_FULL' } });
    expect(again.events).toContain(`clear:${id}:all`);
    on.memory.quotaBytes = undefined;
    again.accounts?.dispose();
  });
});

describe('the library before the account services (PLY-01f: the track policy’s memory)', () => {
  const choice: ItemPrefs = {
    itemKey: itemKeyOf(LIBRARY, 'movie', '1'),
    textTrack: null,
    updatedAt: 0,
  };
  const openOn = (on: Device) =>
    openAccountStorage({
      storage: on.memory,
      boot: on.boot,
      clock: on.clock,
      log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      randomBytes: () => new Uint8Array(16),
    });

  it('is ready once the storage opens: an item’s track choice is kept, and read back', async () => {
    const on = device();
    const stored = await openOn(on);
    await stored?.library.setItemPrefs(choice);
    expect(await stored?.library.itemPrefs(choice.itemKey)).toMatchObject({ textTrack: null });
    stored?.db.close();
  });

  it('a write past the quota before the services exist fails: no session to clear yet', async () => {
    const on = device();
    const stored = await openOn(on);
    on.memory.quotaBytes = 0;
    await expect(stored?.library.setItemPrefs(choice)).rejects.toMatchObject({
      error: { code: 'STORAGE_FULL' },
    });
    on.memory.quotaBytes = undefined;
    stored?.db.close();
  });
});
