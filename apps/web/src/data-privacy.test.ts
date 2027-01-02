// Settings → Data and privacy's actions in the root (US-53, SET-04; ADR-0007; OD-11): for each,
// what goes and what stays, and that playback stopped first (AGENTS.md rule 4). CORE-11a's real
// services and the real LibraryService on the in-memory `salon-library`, the stand-in DataClient
// and controller (their calls in `events`), `localStorage` as a Map. Placeholders only:
// provider.example, second.example, USER / PASS.
import {
  BOOT_MARKER_KEY,
  STORAGE_ABORT_RETRY_MS,
  createContentLanguageService,
  createLibraryService,
} from '@salon/core/app';
import {
  fail,
  itemKeyOf,
  libraryKeyOf,
  parseSourceKey,
  type LastChannel,
  type LibraryKey,
} from '@salon/core/domain';
import { writable, type DbName } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import {
  FIELDS,
  device,
  libraryRows,
  savedSession,
  signIn,
  startOn,
  type Device,
  type Started,
} from './accounts.test-support.ts';
import { createDataPrivacy, type DataPrivacyDeps } from './data-privacy.ts';
import { createPageSession } from './page-session.ts';
import { createRedactor, type WebSession } from './session.ts';
import { createLastChannelSetting } from './stored-setting.ts';

/** A second provider account (OD-11: several saved accounts). */
const SECOND = { ...FIELDS, server: 'http://second.example:8080' } as const;

const keyOf = (server: string): LibraryKey => {
  const sourceKey = parseSourceKey(`xtream:${server}`);
  if (sourceKey === null) throw new Error('bad placeholder');
  return libraryKeyOf(sourceKey);
};
const FIRST_LIBRARY = keyOf(FIELDS.server);
const SECOND_LIBRARY = keyOf(SECOND.server);

const film = (libraryKey: LibraryKey, id: string) => ({
  itemKey: itemKeyOf(libraryKey, 'movie', id),
  libraryKey,
  kind: 'movie' as const,
  snapshot: { title: `Example ${id}` },
});

/** Two saved accounts on two servers, the second in use; each server's library holds a film. */
async function twoAccounts(on: Device = device()) {
  const started = await startOn(on);
  const stored = started.stored;
  if (stored === undefined) throw new Error('no library');
  const session = savedSession(started, on.clock);
  expect(await signIn(session, FIELDS)).toEqual({ kind: 'signed-in' });
  expect(await signIn(session, SECOND)).toEqual({ kind: 'signed-in' });
  for (const libraryKey of [FIRST_LIBRARY, SECOND_LIBRARY]) {
    await stored.library.setFavourite(film(libraryKey, '1'), true);
    await stored.library.saveProgress({
      ...film(libraryKey, '2'),
      positionSec: 300,
      durationSec: 1000,
    });
  }
  started.events.length = 0;
  return { on, started, stored, session };
}

/** The active host's LibraryService, as the root makes it (its languages' rule left open). */
async function libraryOf(started: Started, session: WebSession, on: Device) {
  const stored = started.stored;
  const languages = createContentLanguageService({
    active: session.active,
    catalogue: { categories: vi.fn() },
    clock: on.clock,
    log: started.log,
    ...(stored === undefined ? {} : { library: stored.library }),
  });
  await languages.ready();
  const library = createLibraryService({
    active: session.active,
    languages,
    clock: on.clock,
    log: started.log,
    ...(stored === undefined ? {} : { library: stored.library }),
  });
  await library.ready();
  return library;
}

/**
 * The root's Data and privacy over one start, each database deletion recorded. `page`: as the root
 * makes it for the page session (salon-library didn't open: no account services, no canary).
 */
function dataPrivacyOf(
  on: Device,
  started: Started,
  session: WebSession,
  over: Partial<DataPrivacyDeps> = {},
  page = false,
) {
  const reload = vi.fn();
  const deleted: DbName[] = [];
  const services = page ? undefined : started.accounts;
  const stored = page ? undefined : started.stored;
  const deps: DataPrivacyDeps = {
    playback: started.playback,
    session,
    data: started.data,
    library: { clearProgress: vi.fn(() => Promise.resolve()) },
    lastChannel: { set: () => Promise.resolve() },
    libraryOpened: stored !== undefined,
    deleteDatabase: (name) => {
      deleted.push(name);
      return on.memory.deleteDatabase(name);
    },
    boot: on.boot,
    clock: on.clock,
    log: started.log,
    reload,
    welcome: '/welcome',
    ...(services === undefined ? {} : { accounts: services.services.accounts }),
    ...(stored === undefined ? {} : { canary: stored.canary }),
    ...over,
  };
  return { privacy: createDataPrivacy(deps), reload, deleted };
}

describe('Clear catalogue cache', () => {
  it('stops playback, then clears every saved account’s cache through the session in use; accounts, logins and library stay', async () => {
    const { on, started, session } = await twoAccounts();
    const active = session.active.get()?.id;
    const before = libraryRows(on.memory);
    const { privacy } = dataPrivacyOf(on, started, session);
    expect(await privacy.clearCache()).toBeNull();
    expect(started.events).toEqual(['stop:back', `clear:${String(active)}:all`]);
    const after = libraryRows(on.memory);
    for (const store of ['accounts', 'secrets', 'favourites', 'progress', 'settings']) {
      expect(after[store]).toEqual(before[store]);
    }
    expect(session.saved.list.get()).toHaveLength(2);
    expect(session.active.get()?.id).toBe(active);
  });

  it('says why when the cache couldn’t be cleared, op clear-cache', async () => {
    const { on, started, session } = await twoAccounts();
    const { privacy } = dataPrivacyOf(on, started, session, {
      accounts: { clearCache: () => Promise.reject(fail('UNKNOWN', 'clear-cache')) },
    });
    expect(await privacy.clearCache()).toMatchObject({ code: 'UNKNOWN', op: 'clear-cache' });
  });

  it('the page session’s, through its own data session (03 §6.4)', async () => {
    const on = device();
    const started = await startOn(on);
    const page = createPageSession({
      data: started.data,
      clock: on.clock,
      log: started.log,
      redactor: createRedactor(started.log),
      randomBytes: () => new Uint8Array(16).fill(9),
    });
    expect(await signIn(page, FIELDS)).toEqual({ kind: 'signed-in' });
    started.events.length = 0;
    const { privacy } = dataPrivacyOf(on, started, page, {}, true);
    expect(await privacy.clearCache()).toBeNull();
    expect(started.events).toEqual(['stop:back', `clear:${String(page.active.get()?.id)}:all`]);
  });
});

describe('Clear watch progress', () => {
  it('stops playback, then the account in use’s server loses its progress; favourites, the other server and the cache stay', async () => {
    const { on, started, stored, session } = await twoAccounts();
    const library = await libraryOf(started, session, on);
    expect(library.continueWatching.get()).toHaveLength(1);
    const { privacy } = dataPrivacyOf(on, started, session, { library });
    expect(await privacy.clearProgress()).toBeNull();
    expect(started.events).toEqual(['stop:back']);
    expect(library.continueWatching.get()).toEqual([]);
    expect(await stored.library.progress(SECOND_LIBRARY)).toEqual([]);
    expect(await stored.library.progress(FIRST_LIBRARY)).toHaveLength(1);
    expect(await stored.library.favourites(SECOND_LIBRARY)).toHaveLength(1);
    expect(await stored.library.favourites(FIRST_LIBRARY)).toHaveLength(1);
    expect(session.saved.list.get()).toHaveLength(2);
    library.dispose();
  });

  it('the channel watched last goes with it, whichever server it is of; a restart has none (CORE-11e)', async () => {
    const { on, started, stored, session } = await twoAccounts();
    const kept = { db: stored.db, clock: on.clock, log: started.log };
    const lastChannel = createLastChannelSetting(kept);
    const channel: LastChannel = {
      itemKey: itemKeyOf(FIRST_LIBRARY, 'live', '5'),
      libraryKey: FIRST_LIBRARY,
      kind: 'live',
      snapshot: { title: 'Example TV' },
      watchedAt: 1,
    };
    await lastChannel.set(channel);
    // The records first: when they can't be cleared, nothing is.
    const refused = dataPrivacyOf(on, started, session, {
      library: { clearProgress: () => Promise.reject(fail('STORAGE_FULL', 'save-library')) },
      lastChannel,
    });
    expect(await refused.privacy.clearProgress()).toMatchObject({ code: 'STORAGE_FULL' });
    expect(lastChannel.value.get()).toEqual(channel);

    const { privacy } = dataPrivacyOf(on, started, session, { lastChannel });
    expect(await privacy.clearProgress()).toBeNull();
    const next = createLastChannelSetting(kept);
    await next.load();
    expect(next.value.get()).toBeNull();
  });

  it('the channel watched last can’t be cleared: says why, op clear-progress (CORE-11e)', async () => {
    const { on, started, session } = await twoAccounts();
    const { privacy } = dataPrivacyOf(on, started, session, {
      lastChannel: { set: () => Promise.reject(fail('STORAGE_FULL', 'save-settings')) },
    });
    expect(await privacy.clearProgress()).toMatchObject({
      code: 'STORAGE_FULL',
      op: 'clear-progress',
    });
  });

  it('under All accounts every library goes, through the cards; without them nothing does (US-71)', async () => {
    const { on, started, session } = await twoAccounts();
    const own = vi.fn(() => Promise.resolve());
    const every = vi.fn(() => Promise.resolve());
    const byTitle = writable(true);
    const load = vi.fn(() => Promise.resolve({ cards: { clearProgress: every } }));
    const over = { library: { clearProgress: own }, household: { byTitle, load } };
    const { privacy } = dataPrivacyOf(on, started, session, over);
    expect(privacy.progressOfAll.get()).toBe(true);
    expect(await privacy.clearProgress()).toBeNull();
    expect([every.mock.calls.length, own.mock.calls.length]).toEqual([1, 0]);
    byTitle.set(false);
    expect(await privacy.clearProgress()).toBeNull();
    expect([every.mock.calls.length, own.mock.calls.length]).toEqual([1, 1]);

    const household = { byTitle: writable(true), load: () => Promise.resolve(null) };
    const without = dataPrivacyOf(on, started, session, { ...over, household });
    expect(await without.privacy.clearProgress()).toMatchObject({ op: 'clear-progress' });
    expect(own).toHaveBeenCalledOnce();
  });

  it('says why when it couldn’t, op clear-progress', async () => {
    const { on, started, session } = await twoAccounts();
    const { privacy } = dataPrivacyOf(on, started, session, {
      library: { clearProgress: () => Promise.reject(fail('STORAGE_FULL', 'save-library')) },
    });
    expect(await privacy.clearProgress()).toMatchObject({
      code: 'STORAGE_FULL',
      op: 'clear-progress',
    });
  });
});

describe('Remove all accounts (US-10)', () => {
  it('is the saved accounts’ own removal: every login and record goes, the library stays', async () => {
    const { on, started, session } = await twoAccounts();
    const { privacy } = dataPrivacyOf(on, started, session);
    expect(privacy.accounts).toBe(session.saved);
    expect(privacy.welcome).toBe('/welcome');
    expect(await privacy.accounts.removeAll()).toEqual({ kind: 'done' });
    expect(started.events[0]).toBe('stop:account-switch');
    expect(libraryRows(on.memory)).toMatchObject({ accounts: [], secrets: [] });
    expect(libraryRows(on.memory)['favourites']).toHaveLength(2);
  });
});

describe('Reset app (US-53 AC2)', () => {
  it('stops playback, deletes every database and salon.boot, then reloads; the next start is a new install at Welcome', async () => {
    const { on, started, session } = await twoAccounts();
    expect(on.boot.items.has(BOOT_MARKER_KEY)).toBe(true);
    const { privacy, reload, deleted } = dataPrivacyOf(on, started, session);
    expect(await privacy.reset()).toBeNull();
    expect(started.events[0]).toBe('stop:account-switch');
    expect(deleted).toEqual(['salon-library', 'salon-cache', 'salon-diag']);
    expect(on.memory.version('salon-library')).toBeUndefined();
    expect(on.boot.items.has(BOOT_MARKER_KEY)).toBe(false);
    expect(reload).toHaveBeenCalledOnce();

    // The reload: the same device, a new page.
    const next = await startOn(on);
    expect(next.stored?.check).toMatchObject({ state: 'new' });
    expect(next.accounts?.problem).toBeNull();
    expect(next.accounts?.services.session.accounts.get()).toEqual([]);
    expect(next.accounts?.services.session.active.get()).toBeNull();
    const rows = libraryRows(on.memory);
    for (const store of [
      'accounts',
      'secrets',
      'favourites',
      'progress',
      'settings',
      'sourcePrefs',
    ]) {
      expect(rows[store]).toEqual([]);
    }
  });

  it('nothing is lost when salon-library can’t be deleted: the error says so, no reload, salon.boot kept', async () => {
    const { on, started, session } = await twoAccounts();
    const { privacy, reload } = dataPrivacyOf(on, started, session, {
      deleteDatabase: () =>
        Promise.reject(fail('UNKNOWN', 'reset-app', { details: 'IndexedDB blocked' })),
    });
    expect(await privacy.reset()).toMatchObject({ code: 'UNKNOWN', op: 'reset-app' });
    expect(started.events[0]).toBe('stop:account-switch');
    expect(on.boot.items.has(BOOT_MARKER_KEY)).toBe(true);
    expect(libraryRows(on.memory)['accounts']).toHaveLength(2);
    expect(reload).not.toHaveBeenCalled();
    privacy.reload();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('tries once more after the browser aborted a deletion, and goes on past a cache it couldn’t delete', async () => {
    const { on, started, session } = await twoAccounts();
    const tries: DbName[] = [];
    const { privacy, reload } = dataPrivacyOf(on, started, session, {
      deleteDatabase: (name) => {
        tries.push(name);
        if (name === 'salon-library' && tries.length === 1) {
          return Promise.reject(fail('UNKNOWN', 'reset-app', { details: 'IndexedDB AbortError' }));
        }
        if (name === 'salon-cache') return Promise.reject(fail('UNKNOWN', 'reset-app'));
        return on.memory.deleteDatabase(name);
      },
    });
    const done = privacy.reset();
    await vi.waitFor(() => expect(tries).toEqual(['salon-library']));
    on.clock.advance(STORAGE_ABORT_RETRY_MS);
    // The cache's failure isn't an abort, so it isn't tried again: logged, and the reset goes on.
    expect(await done).toBeNull();
    expect(tries).toEqual(['salon-library', 'salon-library', 'salon-cache', 'salon-diag']);
    expect(on.boot.items.has(BOOT_MARKER_KEY)).toBe(false);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('the page session: no library to keep, so the reset goes through and salon.boot goes', async () => {
    const on = device();
    on.boot.items.set(
      BOOT_MARKER_KEY,
      JSON.stringify({ v: 1, installId: 'a'.repeat(32), uiMode: 'tv' }),
    );
    const started = await startOn(on);
    const page = createPageSession({
      data: started.data,
      clock: on.clock,
      log: started.log,
      redactor: createRedactor(started.log),
      randomBytes: () => new Uint8Array(16).fill(9),
    });
    const { privacy, reload } = dataPrivacyOf(
      on,
      started,
      page,
      { deleteDatabase: () => Promise.reject(fail('UNKNOWN', 'reset-app')) },
      true,
    );
    expect(await privacy.reset()).toBeNull();
    expect(on.boot.items.has(BOOT_MARKER_KEY)).toBe(false);
    expect(reload).toHaveBeenCalledOnce();
  });
});
