// Live TV across the accounts in the composition root (US-67; ./grouped-live.ts, its lazy
// ./grouped-live-parts.ts): nothing loads with one saved account; the lists are made once with
// two, let go with the root, and a chunk that didn't load leaves the account in use's Live TV and
// is tried again. Then the parts over stand-ins (over real ones: ./across-accounts.test.ts).
// Placeholders only (AGENTS.md rule 2).
import type { AccountItem, AccountView, People, TitleCard } from '@salon/core/app';
import { capabilityProfileFor } from '@salon/core/capabilities';
import {
  accountIdFromBytes,
  itemKeyOf,
  libraryKeyOf,
  sourceKeyOf,
  type AccountId,
  type Episode,
} from '@salon/core/domain';
import {
  writable,
  type Clock,
  type Logger,
  type PlaybackState,
  type PlayContext,
  type WritableStore,
} from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import { createGroupedParts, type GroupedParts, type LoadPeople } from './grouped-live-parts.ts';
import {
  createGroupedLiveSlot,
  type GroupedLiveDeps,
  type LoadGroupedParts,
  type LoadSalonChoices,
  type LoadSalonLive,
  type LoadSalonTitles,
} from './grouped-live.ts';
import { createSalonChoicesPart } from './salon-choices.ts';
import type { SalonLiveParts } from './salon-live-parts.ts';
import type { PeopleHome } from './people-parts.ts';
import type { SalonIndexes, SalonTitlesParts } from './salon-titles-parts.ts';

const idOf = (byte: number): AccountId => accountIdFromBytes(new Array<number>(16).fill(byte));
const A = idOf(1);
const B = idOf(2);
const KEY = libraryKeyOf(
  sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
);

const view = (id: AccountId, order: number): AccountView => ({
  id,
  sourceType: 'xtream',
  nickname: `Example ${String(order)}`,
  maskedHost: 'http://pro•••:8080',
  order,
  isActive: order === 1,
  status: { state: 'active', checkedAt: 0 },
  countdown: { band: 'never', minutesLeft: null },
  checkError: null,
  checking: false,
});

const clock: Clock = { now: () => 0, monotonic: () => 0, after: () => () => undefined };
const warnings: string[] = [];
const log: Logger = {
  debug() {},
  info() {},
  warn(message) {
    warnings.push(message);
  },
  error() {},
};

/** salon-library's settings, in memory. */
function settingsDb() {
  const kept = new Map<string, { readonly key: string; readonly value?: unknown }>();
  return {
    kept,
    get: (_store: string, key: string) => Promise.resolve(kept.get(key)),
    put: (_store: string, record: { readonly key: string }) => {
      kept.set(record.key, record);
      return Promise.resolve();
    },
  };
}

/** The search's indexes. */
const HOME = {} as SalonIndexes & PeopleHome;

/** The root's parts, with `count` accounts saved: no category is asked for. */
function deps(count: number) {
  const accounts = writable([view(A, 1), view(B, 2)].slice(0, count));
  const given = {
    setting: { enabled: writable(count > 1) },
    view: {
      view: writable('all'),
      together: writable(count > 1),
      takingPart: writable([A, B].slice(0, count)),
      playsFrom: () => A,
    },
    accounts,
    account: (id: AccountId) => ({ id, libraryKey: KEY }),
    catalogues: { of: vi.fn() },
    pool: { hold: vi.fn() },
    data: { catalogue: vi.fn() },
    languages: { state: writable({ version: 0 }) },
    library: {
      state: writable({ libraryKey: KEY, loaded: true }),
      badges: writable(new Map()),
      records: writable([]),
      progress: writable([]),
      continueWatching: writable([]),
      lastEpisodes: writable([]),
      favourites: { live: writable([]), movie: writable([]), series: writable([]) },
      lastChannel: writable(null),
      isFavourite: () => false,
      progressOf: () => undefined,
      showAdult: writable(false),
    },
    records: {},
    salon: {
      db: settingsDb(),
      home: vi.fn(() => Promise.resolve(HOME)),
      offersOrigins: vi.fn(() => false),
    },
    lastChannel: writable(null),
    playback: writable({ s: 'idle' }),
    device: {
      languages: () => [],
      profile: capabilityProfileFor({
        family: 'desktop-chromium',
        engine: { name: 'chromium', major: 120 },
      }),
      engineMajor: 120,
    },
    clock,
    log,
  } as unknown as GroupedLiveDeps;
  return { given, accounts };
}

function fakeLoader() {
  const dispose = vi.fn();
  const parts = { live: {}, languages: {}, dispose } as unknown as GroupedParts;
  const load = vi.fn<LoadGroupedParts>(() => Promise.resolve({ createGroupedParts: () => parts }));
  return { load, parts, dispose };
}

describe('the slot in the first download', () => {
  it('one saved account: nothing loads; a second one saved since: the lists, made once', async () => {
    const { given, accounts } = deps(1);
    const loader = fakeLoader();
    const slot = createGroupedLiveSlot(given, loader.load);
    expect(slot.live.several()).toBe(false);
    expect(await slot.live.lists()).toBeNull();
    expect(loader.load).not.toHaveBeenCalled();
    accounts.set([view(A, 1), view(B, 2)]);
    expect(slot.live.several()).toBe(true);
    const [first, second] = await Promise.all([slot.live.lists(), slot.live.lists()]);
    expect(first).toBe(loader.parts.live);
    expect(second).toBe(first);
    expect(loader.load).toHaveBeenCalledOnce();
    slot.dispose();
    expect(loader.dispose).toHaveBeenCalledOnce();
    expect(await slot.live.lists()).toBeNull();
  });

  it('a chunk that did not load: null, a warning with no detail, and the next opening tries again', async () => {
    warnings.length = 0;
    const loader = fakeLoader();
    loader.load.mockImplementationOnce(() => Promise.reject(new TypeError('offline')));
    const slot = createGroupedLiveSlot(deps(2).given, loader.load);
    expect(await slot.live.lists()).toBeNull();
    expect(warnings).toEqual(['grouped live: the lists did not load']);
    expect(await slot.live.lists()).toBe(loader.parts.live);
  });

  it('Settings → Content languages gets every server’s choices, the instance Live TV reads (US-68)', async () => {
    const { given, accounts } = deps(1);
    const loader = fakeLoader();
    const slot = createGroupedLiveSlot(given, loader.load);
    expect(await slot.languages()).toBeNull();
    accounts.set([view(A, 1), view(B, 2)]);
    expect(await slot.languages()).toBe(loader.parts.languages);
    expect(await slot.live.lists()).toBe(loader.parts.live);
    expect(loader.load).toHaveBeenCalledOnce();
    slot.dispose();
    expect(await slot.languages()).toBeNull();
  });

  it('Salon’s own categories (US-72): over the same parts, made once, when they are asked for', async () => {
    const { given, accounts } = deps(1);
    const loader = fakeLoader();
    const stop = vi.fn();
    const live = { dispose: stop } as unknown as SalonLiveParts;
    const createSalonLive = vi.fn(() => live);
    const loadSalon = vi.fn<LoadSalonLive>(() => Promise.resolve({ createSalonLive }));
    const slot = createGroupedLiveSlot(given, loader.load, loadSalon);
    // One saved account: Live TV is its own, as before.
    expect(await slot.live.salon?.()).toBeNull();
    accounts.set([view(A, 1), view(B, 2)]);
    await slot.live.lists();
    expect(loadSalon).not.toHaveBeenCalled();
    expect(await Promise.all([slot.live.salon?.(), slot.live.salon?.()])).toEqual([live, live]);
    expect(createSalonLive).toHaveBeenCalledExactlyOnceWith(expect.anything(), loader.parts);
    slot.dispose();
    expect(stop).toHaveBeenCalledOnce();
  });

  it('Salon’s own films and series: beside Live TV’s, over the search’s indexes, when they are asked for', async () => {
    const { given, accounts } = deps(1);
    const loader = fakeLoader();
    const stop = vi.fn();
    const titles = { dispose: stop } as unknown as SalonTitlesParts;
    const createSalonTitlesParts = vi.fn(() => titles);
    const loadTitles = vi.fn<LoadSalonTitles>(() => Promise.resolve({ createSalonTitlesParts }));
    const slot = createGroupedLiveSlot(given, loader.load, undefined, undefined, loadTitles);
    expect(await slot.salonTitles()).toBeNull();
    accounts.set([view(A, 1), view(B, 2)]);
    await slot.live.lists();
    expect([loadTitles.mock.calls, vi.mocked(given.salon.home).mock.calls]).toEqual([[], []]);
    expect(await Promise.all([slot.salonTitles(), slot.salonTitles()])).toEqual([titles, titles]);
    expect(createSalonTitlesParts).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      loader.parts,
      HOME,
    );
    slot.dispose();
    expect(stop).toHaveBeenCalledOnce();
    expect(await slot.salonTitles()).toBeNull();
  });

  it('films by language and by year, with one saved account (US-74): for the screen that asks, and no other', async () => {
    const { given, accounts } = deps(1);
    const loader = fakeLoader();
    const titles = { dispose: vi.fn() } as unknown as SalonTitlesParts;
    const createSalonTitlesParts = vi.fn(() => titles);
    const loadTitles: LoadSalonTitles = () => Promise.resolve({ createSalonTitlesParts });
    const slot = createGroupedLiveSlot(given, loader.load, undefined, undefined, loadTitles);
    // The home server doesn't know where films were made, and didn't the last time.
    expect(await slot.salonTitles()).toBeNull();
    expect(loader.load).not.toHaveBeenCalled();
    expect(slot.offersSalonTitles()).toBe(false);
    vi.mocked(given.salon.offersOrigins).mockReturnValue(true);
    expect(slot.offersSalonTitles()).toBe(true);
    expect(await slot.salonTitles()).toBe(titles);
    // Everybody else has one account's screens, as before.
    expect([await slot.across.load(), slot.across.loaded(), slot.loaded()]).toEqual([
      null,
      null,
      null,
    ]);
    expect([await slot.live.lists(), await slot.live.salon?.(), await slot.languages()]).toEqual([
      ...[null, null, null],
    ]);
    expect(await slot.choices.get()).toBeNull();
    expect(slot.across.missing()).toBe(false);
    // A second one saved: the same parts, for all.
    accounts.set([view(A, 1), view(B, 2)]);
    expect(slot.across.loaded()).toBe(loader.parts);
    expect(await slot.across.load()).toBe(loader.parts);
    expect(await slot.salonTitles()).toBe(titles);
    vi.mocked(given.salon.offersOrigins).mockReturnValue(false);
    expect(slot.offersSalonTitles()).toBe(true);
    expect(loader.load).toHaveBeenCalledOnce();
    expect(createSalonTitlesParts).toHaveBeenCalledOnce();
    slot.dispose();
  });

  it('films by language and by year: with one account and a server that is away, when this device had them', async () => {
    const { given } = deps(1);
    await given.salon.db?.put('settings', { key: 'salon.years', value: true, updatedAt: 0 });
    const titles = { dispose: vi.fn() } as unknown as SalonTitlesParts;
    const loadTitles: LoadSalonTitles = () =>
      Promise.resolve({ createSalonTitlesParts: () => titles });
    const slot = createGroupedLiveSlot(given, fakeLoader().load, undefined, undefined, loadTitles);
    expect(await slot.salonTitles()).toBe(titles);
    slot.dispose();
  });

  it('Salon’s own did not load: null, a warning with no detail, and the next opening tries again', async () => {
    warnings.length = 0;
    const live = { dispose: vi.fn() } as unknown as SalonLiveParts;
    const loadSalon = vi
      .fn<LoadSalonLive>(() => Promise.resolve({ createSalonLive: () => live }))
      .mockImplementationOnce(() => Promise.reject(new TypeError('offline')));
    const slot = createGroupedLiveSlot(deps(2).given, fakeLoader().load, loadSalon);
    expect(await slot.live.salon?.()).toBeNull();
    expect(warnings).toEqual(['grouped live: Salon’s categories did not load']);
    expect(await slot.live.salon?.()).toBe(live);
  });

  it('the actors (US-75): the parts’ own, with one saved account too, and no other screen changes', async () => {
    const { given } = deps(1);
    const actors = { dispose: vi.fn() } as unknown as People;
    const people = vi.fn(() => Promise.resolve(actors));
    const parts = { live: {}, languages: {}, people, dispose: vi.fn() } as unknown as GroupedParts;
    const load = vi.fn<LoadGroupedParts>(() =>
      Promise.resolve({ createGroupedParts: () => parts }),
    );
    const slot = createGroupedLiveSlot(given, load);
    expect(load).not.toHaveBeenCalled();
    expect(await slot.people()).toBe(actors);
    expect(people).toHaveBeenCalledExactlyOnceWith(given.salon.home);
    expect([slot.across.loaded(), await slot.live.lists()]).toEqual([null, null]);
    slot.dispose();
    expect(await slot.people()).toBeNull();
  });

  it('what the household chose about them: one instance for Live TV and Settings, read again after an import', async () => {
    const { given, accounts } = deps(1);
    const loadChoices = vi.fn<LoadSalonChoices>(() => Promise.resolve({ createSalonChoicesPart }));
    const live = { dispose: vi.fn() } as unknown as SalonLiveParts;
    const createSalonLive = vi.fn(() => live);
    const slot = createGroupedLiveSlot(
      given,
      fakeLoader().load,
      () => Promise.resolve({ createSalonLive }),
      loadChoices,
    );
    // One saved account: no list of Salon's, so nothing to show again.
    expect(await slot.choices.get()).toBeNull();
    await slot.choices.reload();
    expect(loadChoices).not.toHaveBeenCalled();
    accounts.set([view(A, 1), view(B, 2)]);
    const [choices] = await Promise.all([slot.choices.get(), slot.live.salon?.()]);
    expect(createSalonLive).toHaveBeenCalledWith(
      expect.objectContaining({ choices }),
      expect.anything(),
    );
    expect(loadChoices).toHaveBeenCalledOnce();
    await choices?.hide('live/ar/sport');
    const { kept } = given.salon.db as unknown as ReturnType<typeof settingsDb>;
    expect(kept.get('smart.categories')).toMatchObject({ value: { hidden: ['live/ar/sport'] } });
    kept.set('smart.categories', {
      key: 'smart.categories',
      value: { own: [], hidden: ['live/fr/news'] },
    });
    await slot.choices.reload();
    expect(choices?.value.get().hidden).toEqual(['live/fr/news']);
  });

  it('stopped while the chunk loads: nothing is made', async () => {
    const loader = fakeLoader();
    const slot = createGroupedLiveSlot(deps(2).given, loader.load);
    const asked = slot.live.lists();
    slot.dispose();
    expect(await asked).toBeNull();
    expect(loader.dispose).not.toHaveBeenCalled();
  });
});

describe('the parts', () => {
  it('load the actors when a page asks (US-75): over the same choices and turns, made once', async () => {
    const { given } = deps(1);
    const stop = vi.fn();
    const actors = { dispose: stop } as unknown as People;
    const createPeoplePart = vi.fn(() => actors);
    const load = vi
      .fn<LoadPeople>(() => Promise.resolve({ createPeoplePart }))
      .mockImplementationOnce(() => Promise.reject(new TypeError('offline')));
    const parts = createGroupedParts(given, load);
    expect(load).not.toHaveBeenCalled();
    warnings.length = 0;
    expect(await parts.people(given.salon.home)).toBeNull();
    expect(warnings).toEqual(['the actors did not load']);
    const both = [parts.people(given.salon.home), parts.people(given.salon.home)];
    expect(await Promise.all(both)).toEqual([actors, actors]);
    const { languages, turns } = parts;
    expect(createPeoplePart).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ maxCategoryBytes: given.device.profile.limits.maxCategoryBytes }),
      { languages, turns },
      HOME,
    );
    parts.dispose();
    expect(stop).toHaveBeenCalledOnce();
    expect(await parts.people(given.salon.home)).toBeNull();
  });

  it('make the lists and the library over every library’s choices, and ask nothing by themselves', () => {
    const { given } = deps(2);
    const parts = createGroupedParts(given);
    expect(parts.live.starred.get()).toBeTypeOf('function');
    // Two accounts of one server: one entry, read from the first.
    expect(parts.languages.libraries.get()).toEqual([
      { libraryKey: KEY, accountIds: [A, B], readFrom: A },
    ]);
    // Movies' and Series' rails and the household's library beside them (US-69b).
    expect([parts.titles.movie.kind, parts.titles.series.kind]).toEqual(['movie', 'series']);
    expect(parts.library.of(KEY)).toBe(given.library);
    expect(given.pool.hold).not.toHaveBeenCalled();
    parts.dispose();
  });

  it('Movies’ and Series’ cards: the copy of the first account that takes part; let go with All accounts (US-71)', () => {
    const { given } = deps(2);
    const film = (accountId: AccountId, id: string): AccountItem => ({
      accountId,
      libraryKey: KEY,
      item: { kind: 'movie', id, name: 'Harrowmere', title: 'Harrowmere', categoryIds: [] },
      itemKey: itemKeyOf(KEY, 'movie', id),
      langHint: [],
    });
    const parts = createGroupedParts(given);
    const card: TitleCard = { key: 'film', sources: [film(B, '80'), film(A, '70')] };
    expect(parts.copyOf(card).accountId).toBe(A);
    (given.view.takingPart as WritableStore<readonly AccountId[]>).set([B, A]);
    expect(parts.copyOf(card).accountId).toBe(B);

    const forget = vi.spyOn(parts.titleCards, 'forget');
    expect(forget).not.toHaveBeenCalled();
    (given.view.together as WritableStore<boolean>).set(false);
    expect(forget).toHaveBeenCalledOnce();
    parts.dispose();
  });

  it('one grid of cards on the device: a provider’s entry lets Salon’s go, and the other way round (US-72)', () => {
    const { given } = deps(2);
    vi.mocked(given.data.catalogue).mockReturnValue({
      onRevalidated: () => () => undefined,
    } as never);
    const parts = createGroupedParts(given);
    const film: AccountItem = {
      accountId: A,
      libraryKey: KEY,
      item: { kind: 'movie', id: '7', name: 'Harrowmere', title: 'Harrowmere', categoryIds: [] },
      itemKey: itemKeyOf(KEY, 'movie', '7'),
      langHint: [],
    };
    const card: TitleCard = { key: 'film', sources: [film] };
    const other = { held: vi.fn(() => [card]), forget: vi.fn() };
    const forget = vi.spyOn(parts.titleCards, 'forget');
    const shared = parts.shareCards(other);
    // Before one of Salon's is open, the player's next film is not looked for in it.
    parts.cardMemory.note(card);
    expect(other.held).not.toHaveBeenCalled();
    shared.taken();
    expect(forget).toHaveBeenCalledOnce();
    expect(other.forget).not.toHaveBeenCalled();
    parts.titleCards.open('movie', { key: 'a', name: 'A', members: [] }, null).close();
    expect(other.forget).toHaveBeenCalledOnce();
    parts.dispose();
  });

  it('an episode played and left asks nothing of anybody when no screen noted a card; with one, the other account’s list (CORE-20)', async () => {
    const { given } = deps(2);
    const series = (accountId: AccountId, id: string): AccountItem => ({
      accountId,
      libraryKey: KEY,
      item: { kind: 'series', id, name: 'Harrowmere', title: 'Harrowmere', categoryIds: [] },
      itemKey: itemKeyOf(KEY, 'series', id),
      langHint: [],
    });
    const [mine, theirs] = [series(A, '70'), series(B, '80')];
    const card: TitleCard = { key: `s:${mine.itemKey}`, sources: [mine, theirs] };
    const numbers: Readonly<Record<string, readonly number[]>> = { '70': [4], '80': [4, 5] };
    const episodeOf = (seriesId: string, number: number): Episode => ({
      id: `${seriesId}${String(number)}`,
      seriesId,
      season: 2,
      number,
      container: 'mkv',
    });
    const seriesDetail = vi.fn((id: string) =>
      Promise.resolve({ data: { episodes: numbers[id]?.map((n) => episodeOf(id, n)) ?? [] } }),
    );
    const of = vi.mocked(given.catalogues.of);
    of.mockReturnValue({ seriesDetail } as never);
    const parts = createGroupedParts(given);
    const four = episodeOf('70', 4);
    const ctx: PlayContext = {
      accountId: A,
      item: { ...mine.item, kind: 'episode', id: four.id },
      itemKey: itemKeyOf(KEY, 'episode', four.id),
      seriesId: '70',
    };
    const state = given.playback as WritableStore<PlaybackState>;
    const watched = async (): Promise<void> => {
      state.set({ s: 'playing', ctx } as unknown as PlaybackState);
      state.set({ s: 'releasing', reason: 'ended' });
      state.set({ s: 'idle' });
      await new Promise((resolve) => setTimeout(resolve, 0));
    };
    const next = () =>
      parts.episodes.next(
        ctx,
        () => ({ accounts: [A, B], languages: [] }),
        new AbortController().signal,
      );
    await watched();
    expect(await next()).toBeNull();
    expect(of).not.toHaveBeenCalled();
    expect(given.pool.hold).not.toHaveBeenCalled();
    parts.cardMemory.note(card);
    expect(await next()).toMatchObject({ accountId: B, seriesId: '80', item: { id: '805' } });
    expect(seriesDetail.mock.calls.map(([id]) => id)).toEqual(['70', '80']);
    parts.dispose();
  });
});
