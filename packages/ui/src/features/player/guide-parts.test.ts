// The channel list over the video while accounts answer at their own pace (CHORE-LIVE-15; ADR-0020
// §4.5, §4.8), without a view: one that is late, one that never answers. What is in shows by Live
// TV's rule, the rest joins it with each row known by its key, and the zaps walk the order seen.
// One left out is asked again each time the list opens (CHORE-PLAYER-15).
// Placeholders only: made-up accounts on *.example, made-up channels.
import type { GroupedChannel, GroupedChannels, GroupedRail, LiveGroup } from '@salon/core/app';
import { appError, AppFailure } from '@salon/core/domain';
import { writable, type ChannelBanner, type PlayContext, type ZapEntry } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppContext } from '../../shell/types.ts';
import { FAVOURITES_ID } from '../live/lists.ts';
import { EPG_DELAY_MS } from '../live/now-next.ts';
import { PARTIAL_WAIT_MS } from '../live/parts.ts';
import { deferred, fakeCatalogue, fakeLanguages } from '../live/test-support.tsx';
import {
  BACKUP,
  fakeAccounts,
  type FakeAccounts,
  fakeLists,
  group,
  MONDAY,
  note,
  source,
  SPARE,
  type FakeLists,
  type SavedAccount,
} from '../live/grouped.test-support.ts';
import { createGroupedZapLists, zapEntriesWith } from '../live/zap-rows.ts';
import {
  createChannelGuide,
  GUIDE_IDLE_MS,
  GUIDE_SLOW_MS,
  type ChannelGuide,
} from './guide-model.ts';
import { manualClock } from './test-support.tsx';

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Channel `n` from these accounts, in their order: one row whoever answers first. */
const row = (n: number, first: SavedAccount, ...more: SavedAccount[]): GroupedChannel => ({
  key: `channel ${String(n)}`,
  sources: [source(n, first), ...more.map((account) => source(n, account))],
});

const NEWS = group('News', 1, [MONDAY, BACKUP]);
const SPORTS = group('Sports', 2, [MONDAY, BACKUP, SPARE]);
const RAIL: GroupedRail = { groups: [NEWS, SPORTS], notes: [] };

/** News as Live TV handed it over. */
const HANDED = [row(1, MONDAY), row(2, MONDAY)];

/** Sports as Backup alone gives it, then with Monday's channels, which come first. */
const LATE = { rows: [row(11, BACKUP), row(12, BACKUP)], notes: [] };
const BOTH = [row(10, MONDAY), row(11, MONDAY, BACKUP), row(12, BACKUP)];

interface Pending {
  readonly group: LiveGroup;
  readonly signal: AbortSignal | undefined;
  readonly soFar: (part: GroupedChannels) => void;
  readonly whole: (answer: GroupedChannels) => void;
  readonly fail: (failure: unknown) => void;
}

interface Setup {
  readonly guide: ChannelGuide;
  readonly lists: FakeLists;
  readonly clock: ReturnType<typeof manualClock>;
  readonly channel: ReturnType<typeof writable<ChannelBanner | null>>;
  readonly tune: ReturnType<typeof vi.fn<(ctx: PlayContext) => void>>;
  readonly relist: ReturnType<
    typeof vi.fn<(ctx: PlayContext, from: readonly ZapEntry[]) => boolean>
  >;
  /** The reading of `asked`'s rows made last. */
  readonly reading: (asked?: LiveGroup) => Pending;
  /** How often `asked`'s rows were asked for. */
  readonly times: (asked: LiveGroup) => number;
}

const guides: ChannelGuide[] = [];
afterEach(() => {
  for (const guide of guides.splice(0)) guide.dispose();
});

/** Channel 1 or 2 of `handed` playing from News; each reading of rows waits for the test. */
function setup(
  options: {
    readonly handed?: readonly GroupedChannel[];
    readonly index?: number;
    readonly rail?: FakeLists['rail'];
    readonly accounts?: FakeAccounts;
  } = {},
): Setup {
  const { handed = HANDED, index = 0 } = options;
  const lists = options.rail === undefined ? fakeLists() : { ...fakeLists(), rail: options.rail };
  if (options.rail === undefined) lists.rail.mockResolvedValue(RAIL);
  const pending: Pending[] = [];
  lists.channels.mockImplementation((asked, { signal, onPartial } = {}) => {
    const answer = deferred<GroupedChannels>();
    pending.push({
      group: asked,
      signal,
      soFar: (part) => onPartial?.(part),
      whole: (rows) => answer.resolve(rows),
      fail: (failure) => answer.reject(failure),
    });
    return answer.promise;
  });
  const zap = createGroupedZapLists();
  const entries = zapEntriesWith(handed);
  zap.keep(entries, handed);
  const chosen = handed[index]?.sources[0];
  if (chosen === undefined) throw new Error('no such row');
  const { accountId, item, itemKey } = chosen;
  const channel = writable<ChannelBanner | null>({ itemKey, title: item.title });
  const clock = manualClock();
  const tune = vi.fn<(ctx: PlayContext) => void>((ctx) =>
    channel.set({ itemKey: ctx.itemKey, title: ctx.item.title }),
  );
  const relist = vi.fn<(ctx: PlayContext, from: readonly ZapEntry[]) => boolean>(() => true);
  const catalogue = fakeCatalogue();
  const guide = createChannelGuide({
    ctx: {
      clock,
      services: { catalogue, languages: fakeLanguages().service },
      accounts: (options.accounts ?? fakeAccounts()).pages,
      overlays: { showToast: vi.fn() },
      i18n: { translator: writable({ t: (key: string) => key }) },
    } as unknown as AppContext,
    catalogue,
    item: {
      accountId,
      item,
      itemKey,
      zapList: { listId: `group:${NEWS.key}`, entries, index },
    },
    channel,
    tune,
    relist,
    grouped: { lists, zap },
  });
  guides.push(guide);
  return {
    guide,
    lists,
    clock,
    channel,
    tune,
    relist,
    reading(asked = SPORTS) {
      const found = pending.filter((each) => each.group.key === asked.key).pop();
      if (found === undefined) throw new Error(`${asked.name} wasn’t read`);
      return found;
    },
    times: (asked) => pending.filter((each) => each.group.key === asked.key).length,
  };
}

/** The list open, News' own reading done, and Sports opened: not cached, its accounts awaited. */
async function sports(): Promise<Setup> {
  const all = setup();
  all.guide.open();
  await flush();
  all.reading(NEWS).whole({ rows: HANDED, notes: [] });
  await flush();
  all.guide.select(SPORTS.key);
  return all;
}

const entriesOf = (guide: ChannelGuide): readonly ZapEntry[] => {
  const state = guide.channels.get();
  return state.s === 'ready' ? state.list.entries : [];
};
const titles = (guide: ChannelGuide): string[] => entriesOf(guide).map(({ item }) => item.title);
const keys = (guide: ChannelGuide): string[] => entriesOf(guide).map(guide.keyOf);
const left = (guide: ChannelGuide) => guide.across?.notes.get().map((each) => each.accountId);
const awaiting = (guide: ChannelGuide) => guide.across?.awaiting.get();
const entry = (guide: ChannelGuide, index: number): ZapEntry => {
  const found = entriesOf(guide)[index];
  if (found === undefined) throw new Error(`no row ${String(index)}`);
  return found;
};

describe('an entry that isn’t cached', () => {
  it('the first account late: the others’ rows after a second, by Live TV’s rule, and it waits', async () => {
    const { guide, clock, reading } = await sports();
    reading().soFar(LATE);
    clock.advance(PARTIAL_WAIT_MS - 1);
    expect(guide.channels.get()).toMatchObject({ s: 'loading', categoryId: SPORTS.key });
    clock.advance(1);
    expect(titles(guide)).toEqual(['Channel 11', 'Channel 12']);
    expect(awaiting(guide)).toBe(true);
    expect(left(guide)).toEqual([]);
    // Rows are up: "slow" and its Cancel are over.
    clock.advance(GUIDE_SLOW_MS);
    expect(guide.channels.get().s).toBe('ready');
  });

  it('its answer comes: its rows join, each other row keeps its key; now/next goes on for the rows seen', async () => {
    const { guide, lists, clock, reading } = await sports();
    reading().soFar(LATE);
    clock.advance(PARTIAL_WAIT_MS);
    guide.visible({ start: 0, end: 2 });
    const before = keys(guide);
    reading().whole({ rows: BOTH, notes: [] });
    await flush();
    expect(titles(guide)).toEqual(['Channel 10', 'Channel 11', 'Channel 12']);
    // Channel 11 plays from Monday now: another item, the same row.
    expect(entry(guide, 1).accountId).toBe(MONDAY.id);
    expect(keys(guide).slice(1)).toEqual(before);
    expect(awaiting(guide)).toBe(false);
    // The list tells the rows on screen only when their range moves.
    clock.advance(EPG_DELAY_MS);
    await flush();
    expect(lists.nowNext.mock.calls.length).toBeGreaterThan(0);
  });

  it('the first account in: at once; the ones after it add to the end, until all are in', async () => {
    const { guide, reading } = await sports();
    reading().soFar({ rows: [row(10, MONDAY)], notes: [] });
    expect(titles(guide)).toEqual(['Channel 10']);
    reading().soFar({ rows: [row(10, MONDAY), row(12, BACKUP)], notes: [] });
    expect(titles(guide)).toEqual(['Channel 10', 'Channel 12']);
    expect(awaiting(guide)).toBe(true);
  });

  it('an account that never answers: the rest stay up, and its note comes when it fails', async () => {
    const { guide, clock, reading } = await sports();
    reading().soFar({ rows: BOTH, notes: [] });
    clock.advance(GUIDE_IDLE_MS - 1);
    expect(titles(guide)).toHaveLength(3);
    expect(awaiting(guide)).toBe(true);
    const shown = entriesOf(guide);
    reading().whole({ rows: BOTH.map((each) => ({ ...each })), notes: [note(SPARE)] });
    await flush();
    expect(awaiting(guide)).toBe(false);
    expect(left(guide)).toEqual([SPARE.id]);
    // The same rows: the list isn't drawn again.
    expect(entriesOf(guide)).toBe(shown);
  });

  it('a part with no rows waits on: "no channels" is said once every account has answered', async () => {
    const { guide, clock, reading, times } = await sports();
    reading().soFar({ rows: [], notes: [note(MONDAY)] });
    clock.advance(PARTIAL_WAIT_MS);
    expect(guide.channels.get().s).toBe('loading');
    reading().whole({ rows: [], notes: [note(MONDAY), note(SPARE)] });
    await flush();
    expect(guide.channels.get().s).toBe('ready');
    expect(titles(guide)).toEqual([]);
    expect(left(guide)).toEqual([MONDAY.id, SPARE.id]);
    // Some of them may have channels: Try again asks them all again.
    guide.retry();
    expect(guide.channels.get().s).toBe('loading');
    expect(times(SPORTS)).toBe(2);
  });

  it('none of them answers: it failed, with no foot', async () => {
    const { guide, reading } = await sports();
    reading().fail(new AppFailure(appError('PROVIDER_DOWN', 'load-category')));
    await flush();
    expect(guide.channels.get()).toMatchObject({ s: 'failed', error: { code: 'PROVIDER_DOWN' } });
    expect(awaiting(guide)).toBe(false);
  });

  it('another entry chosen while the second runs: the part never shows', async () => {
    const { guide, clock, reading } = await sports();
    const asked = reading();
    asked.soFar(LATE);
    guide.select(NEWS.key);
    expect(asked.signal?.aborted).toBe(true);
    clock.advance(PARTIAL_WAIT_MS);
    expect(titles(guide)).toEqual(['Channel 1', 'Channel 2']);
    expect(awaiting(guide)).toBe(false);
  });
});

describe('the zaps walk what was seen', () => {
  it('a channel chosen from a part walks that part, in its order', async () => {
    const { guide, clock, reading, tune, relist } = await sports();
    reading().soFar(LATE);
    clock.advance(PARTIAL_WAIT_MS);
    const part = entriesOf(guide);
    guide.choose(entry(guide, 1));
    expect(tune.mock.lastCall?.[0]).toMatchObject({
      itemKey: source(12, BACKUP).itemKey,
      zapList: { listId: `group:${SPORTS.key}`, index: 1 },
    });
    expect(tune.mock.lastCall?.[0].zapList?.entries).toBe(part);
    // Monday answers with the panels closed: nobody has seen its rows, the zaps stay as they were.
    expect(reading().signal?.aborted).toBe(false);
    reading().whole({ rows: BOTH, notes: [note(SPARE)] });
    await flush();
    expect(relist).not.toHaveBeenCalled();
  });

  it('opened again, the list has the rest, and as it closes the zaps walk it from the channel on', async () => {
    const { guide, clock, reading, relist, times } = await sports();
    reading().soFar(LATE);
    clock.advance(PARTIAL_WAIT_MS);
    const part = entriesOf(guide);
    guide.choose(entry(guide, 0));
    reading().whole({ rows: BOTH, notes: [] });
    await flush();
    guide.open();
    expect(titles(guide)).toEqual(['Channel 10', 'Channel 11', 'Channel 12']);
    // Channel 11 stays the one playing: the source it was chosen with, not Monday's.
    expect(entry(guide, 1).itemKey).toBe(guide.playing.get());
    guide.close();
    expect(relist).toHaveBeenCalledTimes(1);
    const [ctx, from] = relist.mock.lastCall ?? [];
    expect(from).toBe(part);
    expect(ctx).toMatchObject({ itemKey: source(11, BACKUP).itemKey, zapList: { index: 1 } });
    expect(ctx?.zapList?.entries).toBe(entriesOf(guide));
    // Walked now: another opening changes nothing, and reads nothing again.
    guide.open();
    guide.close();
    expect(relist).toHaveBeenCalledTimes(1);
    expect(times(SPORTS)).toBe(1);
  });

  it('not yet possible (a press waits, the channel failed): asked again the next time it closes', async () => {
    const { guide, clock, reading, relist } = await sports();
    reading().soFar(LATE);
    clock.advance(PARTIAL_WAIT_MS);
    const part = entriesOf(guide);
    guide.choose(entry(guide, 0));
    reading().whole({ rows: BOTH, notes: [] });
    await flush();
    relist.mockReturnValueOnce(false);
    guide.open();
    guide.close();
    guide.open();
    guide.close();
    expect(relist.mock.calls.map(([, from]) => from === part)).toEqual([true, true]);
  });
});

describe('the list Live TV handed over', () => {
  const REST = [row(0, BACKUP), ...HANDED, row(3, BACKUP)];

  it('may be a part too: read once behind its rows, which stay', async () => {
    const { guide, reading, times, relist } = setup();
    guide.open();
    expect(titles(guide)).toEqual(['Channel 1', 'Channel 2']);
    await flush();
    expect(guide.channels.get().s).toBe('ready');
    expect(awaiting(guide)).toBe(true);
    const handed = keys(guide);
    reading(NEWS).whole({ rows: REST, notes: [] });
    await flush();
    expect(titles(guide)).toEqual(['Channel 0', 'Channel 1', 'Channel 2', 'Channel 3']);
    expect(keys(guide).slice(1, 3)).toEqual(handed);
    guide.close();
    expect(relist.mock.lastCall?.[0].zapList?.index).toBe(1);
    guide.open();
    expect(times(NEWS)).toBe(1);
  });

  it('closing and another entry’s rows: the reading behind goes on only while it can be seen', async () => {
    const { guide, reading, times } = setup();
    guide.open();
    await flush();
    guide.close();
    expect(reading(NEWS).signal?.aborted).toBe(false);
    guide.open();
    guide.select(SPORTS.key);
    expect(reading(NEWS).signal?.aborted).toBe(true);
    // Back on News: what wasn't read to its end is read again.
    guide.select(NEWS.key);
    expect(times(NEWS)).toBe(2);
    expect(titles(guide)).toEqual(['Channel 1', 'Channel 2']);
  });

  it('read to its end, it isn’t read again after another entry, and its foot is its own', async () => {
    const { guide, reading, times } = setup();
    guide.open();
    await flush();
    reading(NEWS).whole({ rows: HANDED, notes: [note(BACKUP)] });
    await flush();
    expect(left(guide)).toEqual([BACKUP.id]);
    guide.select(SPORTS.key);
    reading().whole({ rows: BOTH, notes: [] });
    await flush();
    expect(left(guide)).toEqual([]);
    guide.select(NEWS.key);
    expect(left(guide)).toEqual([BACKUP.id]);
    expect(times(NEWS)).toBe(1);
  });

  it('rows on screen never leave: their account answers later, then fails', async () => {
    const { guide, clock, reading } = setup();
    guide.open();
    await flush();
    reading(NEWS).soFar({ rows: [row(3, BACKUP)], notes: [] });
    clock.advance(PARTIAL_WAIT_MS);
    expect(titles(guide)).toEqual(['Channel 1', 'Channel 2']);
    reading(NEWS).whole({ rows: [row(3, BACKUP)], notes: [note(MONDAY)] });
    await flush();
    expect(titles(guide)).toEqual(['Channel 1', 'Channel 2']);
    // Monday's channels are there: the foot doesn't call it left out.
    expect(left(guide)).toEqual([]);
    expect(awaiting(guide)).toBe(false);
  });

  it('can’t be read: its rows stay, with no failure', async () => {
    const { guide, reading } = setup();
    guide.open();
    await flush();
    reading(NEWS).fail(new AppFailure(appError('PROVIDER_DOWN', 'load-category')));
    await flush();
    expect(titles(guide)).toEqual(['Channel 1', 'Channel 2']);
    expect(awaiting(guide)).toBe(false);
  });
});

describe('an account left out, the list opened again', () => {
  /** News read to its end without Backup, then closed. */
  async function without(): Promise<Setup> {
    const all = setup();
    all.guide.open();
    await flush();
    all.reading(NEWS).whole({ rows: HANDED, notes: [note(BACKUP)] });
    await flush();
    expect(left(all.guide)).toEqual([BACKUP.id]);
    all.guide.close();
    return all;
  }

  it('is asked again behind the rows, which stay; its channels join, with no new stream', async () => {
    const { guide, reading, times, tune, relist } = await without();
    guide.open();
    expect(times(NEWS)).toBe(2);
    expect(titles(guide)).toEqual(['Channel 1', 'Channel 2']);
    expect(awaiting(guide)).toBe(true);
    expect(left(guide)).toEqual([]);
    reading(NEWS).whole({ rows: [...HANDED, row(3, BACKUP)], notes: [] });
    await flush();
    expect(titles(guide)).toEqual(['Channel 1', 'Channel 2', 'Channel 3']);
    expect(awaiting(guide)).toBe(false);
    guide.close();
    expect(relist).toHaveBeenCalledTimes(1);
    expect(tune).not.toHaveBeenCalled();
    // Nobody is missing now: nothing is read again.
    guide.open();
    expect(times(NEWS)).toBe(2);
  });

  it('fails again, alone or with the others: its line is back, and the next opening asks again', async () => {
    const { guide, reading, times } = await without();
    guide.open();
    reading(NEWS).whole({ rows: HANDED, notes: [note(BACKUP)] });
    await flush();
    expect(left(guide)).toEqual([BACKUP.id]);
    guide.close();
    guide.open();
    reading(NEWS).fail(new AppFailure(appError('PROVIDER_DOWN', 'load-category')));
    await flush();
    expect(titles(guide)).toEqual(['Channel 1', 'Channel 2']);
    expect(left(guide)).toEqual([BACKUP.id]);
    expect(awaiting(guide)).toBe(false);
    guide.close();
    guide.open();
    expect(times(NEWS)).toBe(4);
  });

  it('closed and opened while it is being read: the same reading goes on', async () => {
    const { guide, reading, times } = await without();
    guide.open();
    reading(NEWS).soFar({ rows: HANDED, notes: [note(BACKUP)] });
    guide.close();
    guide.open();
    expect(times(NEWS)).toBe(2);
    expect(reading(NEWS).signal?.aborted).toBe(false);
  });
});

describe('the account a failure is about', () => {
  const down = (): AppFailure => new AppFailure(appError('AUTH_REFUSED', 'load-category'));
  const failing = (guide: ChannelGuide) => guide.across?.failing.get();

  it('an entry’s: the first one asked for it, whichever is in use', async () => {
    const { guide, reading } = await sports();
    expect(failing(guide)).toBeNull();
    reading().fail(down());
    await flush();
    expect(guide.channels.get().s).toBe('failed');
    expect(failing(guide)).toBe(MONDAY.id);
    guide.retry();
    expect(failing(guide)).toBeNull();
  });

  it('the categories’: the one in use, or the next when it is over', async () => {
    const accounts = fakeAccounts();
    const inUse = (id: string, state: 'active' | 'expired') =>
      accounts.saved.set(
        accounts.saved.get().map((each) => ({
          ...each,
          isActive: each.id === id,
          status: { state: each.id === id ? state : 'active', checkedAt: 0 },
        })),
      );
    inUse(BACKUP.id, 'active');
    const rail: FakeLists['rail'] = vi.fn(() => Promise.reject(down()));
    const { guide } = setup({ rail, accounts });
    guide.open();
    await flush();
    expect(guide.rail.get().s).toBe('failed');
    expect(failing(guide)).toBe(BACKUP.id);
    inUse(BACKUP.id, 'expired');
    guide.retry();
    await flush();
    expect(failing(guide)).toBe(MONDAY.id);
  });
});

describe('the categories', () => {
  /** A rail whose answer the test gives, a part of it first. */
  function answered() {
    const whole = deferred<GroupedRail>();
    let soFar: ((part: GroupedRail) => void) | undefined;
    const rail: FakeLists['rail'] = vi.fn((ask?: Parameters<FakeLists['rail']>[0]) => {
      soFar = ask?.onPartial;
      return whole.promise;
    });
    return {
      rail,
      whole: (all: GroupedRail) => whole.resolve(all),
      soFar: (part: GroupedRail) => soFar?.(part),
    };
  }
  const names = (guide: ChannelGuide): string[] => {
    const rail = guide.rail.get();
    return rail.s === 'ready' ? rail.shown.map((each) => each.name) : [];
  };

  it('those that are in, with an account that never answers: at once with the first one’s', async () => {
    const answer = answered();
    const { guide } = setup({ rail: answer.rail });
    guide.open();
    answer.soFar({ groups: [group('News', 1, [MONDAY])], notes: [] });
    await flush();
    expect(names(guide)).toEqual(['News']);
    expect(awaiting(guide)).toBe(true);
    answer.whole({ groups: [group('News', 1, [MONDAY]), SPORTS], notes: [note(BACKUP)] });
    await flush();
    expect(names(guide)).toEqual(['News', 'Sports']);
    expect(left(guide)).toEqual([BACKUP.id]);
  });

  it('without the first one’s, or the entry on screen: after a second', async () => {
    const answer = answered();
    const { guide, clock } = setup({ rail: answer.rail });
    guide.open();
    answer.soFar({ groups: [group('Cinema', 3, [BACKUP])], notes: [] });
    clock.advance(PARTIAL_WAIT_MS - 1);
    await flush();
    expect(guide.rail.get()).toEqual({ s: 'loading' });
    clock.advance(1);
    await flush();
    expect(names(guide)).toEqual(['Cinema']);
    // The entry on screen isn't among them: its rows stay, and nothing is read for it.
    expect(titles(guide)).toEqual(['Channel 1', 'Channel 2']);
  });

  it('one brings the entry on screen another account: its rows are read again, behind', async () => {
    const answer = answered();
    const { guide, reading, times } = setup({ rail: answer.rail });
    guide.open();
    answer.soFar({ groups: [group('News', 1, [MONDAY])], notes: [] });
    await flush();
    reading(NEWS).whole({ rows: HANDED, notes: [] });
    await flush();
    answer.whole(RAIL);
    await flush();
    expect(times(NEWS)).toBe(2);
    reading(NEWS).whole({ rows: [...HANDED, row(3, BACKUP)], notes: [] });
    await flush();
    expect(titles(guide)).toEqual(['Channel 1', 'Channel 2', 'Channel 3']);
    expect(awaiting(guide)).toBe(false);
  });

  it('without an account: opened again, they stay while it is asked, and its own join them', async () => {
    const first: GroupedRail = { groups: [group('News', 1, [MONDAY])], notes: [note(BACKUP)] };
    const again = deferred<GroupedRail>();
    const third = deferred<GroupedRail>();
    const rail = vi
      .fn<FakeLists['rail']>()
      .mockResolvedValueOnce(first)
      .mockImplementationOnce(() => again.promise)
      .mockImplementationOnce(() => third.promise);
    const { guide } = setup({ rail: rail });
    guide.open();
    await flush();
    expect(left(guide)).toEqual([BACKUP.id]);
    guide.openCategories();
    // Within one opening, nothing is asked again.
    expect(rail).toHaveBeenCalledTimes(1);

    guide.close();
    guide.open();
    guide.openCategories();
    expect(rail).toHaveBeenCalledTimes(2);
    expect(names(guide)).toEqual(['News']);
    expect(left(guide)).toEqual([]);
    expect(awaiting(guide)).toBe(true);
    // None of them answers this time: the categories stay, and who they are without.
    again.reject(new AppFailure(appError('PROVIDER_DOWN', 'load-categories')));
    await flush();
    expect(names(guide)).toEqual(['News']);
    expect(left(guide)).toEqual([BACKUP.id]);

    guide.close();
    guide.open();
    // What is in joins them once the accounts on screen have answered.
    const soFar = rail.mock.lastCall?.[0]?.onPartial;
    soFar?.({ groups: [group('Cinema', 3, [SPARE])], notes: [] });
    await flush();
    expect(names(guide)).toEqual(['News']);
    soFar?.({ groups: [group('News', 1, [MONDAY]), group('Cinema', 3, [SPARE])], notes: [] });
    await flush();
    expect(names(guide)).toEqual(['News', 'Cinema']);
    expect(awaiting(guide)).toBe(true);
    third.resolve(RAIL);
    await flush();
    expect(names(guide)).toEqual(['News', 'Sports']);
    expect(left(guide)).toEqual([]);
  });

  it('Favourites come from the libraries: no account is awaited for them', async () => {
    const all = setup();
    all.lists.favourites.mockResolvedValue([row(7, SPARE)]);
    all.guide.open();
    await flush();
    all.guide.select(FAVOURITES_ID);
    expect(titles(all.guide)).toEqual(['Channel 7']);
    expect(awaiting(all.guide)).toBe(false);
    expect(left(all.guide)).toEqual([]);
  });
});
