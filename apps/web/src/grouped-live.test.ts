// Live TV across the accounts in the composition root (US-67; ./grouped-live.ts, its lazy
// ./grouped-live-parts.ts): nothing loads with one saved account; the lists are made once with
// two, let go with the root, and a chunk that didn't load leaves the account in use's Live TV and
// is tried again. Then the parts over stand-ins (over real ones: ./across-accounts.test.ts).
// Placeholders only (AGENTS.md rule 2).
import type { AccountView } from '@salon/core/app';
import { accountIdFromBytes, libraryKeyOf, sourceKeyOf, type AccountId } from '@salon/core/domain';
import { writable, type Clock, type Logger } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import { createGroupedParts, type GroupedParts } from './grouped-live-parts.ts';
import {
  createGroupedLiveSlot,
  type GroupedLiveDeps,
  type LoadGroupedParts,
} from './grouped-live.ts';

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
      showAdult: writable(false),
    },
    records: {},
    lastChannel: writable(null),
    playback: writable({ s: 'idle' }),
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
});
