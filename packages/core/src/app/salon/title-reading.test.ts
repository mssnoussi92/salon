// The films and series of an entry of Salon's own list, without an index (US-72 PR 3b; ADR-0024 §5.5),
// over the real data runtime behind the in-process RPC, the pool, the accounts' turns, each library's
// choices and Salon's rails (../sources/grouped-live.test-support.ts). What every entry has in common
// is in ./live-reading.test.ts. Invented names and placeholders only.
import { afterEach, describe, expect, it } from 'vitest';
import { flush } from '../../data/catalogue.test-support.ts';
import { createCategoryReader, type SalonCategoryId } from '../../domain/index.ts';
import { writable, type PlaybackState } from '../../ports/index.ts';
import { HOUR } from '../accounts/accounts.test-support.ts';
import { createSmartSetting } from '../smart/setting.ts';
import type { TitleCard } from '../sources/cards/types.ts';
import {
  notesIn,
  setupGrouped,
  type GroupedSetup,
  type TestGrouped,
} from '../sources/grouped-live.test-support.ts';
import type { CategoryGroup, TitleKind } from '../sources/types.ts';
import { createSalonChoices } from './choices.ts';
import { SALON_READING } from './limits.ts';
import { createSalonRails } from './rails.ts';
import { entryOn } from './salon.test-support.ts';
import { createSalonTitles, type SalonTitlesDeps } from './title-reading.ts';
import type { SalonTitlesState, SalonTitlesVisit } from './types.ts';

const { aheadCards, overtakeAfterMs, lastAnswerMs } = SALON_READING;
const ACTION: SalonCategoryId = 'movie/fr/action';

/** A title: its name, and its ID when it isn't by its place. */
type Title = string | { readonly id: string; readonly name: string; readonly adult?: boolean };
/** An account's lists by name, in order. The list `n` has the ID `n`, its titles `n001`, `n002`… */
type Panel = Readonly<Record<string, readonly Title[]>>;

/** `count` films that nobody else has, from the number `from`. */
const films = (from: number, count: number): Title[] =>
  Array.from({ length: count }, (_, at) => ({
    id: String(from + at),
    name: `Example ${String(from + at)} (2021)`,
  }));

/** Account `n`'s: `lists` lists of `count` films each, none of them in another list. */
const panelOf = (n: number, lists: number, count: number): Panel =>
  Object.fromEntries(
    Array.from({ length: lists }, (_, at) => [
      `FR | ACTION ${String(at + 1)}`,
      films(n * 100_000 + (at + 1) * 1_000, count),
    ]),
  );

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
  o: Omit<GroupedSetup, 'answer' | 'limits'> & Partial<Pick<SalonTitlesDeps, 'maxCopies'>> = {},
) {
  const now: Record<number, Panel> = { ...panels };
  const { maxCopies = 10_000, ...rest } = o;
  const t = await setupGrouped({
    accounts: Object.keys(panels).map(Number),
    tagger: createCategoryReader(),
    ...rest,
    answer: (n, action, params) => {
      const panel = Object.entries(now[n] ?? {});
      if (action === 'get_vod_categories' || action === 'get_series_categories') {
        return panel.map(([category_name], at) => ({
          category_id: String(at + 1),
          category_name,
          parent_id: 0,
        }));
      }
      if (action !== 'get_vod_streams' && action !== 'get_series') return [];
      const list = Number(params['category_id']);
      return (panel[list - 1]?.[1] ?? []).map((one, at) => {
        const { id, name, adult } =
          typeof one === 'string' ? { id: String(list * 1_000 + at + 1), name: one } : one;
        const is_adult = adult === true ? '1' : '0';
        return { stream_id: Number(id), series_id: Number(id), name, num: at + 1, is_adult };
      });
    },
  });
  const setting = createSmartSetting({ db: t.library.db, clock: t.clock, log: t.library.log });
  const railsOf = (kind: TitleKind) =>
    createSalonRails(kind, {
      ...t.deps,
      choices: createSalonChoices(setting),
      year: () => 2026,
    });
  const rails = { movie: railsOf('movie'), series: railsOf('series') };
  const playback = writable<Pick<PlaybackState, 's'>>({ s: 'idle' });
  const together = writable(true);
  const titles = createSalonTitles({
    ...t.deps,
    rails,
    playback,
    view: { together },
    maxCopies,
    replacedSince: () => false,
  });
  current = {
    t,
    close: () => {
      titles.forget();
      rails.movie.dispose();
      rails.series.dispose();
      t.close();
    },
  };
  /** The entry's lists, as the rail that is opened now has them. */
  async function lists(id: SalonCategoryId = ACTION): Promise<CategoryGroup> {
    const visit = rails[id.startsWith('movie') ? 'movie' : 'series'].open(id);
    await passing(t, 1_000);
    const state = visit.state.get();
    visit.close();
    if (state.s !== 'ready') throw new Error(`the rail is ${state.s}`);
    const { lists: found } = entryOn(state.rail, id);
    if (found === null) throw new Error(`${id} has no list`);
    return found;
  }
  return { t, panels: now, playback, together, titles, lists };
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
    .filter(({ call }) => /^get_(vod_streams|series):/.test(call))
    .map(({ n, call }) => `${String(n)}:${call.split(':')[1] ?? ''}`);

function readyIn(visit: SalonTitlesVisit) {
  const state = visit.state.get();
  if (state.s !== 'ready') throw new Error(`the entry is ${state.s}`);
  return state;
}
const keysOf = (rows: readonly TitleCard[]): string[] => rows.map(({ key }) => key);
const namesOf = (rows: readonly TitleCard[]): string[] =>
  rows.map(({ sources: [{ item }] }) => item.name);
/** Each card as `<n>:<id> …`, its copies in order. */
const cardsNow = (t: TestGrouped, visit: SalonTitlesVisit): string[] =>
  readyIn(visit).rows.map(({ sources }) =>
    sources.map(({ accountId, item }) => `${String(t.number(accountId))}:${item.id}`).join(' '),
  );

/** Every state of an entry, from now. */
function watch(visit: SalonTitlesVisit): SalonTitlesState[] {
  const seen = [visit.state.get()];
  visit.state.subscribe((state) => seen.push(state));
  return seen;
}

/** The first drawing whose cards aren't at the head of the next one's, in the same order. */
function moved(seen: readonly SalonTitlesState[]): string | undefined {
  const drawn = seen.flatMap((state) => (state.s === 'ready' ? [state.rows] : []));
  for (const [at, rows] of drawn.entries()) {
    const next = drawn[at + 1];
    if (next === undefined) continue;
    const is = (cards: readonly TitleCard[]): string =>
      cards.map(({ key, sources: [first] }) => `${key} ${first.itemKey}`).join('\n');
    if (is(next.slice(0, rows.length)) !== is(rows)) return `drawing ${String(at + 1)}`;
  }
  return undefined;
}

describe('the next list, near the end of what is shown', () => {
  it('R11 films without an index: the next list is asked 40 cards before the end, not before', async () => {
    const { t, titles, lists } = await setup({ 1: panelOf(1, 3, 100) });
    const visit = titles.open('movie', await lists());
    await passing(t, 5_000);
    // One list is more than a screen and what is kept ready after it.
    expect(asked(t)).toEqual(['1:1']);
    expect(readyIn(visit).rows).toHaveLength(100);
    expect(readyIn(visit).reading).toEqual({ read: 1, lists: 3, rest: 'below' });

    visit.hold(100 - aheadCards);
    await passing(t, 5_000);
    expect(asked(t)).toEqual(['1:1']);
    visit.hold(100 - aheadCards + 1);
    await flush();
    expect(asked(t)).toEqual(['1:1', '1:2']);
    await passing(t, 5_000);
    expect(readyIn(visit).reading).toEqual({ read: 2, lists: 3, rest: 'below' });

    // A long way at once, as a grid that finds its place again.
    visit.hold(250);
    await passing(t, 5_000);
    expect(readyIn(visit).reading).toEqual({ read: 3, lists: 3, rest: 'none' });
    expect(readyIn(visit).rows).toHaveLength(300);
  });

  it('lists that add no card don’t end it: the next one is asked until there are enough', async () => {
    const { t, titles, lists } = await setup({
      1: {
        'FR | ACTION 1': films(1_000, 10),
        'FR | ACTION 2': [],
        'FR | ACTION 3': films(1_000, 10),
        'FR | ACTION 4': films(4_000, 60),
        'FR | ACTION 5': films(5_000, 60),
      },
    });
    const visit = titles.open('movie', await lists());
    await passing(t, 2_000);
    expect(asked(t)).toEqual(['1:1', '1:2', '1:3', '1:4']);
    expect(readyIn(visit).rows).toHaveLength(70);
  });

  it('one list at a time, however many servers there are', async () => {
    const { t, titles, lists } = await setup({
      1: panelOf(1, 2, 10),
      2: panelOf(2, 2, 10),
      3: panelOf(3, 2, 10),
    });
    const group = await lists();
    t.transport.pace = () => 500;
    const visit = titles.open('movie', group);
    const seen = watch(visit);
    await passing(t, 6_000);
    const all = t.transport.requests.filter(({ call }) => call.startsWith('get_vod_streams'));
    expect(asked(t)).toEqual(['1:1', '2:1', '3:1', '1:2']);
    for (const [at, { from }] of all.entries()) {
      expect(from).toBeGreaterThanOrEqual(all[at - 1]?.to ?? 0);
    }
    expect(moved(seen)).toBeUndefined();
  });

  it('while something plays no more is asked, and what was near the end is asked after it', async () => {
    const { t, titles, lists, playback } = await setup({ 1: panelOf(1, 3, 100) });
    const group = await lists();
    t.transport.pace = () => 500;
    const visit = titles.open('movie', group);
    await passing(t, 1_000);
    visit.hold(90);
    await passing(t, 200);
    playback.set({ s: 'starting' });
    await passing(t, 3_000);
    expect(t.transport.requests.slice(-1)[0]).toMatchObject({
      call: 'get_vod_streams:2',
      aborted: true,
    });
    expect(readyIn(visit).reading).toEqual({ read: 1, lists: 3, rest: 'paused' });
    playback.set({ s: 'idle' });
    await passing(t, 1_000);
    expect(readyIn(visit).reading).toEqual({ read: 2, lists: 3, rest: 'below' });
  });

  it('left and opened again, it is there at once with nothing asked, and goes on where it was', async () => {
    const { t, titles, lists } = await setup({ 1: panelOf(1, 3, 100) });
    const group = await lists();
    const visit = titles.open('movie', group);
    await passing(t, 1_000);
    visit.hold(90);
    await passing(t, 1_000);
    const before = readyIn(visit).rows;
    visit.close();
    t.clear();
    visit.hold(200);
    const again = titles.open('movie', group);
    expect(readyIn(again).rows).toEqual(before);
    await passing(t, 1_000);
    expect(asked(t)).toEqual([]);
    again.hold(180);
    await passing(t, 1_000);
    expect(asked(t)).toEqual(['1:3']);
  });

  it('past the bound nothing more is asked, and the state says `over`', async () => {
    const { t, titles, lists } = await setup({ 1: panelOf(1, 5, 60) }, { maxCopies: 150 });
    const visit = titles.open('movie', await lists());
    visit.hold(1_000);
    await passing(t, 3_000);
    expect(asked(t)).toEqual(['1:1', '1:2', '1:3']);
    expect(readyIn(visit).rows).toHaveLength(120);
    expect(readyIn(visit).reading).toEqual({ read: 2, lists: 5, rest: 'over' });
  });

  it('one entry in all: a series’ lets the films go', async () => {
    const { t, titles, lists } = await setup({ 1: panelOf(1, 2, 50) });
    const group = await lists();
    const visit = titles.open('movie', group);
    await passing(t, 1_000);
    const series = titles.open('series', await lists('series/fr/action'));
    await passing(t, 1_000);
    expect(readyIn(series).rows[0]?.sources[0].item.kind).toBe('series');
    visit.hold(50);
    await passing(t, 1_000);
    expect(asked(t)).toEqual(['1:1', '1:1']);
    expect(titles.open('movie', group).state.get()).toEqual({ s: 'loading' });
  });
});

describe('one card for each title', () => {
  it('whichever accounts and lists have it; the first copy stays the one that shows', async () => {
    const { t, titles, lists } = await setup({
      1: {
        'FR | ACTION': ['Larkhollow (2021)', 'Brindlemere (2019)'],
        'FR | ACTION HD': ['Larkhollow 2021 4K', 'Wickerdale (2020)'],
      },
      2: { 'FR | ACTION': ['Mossgate (2018)', 'FR - Brindlemere 2019 FHD'] },
    });
    const visit = titles.open('movie', await lists());
    const seen = watch(visit);
    await passing(t, 2_000);
    expect(cardsNow(t, visit)).toEqual(['1:1001 1:2001', '1:1002 2:1002', '2:1001', '1:2002']);
    expect(moved(seen)).toBeUndefined();
  });

  it('its copies are those of the grids: the star, the minute and the page go by the same keys', async () => {
    const { t, titles, lists } = await setup({ 1: { 'FR | ACTION': ['Larkhollow (2021)'] } });
    const group = await lists();
    const [member] = group.members;
    if (member === undefined) throw new Error('no list');
    const visit = titles.open('movie', group);
    await passing(t, 1_000);
    const [given] = await t.titles.movie.items(member);
    expect(readyIn(visit).rows[0]?.sources).toEqual([
      {
        accountId: t.id(1),
        libraryKey: t.key(1),
        item: given,
        itemKey: `${t.key(1)}|movie|1001`,
        langHint: member.category.langTags,
      },
    ]);
  });

  it('without a year: joined when each account has one list, on cards of their own else', async () => {
    const one = await setup({
      1: { 'FR | ACTION': ['Larkhollow'] },
      2: { 'FR | ACTION': ['Larkhollow HD'] },
    });
    const visit = one.titles.open('movie', await one.lists());
    await passing(one.t, 1_000);
    expect(cardsNow(one.t, visit)).toEqual(['1:1001 2:1001']);
    current?.close();

    // Its second list has another film of that title: nobody could know when the first one was read.
    const two = await setup({
      1: { 'FR | ACTION': ['Larkhollow'], 'FR | ACTION HD': ['Larkhollow'] },
      2: { 'FR | ACTION': ['Larkhollow HD'] },
    });
    const other = two.titles.open('movie', await two.lists());
    await passing(two.t, 1_000);
    expect(cardsNow(two.t, other)).toEqual(['1:1001', '2:1001', '1:2001']);
  });

  it.each([
    ['gets a second list', 1, 2],
    ['has one left', 2, 1],
  ])(
    'without a year, an account %s: the cards are made again at the next opening',
    async (_, first, then) => {
      const { t, titles, lists } = await setup({
        1: { 'FR | ACTION': ['Larkhollow'], 'FR | ACTION HD': ['Larkhollow'] },
        2: { 'FR | ACTION': ['Larkhollow HD'] },
      });
      const group = await lists();
      const of = (n: number) => group.members.filter(({ accountId }) => accountId === t.id(n));
      const having = (count: number): CategoryGroup => ({
        ...group,
        members: [...of(1).slice(0, count), ...of(2)],
      });
      const cards = { 1: ['1:1001 2:1001'], 2: ['1:1001', '2:1001', '1:2001'] } as const;
      // The second list isn't read before it leaves: nothing else makes the cards again.
      t.transport.pace = (n) => (n === 1 && first === 2 ? 1_000 : 0);
      const visit = titles.open('movie', having(first));
      await passing(t, first === 2 ? 1_500 : 1_000);
      visit.hold(1);
      const seen = watch(visit);
      visit.update(having(then));
      t.transport.pace = () => 0;
      await passing(t, 1_000);
      // Under the person's eyes no card changes its place.
      expect(moved(seen)).toBeUndefined();
      visit.close();
      const again = titles.open('movie', having(then));
      await passing(t, 1_000);
      expect(cardsNow(t, again)).toEqual(cards[then as 1 | 2]);
    },
  );

  it('a later list shows once all of it is read: no card that goes on another one is seen alone', async () => {
    const some = Array.from({ length: 60 }, (_, at) => `Example ${String(at)}`);
    const more = Array.from({ length: 200 }, (_, at) => `Another ${String(at)}`);
    const { t, titles, lists, playback } = await setup({
      1: { 'FR | ACTION': some },
      2: { 'FR | ACTION': [...some, ...more] },
    });
    const visit = titles.open('movie', await lists());
    const seen = watch(visit);
    await passing(t, 500);
    visit.hold(60);
    // Something else draws the grid while the names are read.
    for (let i = 0; i < 20; i += 1) {
      playback.set({ s: i % 2 === 0 ? 'playing' : 'idle' });
      await passing(t, 100);
    }
    expect(moved(seen)).toBeUndefined();
    expect(readyIn(visit).rows).toHaveLength(260);
    const counts = seen.map((state) => (state.s === 'ready' ? state.rows.length : 0));
    expect([...new Set(counts)].filter((count) => count > 60)).toEqual([260]);
  });

  it('accounts with the same lists are asked once, each with its copy, without a year too', async () => {
    const panel = { 'FR | ACTION': ['Larkhollow', 'FHD'], 'FR | ACTION HD': ['Wickerdale'] };
    const { t, titles, lists } = await setup({ 1: panel, 2: panel }, { servers: { 2: 1 } });
    const visit = titles.open('movie', await lists());
    await passing(t, 1_000);
    expect(asked(t)).toEqual(['1:1', '2:1', '1:2']);
    expect(cardsNow(t, visit)).toEqual(['1:1001 2:1001', '1:1002 2:1002', '1:2001 2:2001']);
    expect(readyIn(visit).reading).toEqual({ read: 4, lists: 4, rest: 'none' });
  });

  it('two servers behind one kept library: the same IDs are other films', async () => {
    const { t, titles, lists } = await setup(
      {
        1: { 'FR | ACTION': ['Larkhollow (2021)'] },
        2: { 'FR | ACTION': ['Mossgate (2018)'] },
      },
      { sharing: { 2: 1 } },
    );
    const visit = titles.open('movie', await lists());
    await passing(t, 1_000);
    expect(t.key(1)).toBe(t.key(2));
    expect(namesOf(readyIn(visit).rows)).toEqual(['Larkhollow (2021)', 'Mossgate (2018)']);
  });

  it('one account alone or chosen: nothing is joined but one stream of two lists', async () => {
    const hd = { id: '1001', name: 'Larkhollow (2021)' };
    const { t, titles, lists, together } = await setup({
      1: { 'FR | ACTION': [hd, 'Larkhollow 2021 4K'], 'FR | ACTION HD': [hd] },
    });
    const group = await lists();
    together.set(false);
    const visit = titles.open('movie', group);
    await passing(t, 1_000);
    expect(cardsNow(t, visit)).toEqual(['1:1001', '1:1002']);
    together.set(true);
    visit.update(group);
    await passing(t, 1_000);
    expect(cardsNow(t, visit)).toEqual(['1:1001 1:1002']);
  });
});

describe('servers that are slow, or gone', () => {
  it('one that never answers holds the others 3 s, goes last, and is named', async () => {
    const { t, titles, lists } = await setup({ 1: panelOf(1, 2, 30), 2: panelOf(2, 2, 30) });
    const group = await lists();
    t.transport.pace = (n) => (n === 1 ? 'never' : 0);
    const visit = titles.open('movie', group);
    await passing(t, overtakeAfterMs - 200);
    expect(visit.state.get()).toEqual({ s: 'loading' });
    await passing(t, 1_000);
    expect(readyIn(visit).rows).toHaveLength(60);
    await passing(t, lastAnswerMs);
    // It had its two chances: its other list is looked for in the cache once the person needs more.
    expect(asked(t)).toEqual(['1:1', '2:1', '1:1', '2:2']);
    expect(readyIn(visit).reading).toEqual({ read: 2, lists: 4, rest: 'below' });
    visit.hold(60);
    await passing(t, 1_000);
    expect(notesIn(t, readyIn(visit))).toEqual(['1:PROVIDER_UNREACHABLE']);
    expect(readyIn(visit).reading).toEqual({ read: 2, lists: 4, rest: 'none' });

    t.transport.pace = () => 0;
    visit.retry();
    await passing(t, 1_000);
    expect(readyIn(visit)).toMatchObject({ notes: [], reading: { read: 4, rest: 'none' } });
  });

  it('one whose list takes long to come lets the next go first, and its cards come at the end', async () => {
    const { t, titles, lists } = await setup({ 1: panelOf(1, 1, 50), 2: panelOf(2, 1, 50) });
    const group = await lists();
    t.transport.bodyPace = (n) => (n === 1 ? 6_000 : 0);
    const visit = titles.open('movie', group);
    const seen = watch(visit);
    await passing(t, overtakeAfterMs + 500);
    expect(cardsNow(t, visit)[0]).toBe('2:201000');
    await passing(t, 5_000);
    expect(cardsNow(t, visit).slice(48, 52)).toEqual([
      '2:201048',
      '2:201049',
      '1:101000',
      '1:101001',
    ]);
    expect(moved(seen)).toBeUndefined();
  });

  it('22 accounts, every second one gone or slow: what comes shows at once, and it ends', async () => {
    const accounts = Array.from({ length: 22 }, (_, at) => at + 1);
    const { t, titles, lists } = await setup(
      Object.fromEntries(accounts.map((n) => [n, panelOf(n, 2, 10)])),
    );
    // The first questions of a rail to so many accounts go in turns.
    await lists();
    const group = await lists();
    expect(group.members).toHaveLength(44);
    t.transport.pace = (n) => (n % 4 === 1 ? 'never' : n % 4 === 3 ? 'refused' : n * 40);
    const visit = titles.open('movie', group);
    const seen = watch(visit);
    await passing(t, overtakeAfterMs + 1_000);
    expect(readyIn(visit).rows.length).toBeGreaterThan(0);
    visit.hold(10_000);
    await passing(t, 200_000);
    expect(moved(seen)).toBeUndefined();
    expect(readyIn(visit).rows).toHaveLength(11 * 2 * 10);
    expect(readyIn(visit).reading).toEqual({ read: 22, lists: 44, rest: 'none' });
    expect(readyIn(visit).notes).toHaveLength(11);
  });

  it('nobody answers: it has failed, and Try again asks again', async () => {
    const { t, titles, lists } = await setup({ 1: panelOf(1, 2, 50) });
    const group = await lists();
    t.transport.pace = () => 'never';
    const visit = titles.open('movie', group);
    await passing(t, overtakeAfterMs + lastAnswerMs + 500);
    expect(visit.state.get()).toMatchObject({ s: 'failed', accountId: t.id(1) });
    t.transport.pace = () => 0;
    visit.retry();
    expect(visit.state.get()).toEqual({ s: 'loading' });
    await passing(t, 1_000);
    expect(readyIn(visit).rows).toHaveLength(50);
  });

  it('a list over the byte guard is left out, and the next one is read', async () => {
    const { t, titles, lists } = await setup({ 1: panelOf(1, 2, 50) });
    const group = await lists();
    t.transport.tooLarge.add('1:1');
    const visit = titles.open('movie', group);
    await passing(t, 1_000);
    expect(cardsNow(t, visit)[0]).toBe('1:102000');
    expect(notesIn(t, readyIn(visit))).toEqual(['1:CATEGORY_TOO_LARGE']);
  });
});

describe('what changes meanwhile', () => {
  it('an old first list shows, and its new copy moves no card while the person is among them', async () => {
    const { t, panels, titles, lists } = await setup({ 1: panelOf(1, 2, 60) });
    titles.open('movie', await lists());
    await passing(t, 1_000);
    t.clock.advance(13 * HOUR);
    const group = await lists();
    const old = films(101_000, 60);
    // The provider put two new films first, and took one away.
    const fresh = [...films(109_000, 2), ...old.filter((_, at) => at !== 5)];
    panels[1] = { ...panels[1], 'FR | ACTION 1': fresh };
    t.transport.pace = () => 1_000;
    const visit = titles.open('movie', group);
    await passing(t, 500);
    const before = keysOf(readyIn(visit).rows);
    expect(before).toHaveLength(60);
    visit.hold(12);
    await passing(t, 2_000);
    expect(keysOf(readyIn(visit).rows)).toEqual([
      ...before.filter((_, at) => at !== 5),
      'movie|example 109000|2021',
      'movie|example 109001|2021',
    ]);
    // Later lists go after all of them.
    visit.hold(60);
    const seen = watch(visit);
    await passing(t, 3_000);
    expect(readyIn(visit).rows).toHaveLength(121);
    expect(moved(seen)).toBeUndefined();
    // Nobody is among them any more: the provider's order.
    visit.close();
    const again = titles.open('movie', group);
    expect(keysOf(readyIn(again).rows).slice(0, 3)).toEqual([
      'movie|example 109000|2021',
      'movie|example 109001|2021',
      before[0],
    ]);
  });

  it('an account that answers late adds its lists; a list that is hidden takes its cards away', async () => {
    const { t, titles, lists } = await setup({
      1: { 'FR | ACTION': ['Larkhollow (2021)'], 'FR | ACTION HD': ['Wickerdale (2020)'] },
      2: { 'FR | ACTION': ['Larkhollow 2021 HD', 'Mossgate (2018)'] },
    });
    const group = await lists();
    const of = (n: number) => group.members.filter(({ accountId }) => accountId === t.id(n));
    const visit = titles.open('movie', { ...group, members: of(1) });
    await passing(t, 1_000);
    expect(cardsNow(t, visit)).toEqual(['1:1001', '1:2001']);
    visit.update(group);
    await passing(t, 1_000);
    expect(cardsNow(t, visit)).toEqual(['1:1001 2:1001', '1:2001', '2:1002']);
    visit.hold(1);
    visit.update({ ...group, members: [...of(1).slice(1), ...of(2)] });
    await passing(t, 1_000);
    // The title is there by its other copy, in its place.
    expect(cardsNow(t, visit)).toEqual(['2:1001', '1:2001', '2:1002']);
  });

  it('a first list that a close cut goes on before one that has come since, without a year too', async () => {
    const many = Array.from({ length: 1_000 }, (_, at) => `Example ${String(at)}`);
    const { t, titles, lists } = await setup({
      1: { 'FR | ACTION': many.slice(0, 300) },
      2: { 'FR | ACTION': many },
    });
    const group = await lists();
    // The first account's list comes while the names of the second one's are read.
    t.transport.bodyPace = (n) => (n === 1 ? overtakeAfterMs + 1 : 0);
    const visit = titles.open('movie', group);
    await passing(t, overtakeAfterMs);
    for (let i = 0; i < 15; i += 1) {
      t.clock.advance(1);
      await flush();
    }
    visit.close();
    await passing(t, 500);
    const cut = readyIn(visit).rows.length;
    expect(cut).toBeGreaterThan(0);
    expect(cut).toBeLessThan(1_000);
    t.clear();
    const again = titles.open('movie', group);
    const seen = watch(again);
    again.hold(2_000);
    await passing(t, 5_000);
    expect(asked(t)).toEqual([]);
    expect(moved(seen)).toBeUndefined();
    const { rows } = readyIn(again);
    expect(rows).toHaveLength(1_000);
    expect(rows.filter(({ sources }) => sources.length === 2)).toHaveLength(300);
  });

  it('adult titles turned off while the entry is open leave at once', async () => {
    const night = { id: '1002', name: 'Example Night (2021)', adult: true };
    const { t, titles, lists } = await setup({
      1: { 'FR | ACTION': ['Larkhollow (2021)', night] },
    });
    await t.choices.of(t.key(1)).setShowAdult(true);
    const visit = titles.open('movie', await lists());
    await passing(t, 1_000);
    expect(cardsNow(t, visit)).toEqual(['1:1001', '1:1002']);
    visit.hold(2);
    await t.choices.of(t.key(1)).setShowAdult(false);
    expect(visit.state.get()).toEqual({ s: 'loading' });
    await passing(t, 1_000);
    expect(cardsNow(t, visit)).toEqual(['1:1001']);
  });

  it('whatever happens in whatever order: no adult title while they are off or unknown, and it always shows in the end', async () => {
    const wrong: string[] = [];
    for (let seed = 1; seed <= 60; seed += 1) {
      const random = randomOf(seed);
      const upTo = (n: number): number => Math.floor(random() * n);
      /** Half of the films are in both accounts, some of these without a year. */
      const titlesOf = (n: number, list: number): Title[] =>
        Array.from({ length: 5 + upTo(80) }, (_, at) => {
          const work = at % 2 === 0 ? at : n * 100_000 + list * 1_000 + at;
          return {
            id: String(n * 100_000 + list * 1_000 + at),
            name: `Example ${String(work)}${at % 5 === 0 ? '' : ' (2021)'}`,
            adult: at % 3 === 1,
          };
        });
      const panel = (n: number): Panel => ({
        'FR | ACTION': titlesOf(n, 1),
        'FR | ACTION HD': titlesOf(n, 2),
        'FR | ACTION 1': titlesOf(n, 3),
      });
      const s = await setup({ 1: panel(1), 2: panel(2) });
      const { t, titles } = s;
      const choicesOf = (n: number) => t.choices.of(t.key(n));
      for (const n of [1, 2]) if (upTo(2) === 0) await choicesOf(n).setShowAdult(true);
      const group = await s.lists();
      t.transport.pace = () => upTo(3) * 700;
      const events: string[] = [];
      const say = (what: string): void => {
        wrong.push(`seed ${String(seed)}: ${what} after ${events.join(' ')}`);
      };
      const look = (state: SalonTitlesState): void => {
        if (state.s !== 'ready') return;
        for (const n of [1, 2]) {
          const { loaded, showAdult } = choicesOf(n).state.get();
          const isIn = state.rows.some(({ sources }) =>
            sources.some(({ accountId, item }) => accountId === t.id(n) && item.adult === true),
          );
          if (isIn && !(loaded && showAdult)) say(`adult titles of ${String(n)}`);
        }
      };
      let members = group.members;
      let visit: SalonTitlesVisit | undefined;
      let stop: (() => void) | undefined;
      const open = (): void => {
        stop?.();
        visit = titles.open('movie', { ...group, members });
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
        update: () => visit?.update({ ...group, members }),
        alone: () => s.together.set(upTo(3) > 0),
        near: () => visit?.hold(upTo(300)),
        near2: () => visit?.hold(upTo(300)),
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
      visit?.hold(10_000);
      await passing(t, 20_000);
      const state = visit?.state.get();
      const expected = members.flatMap(({ accountId, category }) => {
        const n = t.number(accountId);
        const { showAdult } = choicesOf(n).state.get();
        return (s.panels[n]?.[category.name] ?? []).flatMap((one) =>
          typeof one === 'string' || (one.adult === true && !showAdult) ? [] : [one.id],
        );
      });
      const shown =
        state?.s === 'ready'
          ? state.rows.flatMap(({ sources }) => sources.map(({ item }) => item.id))
          : [];
      if (members.length > 0 && [...shown].sort().join() !== [...expected].sort().join()) {
        say(`${state?.s ?? ''}, ${String(shown.length)} of ${String(expected.length)}`);
      }
      stop?.();
      current?.close();
      current = undefined;
    }
    expect(wrong).toEqual([]);
  }, 120_000);

  it('whichever server is slow, silent or refuses, and however the person comes and goes: no card moves', async () => {
    const wrong: string[] = [];
    for (let seed = 1; seed <= 40; seed += 1) {
      const random = randomOf(seed);
      const upTo = (n: number): number => Math.floor(random() * n);
      const titlesOf = (n: number, list: number): Title[] =>
        Array.from({ length: upTo(120) }, (_, at) => ({
          id: String(n * 100_000 + list * 1_000 + at),
          // Every third film is everywhere, every fourth has no year.
          name: `Example ${String(at % 3 === 0 ? at : n * 100_000 + list * 1_000 + at)}${at % 4 === 0 ? '' : ' (2021)'}`,
        }));
      const s = await setup(
        Object.fromEntries(
          [1, 2, 3, 4].map((n) => [
            n,
            Object.fromEntries(
              Array.from({ length: n > 2 ? 1 : 3 }, (_, at) => [
                `FR | ACTION ${String(at + 1)}`,
                titlesOf(n, at + 1),
              ]),
            ),
          ]),
        ),
      );
      const { t, titles } = s;
      const group = await s.lists();
      t.transport.pace = () => (['never', 'refused', 0, 300, 2_000, 4_000] as const)[upTo(6)] ?? 0;
      let visit = titles.open('movie', group);
      const seen: SalonTitlesState[] = [];
      const follow = (): (() => void) => {
        seen.push(visit.state.get());
        return visit.state.subscribe((state) => seen.push(state));
      };
      let stop = follow();
      for (let step = 0; step < 30; step += 1) {
        const what = upTo(6);
        if (what === 0) visit.close();
        if (what === 1) {
          stop();
          visit = titles.open('movie', group);
          stop = follow();
        }
        if (what === 2) visit.hold(upTo(500));
        if (what === 3) s.playback.set({ s: upTo(2) === 0 ? 'playing' : 'idle' });
        if (what === 4) visit.retry();
        for (let i = upTo(4); i > 0; i -= 1) {
          t.clock.advance(1);
          await flush();
        }
        if (upTo(2) === 0) await passing(t, upTo(40) * 100);
      }
      const at = moved(seen);
      if (at !== undefined) wrong.push(`seed ${String(seed)}: ${at}`);
      // Once everybody answers, all of it is there: what failed meanwhile after Try again.
      t.transport.pace = () => 0;
      s.playback.set({ s: 'idle' });
      stop();
      visit = titles.open('movie', group);
      visit.hold(10_000);
      await passing(t, 20_000);
      visit.retry();
      await passing(t, 5_000);
      const state = visit.state.get();
      const copies =
        state.s === 'ready' ? state.rows.reduce((sum, { sources }) => sum + sources.length, 0) : 0;
      const all = Object.values(s.panels).flatMap((panel) => Object.values(panel).flat()).length;
      if (copies !== all) wrong.push(`seed ${String(seed)}: ${String(copies)} of ${String(all)}`);
      current?.close();
      current = undefined;
    }
    expect(wrong).toEqual([]);
  }, 120_000);

  it('lists that come and go on the way give the same cards as when they are read from the start', async () => {
    const wrong: string[] = [];
    for (let seed = 1; seed <= 60; seed += 1) {
      const random = randomOf(seed);
      const upTo = (n: number): number => Math.floor(random() * n);
      // Few names, so many are in several lists; two in three have no year.
      const titlesOf = (): Title[] =>
        Array.from(
          { length: 1 + upTo(30) },
          () => `Example ${String(upTo(40))}${upTo(3) === 0 ? ' (2021)' : ''}`,
        );
      const s = await setup(
        Object.fromEntries(
          [1, 2, 3].map((n) => [n, { 'FR | ACTION': titlesOf(), 'FR | ACTION HD': titlesOf() }]),
        ),
      );
      const { t, titles } = s;
      const group = await s.lists();
      const some = (): CategoryGroup => ({
        ...group,
        members: group.members.filter(() => upTo(3) > 0),
      });
      /** Which copies are together, whatever the order the lists came in. */
      const together = (visit: SalonTitlesVisit): string => {
        const state = visit.state.get();
        if (state.s !== 'ready') return state.s;
        return state.rows
          .map(({ sources }) =>
            sources
              .map(({ itemKey }) => itemKey)
              .sort()
              .join(' '),
          )
          .sort()
          .join('\n');
      };
      const read = async (lists: CategoryGroup): Promise<SalonTitlesVisit> => {
        const visit = titles.open('movie', lists);
        visit.hold(10_000);
        await passing(t, 3_000);
        return visit;
      };
      t.transport.pace = () => upTo(3) * 300;
      let visit = titles.open('movie', some());
      let last = some();
      for (let step = 0; step < 8; step += 1) {
        last = some();
        if (upTo(3) === 0) {
          visit.close();
          await passing(t, upTo(3) * 100);
          visit = titles.open('movie', last);
        } else visit.update(last);
        visit.hold(upTo(100));
        await passing(t, upTo(10) * 100);
      }
      visit.close();
      t.transport.pace = () => 0;
      const updated = together(await read(last));
      titles.forget();
      const fromStart = together(await read(last));
      if (updated !== fromStart) wrong.push(`seed ${String(seed)}`);
      current?.close();
      current = undefined;
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it('logs counts and codes, and no name', async () => {
    const { t, titles, lists } = await setup({ 1: { 'FR | ACTION': ['Larkhollow (2021)'] } });
    titles.open('movie', await lists());
    await passing(t, 1_000);
    const logged = JSON.stringify(t.log.lines);
    expect(logged).toContain('an entry is read');
    expect(logged).not.toMatch(/ACTION|Larkhollow|provider\.example/);
  });
});
