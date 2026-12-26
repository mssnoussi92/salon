// Live TV across the accounts, without a view (US-67; ADR-0020 §4, §12.2; 05 §4.6): the entry
// selected first, answers that come account by account, the accounts left out, a failure of them
// all, the play, the star, hiding, what changes behind the screen, focus memory and now/next.
import type { GroupedChannels, GroupedRail, LiveGroup } from '@salon/core/app';
import { fail, itemKeyOf } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { SELECT_DELAY_MS } from '../../shell/header/header-model.ts';
import type { AppContext, Navigation, Overlays, RouteParams } from '../../shell/types.ts';
import { manualClock, type ManualClock } from '../player/test-support.tsx';
import type { PlayerLauncher } from '../player/types.ts';
import { createGroupedModel, type GroupedModel } from './grouped-model.ts';
import {
  BACKUP,
  fakeAccounts,
  fakeLists,
  group,
  MONDAY,
  note,
  row,
  source,
  SPARE,
  type FakeAccounts,
  type FakeLists,
} from './grouped.test-support.ts';
import { SLOW_MS } from './live-view.ts';
import { EPG_DELAY_MS } from './now-next.ts';
import { PARTIAL_WAIT_MS } from './parts.ts';
import { deferred, programme, type Deferred } from './test-support.tsx';
import type { LiveAccount, LiveShared } from './types.ts';

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const NEWS = group('News', 1, [MONDAY, BACKUP]);
const SPORTS = group('Sports', 2, [MONDAY, BACKUP, SPARE]);
const CINEMA = group('Cinema', 3, [BACKUP]);
const RAIL: GroupedRail = { groups: [NEWS, SPORTS, CINEMA], notes: [] };
const ROWS: GroupedChannels = {
  rows: [
    row(source(1, MONDAY), source(1, BACKUP)),
    row(source(2, MONDAY)),
    row(source(3, BACKUP), source(3, SPARE)),
  ],
  notes: [],
};

interface Setup {
  readonly model: GroupedModel;
  readonly lists: FakeLists;
  readonly accounts: FakeAccounts;
  readonly clock: ManualClock;
  readonly shared: LiveShared;
  readonly play: Mock<PlayerLauncher['play']>;
  readonly toast: Mock<Overlays['showToast']>;
  readonly navigate: Mock<Navigation['navigate']>;
}

interface SetupOptions {
  readonly params?: RouteParams;
  readonly rail?: GroupedRail;
  readonly rows?: GroupedChannels;
  /** Its answers are the test's own. */
  readonly lists?: FakeLists;
  readonly shared?: LiveShared;
  readonly saved?: unknown;
}

const models: GroupedModel[] = [];
afterEach(() => {
  for (const model of models.splice(0)) model.dispose();
});

async function setup(options: SetupOptions = {}): Promise<Setup> {
  const lists = options.lists ?? fakeLists();
  if (options.lists === undefined) {
    lists.rail.mockResolvedValue(options.rail ?? RAIL);
    lists.channels.mockResolvedValue(options.rows ?? ROWS);
  }
  const accounts = fakeAccounts([MONDAY, BACKUP, SPARE], { lists });
  const clock = manualClock();
  const play = vi.fn<PlayerLauncher['play']>(() => true);
  const toast = vi.fn<Overlays['showToast']>(() => () => undefined);
  const navigate = vi.fn<Navigation['navigate']>(() => true);
  const shared: LiveShared = options.shared ?? {
    session: { active: writable<LiveAccount | null>(MONDAY) },
    player: { play, lastChannel: () => null },
    accounts: accounts.live,
    visit: null,
    lists,
  };
  const ctx = {
    clock,
    services: {},
    navigation: { navigate, back: () => true },
    overlays: { showToast: toast },
    i18n: { translator: writable({ t: (key: string) => key }) },
  } as unknown as AppContext;
  const model = createGroupedModel(ctx, shared, lists, options.params ?? {});
  if (options.saved !== undefined) model.restore?.(options.saved);
  models.push(model);
  await flush();
  return { model, lists, accounts, clock, shared, play, toast, navigate };
}

const railNames = (model: GroupedModel): string[] | string => {
  const rail = model.rail.get();
  return rail.s === 'ready' ? rail.shown.map((entry) => entry.name) : rail.s;
};
const names = (model: GroupedModel): string[] =>
  model.channels.get().map((each) => model.itemOf(each).title);
const selected = (model: GroupedModel): string | undefined => model.selected.get()?.name;
const at = (model: GroupedModel, index: number) => {
  const found = model.channels.get()[index];
  if (found === undefined) throw new Error(`no row ${String(index)}`);
  return found;
};
const entry = (model: GroupedModel, name: string) => {
  const rail = model.rail.get();
  const found = rail.s === 'ready' ? rail.shown.find((each) => each.name === name) : undefined;
  if (found === undefined) throw new Error(`no entry "${name}"`);
  return found;
};

/** What `lists` was asked for, call by call, and the answer each call waits for. */
function answered(lists: FakeLists): {
  readonly rail: Deferred<GroupedRail>;
  readonly rows: Deferred<GroupedChannels>;
  /** What is in so far, as GroupedLive says it. */
  railSoFar(soFar: GroupedRail): void;
  rowsSoFar(soFar: GroupedChannels): void;
} {
  const rail = deferred<GroupedRail>();
  const rows = deferred<GroupedChannels>();
  lists.rail.mockReturnValue(rail.promise);
  lists.channels.mockReturnValue(rows.promise);
  return {
    rail,
    rows,
    railSoFar: (soFar) => lists.rail.mock.lastCall?.[0]?.onPartial?.(soFar),
    rowsSoFar: (soFar) => lists.channels.mock.lastCall?.[1]?.onPartial?.(soFar),
  };
}

describe('the rail', () => {
  it('shows the entries in the order given and opens the first: its rows, how many accounts they span', async () => {
    const { model, lists } = await setup();
    expect(railNames(model)).toEqual(['News', 'Sports', 'Cinema']);
    expect(selected(model)).toBe('News');
    expect(lists.channels).toHaveBeenCalledTimes(1);
    expect(lists.channels.mock.lastCall?.[0]).toBe(NEWS);
    expect(names(model)).toEqual(['Channel 1', 'Channel 2', 'Channel 3']);
    expect(model.across?.spans.get()).toBe(3);
    expect(model.across?.notes.get()).toEqual([]);
    expect(model.across?.awaiting.get()).toBe(false);
    expect(model.across?.failing.get()).toBeNull();
  });

  it('a route’s category opens the entry that holds it, of the account it names (§12.2)', async () => {
    const own = await setup({ params: { catId: '1002' } });
    expect(selected(own.model)).toBe('Sports');
    const named = await setup({ params: { catId: '2003', acc: BACKUP.id } });
    expect(selected(named.model)).toBe('Cinema');
    // An ID is one provider's: the account in use has no such category.
    const unnamed = await setup({ params: { catId: '2003' } });
    expect(selected(unnamed.model)).toBe('News');
  });

  it('one account down: the others’ entries show, and its note', async () => {
    const { model } = await setup({ rail: { ...RAIL, notes: [note(SPARE)] } });
    expect(railNames(model)).toEqual(['News', 'Sports', 'Cinema']);
    expect(model.across?.notes.get().map((each) => each.accountId)).toEqual([SPARE.id]);
  });

  it('every account down: the failure is told as the first one’s, and Try again reads again', async () => {
    const lists = fakeLists();
    lists.rail.mockRejectedValueOnce(fail('ACCOUNT_EXPIRED', 'load-categories'));
    const { model } = await setup({ lists });
    expect(model.rail.get()).toMatchObject({ s: 'failed', error: { code: 'ACCOUNT_EXPIRED' } });
    expect(model.across?.failing.get()).toBe(MONDAY.id);
    lists.rail.mockResolvedValue(RAIL);
    lists.channels.mockResolvedValue(ROWS);
    model.retry();
    expect(model.rail.get()).toEqual({ s: 'loading' });
    await flush();
    expect(selected(model)).toBe('News');
    expect(model.across?.failing.get()).toBeNull();
  });

  it('nothing left to show: the household hides it all', async () => {
    const { model } = await setup({ rail: { groups: [], notes: [] } });
    expect(model.rail.get()).toEqual({ s: 'ready', shown: [], total: 1 });
    expect(model.list.get()).toEqual({ s: 'none' });
    model.openLanguages();
  });
});

describe('accounts answer at their own pace', () => {
  it('the first account’s part shows at once, the others join it, and it says it waits', async () => {
    const lists = fakeLists();
    const answer = answered(lists);
    const { model } = await setup({ lists });
    answer.railSoFar({ groups: [group('News', 1, [MONDAY])], notes: [] });
    expect(railNames(model)).toEqual(['News']);
    expect(model.across?.awaiting.get()).toBe(true);
    answer.rowsSoFar({ rows: [row(source(1, MONDAY))], notes: [] });
    expect(names(model)).toEqual(['Channel 1']);
    answer.rows.resolve({ rows: [row(source(1, MONDAY))], notes: [] });
    await flush();
    // The rail still waits for an account.
    expect(model.across?.awaiting.get()).toBe(true);
    // News has a second member now: its rows are read again, behind the ones on screen.
    lists.channels.mockResolvedValue(ROWS);
    answer.rail.resolve(RAIL);
    await flush();
    expect(railNames(model)).toEqual(['News', 'Sports', 'Cinema']);
    expect(lists.channels).toHaveBeenCalledTimes(2);
    expect(names(model)).toHaveLength(3);
    expect(model.across?.awaiting.get()).toBe(false);
  });

  it('an answer without the first account waits a second for it, then shows', async () => {
    const lists = fakeLists();
    const answer = answered(lists);
    const { model, clock } = await setup({ lists });
    answer.railSoFar({ groups: [CINEMA], notes: [] });
    clock.advance(PARTIAL_WAIT_MS - 1);
    expect(model.rail.get()).toEqual({ s: 'loading' });
    // A second account meanwhile: the latest one shows.
    answer.railSoFar({ groups: [group('Sports', 2, [BACKUP, SPARE]), CINEMA], notes: [] });
    clock.advance(1);
    expect(railNames(model)).toEqual(['Sports', 'Cinema']);
    expect(selected(model)).toBe('Sports');
  });

  it('nor for an account known to have failed', async () => {
    const lists = fakeLists();
    const answer = answered(lists);
    const { model } = await setup({ lists });
    answer.railSoFar({ groups: [CINEMA], notes: [note(MONDAY)] });
    expect(railNames(model)).toEqual(['Cinema']);
    expect(model.across?.notes.get()).toHaveLength(1);
  });

  it('the whole answer within the second: no part of it shows first', async () => {
    const lists = fakeLists();
    const answer = answered(lists);
    const { model, clock } = await setup({ lists });
    answer.railSoFar({ groups: [CINEMA], notes: [] });
    answer.rail.resolve(RAIL);
    await flush();
    expect(railNames(model)).toEqual(['News', 'Sports', 'Cinema']);
    clock.advance(PARTIAL_WAIT_MS * 2);
    expect(railNames(model)).toEqual(['News', 'Sports', 'Cinema']);
  });

  const FROM_MONDAY: GroupedRail = { groups: [group('News', 1, [MONDAY])], notes: [] };
  const asks: readonly (readonly [string, SetupOptions])[] = [
    ['a route’s', { params: { catId: '2003', acc: BACKUP.id } }],
    ['Back’s', { saved: { categoryId: CINEMA.key, positions: [] } }],
  ];

  it.each(asks)(
    '%s entry comes with an account still awaited: it opens when that is within a second',
    async (_, asked) => {
      const lists = fakeLists();
      const answer = answered(lists);
      const { model, clock } = await setup({ ...asked, lists });
      answer.railSoFar(FROM_MONDAY);
      clock.advance(PARTIAL_WAIT_MS - 1);
      // Never a rail without an entry open: the screen would have no words and no way out.
      expect(model.rail.get()).toEqual({ s: 'loading' });
      expect(lists.channels).not.toHaveBeenCalled();
      // It is in: shown at once, though Spare hasn't answered.
      answer.railSoFar({ groups: [NEWS, CINEMA], notes: [] });
      expect(railNames(model)).toEqual(['News', 'Cinema']);
      expect(selected(model)).toBe('Cinema');
      expect(model.across?.awaiting.get()).toBe(true);
    },
  );

  it.each(asks)(
    '%s entry later than a second: the first one opens, and stays open when the other comes',
    async (_, asked) => {
      const lists = fakeLists();
      const answer = answered(lists);
      const { model, clock } = await setup({ ...asked, lists });
      answer.railSoFar(FROM_MONDAY);
      clock.advance(PARTIAL_WAIT_MS);
      expect(railNames(model)).toEqual(['News']);
      expect(selected(model)).toBe('News');
      expect(model.across?.awaiting.get()).toBe(true);
      answer.rail.resolve(RAIL);
      await flush();
      expect(railNames(model)).toEqual(['News', 'Sports', 'Cinema']);
      expect(selected(model)).toBe('News');
    },
  );

  it('a route’s entry its account can’t give (it failed, or has it no more): no wait', async () => {
    for (const soFar of [
      { ...FROM_MONDAY, notes: [note(BACKUP)] },
      { groups: [NEWS], notes: [] },
    ]) {
      const lists = fakeLists();
      const answer = answered(lists);
      const { model } = await setup({ lists, params: { catId: '2003', acc: BACKUP.id } });
      answer.railSoFar(soFar);
      expect(selected(model)).toBe('News');
    }
  });
});

describe('Try again asks the accounts missing from the rail too', () => {
  const ALONE: GroupedRail = {
    groups: [group('Cinema', 3, [BACKUP])],
    notes: [note(MONDAY), note(SPARE)],
  };
  /** Only Backup's categories came, and its channels don't; then each answer waits for the test. */
  async function failed(): Promise<Setup & { readonly answer: ReturnType<typeof answered> }> {
    const lists = fakeLists();
    lists.rail.mockResolvedValue(ALONE);
    lists.channels.mockRejectedValue(fail('PROVIDER_DOWN', 'load-category'));
    const all = await setup({ lists });
    expect(all.model.list.get().s).toBe('failed');
    const answer = answered(lists);
    all.model.retry();
    return { ...all, answer };
  }
  const left = (model: GroupedModel) => model.across?.notes.get().map((each) => each.accountId);

  it('the old notes go, the entry on screen stays, and each account joins as it answers', async () => {
    const { model, lists, answer } = await failed();
    expect(lists.rail).toHaveBeenCalledTimes(2);
    expect(lists.channels).toHaveBeenCalledTimes(2);
    expect(left(model)).toEqual([]);
    expect(model.across?.awaiting.get()).toBe(true);
    expect(model.list.get()).toEqual({ s: 'loading', slow: false });
    // Without the account on screen, it would take the open entry away: it waits.
    answer.railSoFar({ groups: [group('News', 1, [MONDAY])], notes: [] });
    expect(railNames(model)).toEqual(['Cinema']);
    answer.railSoFar({ groups: [NEWS, CINEMA], notes: [] });
    expect(railNames(model)).toEqual(['News', 'Cinema']);
    expect(selected(model)).toBe('Cinema');
    answer.rows.resolve({ rows: [row(source(3, BACKUP))], notes: [] });
    await flush();
    expect(names(model)).toEqual(['Channel 3']);
    // Spare is still being read.
    expect(model.across?.awaiting.get()).toBe(true);
    answer.rail.resolve(RAIL);
    await flush();
    expect(railNames(model)).toEqual(['News', 'Sports', 'Cinema']);
    expect(selected(model)).toBe('Cinema');
    expect(left(model)).toEqual([]);
    expect(model.across?.awaiting.get()).toBe(false);
  });

  it('one that brings the open entry’s category too: its channels are read with the others', async () => {
    const { model, lists, answer } = await failed();
    answer.rail.resolve({ groups: [group('Cinema', 3, [MONDAY, BACKUP])], notes: [] });
    await flush();
    expect(lists.channels.mock.lastCall?.[0].members).toHaveLength(2);
    answer.rows.resolve(ROWS);
    await flush();
    expect(names(model)).toHaveLength(3);
  });

  it('still no answer: the notes are back', async () => {
    const { model, answer } = await failed();
    answer.rail.reject(fail('PROVIDER_DOWN', 'load-categories'));
    await flush();
    expect(railNames(model)).toEqual(['Cinema']);
    expect(left(model)).toEqual([MONDAY.id, SPARE.id]);
    expect(model.across?.awaiting.get()).toBe(false);
  });

  it('from the empty state too; not when every account is in the rail', async () => {
    const empty = await setup({ rail: ALONE, rows: { rows: [], notes: [] } });
    empty.model.retry();
    expect(empty.lists.rail).toHaveBeenCalledTimes(2);
    const whole = await setup({ rows: { rows: [], notes: [note(BACKUP)] } });
    whole.model.retry();
    expect(whole.lists.channels).toHaveBeenCalledTimes(2);
    expect(whole.lists.rail).toHaveBeenCalledTimes(1);
  });

  it('OK on the entry that failed is a Try again; on another entry, it only opens it', async () => {
    const lists = fakeLists();
    lists.rail.mockResolvedValue({ groups: [CINEMA, NEWS], notes: [note(SPARE)] });
    lists.channels.mockRejectedValue(fail('PROVIDER_DOWN', 'load-category'));
    const { model } = await setup({ lists });
    expect(model.list.get().s).toBe('failed');
    model.select(entry(model, 'Cinema').id);
    expect(lists.channels).toHaveBeenCalledTimes(2);
    expect(lists.rail).toHaveBeenCalledTimes(2);
    expect(left(model)).toEqual([]);
    await flush();
    // Spare still didn't answer: its note is back.
    expect(left(model)).toEqual([SPARE.id]);
    model.select(entry(model, 'News').id);
    expect(lists.channels).toHaveBeenCalledTimes(3);
    expect(lists.rail).toHaveBeenCalledTimes(2);
  });
});

describe('an entry’s rows', () => {
  it('an account left out is one note, whether its rail, its rows or both failed', async () => {
    const { model } = await setup({
      rail: { ...RAIL, notes: [note(SPARE)] },
      rows: {
        rows: [row(source(1, MONDAY))],
        notes: [note(BACKUP, 'CATEGORY_TOO_LARGE'), note(SPARE)],
      },
    });
    expect(
      model.across?.notes.get().map(({ accountId, error }) => [accountId, error.code]),
    ).toEqual([
      [BACKUP.id, 'CATEGORY_TOO_LARGE'],
      [SPARE.id, 'PROVIDER_DOWN'],
    ]);
    // The channels that came are one account's: no "· 2 accounts".
    expect(model.across?.spans.get()).toBe(1);
  });

  it('every member down: the panel’s failure is the first visible member’s; Try again', async () => {
    const lists = fakeLists();
    lists.rail.mockResolvedValue({
      groups: [group('News', 1, [MONDAY, BACKUP], [MONDAY])],
      notes: [],
    });
    lists.channels.mockRejectedValueOnce(fail('PROVIDER_DOWN', 'load-category'));
    const { model } = await setup({ lists });
    expect(model.list.get()).toMatchObject({ s: 'failed', error: { code: 'PROVIDER_DOWN' } });
    expect(model.across?.failing.get()).toBe(BACKUP.id);
    lists.channels.mockResolvedValue(ROWS);
    model.retry();
    expect(model.list.get()).toEqual({ s: 'loading', slow: false });
    await flush();
    expect(names(model)).toHaveLength(3);
  });

  it('8 s without an answer says so; Cancel stops it and Try again loads', async () => {
    const lists = fakeLists();
    lists.rail.mockResolvedValue(RAIL);
    const { model, clock } = await setup({ lists });
    clock.advance(SLOW_MS);
    expect(model.list.get()).toEqual({ s: 'loading', slow: true });
    model.cancel();
    expect(model.list.get()).toEqual({ s: 'cancelled' });
    expect(lists.channels.mock.lastCall?.[1]?.signal?.aborted).toBe(true);
    // A change behind doesn't start again what the household stopped.
    lists.change({ what: 'rail' });
    await flush();
    expect(model.list.get()).toEqual({ s: 'cancelled' });
    lists.channels.mockResolvedValue(ROWS);
    model.retry();
    await flush();
    expect(model.list.get().s).toBe('ready');
  });

  it('the rail’s focus opens an entry after 350 ms; the one before is given up', async () => {
    const { model, lists, clock } = await setup();
    model.focusCategory(entry(model, 'Sports').id);
    clock.advance(SELECT_DELAY_MS - 1);
    expect(selected(model)).toBe('News');
    clock.advance(1);
    expect(selected(model)).toBe('Sports');
    const sports = lists.channels.mock.lastCall?.[1]?.signal;
    model.select(entry(model, 'Cinema').id);
    expect(sports?.aborted).toBe(true);
    await flush();
    expect(lists.channels.mock.calls.map(([each]) => each.name)).toEqual([
      'News',
      'Sports',
      'Cinema',
    ]);
  });
});

describe('a row', () => {
  it('plays its first source, from that source’s account: no origin, its category’s hint', async () => {
    const { model, play } = await setup({
      rows: {
        rows: [row(source(1, MONDAY), source(1, BACKUP)), row(source(3, BACKUP, { hint: ['fr'] }))],
        notes: [],
      },
    });
    model.play(at(model, 0));
    expect(play).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        accountId: MONDAY.id,
        item: source(1, MONDAY).item,
        itemKey: itemKeyOf(MONDAY.libraryKey, 'live', '1001'),
      }),
    );
    expect(play.mock.lastCall?.[1]).not.toHaveProperty('origin');
    expect(play.mock.lastCall?.[1]).not.toHaveProperty('langHint');
    model.play(at(model, 1));
    expect(play).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        accountId: BACKUP.id,
        item: source(3, BACKUP).item,
        itemKey: itemKeyOf(BACKUP.libraryKey, 'live', '2003'),
        langHint: ['fr'],
      }),
    );
  });

  it('the star: added or removed by GroupedLive, a toast each time; a failed write says so', async () => {
    const { model, lists, toast } = await setup();
    const first = at(model, 0);
    model.toggleFavourite(first);
    expect(lists.setFavourite).toHaveBeenLastCalledWith(first, true);
    expect(model.starred.get()(first)).toBe(true);
    await flush();
    expect(toast).toHaveBeenLastCalledWith({ text: 'live.favourite.added' });
    model.toggleFavourite(first);
    expect(lists.setFavourite).toHaveBeenLastCalledWith(first, false);
    await flush();
    expect(toast).toHaveBeenLastCalledWith({ text: 'live.favourite.removed' });
    lists.setFavourite.mockRejectedValueOnce(fail('UNKNOWN', 'save-library'));
    model.toggleFavourite(first);
    await flush();
    expect(toast).toHaveBeenLastCalledWith({ text: 'live.favourite.unsaved' });
  });

  it('now/next is asked of the row’s own account, by its first source; none without a guide (AC8)', async () => {
    const lists = fakeLists();
    lists.rail.mockResolvedValue(RAIL);
    lists.channels.mockResolvedValue({
      rows: [
        row(source(1, MONDAY), source(1, BACKUP)),
        row(source(3, BACKUP)),
        row(source(4, SPARE, { epg: false })),
      ],
      notes: [],
    });
    lists.nowNext.mockImplementation((accountId, [channel]) => {
      const id = channel?.id ?? '';
      return Promise.resolve(
        new Map([[id, [programme(id, `On ${accountId === BACKUP.id ? 'b' : 'a'}`, 0, 60_000)]]]),
      );
    });
    const { model, clock } = await setup({ lists });
    model.visible({ start: 0, end: 3 });
    clock.advance(EPG_DELAY_MS);
    await flush();
    expect(
      lists.nowNext.mock.calls.map(([id, asked]) => [id, asked.map((each) => each.id)]),
    ).toEqual([
      [MONDAY.id, ['1001']],
      [BACKUP.id, ['2003']],
    ]);
    const lines = model.programmes.get();
    expect(lines.get(model.epgKeyOf(at(model, 0)))?.[0]?.title).toBe('On a');
    expect(lines.get(model.epgKeyOf(at(model, 1)))?.[0]?.title).toBe('On b');
  });
});

describe('zapping across the accounts (US-67b; ADR-0020 §4.8, §4.9)', () => {
  it('the entry’s rows are the zap list, a row each from its own account, in the list’s order', async () => {
    const { model, play } = await setup();
    model.play(at(model, 2));
    const ctx = play.mock.lastCall?.[1];
    expect(ctx?.zapList?.listId).toBe('group:en news');
    expect(ctx?.zapList?.index).toBe(2);
    expect(ctx?.zapList?.entries.map((each) => [each.item.id, each.accountId])).toEqual([
      ['1001', MONDAY.id],
      ['1002', MONDAY.id],
      ['2003', BACKUP.id],
    ]);
    // The same array while the rows stay: the controller walks the list it has.
    model.play(at(model, 0));
    expect(play.mock.lastCall?.[1].zapList?.entries).toBe(ctx?.zapList?.entries);
  });

  it('a failed row’s other sources are known at once, with no lookup (§4.9)', async () => {
    const { model, play, accounts } = await setup();
    model.play(at(model, 0));
    const ctx = play.mock.lastCall?.[1];
    const list = ctx?.zapList;
    if (ctx === undefined || list === undefined) throw new Error('no list handed over');
    expect(accounts.zap.sourcesOf(ctx)?.map((each) => [each.accountId, each.level])).toEqual([
      [MONDAY.id, 'exact'],
      [BACKUP.id, 'exact'],
    ]);
    // A zap to the next row: its own sources.
    const { item, itemKey } = source(2, MONDAY);
    const zapped = { ...ctx, item, itemKey, zapList: { ...list, index: 1 } };
    expect(accounts.zap.sourcesOf(zapped)?.map((each) => each.item.id)).toEqual(['1002']);
    // A list that isn't a grouped entry's (one account's Live TV) is the finder's.
    expect(accounts.zap.sourcesOf({ ...ctx, zapList: { ...list, entries: [] } })).toBeNull();
    // Nor is a channel the row doesn't have.
    expect(accounts.zap.sourcesOf({ ...ctx, itemKey: source(9, SPARE).itemKey })).toBeNull();
  });

  it('the row’s menu plays another of its sources, from its account, in the same list', async () => {
    const { model, play, accounts } = await setup();
    const first = at(model, 0);
    const backup = first.sources[1];
    if (backup === undefined) throw new Error('one source');
    model.across?.playFrom(first, backup);
    const ctx = play.mock.lastCall?.[1];
    expect(ctx).toMatchObject({ accountId: BACKUP.id, itemKey: backup.itemKey });
    expect(ctx?.zapList?.index).toBe(0);
    expect(ctx?.zapList?.entries.map((each) => each.accountId)).toEqual([
      BACKUP.id,
      MONDAY.id,
      BACKUP.id,
    ]);
    if (ctx === undefined) throw new Error('nothing played');
    expect(accounts.zap.sourcesOf(ctx)?.map((each) => each.accountId)).toEqual([
      MONDAY.id,
      BACKUP.id,
    ]);
    // One that was found for its sheet (US-72) plays in the list too; the next ones are the finder's.
    model.across?.playFrom(first, source(9, SPARE));
    const found = play.mock.lastCall?.[1];
    expect(found).toMatchObject({ accountId: SPARE.id, zapList: { index: 0 } });
    if (found === undefined) throw new Error('nothing played');
    expect(accounts.zap.sourcesOf(found)).toBeNull();
  });

  it('Back from the player lands on the row a zap moved it to, in the entry it came from', async () => {
    const zapped = {
      accountId: BACKUP.id,
      item: source(3, BACKUP).item,
      itemKey: source(3, BACKUP).itemKey,
      zapList: { listId: `group:${SPORTS.key}`, entries: [], index: 2 },
    };
    const lists = fakeLists();
    lists.rail.mockResolvedValue(RAIL);
    lists.channels.mockResolvedValue(ROWS);
    const accounts = fakeAccounts([MONDAY, BACKUP, SPARE], { lists });
    const { model } = await setup({
      lists,
      shared: {
        session: { active: writable<LiveAccount | null>(MONDAY) },
        player: { play: () => true, lastChannel: () => zapped },
        accounts: accounts.live,
        visit: null,
        lists,
      },
      saved: { categoryId: NEWS.key, positions: [] },
    });
    expect(selected(model)).toBe('Sports');
    expect(model.landing()).toBe(2);
    // Once.
    expect(model.landing()).toBeNull();
    expect(model.entryIndex()).toBe(2);
  });
});

describe('Favourites across the accounts (US-67b; ADR-0020 §4.7)', () => {
  const FAVOURITES = [
    row(source(5, BACKUP, { epg: false })),
    row(source(6, MONDAY, { epg: false })),
  ];

  async function withFavourites(rows: typeof FAVOURITES = FAVOURITES): Promise<Setup> {
    const lists = fakeLists();
    lists.rail.mockResolvedValue(RAIL);
    lists.channels.mockResolvedValue(ROWS);
    lists.favourites.mockResolvedValue(rows);
    return setup({ lists });
  }

  it('heads the rail while it has channels, and opens first: its rows, no category read', async () => {
    const { model, lists } = await withFavourites();
    const rail = model.rail.get();
    expect(rail.s === 'ready' && rail.shown.map((each) => each.id)).toEqual([
      ':favourites',
      NEWS.key,
      SPORTS.key,
      CINEMA.key,
    ]);
    expect(model.selected.get()?.id).toBe(':favourites');
    expect(names(model)).toEqual(['Channel 5', 'Channel 6']);
    expect(lists.channels).not.toHaveBeenCalled();
    expect(model.canHide(model.selected.get())).toBe(false);
  });

  it('the rail waits for the favourites the first time', async () => {
    const lists = fakeLists();
    lists.rail.mockResolvedValue(RAIL);
    lists.channels.mockResolvedValue(ROWS);
    const favourites = deferred<typeof FAVOURITES>();
    lists.favourites.mockReturnValue(favourites.promise);
    const { model } = await setup({ lists });
    expect(model.rail.get().s).toBe('loading');
    favourites.resolve(FAVOURITES);
    await flush();
    expect(model.selected.get()?.id).toBe(':favourites');
  });

  it('a star removed keeps its row until the entry is left, then Favourites goes when empty', async () => {
    const { model, lists } = await withFavourites([row(source(5, BACKUP, { epg: false }))]);
    lists.favourites.mockResolvedValue([]);
    lists.change({ what: 'favourites' });
    await flush();
    expect(names(model)).toEqual(['Channel 5']);
    model.select(entry(model, 'Sports').id);
    await flush();
    const rail = model.rail.get();
    expect(rail.s === 'ready' && rail.shown.map((each) => each.name)).toEqual([
      'News',
      'Sports',
      'Cinema',
    ]);
  });

  it('a favourite added elsewhere joins at the end; the rail gets Favourites back', async () => {
    const { model, lists } = await setup();
    expect(railNames(model)).toEqual(['News', 'Sports', 'Cinema']);
    lists.favourites.mockResolvedValue(FAVOURITES);
    lists.change({ what: 'favourites' });
    await flush();
    expect(model.rail.get().s === 'ready' && entry(model, '').id).toBe(':favourites');
    // The entry open stays open.
    expect(selected(model)).toBe('News');
    model.select(':favourites');
    expect(names(model)).toEqual(['Channel 5', 'Channel 6']);
    lists.favourites.mockResolvedValue([...FAVOURITES, row(source(7, SPARE))]);
    lists.change({ what: 'rail' });
    await flush();
    expect(names(model)).toEqual(['Channel 5', 'Channel 6', 'Channel 7']);
  });

  it('plays across the accounts as Favourites’ own list; now/next for each row on screen', async () => {
    const { model, play, lists, clock } = await withFavourites();
    model.play(at(model, 0));
    const ctx = play.mock.lastCall?.[1];
    expect(ctx).toMatchObject({ accountId: BACKUP.id, zapList: { listId: 'group::favourites' } });
    expect(ctx?.zapList?.entries.map((each) => each.accountId)).toEqual([BACKUP.id, MONDAY.id]);
    model.visible({ start: 0, end: 2 });
    clock.advance(EPG_DELAY_MS);
    await flush();
    // The saved details hold no guide ID: each row is asked of its own account all the same.
    expect(lists.nowNext.mock.calls.map(([id, [item]]) => [id, item?.id])).toEqual([
      [BACKUP.id, '2005'],
      [MONDAY.id, '1006'],
    ]);
  });
});

describe('Hide this category (US-48, §4.4)', () => {
  it('the entry leaves at once and its neighbour opens; every account that has it hides it', async () => {
    const { model, lists, toast } = await setup();
    const hidden = deferred<void>();
    lists.hide.mockReturnValue(hidden.promise);
    const news = entry(model, 'News');
    expect(model.canHide(news)).toBe(true);
    expect(model.canHide(null)).toBe(false);
    model.hide(news);
    expect(lists.hide).toHaveBeenCalledWith(NEWS);
    expect(railNames(model)).toEqual(['Sports', 'Cinema']);
    expect(selected(model)).toBe('Sports');
    // A rail read before the choices are stored still has it: it doesn't come back.
    lists.change({ what: 'rail' });
    await flush();
    expect(railNames(model)).toEqual(['Sports', 'Cinema']);
    hidden.resolve();
    await flush();
    lists.rail.mockResolvedValue({ groups: [SPORTS, CINEMA], notes: [] });
    lists.change({ what: 'rail' });
    await flush();
    expect(railNames(model)).toEqual(['Sports', 'Cinema']);
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it('a middle entry hidden: the next one opens, not the first', async () => {
    const { model } = await setup();
    model.select(entry(model, 'Sports').id);
    model.hide(entry(model, 'Sports'));
    expect(railNames(model)).toEqual(['News', 'Cinema']);
    expect(selected(model)).toBe('Cinema');
  });

  it('a choice that couldn’t be stored brings the entry back', async () => {
    const { model, lists } = await setup();
    lists.hide.mockRejectedValue(fail('UNKNOWN', 'save-library'));
    model.hide(entry(model, 'Cinema'));
    expect(railNames(model)).toEqual(['News', 'Sports']);
    await flush();
    expect(railNames(model)).toEqual(['News', 'Sports', 'Cinema']);
    expect(selected(model)).toBe('News');
  });
});

describe('what changes behind the screen', () => {
  it('a member’s channels: the rows are read again under the ones on screen; another category’s are not', async () => {
    const { model, lists } = await setup();
    lists.change({ what: 'channels', accountId: BACKUP.id, categoryId: '2003' });
    lists.change({ what: 'favourites' });
    expect(lists.channels).toHaveBeenCalledTimes(1);
    const next = deferred<GroupedChannels>();
    lists.channels.mockReturnValue(next.promise);
    lists.change({ what: 'channels', accountId: BACKUP.id, categoryId: '2001' });
    expect(lists.channels).toHaveBeenCalledTimes(2);
    expect(names(model)).toHaveLength(3);
    next.reject(fail('PROVIDER_DOWN', 'load-category'));
    await flush();
    // A failed reload keeps what is on screen.
    expect(names(model)).toHaveLength(3);
  });

  it('the rail, read again: the entry shown stays, its rows too when it is gone the first one opens', async () => {
    const { model, lists } = await setup();
    model.select(entry(model, 'Sports').id);
    await flush();
    lists.change({ what: 'rail' });
    await flush();
    expect(selected(model)).toBe('Sports');
    const left: readonly LiveGroup[] = [CINEMA];
    lists.rail.mockResolvedValue({ groups: left, notes: [] });
    lists.change({ what: 'rail' });
    await flush();
    expect(selected(model)).toBe('Cinema');
  });
});

describe('where the list is entered (05 §5.5, §4.10)', () => {
  it('on the channel remembered for the entry, also once another account gives it first', async () => {
    const { model, lists } = await setup({
      rows: { rows: [row(source(2, BACKUP)), row(source(1, BACKUP))], notes: [] },
    });
    expect(model.entryIndex()).toBe(0);
    model.remember(at(model, 1));
    expect(model.entryIndex()).toBe(1);
    lists.channels.mockResolvedValue({
      rows: [
        row(source(3, MONDAY)),
        row(source(2, BACKUP)),
        row(source(1, MONDAY), source(1, BACKUP)),
      ],
      notes: [],
    });
    lists.change({ what: 'channels', accountId: MONDAY.id, categoryId: '1001' });
    await flush();
    expect(model.entryIndex()).toBe(2);
    model.remember(null);
    expect(model.entryIndex()).toBe(0);
    expect(model.landing()).toBeNull();
  });

  it('a tab switch opens the same entry and channel; Back’s own place wins', async () => {
    const first = await setup();
    first.model.select(entry(first.model, 'Sports').id);
    await flush();
    first.model.remember(at(first.model, 2));
    const place = first.model.snapshot?.();
    first.model.dispose();
    expect(first.shared.visit).toMatchObject({ accountId: 'all' });
    const again = await setup({ shared: first.shared });
    expect(selected(again.model)).toBe('Sports');
    expect(again.model.entryIndex()).toBe(2);
    const back = await setup({ saved: place, params: { catId: '1001' } });
    expect(selected(back.model)).toBe('Sports');
    expect(back.model.entryIndex()).toBe(2);
  });

  it('one account’s last visit is not theirs', async () => {
    const lists = fakeLists();
    lists.rail.mockResolvedValue(RAIL);
    const accounts = fakeAccounts([MONDAY, BACKUP], { lists });
    const { model } = await setup({
      lists,
      shared: {
        session: { active: writable<LiveAccount | null>(MONDAY) },
        player: { play: () => true, lastChannel: () => null },
        accounts: accounts.live,
        visit: { accountId: MONDAY.id, categoryId: SPORTS.key, channelId: null },
        lists,
      },
    });
    expect(selected(model)).toBe('News');
  });
});
