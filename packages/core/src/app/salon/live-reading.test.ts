// The channels of an entry of Salon's own list (US-72 PR 3a; ADR-0024 §5), over the real data runtime
// behind the in-process RPC, the pool, the accounts' turns, each library's choices and Salon's rail
// (../sources/grouped-live.test-support.ts). Invented names and placeholders only.
import { afterEach, describe, expect, it } from 'vitest';
import { flush } from '../../data/catalogue.test-support.ts';
import {
  createCategoryReader,
  libraryKeyOf,
  type SalonCategoryId,
  type SourceKey,
} from '../../domain/index.ts';
import { writable, type PlaybackState } from '../../ports/index.ts';
import { HOUR } from '../accounts/accounts.test-support.ts';
import { createSmartSetting } from '../smart/setting.ts';
import {
  notesIn,
  rowsIn,
  setupGrouped,
  type GroupedSetup,
  type TestGrouped,
} from '../sources/grouped-live.test-support.ts';
import { zapEntriesOfRows } from '../sources/grouping.ts';
import type { CategoryGroup, GroupedChannel } from '../sources/types.ts';
import { createSalonChoices } from './choices.ts';
import { SALON_READING } from './limits.ts';
import { createSalonChannels, type SalonChannelsDeps } from './live-reading.ts';
import { createSalonRails } from './rails.ts';
import { entryOn } from './salon.test-support.ts';
import type { SalonChannelsState, SalonChannelsVisit, SalonRails } from './types.ts';

const { overtakeAfterMs, lastAnswerMs } = SALON_READING;
const SPORT: SalonCategoryId = 'live/fr/sport';

/** A channel: its name, and its ID when it isn't by its place. */
type Channel = string | { readonly id: string; readonly name: string; readonly adult?: boolean };
/** An account's lists by name, in order. The list `n` has the ID `n`, its channels `n01`, `n02`… */
type Panel = Readonly<Record<string, readonly Channel[]>>;

const LISTS: Panel = {
  'FR | SPORT': ['Larkhollow', 'Brindlemere'],
  'FR | SPORT HD': ['Wickerdale'],
};

let current: { readonly t: TestGrouped; readonly close: () => void } | undefined;

afterEach(() => {
  // AGENTS.md rule 5: one category at a time, never a whole catalogue.
  const whole = current?.t.transport.requests.filter((request) => request.whole) ?? [];
  current?.close();
  current = undefined;
  if (whole.length > 0) throw new Error(`a whole catalogue was listed: ${whole[0]?.call ?? ''}`);
});

async function setup(
  panels: Readonly<Record<number, Panel>>,
  o: Omit<GroupedSetup, 'answer' | 'limits'> & Partial<Pick<SalonChannelsDeps, 'maxChannels'>> = {},
) {
  const now: Record<number, Panel> = { ...panels };
  const { maxChannels = 5_000, ...rest } = o;
  const t = await setupGrouped({
    accounts: Object.keys(panels).map(Number),
    tagger: createCategoryReader(),
    ...rest,
    answer: (n, action, params) => {
      const panel = Object.entries(now[n] ?? {});
      if (action === 'get_live_categories') {
        return panel.map(([category_name], at) => ({
          category_id: String(at + 1),
          category_name,
          parent_id: 0,
        }));
      }
      if (action !== 'get_live_streams') return [];
      const list = Number(params['category_id']);
      return (panel[list - 1]?.[1] ?? []).map((one, at) => {
        const { id, name, adult } =
          typeof one === 'string' ? { id: String(list * 100 + at + 1), name: one } : one;
        return { stream_id: Number(id), name, num: at + 1, is_adult: adult === true ? '1' : '0' };
      });
    },
  });
  const setting = createSmartSetting({ db: t.library.db, clock: t.clock, log: t.library.log });
  const choices = createSalonChoices(setting);
  const playback = writable<Pick<PlaybackState, 's'>>({ s: 'idle' });
  const replaced = new Map<string, number>();
  const rails = createSalonRails('live', { ...t.deps, choices, year: () => 2026 });
  const channels = createSalonChannels({
    ...t.deps,
    rails,
    playback,
    maxChannels,
    replacedSince: (id, at) => (replaced.get(id) ?? -1) >= at,
  });
  current = {
    t,
    close: () => {
      channels.dispose();
      rails.dispose();
      t.close();
    },
  };
  return {
    t,
    panels: now,
    playback,
    rails,
    channels,
    /** Another login of the same server, as "Replace" keeps it. */
    replace: (n: number) => void replaced.set(t.id(n), t.clock.monotonic()),
    lists: (id: SalonCategoryId = SPORT) => listsOf(t, rails, id),
  };
}

/** The entry's lists, as the rail that is opened now has them. */
async function listsOf(
  t: TestGrouped,
  rails: SalonRails,
  id: SalonCategoryId,
): Promise<CategoryGroup> {
  const visit = rails.open(id);
  await passing(t, 1_000);
  const state = visit.state.get();
  visit.close();
  if (state.s !== 'ready') throw new Error(`the rail is ${state.s}`);
  const { lists } = entryOn(state.rail, id);
  if (lists === null) throw new Error(`${id} has no list`);
  return lists;
}

/** `ms` go by, a little at a time, as the answers come. */
async function passing(t: TestGrouped, ms: number): Promise<void> {
  await flush();
  for (let left = ms; left > 0; left -= 100) {
    t.clock.advance(Math.min(left, 100));
    await flush();
  }
}

/** Mulberry32: the same numbers for the same seed. */
function randomOf(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** The lists that were asked for, as `<n>:<list>`, in order. */
const asked = (t: TestGrouped): string[] =>
  t.transport.requests
    .filter(({ call }) => call.startsWith('get_live_streams'))
    .map(({ n, call }) => `${String(n)}:${call.split(':')[1] ?? ''}`);

function readyIn(visit: SalonChannelsVisit) {
  const state = visit.state.get();
  if (state.s !== 'ready') throw new Error(`the entry is ${state.s}`);
  return state;
}
/** The channels that show, or the state's name. */
const namesNow = (visit: SalonChannelsVisit): string => {
  const state = visit.state.get();
  return state.s === 'ready' ? namesOf(state.rows).join() : state.s;
};
const rowsNow = (t: TestGrouped, visit: SalonChannelsVisit): string[] => rowsIn(t, readyIn(visit));
const namesOf = (rows: readonly GroupedChannel[]): string[] =>
  rows.map(({ sources: [{ item }] }) => item.name);

describe('accounts with the same lists', () => {
  it('R1 two accounts with the same lists are asked once, of the account in use first', async () => {
    const { t, channels, lists } = await setup({ 1: LISTS, 2: LISTS }, { servers: { 2: 1 } });
    const visit = channels.open(await lists());
    await passing(t, 1_000);
    // The first list of both says it, and the second one is asked of one.
    expect(asked(t)).toEqual(['1:1', '2:1', '1:2']);
    expect(rowsNow(t, visit)).toEqual(['1:101 2:101', '1:102 2:102', '1:201 2:201']);
    expect(readyIn(visit).reading).toEqual({ read: 4, lists: 4, rest: 'none' });
  });

  it('R1 what was learnt holds for the next entry', async () => {
    const panel = { ...LISTS, 'FR | INFOS': ['Example News'] };
    const { t, channels, lists } = await setup({ 1: panel, 2: panel }, { servers: { 2: 1 } });
    channels.open(await lists());
    await passing(t, 1_000);
    t.clear();
    const visit = channels.open(await lists('live/fr/news'));
    await passing(t, 1_000);
    expect(asked(t)).toEqual(['1:3']);
    expect(rowsNow(t, visit)).toEqual(['1:301 2:301']);
  });

  it('R1 two empty lists are equal and prove nothing: the next one is asked of both too', async () => {
    const one = { ...LISTS, 'FR | SPORT': [] };
    const other = { 'FR | SPORT': [], 'FR | SPORT HD': ['Wickerdale', 'Thistlecombe'] };
    const { t, channels, lists } = await setup({ 1: one, 2: other }, { servers: { 2: 1 } });
    const visit = channels.open(await lists());
    await passing(t, 1_000);
    expect(asked(t)).toEqual(['1:1', '2:1', '1:2', '2:2']);
    expect(namesOf(readyIn(visit).rows)).toEqual(['Wickerdale', 'Thistlecombe']);
  });

  it('R1a one category more, or another name: each account is read on its own', async () => {
    const more = { ...LISTS, 'FR | INFOS': ['Example News'] };
    const { t, channels, lists } = await setup({ 1: LISTS, 2: more }, { servers: { 2: 1 } });
    const visit = channels.open(await lists());
    await passing(t, 1_000);
    expect(asked(t)).toEqual(['1:1', '2:1', '1:2', '2:2']);
    // The same channels all the same, so one row each.
    expect(rowsNow(t, visit)).toEqual(['1:101 2:101', '1:102 2:102', '1:201 2:201']);
  });

  it('R1b equal categories and a first list with other streams: each is read on its own', async () => {
    const small = { 'FR | SPORT': ['Larkhollow'], 'FR | SPORT HD': ['Wickerdale'] };
    const large = { ...LISTS, 'FR | SPORT HD': ['Wickerdale', 'Thistlecombe'] };
    const { t, channels, lists } = await setup({ 1: small, 2: large }, { servers: { 2: 1 } });
    const visit = channels.open(await lists());
    await passing(t, 1_000);
    expect(asked(t)).toEqual(['1:1', '2:1', '1:2', '2:2']);
    // No channel of the larger package is missing.
    expect(rowsNow(t, visit)).toEqual(['1:101 2:101', '2:102', '1:201 2:201', '2:202']);
  });

  it('R1c two servers behind one kept library are two servers; one server behind two is one', async () => {
    const other = { 'FR | SPORT': ['Mossgate'], 'FR | SPORT HD': ['Fernley'] };
    const a = await setup({ 1: LISTS, 2: other }, { sharing: { 2: 1 } });
    const visit = a.channels.open(await a.lists());
    await passing(a.t, 1_000);
    // The same IDs, and other channels.
    expect(rowsNow(a.t, visit)).toEqual(['1:101', '1:102', '2:101', '1:201', '2:201']);
    current?.close();

    const b = await setup({ 1: LISTS, 2: LISTS }, { servers: { 2: 1 } });
    const elsewhere = 'xtream:http://provider.example:9999' as SourceKey;
    b.t.change(2, { libraryKey: libraryKeyOf(elsewhere) });
    const again = b.channels.open(await b.lists());
    await passing(b.t, 1_000);
    expect(asked(b.t)).toEqual(['1:1', '2:1', '1:2']);
    expect(rowsNow(b.t, again)).toEqual(['1:101 2:101', '1:102 2:102', '1:201 2:201']);
  });

  it('R2 the other account’s copy is a source of the row, and is asked for when it plays only', async () => {
    const { t, channels, lists } = await setup({ 1: LISTS, 2: LISTS }, { servers: { 2: 1 } });
    const visit = channels.open(await lists());
    await passing(t, 1_000);
    const last = readyIn(visit).rows.slice(-1)[0];
    expect(last?.sources.map(({ accountId }) => t.number(accountId))).toEqual([1, 2]);
    expect(asked(t)).not.toContain('2:2');
    // CH+ goes to the first source, as everywhere.
    expect(zapEntriesOfRows(readyIn(visit).rows).map(({ accountId }) => accountId)).toEqual(
      Array(3).fill(t.id(1)),
    );
  });

  it('R3 the same ID under another name, or on another server, is another list', async () => {
    const other = { 'FR | SPORT': ['Mossgate'], 'FR | SPORT HD': ['Fernley'] };
    const renamed = { 'FR | FOOT': ['Ashcombe'], 'FR | SPORT HD': ['Wickerdale'] };
    const { t, channels, lists } = await setup(
      { 1: LISTS, 2: other, 3: renamed },
      { servers: { 3: 1 } },
    );
    const visit = channels.open(await lists());
    await passing(t, 1_000);
    expect([...asked(t)].sort()).toEqual(['1:1', '1:2', '2:1', '2:2', '3:1', '3:2']);
    expect([...namesOf(readyIn(visit).rows)].sort()).toEqual([
      'Ashcombe',
      'Brindlemere',
      'Fernley',
      'Larkhollow',
      'Mossgate',
      'Wickerdale',
    ]);
  });

  it.each<[string, (s: Awaited<ReturnType<typeof setup>>) => void]>([
    ['on a new day', ({ t }) => t.clock.advance(13 * HOUR)],
    ['when an account was replaced', ({ replace }) => replace(2)],
    [
      'when there is a category more',
      ({ t, panels }) => {
        panels[1] = panels[2] = { ...LISTS, 'FR | SPORT 4K': ['Thistlecombe'] };
        t.clock.advance(7 * HOUR);
      },
    ],
  ])('one equal list isn’t trusted for good: it is asked of both again %s', async (_, change) => {
    const s = await setup({ 1: LISTS, 2: LISTS }, { servers: { 2: 1 } });
    const { t, channels, lists } = s;
    channels.open(await lists()).close();
    await passing(t, 100);
    channels.open(await lists());
    await passing(t, 1_000);
    expect(asked(t)).not.toContain('2:2');
    change(s);
    // The categories that are old are asked for again behind.
    await lists();
    // Since then the second account has another package, under the same names.
    s.panels[2] = { ...s.panels[2], 'FR | SPORT': ['Larkhollow'] };
    await t.client.catalogue(t.id(2)).clear('account');
    t.clear();
    channels.open({ ...(await lists()), key: 'live/fr/sport/again' });
    await passing(t, 1_000);
    expect(asked(t)).toEqual(expect.arrayContaining(['2:1', '2:2']));
  });

  it('asks the next account when the first one is refused', async () => {
    const { t, channels, lists } = await setup({ 1: LISTS, 2: LISTS }, { servers: { 2: 1 } });
    const group = await lists();
    t.transport.failing.add('1:get_live_streams');
    t.transport.failWith = 'ACCOUNT_EXPIRED';
    const visit = channels.open(group);
    await passing(t, 1_000);
    expect(asked(t)).toEqual(['1:1', '2:1', '2:2']);
    expect(rowsNow(t, visit)).toEqual(['2:101', '2:102', '2:201']);
    expect(notesIn(t, readyIn(visit))).toEqual(['1:ACCOUNT_EXPIRED']);
    expect(readyIn(visit).reading).toEqual({ read: 2, lists: 4, rest: 'none' });
  });
});

describe('the order and the pace', () => {
  const panelOf = (n: number, lists = 3): Panel =>
    Object.fromEntries(
      Array.from({ length: lists }, (_, at) => [
        `FR | SPORT ${String(at + 1)}`,
        [
          {
            id: String(n * 1_000 + at + 1),
            name: `Example ${'ABCDEF'.charAt(n)}${'KLMNOP'.charAt(at)}`,
          },
        ],
      ]),
    );
  const THREE = { 1: panelOf(1), 2: panelOf(2), 3: panelOf(3) };
  const PLAN = [
    ...['1:1001', '2:2001', '3:3001'],
    ...['1:1002', '2:2002', '3:3002'],
    ...['1:1003', '2:2003', '3:3003'],
  ];

  it('R4 the rows are in the order of the plan, whichever server answers first', async () => {
    const { t, channels, lists } = await setup(THREE);
    const group = await lists();
    t.transport.pace = (n) => (n === 1 ? 900 : n === 2 ? 100 : 400);
    const visit = channels.open(group);
    await passing(t, 6_000);
    expect(rowsNow(t, visit)).toEqual(PLAN);
  });

  it('R5 one list at a time a server, two servers at once; nothing before the entry stays open', async () => {
    const { t, channels, lists } = await setup({ ...THREE, 4: panelOf(4) }, { servers: { 4: 3 } });
    // The rail is there, and no list was asked for: only `open` does, once the focus has rested.
    const group = await lists();
    expect(asked(t)).toEqual([]);
    t.transport.pace = () => 300;
    channels.open(group);
    await passing(t, 6_000);
    const all = t.transport.requests.filter(({ call }) => call.startsWith('get_live_streams'));
    expect(all).toHaveLength(12);
    const serverOf = (n: number): number => (n === 4 ? 3 : n);
    for (const { from } of all) {
      const out = all.filter((one) => one.from <= from && (one.to ?? Infinity) > from);
      expect(out.length).toBeLessThanOrEqual(2);
      expect(new Set(out.map(({ n }) => serverOf(n))).size).toBe(out.length);
    }
  });

  it('a server that never answers holds the others’ rows 3 s, goes last, and is named', async () => {
    const { t, channels, lists } = await setup(THREE);
    const group = await lists();
    t.transport.pace = (n) => (n === 1 ? 'never' : 0);
    const visit = channels.open(group);
    await passing(t, overtakeAfterMs - 200);
    expect(visit.state.get()).toEqual({ s: 'loading' });
    await passing(t, 1_000);
    const others = PLAN.filter((row) => !row.startsWith('1:'));
    expect(rowsNow(t, visit)).toEqual(others);
    expect(readyIn(visit).reading).toEqual({ read: 6, lists: 9, rest: 'coming' });
    await passing(t, lastAnswerMs);
    // It had its two chances: its other lists are looked for in the cache, and not waited for.
    expect(asked(t).filter((one) => one.startsWith('1:'))).toEqual(['1:1', '1:1', '1:2', '1:3']);
    expect(readyIn(visit).reading).toEqual({ read: 6, lists: 9, rest: 'none' });
    expect(notesIn(t, readyIn(visit))).toEqual(['1:PROVIDER_UNREACHABLE']);

    t.transport.pace = () => 0;
    visit.retry();
    await passing(t, 1_000);
    expect(rowsNow(t, visit)).toEqual([...others, ...PLAN.filter((row) => row.startsWith('1:'))]);
    expect(readyIn(visit)).toMatchObject({ notes: [], reading: { read: 9, rest: 'none' } });
  });

  it('22 accounts, 19 that never answer: the rows of the others are there within 9 s', async () => {
    const accounts = Array.from({ length: 22 }, (_, at) => at + 1);
    const { t, channels, lists } = await setup(
      Object.fromEntries(accounts.map((n) => [n, panelOf(n)])),
    );
    await lists();
    const group = await lists();
    const alive = [1, 21, 22];
    t.transport.pace = (n) => (alive.includes(n) ? 0 : 'never');
    t.clear();
    const visit = channels.open(group);
    await passing(t, 7_500);
    const askedOf = new Set(asked(t).map((one) => Number(one.split(':')[0])));
    expect(alive.every((n) => askedOf.has(n))).toBe(true);
    await passing(t, 1_500);
    const from = new Set(
      rowsNow(t, visit).flatMap((row) => row.split(' ').map((copy) => Number(copy.split(':')[0]))),
    );
    expect([...from].sort((a, b) => a - b)).toEqual(alive);
  });

  it('one that answers last adds its rows at the end', async () => {
    const { t, channels, lists } = await setup(THREE);
    const group = await lists();
    t.transport.pace = (n) => (n === 1 ? 5_000 : 0);
    const visit = channels.open(group);
    await passing(t, 20_000);
    expect(rowsNow(t, visit).slice(0, 6)).toEqual(PLAN.filter((row) => !row.startsWith('1:')));
    expect(readyIn(visit).reading).toEqual({ read: 9, lists: 9, rest: 'none' });
    // Too slow for the first wait once: it has the longer one from then on.
    expect(asked(t).filter((one) => one.startsWith('1:'))).toEqual(['1:1', '1:1', '1:2', '1:3']);
  });

  it('nobody answers: it has failed, and Try again asks again', async () => {
    const { t, channels, lists } = await setup({ 1: panelOf(1) });
    const group = await lists();
    t.transport.pace = () => 'never';
    const visit = channels.open(group);
    await passing(t, overtakeAfterMs + lastAnswerMs + 500);
    expect(visit.state.get()).toMatchObject({ s: 'failed', accountId: t.id(1) });
    t.transport.pace = () => 0;
    visit.retry();
    expect(visit.state.get()).toEqual({ s: 'loading' });
    await passing(t, 1_000);
    expect(readyIn(visit).rows).toHaveLength(3);
  });

  it('a list that didn’t come is asked for again when the entry is opened again', async () => {
    const { t, channels, lists } = await setup({ 1: panelOf(1), 2: panelOf(2) });
    const group = await lists();
    t.transport.pace = (n) => (n === 2 ? 'never' : 0);
    const visit = channels.open(group);
    await passing(t, overtakeAfterMs + lastAnswerMs + 1_000);
    expect(notesIn(t, readyIn(visit))).toEqual(['2:PROVIDER_UNREACHABLE']);
    visit.close();
    t.transport.pace = () => 0;
    t.clear();
    const again = channels.open(group);
    await passing(t, 1_000);
    expect(readyIn(again)).toMatchObject({
      reading: { read: 6, lists: 6, rest: 'none' },
      notes: [],
    });
    // Those that had come aren't.
    expect(asked(t)).toEqual(['2:1', '2:2', '2:3']);
  });

  it('R6 it stops when the entry is left or a channel starts, and goes on where it was', async () => {
    const { t, channels, lists, playback } = await setup({ 1: panelOf(1, 5) });
    const group = await lists();
    t.transport.pace = () => 500;
    const visit = channels.open(group);
    await passing(t, 700);
    expect(asked(t)).toEqual(['1:1', '1:2']);
    playback.set({ s: 'starting' });
    await passing(t, 3_000);
    expect(t.transport.requests.slice(-1)[0]).toMatchObject({
      call: 'get_live_streams:2',
      aborted: true,
    });
    expect(readyIn(visit).reading).toEqual({ read: 1, lists: 5, rest: 'paused' });
    playback.set({ s: 'idle' });
    await passing(t, 700);
    expect(readyIn(visit).reading).toMatchObject({ read: 2, rest: 'coming' });

    visit.close();
    await passing(t, 3_000);
    const before = asked(t).length;
    expect(t.transport.requests.slice(-1)[0]).toMatchObject({ aborted: true });
    const again = channels.open(group);
    // What was read is there at once.
    expect(readyIn(again).rows).toHaveLength(2);
    await passing(t, 3_000);
    expect(asked(t).slice(before)).toEqual(['1:3', '1:4', '1:5']);
    expect(rowsNow(t, again)).toEqual(['1:1001', '1:1002', '1:1003', '1:1004', '1:1005']);
  });

  it('R6a opened while something plays: the first list of each server, no more by itself', async () => {
    const { t, channels, lists, playback } = await setup(THREE);
    const group = await lists();
    playback.set({ s: 'playing' });
    const visit = channels.open(group);
    await passing(t, 3_000);
    expect(asked(t)).toEqual(['1:1', '2:1', '3:1']);
    expect(rowsNow(t, visit)).toEqual(PLAN.slice(0, 3));
    expect(readyIn(visit).reading).toEqual({ read: 3, lists: 9, rest: 'paused' });
    playback.set({ s: 'idle' });
    await passing(t, 1_000);
    expect(rowsNow(t, visit)).toEqual(PLAN);
  });

  it('R7 a row that is on screen never moves: a later list adds rows at the end, or a source', async () => {
    const { t, channels, lists } = await setup({
      1: LISTS,
      2: { 'FR | SPORT': ['Mossgate', 'Brindlemere HD', 'Larkhollow'] },
    });
    const group = await lists();
    t.transport.pace = () => 300;
    const visit = channels.open(group);
    const drawn: (readonly string[])[] = [];
    visit.state.subscribe((state) => {
      if (state.s === 'ready') drawn.push(state.rows.map(({ key }) => key));
    });
    await passing(t, 3_000);
    expect(drawn.length).toBeGreaterThan(1);
    for (const [at, keys] of drawn.entries()) {
      expect(drawn[at + 1]?.slice(0, keys.length) ?? keys).toEqual(keys);
    }
    expect(rowsNow(t, visit)).toEqual(['1:101 2:103', '1:102 2:102', '2:101', '1:201']);
  });

  it('R8 the zap list is the rows there were when the channel was chosen', async () => {
    const { t, channels, lists } = await setup(THREE);
    const group = await lists();
    t.transport.pace = () => 500;
    const visit = channels.open(group);
    await passing(t, 700);
    const { rows } = readyIn(visit);
    const chosen = rowsIn(t, { rows });
    await passing(t, 5_000);
    expect(readyIn(visit).rows.length).toBeGreaterThan(rows.length);
    expect(rowsIn(t, { rows })).toEqual(chosen);
    expect(zapEntriesOfRows(rows)).toHaveLength(chosen.length);
  });

  it('R9 a row of ornaments (`#### NAME ####`) is no channel: not shown, not in the zap list', async () => {
    const { t, channels, lists } = await setup({
      1: { 'FR | SPORT': ['#### LARKHOLLOW ####', 'Larkhollow', '-----------'] },
    });
    const visit = channels.open(await lists());
    await passing(t, 1_000);
    expect(namesOf(readyIn(visit).rows)).toEqual(['Larkhollow']);
    expect(zapEntriesOfRows(readyIn(visit).rows)).toHaveLength(1);
  });

  it('R10 past the bound nothing more is asked, and the state says `over`', async () => {
    const lists20 = Object.fromEntries(
      Array.from({ length: 6 }, (_, at) => [
        `FR | SPORT ${String(at + 1)}`,
        Array.from({ length: 20 }, (_x, i) => `Example ${String(at * 20 + i)}`),
      ]),
    );
    const { t, channels, lists } = await setup({ 1: lists20 }, { maxChannels: 50 });
    const visit = channels.open(await lists());
    await passing(t, 3_000);
    // The third one doesn't fit, and is left out whole.
    expect(asked(t)).toEqual(['1:1', '1:2', '1:3']);
    expect(readyIn(visit).rows).toHaveLength(40);
    expect(readyIn(visit).reading).toEqual({ read: 2, lists: 6, rest: 'over' });
  });

  it('the bound is reached while a server is slow: what has come doesn’t wait for what isn’t asked', async () => {
    const panel = (n: number): Panel =>
      Object.fromEntries(
        Array.from({ length: 4 }, (_, at) => [
          `FR | SPORT ${String(at + 1)}`,
          Array.from({ length: 20 }, (_x, i) => `Example ${String(n * 1_000 + at * 20 + i)}`),
        ]),
      );
    const { t, channels, lists } = await setup({ 1: panel(1), 2: panel(2) }, { maxChannels: 50 });
    const group = await lists();
    t.transport.pace = (n) => (n === 1 ? 900 : 0);
    const visit = channels.open(group);
    await passing(t, 3_000);
    expect(asked(t)).toEqual(['1:1', '2:1', '2:2', '2:3']);
    expect(readyIn(visit).rows).toHaveLength(40);
    expect(readyIn(visit).reading).toEqual({ read: 2, lists: 8, rest: 'over' });
  });

  it('a first list that is larger than the bound is there whole', async () => {
    const { t, channels, lists } = await setup({ 1: LISTS }, { maxChannels: 1 });
    const visit = channels.open(await lists());
    await passing(t, 1_000);
    expect(readyIn(visit)).toMatchObject({ reading: { read: 1, lists: 2, rest: 'over' } });
    expect(readyIn(visit).rows).toHaveLength(2);
  });

  it('R12 a country chosen: only its lists are asked', async () => {
    const { t, channels, rails } = await setup({
      1: { 'AR | EGYPT SPORT': ['Larkhollow'], 'AR | MOROCCO SPORT': ['Wickerdale'] },
      2: { 'AR | EGYPT SPORT': ['Mossgate'] },
    });
    const visit = rails.open('live/ar/sport');
    await passing(t, 1_000);
    const state = visit.state.get();
    if (state.s !== 'ready') throw new Error(state.s);
    const rows = entryOn(state.rail, 'live/ar/sport').narrowBy;
    const egypt = rows.find(({ by }) => by.by === 'country' && by.id === 'eg')?.lists;
    if (egypt == null) throw new Error('no row for the country');
    const read = channels.open(egypt);
    await passing(t, 1_000);
    expect(asked(t)).toEqual(['1:1', '2:1']);
    expect(rowsNow(t, read)).toEqual(['1:101', '2:101']);
  });
});

describe('what changes meanwhile', () => {
  it('a list that the device kept too long shows, and is asked for again in its server’s turn', async () => {
    const { t, panels, channels, lists } = await setup({ 1: LISTS });
    channels.open(await lists());
    await passing(t, 1_000);
    t.clock.advance(13 * HOUR);
    const group = await lists();
    panels[1] = { ...LISTS, 'FR | SPORT': ['Brindlemere', 'Ashcombe'] };
    t.transport.pace = () => 500;
    t.clear();
    const visit = channels.open(group);
    await passing(t, 100);
    expect(namesOf(readyIn(visit).rows)).toEqual(['Larkhollow', 'Brindlemere']);
    expect(asked(t)).toEqual(['1:1']);
    await passing(t, 2_000);
    expect(namesOf(readyIn(visit).rows)).toEqual(['Brindlemere', 'Ashcombe', 'Wickerdale']);
    // One at a time: nothing is asked behind.
    expect(asked(t)).toEqual(['1:1', '1:2']);
  });

  it('an old list is good enough when its server is down', async () => {
    const { t, channels, lists } = await setup({ 1: LISTS });
    channels.open(await lists());
    await passing(t, 1_000);
    t.clock.advance(13 * HOUR);
    const group = await lists();
    t.transport.pace = () => 'never';
    const visit = channels.open(group);
    await passing(t, overtakeAfterMs + 1_000);
    expect(namesOf(readyIn(visit).rows)).toEqual(['Larkhollow', 'Brindlemere', 'Wickerdale']);
    expect(readyIn(visit)).toMatchObject({ reading: { read: 2, rest: 'none' }, notes: [] });
  });

  it.each([
    ['fresh', 0],
    ['old', 13 * HOUR],
  ])('a silent server’s %s lists show when the device has them', async (_, age) => {
    const panel = { ...LISTS, 'FR | SPORT 4K': ['Thistlecombe'], 'FR | SPORT UHD': ['Fernley'] };
    const { t, channels, lists } = await setup({ 1: panel });
    const group = await lists();
    const [first, second, third, fourth] = group.members;
    if (!first || !second || !third || !fourth) throw new Error('four lists');
    // The device has the second and the fourth one only.
    channels.open({ ...group, key: 'live/fr/sport/some', members: [second, fourth] });
    await passing(t, 1_000);
    t.clock.advance(age);
    t.transport.pace = () => 'never';
    t.clear();
    const visit = channels.open(group);
    await passing(t, overtakeAfterMs + lastAnswerMs + 1_000);
    expect(namesOf(readyIn(visit).rows)).toEqual(['Wickerdale', 'Fernley']);
    expect(readyIn(visit).reading).toEqual({ read: 2, lists: 4, rest: 'none' });
    expect(notesIn(t, readyIn(visit))).toEqual(['1:PROVIDER_UNREACHABLE']);
    expect(asked(t)).toEqual(['1:1', '1:1', '1:3']);
  });

  it.each([
    ['', 5_000],
    [', at the bound too', 2],
  ])('an old first list is asked for again once nothing plays%s', async (_, maxChannels) => {
    const { t, panels, channels, lists, playback } = await setup({ 1: LISTS }, { maxChannels });
    channels.open(await lists());
    await passing(t, 1_000);
    t.clock.advance(13 * HOUR);
    const group = await lists();
    panels[1] = { ...LISTS, 'FR | SPORT': ['Brindlemere', 'Ashcombe'] };
    t.transport.pace = () => 500;
    t.clear();
    const visit = channels.open(group);
    await passing(t, 200);
    playback.set({ s: 'starting' });
    await passing(t, 3_000);
    // The old channels stay, and nothing is asked beside the picture.
    expect(namesOf(readyIn(visit).rows)).toEqual(['Larkhollow', 'Brindlemere']);
    expect(asked(t)).toEqual(['1:1']);
    expect(t.transport.requests.slice(-1)[0]).toMatchObject({ aborted: true });
    playback.set({ s: 'idle' });
    await passing(t, 3_000);
    expect(asked(t).slice(0, 2)).toEqual(['1:1', '1:1']);
    expect(asked(t).filter((one) => one === '1:1')).toHaveLength(2);
    expect(namesOf(readyIn(visit).rows).slice(0, 2)).toEqual(['Brindlemere', 'Ashcombe']);
  });

  it('an account that answers late adds its lists, and one that is hidden leaves', async () => {
    const { t, channels, lists } = await setup({ 1: LISTS, 2: { 'FR | SPORT': ['Mossgate'] } });
    const group = await lists();
    const visit = channels.open({
      ...group,
      members: group.members.filter(({ accountId }) => accountId === t.id(1)),
    });
    await passing(t, 1_000);
    expect(rowsNow(t, visit)).toEqual(['1:101', '1:102', '1:201']);
    visit.update(group);
    await passing(t, 1_000);
    expect(rowsNow(t, visit)).toEqual(['1:101', '1:102', '1:201', '2:101']);
    const [hidden] = group.members;
    visit.update({ ...group, members: group.members.filter((one) => one !== hidden) });
    await passing(t, 1_000);
    expect(rowsNow(t, visit)).toEqual(['1:201', '2:101']);
    expect(readyIn(visit).reading).toEqual({ read: 2, lists: 2, rest: 'none' });
  });

  it('a twin stays when its neighbour’s list is hidden', async () => {
    const { t, channels, lists } = await setup({ 1: LISTS, 2: LISTS }, { servers: { 2: 1 } });
    const group = await lists();
    const visit = channels.open(group);
    await passing(t, 1_000);
    t.clear();
    visit.update({
      ...group,
      members: group.members.filter(({ accountId }) => accountId === t.id(2)),
    });
    await passing(t, 1_000);
    expect(rowsNow(t, visit)).toEqual(['2:101', '2:102', '2:201']);
    expect(asked(t)).toEqual([]);
  });

  it('a channel that its provider marks as adult is there only while its library shows them', async () => {
    const night = { id: '103', name: 'Example Night', adult: true };
    const { t, channels, lists } = await setup({ 1: { 'FR | SPORT': ['Larkhollow', night] } });
    const visit = channels.open(await lists());
    await passing(t, 1_000);
    expect(namesOf(readyIn(visit).rows)).toEqual(['Larkhollow']);
    t.clear();
    await t.choices.of(t.key(1)).setShowAdult(true);
    await passing(t, 1_000);
    expect(namesOf(readyIn(visit).rows)).toEqual(['Larkhollow', 'Example Night']);
    expect(asked(t)).toEqual([]);
  });

  it.each([
    ['off', true, ['Larkhollow', 'Example Night'], ['Larkhollow']],
    ['on', false, ['Larkhollow'], ['Larkhollow', 'Example Night']],
  ])('adult titles turned %s while the entry is closed', async (_, before, first, then) => {
    const night = { id: '103', name: 'Example Night', adult: true };
    const { t, channels, lists } = await setup({ 1: { 'FR | SPORT': ['Larkhollow', night] } });
    await t.choices.of(t.key(1)).setShowAdult(before);
    const group = await lists();
    const visit = channels.open(group);
    await passing(t, 1_000);
    expect(namesOf(readyIn(visit).rows)).toEqual(first);
    visit.close();
    t.clear();
    await t.choices.of(t.key(1)).setShowAdult(!before);
    await passing(t, 1_000);
    const again = channels.open(group);
    const seen = [namesNow(again)];
    again.state.subscribe(() => seen.push(namesNow(again)));
    await passing(t, 1_000);
    expect(namesOf(readyIn(again).rows)).toEqual(then);
    // Turned off, not one state has the titles that were there: it is loading until the rows are made.
    expect(seen[0]).toBe(before ? 'loading' : first.join());
    expect(seen.join().includes('Example Night')).toBe(!before);
    expect(asked(t)).toEqual([]);
  });

  it('adult titles turned off after a close cut the rows that were made again', async () => {
    const large = Array.from({ length: 400 }, (_, at) => ({
      id: String(1_000 + at),
      name: `Example ${String(at)}`,
      adult: at % 2 === 1,
    }));
    const { t, channels, lists } = await setup({
      1: { 'FR | SPORT': large, 'FR | SPORT HD': ['Wickerdale'] },
    });
    await t.choices.of(t.key(1)).setShowAdult(true);
    const group = await lists();
    const less = { ...group, members: group.members.slice(0, 1) };
    const visit = channels.open(group);
    await passing(t, 3_000);
    expect(readyIn(visit).rows).toHaveLength(401);
    visit.update(less);
    for (let i = 0; i < 3; i += 1) {
      t.clock.advance(1);
      await flush();
    }
    visit.close();
    expect(readyIn(visit).rows).toHaveLength(401);
    await t.choices.of(t.key(1)).setShowAdult(false);
    await passing(t, 1_000);
    const again = channels.open(less);
    expect(again.state.get()).toEqual({ s: 'loading' });
    await passing(t, 3_000);
    expect(readyIn(again).rows).toHaveLength(200);
  });

  it.each([
    ['the rows were whole', false],
    ['a close cut the rows that were made again', true],
  ])(
    'adult titles turned off, then another account in use, while the entry is closed: %s',
    async (_, isCut) => {
      const large = Array.from({ length: 400 }, (_x, at) => ({
        id: String(1_000 + at),
        name: `Example ${String(at)}`,
        adult: at % 2 === 1,
      }));
      const { t, channels, lists } = await setup({
        1: { 'FR | SPORT': large, 'FR | SPORT HD': ['Wickerdale'] },
        2: { 'FR | INFOS': ['Example News'] },
      });
      await t.choices.of(t.key(1)).setShowAdult(true);
      const group = await lists();
      const visit = channels.open(group);
      await passing(t, 3_000);
      expect(readyIn(visit).rows).toHaveLength(401);
      if (!isCut) visit.close();
      await t.choices.of(t.key(1)).setShowAdult(false);
      for (let i = 0; isCut && i < 3; i += 1) {
        t.clock.advance(1);
        await flush();
      }
      visit.close();
      // Turned off while it was open, it doesn't show; its remake was cut.
      expect(visit.state.get().s).toBe(isCut ? 'loading' : 'ready');
      t.use(2);
      // Its library has another service, which hasn't read the choices.
      expect(t.choices.of(t.key(1)).state.get().loaded).toBe(false);
      const again = channels.open(group);
      const seen = [again.state.get()];
      again.state.subscribe((state) => seen.push(state));
      await passing(t, 3_000);
      expect(seen[0]).toEqual({ s: 'loading' });
      const isAdult = ({ sources }: GroupedChannel): boolean =>
        sources.some(({ item }) => item.adult === true);
      expect(seen.some((state) => state.s === 'ready' && state.rows.some(isAdult))).toBe(false);
      expect(readyIn(again).rows).toHaveLength(201);
    },
  );

  /** Three lists, of which some channels are adult, and each takes 1.5 s. */
  async function leftEarly() {
    const channelsOf = (list: number): Channel[] =>
      Array.from({ length: 60 }, (_, at) => ({
        id: String(list * 1_000 + at),
        name: `Example ${String(list * 1_000 + at)}`,
        adult: at % 2 === 1,
      }));
    const s = await setup({
      1: {
        'FR | SPORT': channelsOf(1),
        'FR | SPORT HD': channelsOf(2),
        'FR | FOOT': channelsOf(3),
      },
      2: { 'FR | INFOS': ['Example News'] },
    });
    await s.t.choices.of(s.t.key(1)).setShowAdult(true);
    const group = await s.lists();
    s.t.transport.pace = () => 1_500;
    const visit = s.channels.open(group);
    await passing(s.t, 2_500);
    expect(readyIn(visit).reading).toMatchObject({ read: 1, lists: 3 });
    visit.close();
    return { ...s, group };
  }

  it.each([
    ['', false],
    [', then another account in use', true],
  ])(
    'adult titles turned off after an entry was left with lists to come%s',
    async (_, isSwitched) => {
      const { t, channels, group } = await leftEarly();
      await t.choices.of(t.key(1)).setShowAdult(false);
      if (isSwitched) t.use(2);
      const visit = channels.open(group);
      expect(visit.state.get()).toEqual({ s: 'loading' });
      await passing(t, 6_000);
      expect(readyIn(visit).rows).toHaveLength(90);
    },
  );

  it('adult titles turned off while the entry is open leave at once', async () => {
    const { t, channels, group } = await leftEarly();
    const visit = channels.open(group);
    expect(readyIn(visit).rows).toHaveLength(60);
    await t.choices.of(t.key(1)).setShowAdult(false);
    expect(visit.state.get()).toEqual({ s: 'loading' });
    await passing(t, 6_000);
    expect(readyIn(visit).rows).toHaveLength(90);
  });

  it('opened a second time while the choices are being read, it shows once they are', async () => {
    const { t, channels, group } = await leftEarly();
    t.use(2);
    const first = channels.open(group);
    const second = channels.open(group);
    first.close();
    expect(second.state.get()).toEqual({ s: 'loading' });
    await passing(t, 100);
    expect(readyIn(second).rows).toHaveLength(60);
  });

  it('whatever happens in whatever order: no adult title while they are off or unknown, and it always shows in the end', async () => {
    const wrong: string[] = [];
    for (let seed = 1; seed <= 60; seed += 1) {
      const random = randomOf(seed);
      const upTo = (n: number): number => Math.floor(random() * n);
      const channelsOf = (n: number, list: number): Channel[] =>
        Array.from({ length: 5 + upTo(120) }, (_, at) => ({
          id: String(n * 100_000 + list * 1_000 + at),
          name: `Example ${String(n * 100_000 + list * 1_000 + at)}`,
          adult: at % 3 === 1,
        }));
      const panelOf = (n: number): Panel => ({
        'FR | SPORT': channelsOf(n, 1),
        'FR | SPORT HD': channelsOf(n, 2),
        'FR | FOOT': channelsOf(n, 3),
      });
      const s = await setup({ 1: panelOf(1), 2: panelOf(2) });
      const { t, channels } = s;
      const choicesOf = (n: number) => t.choices.of(t.key(n));
      for (const n of [1, 2]) if (upTo(2) === 0) await choicesOf(n).setShowAdult(true);
      const group = await s.lists();
      t.transport.pace = () => upTo(3) * 700;
      const events: string[] = [];
      const look = (state: SalonChannelsState): void => {
        if (state.s !== 'ready') return;
        for (const n of [1, 2]) {
          const { loaded, showAdult } = choicesOf(n).state.get();
          const isIn = state.rows.some(({ sources }) =>
            sources.some(({ accountId, item }) => accountId === t.id(n) && item.adult === true),
          );
          if (isIn && !(loaded && showAdult)) {
            wrong.push(
              `seed ${String(seed)}: adult titles of ${String(n)} after ${events.join(' ')}`,
            );
          }
        }
      };
      let members = group.members;
      let visit: SalonChannelsVisit | undefined;
      let stop: (() => void) | undefined;
      const open = (): void => {
        stop?.();
        visit = channels.open({ ...group, members });
        look(visit.state.get());
        stop = visit.state.subscribe(look);
      };
      const does: Readonly<Record<string, () => void>> = {
        open,
        leave: () => visit?.close(),
        use1: () => t.use(1),
        use2: () => t.use(2),
        adult1: () =>
          void choicesOf(1)
            .setShowAdult(upTo(2) === 0)
            .catch(() => undefined),
        adult2: () =>
          void choicesOf(2)
            .setShowAdult(upTo(2) === 0)
            .catch(() => undefined),
        lists: () => {
          members = upTo(2) === 0 ? group.members : group.members.filter(() => upTo(4) > 0);
        },
        play: () => s.playback.set({ s: 'playing' }),
        idle: () => s.playback.set({ s: 'idle' }),
      };
      for (let step = 0; step < 40; step += 1) {
        const what = Object.keys(does)[upTo(Object.keys(does).length)] ?? '';
        events.push(what);
        does[what]?.();
        const wait = upTo(5);
        if (wait === 1) await Promise.resolve();
        if (wait === 2) await flush();
        if (wait === 3) {
          t.clock.advance(1);
          await flush();
        }
        if (wait === 4) await passing(t, upTo(20) * 100);
      }
      s.playback.set({ s: 'idle' });
      open();
      await passing(t, 20_000);
      const ids = visit?.state.get();
      const expected = members.flatMap(({ accountId, category }) => {
        const n = t.number(accountId);
        const { showAdult } = choicesOf(n).state.get();
        return (s.panels[n]?.[category.name] ?? []).flatMap((one) =>
          typeof one === 'string' || (one.adult === true && !showAdult) ? [] : [one.id],
        );
      });
      const shown =
        ids?.s === 'ready'
          ? ids.rows.flatMap(({ sources }) => sources.map(({ item }) => item.id))
          : [];
      if (members.length > 0 && [...shown].sort().join() !== [...expected].sort().join()) {
        wrong.push(
          `seed ${String(seed)}: ${ids?.s ?? ''}, ${String(shown.length)} of ${String(expected.length)} after ${events.join(' ')}`,
        );
      }
      stop?.();
      current?.close();
      current = undefined;
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it('another account in use, and adult titles still on: the rows show once the choices are read', async () => {
    const night = { id: '103', name: 'Example Night', adult: true };
    const { t, channels, lists } = await setup({
      1: { 'FR | SPORT': ['Larkhollow', night] },
      2: { 'FR | INFOS': ['Example News'] },
    });
    await t.choices.of(t.key(1)).setShowAdult(true);
    const group = await lists();
    const visit = channels.open(group);
    await passing(t, 1_000);
    visit.close();
    t.use(2);
    t.clear();
    const again = channels.open(group);
    expect(again.state.get()).toEqual({ s: 'loading' });
    await flush();
    expect(namesOf(readyIn(again).rows)).toEqual(['Larkhollow', 'Example Night']);
    expect(asked(t)).toEqual([]);
  });

  it('a list that left the entry while it was closed isn’t in the first rows that show', async () => {
    const { t, channels, lists } = await setup({ 1: LISTS });
    const group = await lists();
    const visit = channels.open(group);
    await passing(t, 1_000);
    visit.close();
    const again = channels.open({ ...group, members: group.members.slice(1) });
    const seen = [namesNow(again)];
    again.state.subscribe(() => seen.push(namesNow(again)));
    await passing(t, 1_000);
    expect([...new Set(seen)]).toEqual(['loading', 'Wickerdale']);
  });

  /** An entry that was closed in the middle of joining its first list, of 400 channels. */
  async function cutInJoin(o: Parameters<typeof setup>[1] = {}, isAdult = false) {
    const large = Array.from({ length: 400 }, (_, at) => ({
      id: String(1_000 + at),
      name: `Example ${String(at)}`,
      adult: isAdult && at % 2 === 1,
    }));
    const small = ['Wickerdale', 'Thistlecombe'];
    const s = await setup({ 1: { 'FR | SPORT': large, 'FR | SPORT HD': small } }, o);
    if (isAdult) await s.t.choices.of(s.t.key(1)).setShowAdult(true);
    const group = await s.lists();
    const visit = s.channels.open(group);
    for (let i = 0; i < 100 && visit.state.get().s !== 'ready'; i += 1) {
      s.t.clock.advance(1);
      await flush();
    }
    visit.close();
    const { rows, reading } = readyIn(visit);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThan(400);
    expect(reading.read).toBe(0);
    await passing(s.t, 1_000);
    return { ...s, group };
  }

  it('a list that is hidden after a close cut its join leaves nothing in the rows', async () => {
    const { t, channels, group } = await cutInJoin();
    const visit = channels.open({ ...group, members: group.members.slice(1) });
    await passing(t, 1_000);
    expect(namesOf(readyIn(visit).rows)).toEqual(['Wickerdale', 'Thistlecombe']);
    expect(readyIn(visit).reading).toEqual({ read: 1, lists: 1, rest: 'none' });
  });

  it('a join that a close cut goes on: the rows that were there stay, and each is there once', async () => {
    const { t, channels, group } = await cutInJoin();
    const visit = channels.open(group);
    const counts: number[] = [];
    visit.state.subscribe((state) => counts.push(state.s === 'ready' ? state.rows.length : 0));
    await passing(t, 3_000);
    expect(readyIn(visit).rows).toHaveLength(402);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    expect(counts[0] ?? 0).toBeGreaterThan(0);
  });

  it('adult titles turned off after a close cut the join', async () => {
    const { t, channels, group } = await cutInJoin({}, true);
    await t.choices.of(t.key(1)).setShowAdult(false);
    const visit = channels.open(group);
    await passing(t, 3_000);
    expect(readyIn(visit).rows).toHaveLength(202);
    expect(readyIn(visit).rows.some(({ sources: [{ item }] }) => item.adult === true)).toBe(false);
  });

  it('a list whose join was cut and that is past the bound now leaves nothing', async () => {
    const { t, channels, group } = await cutInJoin({ maxChannels: 401 });
    // The household has put the other list first.
    const visit = channels.open({ ...group, members: [...group.members].reverse() });
    await passing(t, 3_000);
    expect(namesOf(readyIn(visit).rows)).toEqual(['Wickerdale', 'Thistlecombe']);
    expect(readyIn(visit).reading).toEqual({ read: 1, lists: 2, rest: 'over' });
  });

  it('past the bound a list lets its neighbour go: with other channels since, it has its own', async () => {
    const panel = { ...LISTS, 'FR | SPORT HD': ['Wickerdale', 'Marrowfen'] };
    const { t, channels, lists, panels, replace } = await setup(
      { 1: panel, 2: panel },
      { servers: { 2: 1 }, maxChannels: 3 },
    );
    const group = await lists();
    const visit = channels.open(group);
    await passing(t, 1_000);
    expect(readyIn(visit).reading).toEqual({ read: 2, lists: 4, rest: 'over' });
    // Another login, with other channels; and the household hides the first list of both.
    replace(2);
    panels[2] = { ...panel, 'FR | SPORT HD': ['Thistlecombe'] };
    const members = group.members.filter(({ category }) => category.name === 'FR | SPORT HD');
    visit.update({ ...group, members });
    await passing(t, 1_000);
    expect(namesOf(readyIn(visit).rows)).toEqual(['Wickerdale', 'Marrowfen', 'Thistlecombe']);
  });

  it('a list that is too large is left out, for its twins too, and the others are read', async () => {
    const { t, channels, lists } = await setup({ 1: LISTS, 2: LISTS }, { servers: { 2: 1 } });
    const group = await lists();
    t.transport.tooLarge.add('1:1');
    const visit = channels.open(group);
    await passing(t, 1_000);
    expect(asked(t)).toEqual(['1:1', '1:2', '2:2']);
    expect(rowsNow(t, visit)).toEqual(['1:201 2:201']);
    expect(notesIn(t, readyIn(visit))).toEqual(['1:CATEGORY_TOO_LARGE', '2:CATEGORY_TOO_LARGE']);
  });

  it('logs counts and codes, and no name', async () => {
    const { t, channels, lists } = await setup({ 1: LISTS });
    channels.open(await lists());
    await passing(t, 1_000);
    const logged = JSON.stringify(t.log.lines);
    expect(logged).toContain('an entry is read');
    expect(logged).not.toMatch(/SPORT|Larkhollow|provider\.example/);
  });
});
