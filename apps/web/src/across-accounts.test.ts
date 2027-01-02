// What the saved accounts have together in the composition root (US-69b; ./grouped-live.ts and its
// lazy ./grouped-live-parts.ts), over the root's real parts: the account services, the view, the
// choices and the LibraryService on an in-memory `salon-library`. The household's library with two
// servers, with two accounts on one server, and with one saved account, where nothing is made and
// nothing more is read; what the player saves for another account's film reaches it; a film left has
// its minute in the other account's library too (CORE-20). Placeholders only (AGENTS.md rule 2).
import {
  adultCategoryRule,
  createCatalogueService,
  createContentLanguageService,
  createLibraryService,
  createResumeSaver,
  type AccountItem,
  type OneLibrary,
} from '@salon/core/app';
import { capabilityProfileFor } from '@salon/core/capabilities';
import {
  itemKeyOf,
  type ItemSummary,
  type LastChannel,
  type LibrarySnapshot,
} from '@salon/core/domain';
import { writable, type PlaybackState, type PlayContext } from '@salon/core/ports';
import { afterEach, describe, expect, it } from 'vitest';
import { device, savedSession, SERVER, signIn, startOn } from './accounts.test-support.ts';
import { createGroupedLiveSlot } from './grouped-live.ts';
import { startSeveralAccounts } from './several-accounts.ts';

const SECOND = 'http://second.example:8080';

/** An account of the library: its ID and its server's key. */
type Saved = Pick<PlayContext, 'accountId'> & Pick<LibrarySnapshot, 'libraryKey'>;

let stop: () => void = () => undefined;
afterEach(() => stop());

/** The root's steps 4 and 7, one account saved on each of `servers`: the last one is in use. */
async function setup(...servers: readonly string[]) {
  const on = device();
  const started = await startOn(on);
  const { stored, accounts, data, log } = started;
  if (stored === undefined || accounts === undefined) throw new Error('no library');
  const { services } = accounts;
  const session = savedSession(started, on.clock);
  const add = async (server: string): Promise<Saved> => {
    const username = `USER${String(services.session.accounts.get().length)}`;
    const result = await signIn(session, { server, username, password: 'PASS' });
    const active = session.active.get();
    if (result.kind !== 'signed-in' || active === null) throw new Error('not saved');
    return { accountId: active.id, libraryKey: active.libraryKey };
  };
  const saved: Saved[] = [];
  for (const server of servers) saved.push(await add(server));

  /** The libraries read, each read once per store: the favourites, the positions. */
  const reads: string[] = [];
  const records: typeof stored.library = {
    ...stored.library,
    favourites(libraryKey, kind) {
      reads.push(`favourites ${libraryKey}`);
      return stored.library.favourites(libraryKey, kind);
    },
    progress(libraryKey, only) {
      reads.push(`progress ${libraryKey}`);
      return stored.library.progress(libraryKey, only);
    },
  };
  const own = { active: session.active, library: records, clock: on.clock, log };
  const catalogue = createCatalogueService({ data, active: session.active, log });
  const several = await startSeveralAccounts({
    services,
    saved: session.saved,
    catalogue,
    data,
    db: stored.db,
    clock: on.clock,
    log,
    replace: (id) => id,
    status: (id) => id,
  });
  const languages = createContentLanguageService({
    ...own,
    catalogue,
    isAdult: adultCategoryRule(),
  });
  /** The channel watched last on the device (CORE-11e), as the root holds it. */
  const lastChannel = writable<LastChannel | null>(null);
  const app = createLibraryService({ ...own, languages, lastChannel });
  /** The PlaybackController's state. */
  const playback = writable<PlaybackState>({ s: 'idle' });
  const slot = createGroupedLiveSlot({
    zap: { keep: () => undefined },
    setting: several.groupedLive,
    view: several.view,
    catalogues: several.catalogues,
    accounts: services.session.accounts,
    account: services.account,
    pool: services.pool,
    data,
    languages,
    library: app,
    records,
    lastChannel,
    playback,
    device: {
      languages: () => [],
      profile: capabilityProfileFor({
        family: 'desktop-chromium',
        engine: { name: 'chromium', major: 120 },
      }),
      engineMajor: 120,
    },
    salon: {
      replacedSince: () => false,
      db: stored.db,
      maxCategoryBytes: 20_000_000,
      lifecycle: { on: () => () => undefined },
      home: () => Promise.reject(new Error('no search')),
      offersOrigins: () => false,
    },
    clock: on.clock,
    log,
  });
  stop = () => {
    slot.dispose();
    app.dispose();
    languages.dispose();
    accounts.dispose();
  };
  await app.ready();
  /** What the root gives the PlaybackController: it saves through the app's LibraryService. */
  const saver = createResumeSaver({
    library: () => app,
    catalogueOf: (id) => several.catalogues.of(id),
  });
  return {
    across: slot.across,
    app,
    lastChannel,
    playback,
    stored: stored.library,
    clock: on.clock,
    add,
    saved,
    reads,
    /** The film was left at `minutes` in the player (Back), and the position is stored. */
    async left(
      { accountId, libraryKey }: Saved,
      id: string,
      minutes: number,
      item = film(id),
    ): Promise<void> {
      const itemKey = itemKeyOf(libraryKey, 'movie', id);
      const context = { accountId, item, itemKey };
      saver.position?.(context, { current: minutes * 60, duration: 6000 }, 'back');
      await app.flush();
    },
  };
}

const film = (id: string): ItemSummary => ({
  kind: 'movie',
  id,
  name: `Example ${id}`,
  title: `Example ${id}`,
  categoryIds: ['1'],
});

const recordOf = ({ libraryKey }: Saved, id: string): LibrarySnapshot => ({
  itemKey: itemKeyOf(libraryKey, 'movie', id),
  libraryKey,
  kind: 'movie',
  snapshot: { title: `Example ${id}` },
});

function two(saved: readonly Saved[]): readonly [Saved, Saved] {
  const [first, second] = saved;
  if (first === undefined || second === undefined) throw new Error('two accounts');
  return [first, second];
}

describe('two servers (ADR-0020 §10)', () => {
  it('one instance for every screen: each server’s records, each with the account it opens', async () => {
    const t = await setup(SERVER, SECOND);
    const [first, second] = two(t.saved);
    await t.left(first, '11', 10);
    await t.left(second, '22', 20);
    expect(t.across.loaded()).toBeNull();
    expect(t.across.missing()).toBe(true);
    const [lists, again] = await Promise.all([t.across.load(), t.across.load()]);
    if (lists === null) throw new Error('not loaded');
    expect(again).toBe(lists);
    expect(t.across.loaded()).toBe(lists);
    expect(t.across.missing()).toBe(false);
    // Made with nothing read: the app's own server alone so far.
    expect(new Set(t.reads)).toEqual(
      new Set([`favourites ${second.libraryKey}`, `progress ${second.libraryKey}`]),
    );
    const { library } = lists;
    await library.ready();
    const going = (): unknown[] =>
      library.continueWatching.get().map(({ accountId, itemKey }) => [accountId, itemKey]);
    expect(going()).toHaveLength(2);
    expect(going()).toContainEqual([first.accountId, itemKeyOf(first.libraryKey, 'movie', '11')]);
    expect(going()).toContainEqual([second.accountId, itemKeyOf(second.libraryKey, 'movie', '22')]);
    expect(t.reads).toHaveLength(4);
  });

  it('the channel watched last has the account it opens, whichever server it is of (CORE-11e)', async () => {
    const t = await setup(SERVER, SECOND);
    const [first, second] = two(t.saved);
    const lists = await t.across.load();
    if (lists === null) throw new Error('not loaded');
    await lists.library.ready();
    const watched = ({ libraryKey }: Saved): void =>
      t.lastChannel.set({
        itemKey: itemKeyOf(libraryKey, 'live', '5'),
        libraryKey,
        kind: 'live',
        snapshot: { title: 'Example TV' },
        watchedAt: 1,
      });
    for (const one of [first, second]) {
      watched(one);
      expect(lists.library.lastChannel.get()).toMatchObject({
        accountId: one.accountId,
        watchedAt: 1,
      });
    }
    // One server alone (the one in use): the app's own.
    expect(t.app.lastChannel.get()).toMatchObject({ libraryKey: second.libraryKey });
    watched(first);
    expect(t.app.lastChannel.get()).toBeNull();
  });

  it('what the app’s service stores for the other account (the player’s position, a star) reaches the rows, the page’s library and the film rail', async () => {
    const t = await setup(SERVER, SECOND);
    const [first] = two(t.saved);
    const lists = await t.across.load();
    if (lists === null) throw new Error('not loaded');
    const { library, titles } = lists;
    await library.ready();
    const page: OneLibrary = library.of(first.libraryKey);
    expect(page).not.toBe(t.app);
    const { itemKey } = recordOf(first, '11');
    await t.left(first, '11', 10);
    await expect.poll(() => page.resumeAt(itemKey)).toBe(600);
    expect(library.continueWatching.get()).toHaveLength(1);
    await t.left(first, '11', 30);
    await expect.poll(() => page.resumeAt(itemKey)).toBe(1800);
    // The player's star, then the page's: each seen by the other, in that server's library only.
    await t.app.setFavourite(recordOf(first, '11'), true);
    await expect.poll(() => page.isFavourite(itemKey)).toBe(true);
    await page.setFavourite(recordOf(first, '12'), true);
    const starred = await titles.movie.favourites();
    expect(starred.map(({ accountId, item }) => [accountId, item.id])).toEqual([
      [first.accountId, '11'],
      [first.accountId, '12'],
    ]);
    expect(library.favourites.movie.get()).toHaveLength(2);
    expect(t.app.favourites.movie.get()).toEqual([]);
    // Removed on the page: gone from the rows too, and the app's own server is untouched.
    await page.removeProgress(itemKey);
    expect(library.continueWatching.get()).toEqual([]);
  });
});

describe('the libraries by title (CORE-20)', () => {
  it('a film left in the player has its minute in the other account’s library; Back waits for nothing', async () => {
    const t = await setup(SERVER, SECOND);
    const [first, second] = two(t.saved);
    const lists = await t.across.load();
    if (lists === null) throw new Error('not loaded');
    // The slot's own: the screens note them (US-71).
    const { cards, cardMemory } = lists;
    // Made with nothing read.
    expect(new Set(t.reads).size).toBe(2);
    const copyOf = ({ accountId, libraryKey }: Saved, id: string): AccountItem => ({
      accountId,
      libraryKey,
      itemKey: itemKeyOf(libraryKey, 'movie', id),
      item: { ...film(id), name: 'Larkhollow (2021)', title: 'Larkhollow', year: 2021 },
      langHint: [],
    });
    const own = copyOf(second, '22');
    cardMemory.note({ key: 'card', sources: [copyOf(first, '11'), own] });
    const minutes = async ({ libraryKey }: Saved): Promise<number[]> =>
      (await t.stored.progress(libraryKey)).map(({ positionSec }) => positionSec / 60);
    t.playback.set({
      s: 'playing',
      ctx: { accountId: own.accountId, item: own.item, itemKey: own.itemKey },
      route: { via: 'direct', engine: 'html5', confidence: 'verified' },
      paused: false,
      muted: false,
    });
    await t.left(second, '22', 40, own.item);
    expect([await minutes(first), await minutes(second)]).toEqual([[], [40]]);
    t.playback.set({ s: 'idle' });
    await expect.poll(() => minutes(first)).toEqual([40]);
    t.clock.advance(10);
    await expect
      .poll(() => cards.begun({ key: 'card', sources: [copyOf(first, '11'), own] })?.copy)
      .toBe(own);
    expect(cards.continueWatching.get()).toHaveLength(1);
  });
});

describe('two accounts on one server', () => {
  it('share the app’s own library: one card, from the account in use, and nothing read again', async () => {
    const t = await setup(SERVER, SERVER);
    const [first, second] = two(t.saved);
    expect(second.libraryKey).toBe(first.libraryKey);
    await t.left(first, '11', 10);
    const before = [...t.reads];
    const lists = await t.across.load();
    await lists?.library.ready();
    expect(lists?.library.of(first.libraryKey)).toBe(t.app);
    expect(lists?.library.continueWatching.get().map(({ accountId }) => accountId)).toEqual([
      second.accountId,
    ]);
    expect(t.reads).toEqual(before);
  });
});

describe('one saved account (ADR-0020 §9.7)', () => {
  it('nothing is made and nothing more is read; a second one saved since brings the lists', async () => {
    const t = await setup(SERVER);
    expect(t.reads).toHaveLength(2);
    expect(t.across.missing()).toBe(false);
    expect(await t.across.load()).toBeNull();
    expect(t.across.loaded()).toBeNull();
    expect(t.reads).toHaveLength(2);
    await t.add(SECOND);
    // A page loaded before loads again (`RouteDef.stale`).
    expect(t.across.missing()).toBe(true);
    expect(await t.across.load()).not.toBeNull();
  });
});
