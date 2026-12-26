// Other sources in the composition root (US-65; ./other-sources.ts, ./other-sources-parts.ts): the
// slot in the first download goes through the data runtime and refuses nothing until the parts
// exist; the parts are made only when the player opens with two or more saved accounts, once, and
// a chunk that didn't load leaves the player as with one account (and is tried again). The parts
// over stand-ins: the account in use resolves without a hold, another account's copy holds its
// session first, the player reads the policy, and the policy follows Settings' choice (US-66); the
// finder asks the home server, once it says that it searches (CORE-21).
// Placeholders only (AGENTS.md rule 2).
import {
  LIBRARY_STORES,
  OTHER_SOURCES_SETTING,
  type AccountView,
  type OtherSourcesMode,
  type PlaybackControllerHandle,
  type SessionHold,
  type AccountItem,
  type TitleCard,
} from '@salon/core/app';
import { capabilityProfileFor } from '@salon/core/capabilities';
import {
  accountIdFromBytes,
  appError,
  itemKeyOf,
  type AccountId,
  type ItemKey,
  type ItemSummary,
  type LibraryKey,
} from '@salon/core/domain';
import {
  writable,
  type Clock,
  type Db,
  type HttpRequest,
  type Logger,
  type PlaybackState,
  type PlayContext,
  type ServerCapabilities,
  type WritableStore,
} from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import { createSourcesSlot, type LoadSourcesParts } from './other-sources.ts';
import {
  createSourcesParts,
  type SourcesParts,
  type SourcesPartsDeps,
} from './other-sources-parts.ts';

const idOf = (byte: number): AccountId => accountIdFromBytes(new Array<number>(16).fill(byte));
const A = idOf(1);
const B = idOf(2);

function view(id: AccountId, order: number): AccountView {
  return {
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
  };
}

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
const db: Pick<Db, 'get' | 'put'> = {
  get: () => Promise.resolve(undefined),
  put: () => Promise.resolve(),
};

const RESOLVED = { url: 'http://provider.example:8080/stream', kind: 'progressive' } as never;

function deps(count: number): SourcesPartsDeps & { readonly hold: ReturnType<typeof vi.fn> } {
  const state = writable<PlaybackState>({ s: 'idle' });
  const playback: Pick<PlaybackControllerHandle, 'state' | 'position' | 'play' | 'intents'> = {
    state,
    position: writable({ current: 0 }),
    play: vi.fn(() => Promise.resolve()),
    intents: writable(0),
  };
  const held = {
    accountId: B,
    purpose: 'play',
    ended: new AbortController().signal,
    release: vi.fn(),
  } as unknown as SessionHold;
  const hold = vi.fn(() => Promise.resolve(held));
  return {
    hold,
    playback,
    data: {
      resolvePlayback: vi.fn(() => Promise.resolve(RESOLVED)),
      catalogue: vi.fn() as never,
    },
    services: {
      pool: { hold } as never,
      activeId: writable<AccountId | null>(A),
      account: () => undefined,
      keepIndexRef: () => Promise.resolve(),
    },
    accounts: writable([view(A, 1), view(B, 2)].slice(0, count)),
    catalogues: { of: vi.fn() as never },
    mode: writable<OtherSourcesMode>('ask'),
    profile: capabilityProfileFor({
      family: 'desktop-chromium',
      engine: { name: 'chromium', major: 120 },
    }),
    engineMajor: 120,
    db: db as Db,
    clock,
    log,
  };
}

/** A loader of stand-in parts, counting its calls. */
function fakeLoader() {
  const made: SourcesPartsDeps[] = [];
  const dispose = vi.fn();
  const resolvePlayback = vi.fn(() => Promise.resolve(RESOLVED));
  const whole: SourcesParts = {
    resolver: { resolvePlayback },
    refuse: () => appError('ACCOUNT_EXPIRED', 'play'),
    movesOn: () => true,
    player: {} as SourcesParts['player'],
    dispose,
  };
  const load = vi.fn<LoadSourcesParts>(() =>
    Promise.resolve({
      createSourcesParts: (given: SourcesPartsDeps) => {
        made.push(given);
        return whole;
      },
    }),
  );
  return { load, made, whole, dispose, resolvePlayback };
}

const ctx = { accountId: B } as PlayContext;

describe('the slot in the first download', () => {
  it('before the parts: the data runtime resolves, nothing is refused, nothing loads with one account', async () => {
    const data = { resolvePlayback: vi.fn(() => Promise.resolve(RESOLVED)) };
    const loader = fakeLoader();
    const slot = createSourcesSlot(data, loader.load);
    await slot.resolver.resolvePlayback(A, { kind: 'movie', id: '1' } as never, {} as never);
    expect(data.resolvePlayback).toHaveBeenCalledOnce();
    expect(slot.refuse(ctx)).toBeNull();
    expect(slot.movesOn(ctx)).toBe(false);
    // No saved account yet (the page's session): null.
    expect(await slot.load()).toBeNull();
    slot.connect(deps(1));
    expect(await slot.load()).toBeNull();
    expect(loader.load).not.toHaveBeenCalled();
  });

  it('two saved accounts: the parts are made once, then resolve and refuse; dispose lets them go', async () => {
    const data = { resolvePlayback: vi.fn(() => Promise.resolve(RESOLVED)) };
    const loader = fakeLoader();
    const slot = createSourcesSlot(data, loader.load);
    slot.connect(deps(2));
    const [first, second] = await Promise.all([slot.load(), slot.load()]);
    expect(first).toBe(loader.whole.player);
    expect(second).toBe(first);
    expect(await slot.load()).toBe(first);
    expect(loader.load).toHaveBeenCalledOnce();
    expect(loader.made).toHaveLength(1);
    await slot.resolver.resolvePlayback(B, { kind: 'movie', id: '1' } as never, {} as never);
    expect(loader.resolvePlayback).toHaveBeenCalledOnce();
    expect(data.resolvePlayback).not.toHaveBeenCalled();
    expect(slot.refuse(ctx)?.code).toBe('ACCOUNT_EXPIRED');
    expect(slot.movesOn(ctx)).toBe(true);
    slot.dispose();
    expect(loader.dispose).toHaveBeenCalledOnce();
    expect(slot.refuse(ctx)).toBeNull();
    expect(await slot.load()).toBeNull();
  });

  it("the household's libraries are there before the player has the sources (CORE-20)", async () => {
    const loader = fakeLoader();
    const slot = createSourcesSlot({ resolvePlayback: vi.fn() }, loader.load);
    let come: (() => void) | undefined;
    const household: SourcesPartsDeps['household'] = {
      load: () => new Promise<void>((resolve) => (come = resolve)),
      loaded: () => null,
      takingPart: writable([A, B]),
      languages: () => [],
    };
    slot.connect({ ...deps(2), household });
    let answered = false;
    const loading = slot.load().then((player) => {
      answered = true;
      return player;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(answered).toBe(false);
    come?.();
    expect(await loading).toBe(loader.whole.player);
  });

  it('a chunk that did not load: null, a warning with no detail, and the next opening tries again', async () => {
    warnings.length = 0;
    const loader = fakeLoader();
    loader.load.mockImplementationOnce(() => Promise.reject(new TypeError('offline')));
    const slot = createSourcesSlot({ resolvePlayback: vi.fn() }, loader.load);
    slot.connect(deps(2));
    expect(await slot.load()).toBeNull();
    expect(warnings).toEqual(['other sources: the parts did not load']);
    expect(await slot.load()).toBe(loader.whole.player);
    expect(loader.load).toHaveBeenCalledTimes(2);
  });
});

describe('the parts', () => {
  it('the account in use resolves without a hold; another account holds its session first', async () => {
    const given = deps(2);
    const parts = createSourcesParts(given);
    await parts.resolver.resolvePlayback(A, { kind: 'movie', id: '1' } as never, {} as never);
    expect(given.hold).not.toHaveBeenCalled();
    await parts.resolver.resolvePlayback(B, { kind: 'movie', id: '2' } as never, {} as never);
    expect(given.hold).toHaveBeenCalledWith(B, 'play', 'play');
    expect(given.data.resolvePlayback).toHaveBeenCalledTimes(2);
    parts.dispose();
  });

  it('the player reads the policy: idle, nothing to notice, the saved accounts', () => {
    const given = deps(2);
    const parts = createSourcesParts(given);
    expect(parts.player.state.get()).toEqual({ s: 'idle' });
    expect(parts.player.notice.get()).toBeNull();
    expect(parts.player.accounts).toBe(given.accounts);
    expect(parts.refuse({ accountId: B } as PlayContext)).toBeNull();
    // Nothing plays: nothing to list.
    expect(parts.player.list(new AbortController().signal)).toBeNull();
    parts.dispose();
  });

  it("an episode's place is read from its own account's series, another than the one in use too (US-69)", async () => {
    const given = deps(2);
    const seriesDetail = vi.fn(() => Promise.reject(new Error('no series')));
    const of = vi.fn(() => ({ seriesDetail }) as never);
    const parts = createSourcesParts({ ...given, catalogues: { of } });
    const item = {
      kind: 'episode',
      id: '7',
      name: 'Example Saga S01 E02',
      title: 'Example Saga',
      categoryIds: [],
    } as unknown as PlayContext['item'];
    const playing = { accountId: B, item, itemKey: 'key', seriesId: '3' } as unknown as PlayContext;
    (given.playback.state as WritableStore<PlaybackState>).set({
      s: 'playing',
      ctx: playing,
    } as unknown as PlaybackState);
    const done = new AbortController();
    parts.player.list(done.signal);
    await vi.waitFor(() => expect(seriesDetail).toHaveBeenCalled());
    expect(of).toHaveBeenCalledWith(B);
    expect(seriesDetail).toHaveBeenCalledWith('3', expect.objectContaining({ priority: 'user' }));
    done.abort();
    parts.dispose();
  });

  it("a film's card is asked of the household, with who takes part and the languages; without it, the finder's list (CORE-20)", () => {
    const given = deps(2);
    const film = (id: string, name: string): ItemSummary =>
      ({ kind: 'movie', id, name, title: name, categoryIds: [] }) as unknown as ItemSummary;
    const keyOf = (byte: number, id: string): ItemKey =>
      itemKeyOf(`${byte.toString(16).padStart(2, '0').repeat(16)}` as LibraryKey, 'movie', id);
    const mine = { accountId: A, item: film('1', 'Example Film'), itemKey: keyOf(1, '1') };
    const own = { accountId: A, item: film('2', 'Example Film 4K'), itemKey: keyOf(1, '2') };
    const theirs = { accountId: B, item: film('9', 'Example Film'), itemKey: keyOf(2, '9') };
    const card: TitleCard = {
      key: `m:${mine.itemKey}`,
      sources: [mine, own, theirs].map((copy) => ({ ...copy, langHint: [] })),
    } as unknown as TitleCard;
    (given.playback.state as WritableStore<PlaybackState>).set({
      s: 'playing',
      ctx: mine,
    } as unknown as PlaybackState);
    const rows = (of: (key: ItemKey) => TitleCard | undefined, begun = vi.fn(() => null)) => {
      const parts = createSourcesParts({
        ...given,
        household: {
          load: () => Promise.resolve(null),
          loaded: () =>
            ({ cardMemory: { of }, cards: { begun }, languages: { of: () => null } }) as never,
          takingPart: writable([A, B]),
          languages: () => ['fr'],
        },
      });
      const done = new AbortController();
      const found = parts.player.list(done.signal)?.rows.get() ?? [];
      done.abort();
      parts.dispose();
      return found.map((row) => [row.accountId, row.copies.map((each) => each.item.id)]);
    };
    const begun = vi.fn(() => null);
    expect(rows((key) => (key === mine.itemKey ? card : undefined), begun)).toEqual([
      [A, ['2']],
      [B, ['9']],
    ]);
    expect(begun).toHaveBeenCalledWith(card);
    // No card of it: the other account alone, looked in as before.
    expect(rows(() => undefined)).toEqual([[B, []]]);
  });

  it('a favourite channel’s sheet looks in the accounts that it doesn’t name yet, and stops with it (US-72)', async () => {
    const given = deps(2);
    const parts = createSourcesParts(given);
    const item: ItemSummary = {
      ...{ kind: 'live', id: '1', name: 'Channel 1', title: 'Channel 1' },
      categoryIds: ['7'],
    };
    const itemKey = itemKeyOf('01'.repeat(16) as LibraryKey, 'live', '1');
    const channel = { accountId: A, item, itemKey, langHint: [] } as unknown as AccountItem;
    const closed = new AbortController();
    const run = parts.player.channelCopies(channel, [], closed.signal);
    expect(run.results.get().map(({ accountId }) => accountId)).toEqual([B]);
    closed.abort();
    expect((await run.done).map(({ state }) => state)).toEqual(['waiting']);
    const none = parts.player.channelCopies(channel, [B], new AbortController().signal);
    expect(await none.done).toEqual([]);
    parts.dispose();
  });

  it('a film is looked for in the index the home server has of the other account; one that is gone is forgotten (CORE-21)', async () => {
    const given = deps(2);
    const item: ItemSummary = {
      ...{ kind: 'movie', id: '1', name: 'Larkhollow (2021)', title: 'Larkhollow', year: 2021 },
      categoryIds: ['7'],
    };
    const itemKey = itemKeyOf('01'.repeat(16) as LibraryKey, 'movie', '1');
    (given.playback.state as WritableStore<PlaybackState>).set({
      s: 'playing',
      ctx: { accountId: A, item, itemKey },
    } as unknown as PlaybackState);
    const list = { data: [{ kind: 'movie', id: '7', name: 'VOD', order: 0, langTags: [] }] };
    const catalogue = {
      categories: () => Promise.resolve({ ...list, fetchedAt: 0 }),
      items: () => Promise.resolve({ data: [], fetchedAt: 0 }),
      onRevalidated: () => () => undefined,
    };
    const indexId = 'ab'.repeat(16);
    const sent: HttpRequest[] = [];
    const answer = { status: 404, body: { scope: 'full', groups: { movie: [] } } };
    const keepIndexRef = vi.fn(() => Promise.resolve());
    const state = { selection: null, showAdult: false, overrides: { movie: [] } };
    const parts = createSourcesParts({
      ...given,
      data: { ...given.data, catalogue: () => catalogue as never },
      services: {
        ...given.services,
        account: (id) =>
          ({
            ...{
              id,
              libraryKey: '02'.repeat(16),
              sourceKey: 'xtream:http://provider.example:8080',
            },
            indexRef: { indexId, builtAt: 0 },
          }) as never,
        keepIndexRef,
      },
      household: {
        load: () => Promise.resolve(null),
        loaded: () =>
          ({
            cardMemory: { of: () => undefined },
            languages: { of: () => ({ ready: () => Promise.resolve(), state: writable(state) }) },
          }) as never,
        takingPart: writable([A, B]),
        languages: () => ['fr'],
      },
      companion: {
        capabilities: writable({ features: { searchIndex: true } } as ServerCapabilities),
        baseUrl: '/api/v1',
        http: {
          send(request) {
            sent.push(request);
            const text = (): Promise<string> => Promise.resolve(JSON.stringify(answer.body));
            return Promise.resolve({ status: answer.status, finalUrl: request.url, text });
          },
        },
      },
    });
    const word = async (): Promise<unknown> =>
      (await parts.player.list(new AbortController().signal)?.done)?.map((row) => row.word);
    expect(await word()).toEqual(['partly']);
    expect(keepIndexRef).toHaveBeenCalledWith(B, null, 0);
    answer.status = 200;
    expect(await word()).toEqual(['not-found']);
    const search = `/api/v1/index/${indexId}/search`;
    expect(sent.map(({ url }) => url)).toEqual([search, search]);
    expect(JSON.parse(String(sent[0]?.body))).toMatchObject({ q: 'larkhollow', kinds: ['movie'] });
    parts.dispose();
  });

  describe('a hanging film', () => {
    const film = (id: string, container: string): ItemSummary => ({
      kind: 'movie',
      id,
      name: 'Example Film',
      title: 'Example Film',
      categoryIds: [],
      container,
    });
    const copyOf = (id: string, container: string) => ({
      accountId: A,
      item: film(id, container),
      itemKey: itemKeyOf('01'.repeat(16) as LibraryKey, 'movie', id),
      langHint: [],
    });
    const failed = copyOf('1', 'mkv');
    /** The parts, once the household knows a card with these copies, or none. */
    const carded = (sources: readonly unknown[] | null, given = deps(2)): SourcesParts =>
      createSourcesParts({
        ...given,
        household: {
          load: () => Promise.resolve(null),
          loaded: () =>
            ({
              cardMemory: { of: () => (sources === null ? undefined : { key: 'k', sources }) },
              cards: { begun: () => null },
              languages: { of: () => null },
            }) as never,
          takingPart: writable([A, B]),
          languages: () => ['fr'],
        },
      });

    it('C27 moves on only to a copy of its account that this device’s rules let play (CORE-20)', () => {
      const movesOnTo = (container: string | null): boolean => {
        const parts = carded(container === null ? null : [failed, copyOf('2', container)]);
        const answer = parts.movesOn(failed);
        parts.dispose();
        return answer;
      };
      expect(movesOnTo('mkv')).toBe(true);
      // Desktop Chrome plays no AVI: the table's rule, whatever failed here before.
      expect(movesOnTo('avi')).toBe(false);
      expect(movesOnTo(null)).toBe(false);
    });

    it('not by itself to one that failed, until the player says that the person has left it (CHORE-CARDS-18)', () => {
      const given = { ...deps(2), mode: writable<OtherSourcesMode>('ask') };
      const other = copyOf('2', 'mkv');
      const parts = carded([failed, other], given);
      given.mode.set('auto');
      expect(parts.movesOn(failed)).toBe(true);
      const state = given.playback.state as WritableStore<PlaybackState>;
      const error = { code: 'STREAM_FAILED', op: 'play' };
      state.set({ s: 'failed', ctx: other, error, external: [] } as unknown as PlaybackState);
      state.set({ s: 'idle' });
      expect(parts.movesOn(failed)).toBe(false);
      parts.player.leave();
      expect(parts.movesOn(failed)).toBe(true);
      parts.dispose();
    });
  });

  it('the end screen asks the household for the next episode elsewhere, with the card’s choice (CORE-20)', async () => {
    const episode = { accountId: A, seriesId: '70' } as PlayContext;
    const card = { key: 'k', sources: [] } as unknown as TitleCard;
    const copy = { accountId: B };
    const next = vi.fn((_from: unknown, choiceOf: (of: TitleCard) => unknown) =>
      Promise.resolve(choiceOf(card) === null ? null : copy),
    );
    let there: unknown = null;
    const whole = createSourcesParts({
      ...deps(2),
      household: {
        load: () => Promise.resolve(null),
        loaded: () => there as never,
        takingPart: writable([A, B]),
        languages: () => ['fr'],
      },
    });
    const { signal } = new AbortController();
    // Its part isn't there: as without a household.
    expect(await whole.player.nextElsewhere(episode, signal)).toBeNull();
    there = { episodes: { next }, cards: { begun: () => ({ copy }) } };
    expect(await whole.player.nextElsewhere(episode, signal)).toBe(copy);
    expect(next).toHaveBeenCalledWith(episode, expect.any(Function), signal);
    expect(next.mock.calls[0]?.[1](card)).toMatchObject({
      accounts: [A, B],
      languages: ['fr'],
      begun: copy,
    });
    whole.dispose();
    const alone = createSourcesParts(deps(2));
    expect(await alone.player.nextElsewhere(episode, signal)).toBeNull();
    alone.dispose();
  });

  it("the policy follows Settings' choice: the record read first, then each change, until dispose", async () => {
    const put = vi.fn(() => Promise.resolve());
    const stored = { key: OTHER_SOURCES_SETTING, value: 'auto', updatedAt: 0 };
    const mode = writable<OtherSourcesMode>('auto');
    const parts = createSourcesParts({
      ...deps(2),
      mode,
      db: { get: () => Promise.resolve(stored), put } as unknown as Db,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The record and Settings agree: nothing to write.
    expect(put).not.toHaveBeenCalled();
    mode.set('off');
    parts.dispose();
    mode.set('ask');
    expect(put).toHaveBeenCalledExactlyOnceWith(
      LIBRARY_STORES.settings,
      expect.objectContaining({ key: OTHER_SOURCES_SETTING, value: 'off' }),
    );
  });

  it('a version that a page’s details rule out isn’t the next one of another, until it plays (US-71)', () => {
    const given = deps(2);
    const copy = (id: string) => ({
      accountId: A,
      libraryKey: '01'.repeat(16),
      item: { kind: 'movie', id, name: 'Larkhollow', title: 'Larkhollow', container: 'mp4' },
      itemKey: itemKeyOf('01'.repeat(16) as LibraryKey, 'movie', id),
      langHint: [],
    });
    const [first, second] = [copy('1'), copy('2')] as unknown as [AccountItem, AccountItem];
    const card: TitleCard = { key: first.itemKey, sources: [first, second] };
    const parts = createSourcesParts({
      ...given,
      household: {
        load: () => Promise.resolve(null),
        loaded: () => ({ cards: { begun: () => null } }) as never,
        takingPart: writable([A, B]),
        languages: () => [],
      },
    });
    const dts = { audio: 'dts' };
    expect(parts.player.versionInstead(card, second, dts)).toBe(first);
    // Known from now on: nothing starts it in the other one's place.
    expect(parts.player.versionInstead(card, first, dts)).toBeNull();
    const state = given.playback.state as WritableStore<PlaybackState>;
    state.set({ s: 'starting', ctx: second } as unknown as PlaybackState);
    expect(parts.player.versionInstead(card, second, dts)).toBe(first);
    state.set({ s: 'playing', ctx: second } as unknown as PlaybackState);
    expect(parts.player.hasPlayed(second)).toBe(true);
    expect(parts.player.hasPlayed(first)).toBe(false);
    expect(parts.player.versionInstead(card, second, dts)).toBeNull();
    expect(parts.player.versionInstead(card, first, dts)).toBe(second);
    parts.dispose();
  });

  it("the film's page reads the stored choice, though Settings, never opened, still says the default (US-71)", async () => {
    const stored = { key: OTHER_SOURCES_SETTING, value: 'off', updatedAt: 0 };
    const kept = { ...db, get: vi.fn(() => Promise.resolve(stored)) } as unknown as Db;
    const parts = createSourcesParts({ ...deps(2), db: kept, mode: writable('auto') });
    await vi.waitFor(() => expect(parts.player.mode.get()).toBe('off'));
    parts.dispose();
  });

  it("Settings' store that couldn't read the record (Ask me) doesn't write over it", async () => {
    const put = vi.fn(() => Promise.resolve());
    const stored = { key: OTHER_SOURCES_SETTING, value: 'auto', updatedAt: 0 };
    const parts = createSourcesParts({
      ...deps(2),
      mode: writable<OtherSourcesMode>('ask'),
      db: { get: () => Promise.resolve(stored), put } as unknown as Db,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(put).not.toHaveBeenCalled();
    parts.dispose();
  });
});
