// The entry of Movies or Series that is open, as cards (CORE-20; DESIGN.md §3, §4; PRD US-71). Over
// the real data runtime, the pool, AccountsView, a real salon-library and QA-02b's catalogues, as
// grouped-titles.test.ts: account 1 has catalogue a and is in use, 2 has b, 3 has c. Placeholders only
// (AGENTS.md rule 2).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { flush, NOW } from '../../../data/catalogue.test-support.ts';
import { fail, type SourcePrefs } from '../../../domain/index.ts';
import { HOUR } from '../../accounts/accounts.test-support.ts';
import { EXPIRED } from '../finder.test-support.ts';
import { setupGrouped, type GroupedSetup, type TestGrouped } from '../grouped-live.test-support.ts';
import { entryHolding } from '../grouping.ts';
import { POOL_LIMITS } from '../limits.ts';
import type { CategoryGroup, TitleKind } from '../types.ts';
import { CARD_LIMITS } from './limits.ts';
import { createTitleCards } from './title-cards.ts';
import type { CardLimits, EntryCards, ItemOrder, TitleCards, TitleCardsVisit } from './types.ts';

interface FixtureItem {
  readonly id: number;
  readonly name: string;
  readonly year?: number;
}
interface FixtureCategory {
  readonly id: number;
  readonly name: string;
  readonly items: readonly FixtureItem[];
}
interface FixtureCatalogue {
  readonly vod: readonly FixtureCategory[];
  readonly series: readonly FixtureCategory[];
}
interface Fixtures {
  readonly MOCK_ACCOUNT_CATALOGUES: Readonly<Record<'a' | 'b' | 'c', FixtureCatalogue>>;
  readonly accountAnswer: (
    catalogue: FixtureCatalogue,
    action: string,
    params: Readonly<Record<string, string | undefined>>,
    now: number,
  ) => unknown;
}

interface Setup extends Omit<GroupedSetup, 'answer' | 'limits'> {
  /** The films of account `n`'s French category (6140, 6240, 6340), in place of the fixture's. */
  readonly films?: Readonly<Record<number, readonly string[]>>;
  /** More film categories after account `n`'s own. */
  readonly more?: Readonly<Record<number, readonly FixtureCategory[]>>;
  /** The films every panel flags adult, by ID. */
  readonly flagged?: readonly string[];
  /** Account `n`'s panel has another account's catalogue: another server all the same. */
  readonly answersAs?: Readonly<Record<number, number>>;
  readonly limits?: Partial<CardLimits>;
  /** What ten names take, in ms: a slow device. */
  readonly slow?: number;
}

interface Test extends TestGrouped {
  readonly cards: TitleCards;
}

let fixtures: Fixtures;
let current: Test | undefined;
let catalogues: Map<number, FixtureCatalogue>;

beforeAll(async () => {
  fixtures = await vi.importActual<Fixtures>('../../../../../test-fixtures/accounts/index.ts');
});

afterEach(() => {
  // Non-negotiable 5: no request of any spec listed a whole catalogue.
  const whole = current?.transport.requests.some((request) => request.whole) ?? false;
  current?.cards.forget();
  current?.close();
  current = undefined;
  if (whole) throw new Error('a whole catalogue was listed');
});

/** Films by name, numbered in account `n`'s French category: 614001, 614002, … */
const filmsOf = (n: number, names: readonly string[]): FixtureItem[] =>
  names.map((name, at) => ({ id: 604001 + n * 10_000 + at, name }));

/** Gives account `n`'s French category other films. */
function give(n: number, names: readonly string[]): void {
  const catalogue = catalogues.get(n) as FixtureCatalogue;
  const [first, ...others] = catalogue.vod as readonly [FixtureCategory, ...FixtureCategory[]];
  catalogues.set(n, { ...catalogue, vod: [{ ...first, items: filmsOf(n, names) }, ...others] });
}

async function setup({
  films = {},
  more = {},
  flagged = [],
  limits,
  answersAs = {},
  slow = 0,
  ...o
}: Setup = {}): Promise<Test> {
  const { a, b, c } = fixtures.MOCK_ACCOUNT_CATALOGUES;
  catalogues = new Map(
    [a, b, c].map((catalogue, i) => [
      i + 1,
      { ...catalogue, vod: [...catalogue.vod, ...(more[i + 1] ?? [])] },
    ]),
  );
  for (const [n, names] of Object.entries(films)) give(Number(n), names);
  const t = await setupGrouped({
    answer: (n, action, params, now) => {
      const catalogue = catalogues.get(o.sharing?.[n] ?? answersAs[n] ?? n);
      if (catalogue === undefined) return undefined;
      const answer = fixtures.accountAnswer(catalogue, action, params, now);
      if (action !== 'get_vod_streams' || !Array.isArray(answer)) return answer;
      return answer.map((one: Readonly<Record<string, unknown>>) =>
        flagged.includes(String(one['stream_id'])) ? { ...one, is_adult: '1' } : one,
      );
    },
    ...o,
  });
  let spent = 0;
  const cards = createTitleCards({
    titles: t.titles,
    account: (id) => {
      const n = t.number(id);
      return { ...t.record(n), ...(replaced.has(n) ? { sourceKey: t.record(1).sourceKey } : {}) };
    },
    languages: t.choices,
    view: t.view,
    limits: { ...CARD_LIMITS, maxCopies: 10_000, ...limits },
    clock: { ...t.clock, monotonic: () => t.clock.monotonic() + (spent += slow) },
    log: t.log,
  });
  replaced.clear();
  current = { ...t, cards };
  return current;
}

/** The accounts whose server changed, their library kept (US-08). */
const replaced = new Set<number>();

/** The entry that holds account 1's French films, or another category, from the rail as it is now. */
async function entry(
  t: Test,
  kind: TitleKind = 'movie',
  [n, categoryId]: readonly [number, string] = kind === 'movie' ? [1, '6140'] : [1, '6170'],
): Promise<CategoryGroup> {
  const found = entryHolding((await t.titles[kind].rail()).groups, t.id(n), categoryId);
  if (found === undefined) throw new Error(`no entry holds ${String(n)}:${categoryId}`);
  t.clear();
  return found;
}

/** One task: the answers that are in, then what the pause between two tasks lets run. */
async function task(t: Test): Promise<void> {
  await flush();
  t.clock.advance(0);
  await flush();
}

/** Every task there is, no time passing. */
async function rest(t: Test): Promise<void> {
  for (let i = 0; i < 40; i += 1) await task(t);
}

/** Account `n`'s session is closed, and its login can't be read: it fails at once. */
async function loseLogin(t: Test, n: number): Promise<void> {
  t.clock.advance(POOL_LIMITS.idleCloseMs);
  await flush();
  t.secrets.delete(t.id(n));
}

const ready = (visit: TitleCardsVisit): Extract<EntryCards, { s: 'ready' }> => {
  const now = visit.state.get();
  if (now.s !== 'ready') throw new Error(`the entry is ${now.s}`);
  return now;
};

/** The cards as `<n>:<itemId> …`, a card's copies in order. */
const cardsIn = (t: Test, visit: TitleCardsVisit): string[] =>
  ready(visit).cards.map(({ sources }) =>
    sources.map(({ accountId, item }) => `${String(t.number(accountId))}:${item.id}`).join(' '),
  );

/** The titles shown, without `Example ` in front. */
const titlesIn = (visit: TitleCardsVisit): string[] =>
  ready(visit).cards.map(({ sources: [{ item }] }) => item.title.replace('Example ', ''));

const comingIn = (t: Test, visit: TitleCardsVisit): number[] =>
  ready(visit).coming.map((id) => t.number(id));

/** The accounts apart as `<n>:<categoryId> <why> <code>`. */
const apartIn = (t: Test, visit: TitleCardsVisit): string[] =>
  ready(visit).apart.map(({ member: { accountId, category }, why, error }) =>
    [`${String(t.number(accountId))}:${category.id}`, why, error?.code].join(' ').trim(),
  );

/** The lists asked for, as `<n>:<categoryId>`. */
const askedIn = (t: Test): string[] =>
  t.transport.requests.map(({ n, call }) => `${String(n)}:${call.split(':')[1] ?? ''}`);

const aToZ: ItemOrder = (a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : 0);
const zToA: ItemOrder = (a, b) => (a.title < b.title ? 1 : a.title > b.title ? -1 : 0);

const numbered = (from: number, count: number): string[] =>
  Array.from({ length: count }, (_, i) => `Example ${String(from + i)} (2020)`);

const prefsOf = (t: Parameters<NonNullable<GroupedSetup['seed']>>[0], n: number): SourcePrefs => ({
  libraryKey: t.key(n),
  sort: {},
  showAdult: false,
  updatedAt: NOW,
});

/** a's five films, b's three that a hasn't, c's one that neither has. */
const WHOLE = [
  '1:614001 2:624001 3:634001',
  '1:614002 2:624002',
  ...['1:614003', '1:614004', '1:614005'],
  ...['2:624003', '2:624004', '2:624005'],
  '3:634002',
];

describe('the lists, one account after another (DESIGN.md §3)', () => {
  it('T1 the first account’s first cards are there after one slice, before any other account', async () => {
    const t = await setup({ films: { 1: numbered(100, 120) } });
    const films = await entry(t);
    const visit = t.cards.open('movie', films, null);
    expect(visit.state.get()).toEqual({ s: 'loading' });
    await task(t);
    expect(cardsIn(t, visit)).toHaveLength(CARD_LIMITS.sliceItems);
    expect(cardsIn(t, visit)[0]).toBe('1:614001');
    expect(comingIn(t, visit)).toEqual([1, 2, 3]);
    expect(t.transport.requests.map(({ n, priority }) => [n, priority])).toEqual([[1, 'user']]);
    // The rest of a list that is quick comes in one go.
    await task(t);
    expect(cardsIn(t, visit)).toHaveLength(CARD_LIMITS.sliceItems);
    await rest(t);
    expect(cardsIn(t, visit).slice(0, 120)).toEqual(
      filmsOf(1, numbered(100, 120)).map(({ id }) => `1:${String(id)}`),
    );
  });

  it('T1 a long list shows more twice a second; sorted, its first films are the first of all', async () => {
    const t = await setup({ films: { 1: numbered(100, 400) } });
    const visit = t.cards.open('movie', await entry(t), zToA);
    const seen: number[] = [];
    visit.state.subscribe((now) => seen.push(now.s === 'ready' ? now.cards.length : 0));
    await task(t);
    await task(t);
    expect(titlesIn(visit).slice(0, 2)).toEqual(['499', '498']);
    for (let i = 0; i < 7; i += 1) {
      t.clock.advance(200);
      await flush();
    }
    expect(seen).toEqual([50, 200, 350]);
  });

  it('T1 a slow device reads fewer names in a task, and draws the first films together', async () => {
    const t = await setup({ films: { 1: numbered(100, 120) }, slow: 30 });
    const visit = t.cards.open('movie', await entry(t), null);
    // Twenty names in each task of 50 ms.
    await task(t);
    await task(t);
    expect(visit.state.get()).toEqual({ s: 'loading' });
    await task(t);
    expect(cardsIn(t, visit)).toHaveLength(60);
    await rest(t);
    expect(cardsIn(t, visit).slice(0, 120)).toHaveLength(120);
  });

  it('T2 the others join one after another, in the accounts’ order', async () => {
    const t = await setup();
    const films = await entry(t);
    t.transport.holding = true;
    const visit = t.cards.open('movie', films, null);
    const steps: unknown[] = [];
    for (const n of [1, 2, 3]) {
      await rest(t);
      expect(t.transport.pending()).toEqual([`${String(n)}:get_vod_streams:6${String(n)}40`]);
      t.transport.release();
      await rest(t);
      steps.push([cardsIn(t, visit).length, comingIn(t, visit)]);
    }
    expect(steps).toEqual([
      [5, [2, 3]],
      [8, [3]],
      [9, []],
    ]);
    expect(cardsIn(t, visit)).toEqual(WHOLE);
    expect(apartIn(t, visit)).toEqual([]);
  });

  it('T2 series too: one card per series, by its title and its year', async () => {
    const t = await setup();
    const visit = t.cards.open('series', await entry(t, 'series'), null);
    await rest(t);
    const works = cardsIn(t, visit);
    expect(works[0]).toMatch(/^1:617001 2:627001/);
    expect(new Set(works).size).toBe(works.length);
  });

  it('T3 an account that takes more than 1 s lets the next one start, and joins when it comes', async () => {
    const t = await setup();
    const films = await entry(t);
    t.transport.holding = true;
    const visit = t.cards.open('movie', films, null);
    await rest(t);
    t.transport.release(1);
    await rest(t);
    t.clock.advance(CARD_LIMITS.askNextAfterMs - 1);
    await rest(t);
    expect(t.transport.pending()).toEqual(['2:get_vod_streams:6240']);
    t.clock.advance(1);
    await rest(t);
    expect(t.transport.pending()).toEqual(['2:get_vod_streams:6240', '3:get_vod_streams:6340']);
    t.transport.release(3);
    await rest(t);
    expect(comingIn(t, visit)).toEqual([2]);
    expect(cardsIn(t, visit)).toEqual([
      '1:614001 3:634001',
      ...['1:614002', '1:614003', '1:614004', '1:614005', '3:634002'],
    ]);
    t.transport.release(2);
    await rest(t);
    expect(comingIn(t, visit)).toEqual([]);
    expect(cardsIn(t, visit).slice(0, 2)).toEqual(['1:614001 3:634001 2:624001', WHOLE[1]]);
  });

  it('T3 22 accounts, 19 that never answer: the films of the others are there within seconds', async () => {
    const accounts = Array.from({ length: 22 }, (_, i) => i + 1);
    const answersAs = Object.fromEntries(accounts.slice(3).map((n) => [n, 3]));
    const t = await setup({ accounts, answersAs });
    const films = await entry(t);
    expect(films.members).toHaveLength(22);
    // Worst case: the two others that answer are the last ones.
    const alive = [1, 21, 22];
    t.transport.pace = (n) => (alive.includes(n) ? 0 : n === 2 ? 20_000 : 'never');
    const visit = t.cards.open('movie', films, null);
    const joinedIn = (): number[] => {
      const { cards } = ready(visit);
      const all = cards.flatMap(({ sources }) => sources.map((one) => t.number(one.accountId)));
      return [...new Set(all)].sort((a, b) => a - b);
    };
    const passing = async (ms: number): Promise<void> => {
      for (let left = ms; left > 0; left -= 500) {
        t.clock.advance(500);
        await rest(t);
      }
    };
    await rest(t);
    await passing(7_000);
    expect(joinedIn()).toEqual(alive);
    const open = t.transport.requests.filter(({ to }) => to === undefined);
    expect(open).toHaveLength(19);
    // One that takes 20 s joins; nothing was asked twice.
    await passing(14_000);
    expect(joinedIn()).toEqual([1, 2, 21, 22]);
    expect(askedIn(t)).toHaveLength(22);
    expect(new Set(askedIn(t)).size).toBe(22);
    visit.close();
    await rest(t);
    expect(t.transport.requests.filter(({ to }) => to === undefined)).toEqual([]);
  });

  it('T4 one that fails is apart with its error; Try again asks it alone', async () => {
    const t = await setup();
    const films = await entry(t);
    t.transport.failing.add('2:get_vod_streams');
    const visit = t.cards.open('movie', films, null);
    await vi.waitFor(async () => {
      t.clock.advance(5_000);
      await rest(t);
      expect(comingIn(t, visit)).toEqual([]);
    });
    expect(apartIn(t, visit)).toEqual(['2:6240 failed PROVIDER_DOWN']);
    expect(cardsIn(t, visit)).toEqual([
      '1:614001 3:634001',
      ...['1:614002', '1:614003', '1:614004', '1:614005', '3:634002'],
    ]);
    t.transport.failing.clear();
    t.clear();
    visit.retry();
    expect([apartIn(t, visit), comingIn(t, visit)]).toEqual([[], [2]]);
    await rest(t);
    expect(askedIn(t)).toEqual(['2:6240']);
    expect(cardsIn(t, visit)).toHaveLength(WHOLE.length);
    expect(comingIn(t, visit)).toEqual([]);
  });

  it('T4 Try again doesn’t wait for an account that is still coming', async () => {
    const t = await setup();
    const films = await entry(t);
    t.transport.tooLarge.add('1:6140');
    await loseLogin(t, 2);
    t.transport.holding = true;
    const visit = t.cards.open('movie', films, null);
    await rest(t);
    t.transport.release();
    await rest(t);
    // Account 3 is asked, and hangs.
    t.clock.advance(CARD_LIMITS.overtakeAfterMs);
    await rest(t);
    expect(visit.state.get()).toEqual({ s: 'loading' });
    expect(t.transport.pending()).toEqual(['3:get_vod_streams:6340']);
    t.secrets.set(t.id(2), { username: 'USER2', password: 'PASS2' });
    visit.retry();
    await rest(t);
    expect(t.transport.pending()).toEqual(['3:get_vod_streams:6340', '2:get_vod_streams:6240']);
  });

  it('T5 the first account fails: the next one’s films show; all fail: the first failure', async () => {
    const t = await setup();
    const films = await entry(t);
    t.transport.tooLarge.add('1:6140');
    await loseLogin(t, 3);
    const visit = t.cards.open('movie', films, null);
    await rest(t);
    expect(cardsIn(t, visit)).toHaveLength(5);
    expect(apartIn(t, visit)).toEqual([
      '1:6140 too-large CATEGORY_TOO_LARGE',
      '3:6340 failed STORAGE_LOST',
    ]);

    const english = await entry(t, 'movie', [1, '6142']);
    t.transport.tooLarge.add('1:6142');
    t.transport.tooLarge.add('2:6242');
    const other = t.cards.open('movie', english, null);
    await rest(t);
    expect(other.state.get()).toMatchObject({
      s: 'failed',
      error: { code: 'CATEGORY_TOO_LARGE', op: 'load-category' },
      accountId: t.id(1),
    });
    // Try again asks every one: there is nothing else to show. (An oversize marker lasts 6 h.)
    t.transport.tooLarge.clear();
    t.clock.advance(7 * HOUR);
    other.retry();
    expect(other.state.get()).toEqual({ s: 'loading' });
    await rest(t);
    expect(cardsIn(t, other)).toEqual(['1:614201 2:624201', '1:614202 2:624202', '2:624203']);
  });

  it('two categories of one account in the entry: joined together, so what it has twice is told', async () => {
    const twice: FixtureCategory = {
      id: 6245,
      name: 'FR: EXAMPLE FILMS',
      items: [{ id: 624501, name: 'Example Larkhollow HD' }],
    };
    const t = await setup({
      films: { 1: ['Example Larkhollow'], 2: ['Example Larkhollow'], 3: ['Example Larkhollow'] },
      more: { 2: [twice] },
    });
    const visit = t.cards.open('movie', await entry(t), null);
    await rest(t);
    expect(askedIn(t)).toEqual(['1:6140', '2:6240', '2:6245', '3:6340']);
    expect(cardsIn(t, visit)).toEqual(['1:614001 3:634001', '2:624001', '2:624501']);
  });

  it('its second category is slow: what the first one gave is shown after 3 s, and it joins late', async () => {
    const twice: FixtureCategory = {
      id: 6245,
      name: 'FR: EXAMPLE FILMS',
      items: [{ id: 624501, name: 'Example Harrowmere (2020)' }],
    };
    const t = await setup({
      films: { 1: ['Example A (2020)'], 2: ['Example B (2020)'], 3: ['Example Harrowmere 2020'] },
      more: { 2: [twice] },
    });
    const films = await entry(t);
    t.transport.holding = true;
    const visit = t.cards.open('movie', films, null);
    for (const n of [1, 2]) {
      await rest(t);
      t.transport.release(n);
    }
    await rest(t);
    expect(t.transport.pending()).toEqual(['2:get_vod_streams:6245']);
    expect(titlesIn(visit)).toEqual(['A']);
    t.clock.advance(CARD_LIMITS.overtakeAfterMs);
    await rest(t);
    expect(titlesIn(visit)).toEqual(['A', 'B']);
    t.transport.release(3);
    await rest(t);
    expect(comingIn(t, visit)).toEqual([2]);
    t.transport.release(2);
    await rest(t);
    expect(cardsIn(t, visit)).toEqual(['1:614001', '2:624001', '3:634001 2:624501']);
  });

  it('one stream in its two categories is one copy, when the second is slow or asked again too', async () => {
    const twice: FixtureCategory = {
      id: 6245,
      name: 'FR: EXAMPLE FILMS',
      items: [{ id: 624001, name: 'Example B (2020)' }],
    };
    for (const what of ['slow', 'asked again'] as const) {
      const t = await setup({
        films: { 1: ['Example A (2020)'], 2: ['Example B (2020)'], 3: ['Example C (2020)'] },
        more: { 2: [twice] },
      });
      const films = await entry(t);
      const [, , second] = films.members;
      expect(second?.category.id).toBe('6245');
      if (what === 'asked again') {
        const items = t.titles.movie.items.bind(t.titles.movie);
        const once = vi.spyOn(t.titles.movie, 'items').mockImplementation(async (member, o) => {
          if (member !== second) return items(member, o);
          once.mockImplementation(items);
          throw fail('PROVIDER_DOWN', 'load-category');
        });
      }
      t.transport.holding = what === 'slow';
      const visit = t.cards.open('movie', films, null);
      for (const n of [1, 2]) {
        await rest(t);
        t.transport.release(n);
      }
      await rest(t);
      t.clock.advance(CARD_LIMITS.overtakeAfterMs);
      await rest(t);
      expect(apartIn(t, visit)).toEqual(what === 'slow' ? [] : ['2:6245 failed PROVIDER_DOWN']);
      t.transport.holding = false;
      t.transport.release();
      visit.retry();
      await rest(t);
      expect(ready(visit)).toMatchObject({ coming: [], apart: [] });
      expect(cardsIn(t, visit)).toEqual(['1:614001', '2:624001', '3:634001']);
      t.cards.forget();
      t.close();
    }
    current = undefined;
  });

  it.each(['sorted', 'settled'] as const)(
    '%s between two lists of one account: its cards still wait for its last one',
    async (what) => {
      const second: FixtureCategory = {
        id: 6345,
        name: 'FR: EXAMPLE FILMS',
        items: [{ id: 634501, name: 'Example Wendelgrove (2020)' }],
      };
      const t = await setup({
        // Without a year: account 3's goes on account 1's card, once account 3 has ended.
        films: { 1: ['Example Larkhollow'], 2: ['Example Arbor'], 3: ['Example Larkhollow'] },
        more: { 3: [second] },
      });
      const films = await entry(t);
      t.transport.holding = true;
      const visit = t.cards.open('movie', films, aToZ);
      for (const n of [1, 2, 3]) {
        await rest(t);
        t.transport.release(n);
        await rest(t);
        visit.hold(1);
      }
      expect(t.transport.pending()).toEqual(['3:get_vod_streams:6345']);
      expect([titlesIn(visit), ready(visit).waiting]).toEqual([['Larkhollow'], 1]);
      if (what === 'sorted') visit.sort(zToA);
      else visit.settle();
      const placed = what === 'sorted' ? ['Larkhollow', 'Arbor'] : ['Arbor', 'Larkhollow'];
      expect(titlesIn(visit)).toEqual(placed);
      visit.hold(2);
      t.transport.release();
      await rest(t);
      expect(titlesIn(visit).slice(0, 2)).toEqual(placed);
      visit.settle();
      const all = ['2:624001', '1:614001 3:634001', '3:634501'];
      expect(cardsIn(t, visit)).toEqual(what === 'sorted' ? all.reverse() : all);
    },
  );
});

describe('what a device may hold (DESIGN.md §3)', () => {
  it('T6 an account that would pass `maxCopies` is apart, and those after it are still tried', async () => {
    const t = await setup({ limits: { maxCopies: 7 } });
    const visit = t.cards.open('movie', await entry(t), null);
    await rest(t);
    expect(askedIn(t)).toEqual(['1:6140', '2:6240', '3:6340']);
    expect(apartIn(t, visit)).toEqual(['2:6240 too-many']);
    expect(cardsIn(t, visit)).toEqual([
      '1:614001 3:634001',
      ...['1:614002', '1:614003', '1:614004', '1:614005', '3:634002'],
    ]);
  });

  it('T7 a list over the byte guard is apart, and nothing else of it is read', async () => {
    const t = await setup();
    const films = await entry(t);
    t.transport.tooLarge.add('2:6240');
    const visit = t.cards.open('movie', films, null);
    await rest(t);
    expect(apartIn(t, visit)).toEqual(['2:6240 too-large CATEGORY_TOO_LARGE']);
    expect(cardsIn(t, visit)).toHaveLength(6);
    // Its answer won't change: Try again leaves it apart.
    t.clear();
    visit.retry();
    await rest(t);
    expect(askedIn(t)).toEqual([]);
    expect(apartIn(t, visit)).toHaveLength(1);
  });

  it('T8 a first list over `maxCopies` by itself is shown alone, the others apart', async () => {
    const t = await setup({ limits: { maxCopies: 4 } });
    const visit = t.cards.open('movie', await entry(t), null);
    await rest(t);
    expect(cardsIn(t, visit)).toHaveLength(5);
    expect(apartIn(t, visit)).toEqual(['2:6240 too-many', '3:6340 too-many']);
    // Nothing more fits, so nothing more is asked.
    expect(askedIn(t)).toEqual(['1:6140']);
  });

  it('T9 no request but the entry’s categories: one of each account, one list at a time', async () => {
    const t = await setup();
    const films = await entry(t);
    t.cards.open('movie', films, null);
    await rest(t);
    expect(t.transport.requests.map(({ n, call }) => [n, call])).toEqual([
      [1, 'get_vod_streams:6140'],
      [2, 'get_vod_streams:6240'],
      [3, 'get_vod_streams:6340'],
    ]);
    expect(t.holds).toEqual(
      [1, 2, 3].flatMap((n) => [`hold:read:${String(n)}`, `release:${String(n)}`]),
    );
  });

  it('T10 hidden categories and adult items are judged by each account’s own library', async () => {
    const t = await setup({
      flagged: ['614001', '624001', '634001'],
      seed: async (s) => {
        // On b's server the adult films show; on c's these films were hidden by hand.
        await s.library.repo.setSourcePrefs({ ...prefsOf(s, 2), showAdult: true });
        await s.library.repo.setCategoryPref({
          kind: 'movie',
          reason: 'user',
          updatedAt: NOW,
          libraryKey: s.key(3),
          categoryId: '6340',
          visibility: 'hide',
          nameSnapshot: 'fr example films',
        });
      },
    });
    const visit = t.cards.open('movie', await entry(t), null);
    await rest(t);
    expect(askedIn(t)).toEqual(['1:6140', '2:6240']);
    expect(cardsIn(t, visit)).toEqual([
      ...['1:614002 2:624002', '1:614003', '1:614004', '1:614005'],
      ...['2:624001', '2:624003', '2:624004', '2:624005'],
    ]);
    // The switch goes off: none of what it showed is kept, Back or not.
    visit.close();
    await t.choices.of(t.key(2)).setShowAdult(false);
    const again = t.cards.open('movie', await entry(t), null);
    await rest(t);
    expect(cardsIn(t, again)).not.toContain('2:624001');
  });
});

describe('the grid keeps still (DESIGN.md §4)', () => {
  const NAMES = {
    1: ['Example Brook (2020)', 'Example Delta (2020)', 'Example Fen (2020)'],
    2: ['Example Arbor (2020)', 'Example Delta 4K (2020)', 'Example Ember (2020)'],
    3: ['Example Acre (2020)', 'Example Grove (2020)'],
  };

  it('T11 with the first cards held, no held card moves or changes its picture', async () => {
    const t = await setup({ films: NAMES });
    const films = await entry(t);
    t.transport.holding = true;
    const visit = t.cards.open('movie', films, aToZ);
    await rest(t);
    t.transport.release();
    await rest(t);
    const before = ready(visit).cards;
    visit.hold(2);
    for (const n of [2, 3]) {
      t.transport.release(n);
      await rest(t);
      expect(titlesIn(visit).slice(0, 2)).toEqual(['Brook', 'Delta']);
    }
    const now = ready(visit).cards;
    expect(now.slice(0, 2).map(({ key, sources: [shown] }) => [key, shown])).toEqual(
      before.slice(0, 2).map(({ key, sources: [shown] }) => [key, shown]),
    );
    // Brook got no copy: nothing of it is drawn again. Delta got account 2's.
    expect(now[0]).toBe(before[0]);
    expect(now[1]?.sources).toHaveLength(2);
    expect(titlesIn(visit)).toEqual(['Brook', 'Delta', 'Ember', 'Fen', 'Grove']);
  });

  it('T12 `waiting` counts what belongs above; `settle` places it', async () => {
    const t = await setup({ films: NAMES });
    const films = await entry(t);
    t.transport.holding = true;
    const visit = t.cards.open('movie', films, aToZ);
    await rest(t);
    t.transport.release();
    await rest(t);
    visit.hold(2);
    const waiting: number[] = [];
    for (const n of [2, 3]) {
      t.transport.release(n);
      await rest(t);
      waiting.push(ready(visit).waiting);
    }
    expect(waiting).toEqual([1, 2]);
    visit.settle();
    expect(ready(visit).waiting).toBe(0);
    expect(titlesIn(visit)).toEqual(['Acre', 'Arbor', 'Brook', 'Delta', 'Ember', 'Fen', 'Grove']);
    // With everything in its place, Back at the top draws nothing.
    const drawn = vi.fn();
    visit.state.subscribe(drawn);
    visit.hold(3);
    visit.settle();
    expect(drawn).not.toHaveBeenCalled();
  });

  it('T13 another order places everything, the lists read once', async () => {
    const t = await setup({ films: NAMES });
    const visit = t.cards.open('movie', await entry(t), aToZ);
    await rest(t);
    t.clear();
    visit.hold(4);
    visit.sort(zToA);
    expect(titlesIn(visit)).toEqual(['Grove', 'Fen', 'Ember', 'Delta', 'Brook', 'Arbor', 'Acre']);
    // Provider order: account by account, as their providers write them, the first one's list too.
    visit.sort(null);
    expect(titlesIn(visit)).toEqual(['Brook', 'Delta', 'Fen', 'Arbor', 'Ember', 'Acre', 'Grove']);
    await rest(t);
    expect(askedIn(t)).toEqual([]);
    expect(t.holds).toEqual([]);
  });

  it('T13 Provider order after another one: the first list is as its provider writes it', async () => {
    const t = await setup({
      films: { 1: ['Example C (2020)', 'Example A (2020)', 'Example B'], 2: ['Example D'], 3: [] },
    });
    const visit = t.cards.open('movie', await entry(t), aToZ);
    await rest(t);
    expect(titlesIn(visit)).toEqual(['A', 'B', 'C', 'D']);
    visit.sort(null);
    expect(titlesIn(visit)).toEqual(['C', 'A', 'B', 'D']);
  });

  it('T13 Provider order chosen while the first list is read in another one: put right by `settle`', async () => {
    const names = numbered(100, 400).reverse();
    const t = await setup({ films: { 1: names, 2: [], 3: [] } });
    const films = await entry(t);
    let visit = t.cards.open('movie', films, aToZ);
    const asWritten = ['499', '498', '497', '496'];
    for (const how of ['settle', 'open'] as const) {
      for (let i = 0; i < 3; i += 1) await task(t);
      visit.sort(null);
      visit.hold(4);
      await rest(t);
      // Those that are held keep their place, in the order they were read in.
      expect(titlesIn(visit).slice(0, 4)).toEqual(['100', '101', '102', '103']);
      if (how === 'settle') {
        visit.settle();
      } else {
        visit.close();
        visit = t.cards.open('movie', films, null);
      }
      expect(titlesIn(visit).slice(0, 4)).toEqual(asWritten);
      expect(titlesIn(visit)).toHaveLength(400);
      t.cards.forget();
      visit = t.cards.open('movie', films, aToZ);
    }
  });
});

describe('leaving it, and coming back (DESIGN.md §3, §4)', () => {
  it('T14 opened again it is as it was left; another entry, of either kind, lets it go first', async () => {
    const t = await setup();
    const films = await entry(t);
    const visit = t.cards.open('movie', films, null);
    await rest(t);
    const left = visit.state.get();
    visit.close();
    t.clear();
    const back = t.cards.open('movie', await entry(t), null);
    expect(back.state.get()).toBe(left);
    await rest(t);
    expect([askedIn(t), t.holds]).toEqual([[], []]);

    // Series: the films go before a series is asked for.
    const series = await entry(t, 'series');
    t.transport.holding = true;
    const other = t.cards.open('series', series, null);
    expect(back.state.get()).toEqual({ s: 'loading' });
    // The screen that is left closes its own visit, not the new one.
    back.close();
    await rest(t);
    expect(t.transport.pending()).toEqual(['1:get_series:6170']);
    t.transport.holding = false;
    t.transport.release();
    await rest(t);
    expect(comingIn(t, other)).toEqual([]);

    // Movies again: read again, from the cache.
    t.clear();
    const again = t.cards.open('movie', films, null);
    expect(again.state.get()).toEqual({ s: 'loading' });
    await rest(t);
    expect(cardsIn(t, again)).toEqual(WHOLE);
    expect(askedIn(t)).toEqual([]);
    t.cards.forget();
    expect(again.state.get()).toEqual({ s: 'loading' });
  });

  it('T14 what waited is in its place at the next visit; in another order, everything is', async () => {
    const t = await setup({ films: { 1: ['Example B (2020)'], 2: ['Example A (2020)'], 3: [] } });
    const films = await entry(t);
    t.transport.holding = true;
    const visit = t.cards.open('movie', films, aToZ);
    await rest(t);
    t.transport.release();
    await rest(t);
    visit.hold(1);
    t.transport.holding = false;
    t.transport.release();
    await rest(t);
    expect([titlesIn(visit), ready(visit).waiting]).toEqual([['B'], 1]);
    // The rail was read again meanwhile: the same entry, and what is held stays held.
    const same = t.cards.open('movie', await entry(t), aToZ);
    expect(titlesIn(same)).toEqual(['B']);
    same.close();
    const back = t.cards.open('movie', await entry(t), aToZ);
    expect([titlesIn(back), ready(back).waiting]).toEqual([['A', 'B'], 0]);
    back.close();
    expect(titlesIn(t.cards.open('movie', await entry(t), zToA))).toEqual(['B', 'A']);
  });

  it('T15 a category read again behind is joined again whole, the held cards by their keys', async () => {
    const t = await setup({
      films: {
        1: ['Example Brook (2020)', 'Example Delta (2020)'],
        2: ['Example Delta (2020)', 'Example Fen (2020)'],
        3: ['Example Grove (2020)'],
      },
    });
    const visit = t.cards.open('movie', await entry(t), aToZ);
    await rest(t);
    visit.close();
    // 13 h later every list is stale: shown at once, read again behind.
    t.clock.advance(13 * HOUR);
    give(1, ['Example Cove (2020)', 'Example Delta (2020)']);
    give(2, ['Example Fen (2020)', 'Example Arbor (2020)', 'Example Heath (2020)']);
    t.cards.forget();
    const again = t.cards.open('movie', await entry(t), aToZ);
    const seen: (readonly string[])[] = [];
    again.state.subscribe(() => {
      if (again.state.get().s === 'ready') seen.push(titlesIn(again));
      if (seen.length === 1) again.hold(2);
    });
    await rest(t);
    // Brook is gone, Delta is still held and nothing came above it.
    expect(seen[0]).toEqual(['Brook', 'Delta']);
    expect(titlesIn(again)).toEqual(['Delta', 'Fen', 'Grove', 'Heath']);
    expect(cardsIn(t, again)[0]).toBe('1:614002');
    expect(ready(again)).toMatchObject({ waiting: 2, coming: [], apart: [] });
    // Each list was asked for once.
    expect(askedIn(t)).toEqual(['1:6140', '2:6240', '3:6340']);
    again.settle();
    expect(titlesIn(again)).toEqual(['Arbor', 'Cove', 'Delta', 'Fen', 'Grove', 'Heath']);
  });

  it('T15 Provider order chosen while one of two lists is read again: right in any task', async () => {
    const letters = (all: string): string[] => all.split(' ').map((one) => `Example ${one} (2020)`);
    const t = await setup({ films: { 1: letters('D B C A'), 2: letters('Z X Y'), 3: [] } });
    const visit = t.cards.open('movie', await entry(t), aToZ);
    await rest(t);
    expect(titlesIn(visit).join(' ')).toBe('A B C D X Y Z');
    t.clock.advance(13 * HOUR);
    give(2, letters('Z X W Y'));
    const second = (await entry(t)).members.find(({ accountId }) => accountId === t.id(2));
    if (second === undefined) throw new Error('no member');
    await t.titles.movie.items(second);
    const seen = new Set<string>();
    for (let i = 0; i < 40; i += 1) {
      await flush();
      for (const order of [aToZ, null]) visit.sort(order);
      seen.add(titlesIn(visit).join(' '));
      t.clock.advance(0);
    }
    expect([...seen]).toEqual(['D B C A Z X Y', 'D B C A Z X W Y']);
  });

  it('T15 a list that can’t be read again, or that grew past the bound, stays as it was', async () => {
    const t = await setup({ limits: { maxCopies: 9 }, films: { 3: ['Example Voyage (2019)'] } });
    const visit = t.cards.open('movie', await entry(t), null);
    await rest(t);
    const before = cardsIn(t, visit);
    expect(before).toHaveLength(6);
    t.clock.advance(13 * HOUR);
    give(3, numbered(100, 5));
    const third = entryHolding((await t.titles.movie.rail()).groups, t.id(3), '6340');
    const member = third?.members.find(({ accountId }) => accountId === t.id(3));
    if (member === undefined) throw new Error('no member');
    await t.titles.movie.items(member);
    await rest(t);
    expect(cardsIn(t, visit)).toEqual(before);
    expect(apartIn(t, visit)).toEqual(['2:6240 too-many']);

    // Changed once more, and gone when it is read.
    t.clock.advance(13 * HOUR);
    give(3, []);
    const items = vi.spyOn(t.titles.movie, 'items');
    await t.titles.movie.items(member);
    items.mockRejectedValue(fail('PROVIDER_DOWN', 'load-category'));
    await rest(t);
    expect(items).toHaveBeenCalledTimes(2);
    expect(cardsIn(t, visit)).toEqual(before);
    expect(comingIn(t, visit)).toEqual([]);
  });

  it('T15 two lists that grew together past the bound: the second one stays as it was', async () => {
    const t = await setup({
      limits: { maxCopies: 8 },
      films: { 1: numbered(100, 3), 2: numbered(200, 3), 3: [] },
    });
    const visit = t.cards.open('movie', await entry(t), null);
    await rest(t);
    visit.close();
    t.clock.advance(13 * HOUR);
    give(1, numbered(100, 5));
    give(2, numbered(200, 5));
    const films = await entry(t);
    for (const member of films.members) await t.titles.movie.items(member);
    await rest(t);
    const back = t.cards.open('movie', films, null);
    await rest(t);
    expect(cardsIn(t, back)).toHaveLength(8);
    expect(apartIn(t, back)).toEqual([]);
  });

  it('T15 changed while a film was open: as it was left at once, then with what is new', async () => {
    const t = await setup({ films: { 1: ['Example B (2020)'], 2: [], 3: ['Example C'] } });
    const visit = t.cards.open('movie', await entry(t), null);
    await rest(t);
    const [, before] = ready(visit).cards;
    visit.close();
    t.clock.advance(13 * HOUR);
    give(1, ['Example A (2020)', 'Example B (2020)']);
    await t.titles.movie.items((await entry(t)).members[0] as CategoryGroup['members'][number]);
    await rest(t);
    expect(titlesIn(visit)).toEqual(['B', 'C']);
    const back = t.cards.open('movie', await entry(t), null);
    back.hold(1);
    expect(titlesIn(back)).toEqual(['B', 'C']);
    await rest(t);
    expect(titlesIn(back)).toEqual(['B', 'C', 'A']);
    // Account 3's names weren't read again for a list of account 1: its copy is the one it was.
    const [, after] = ready(back).cards;
    expect(after).not.toBe(before);
    expect(after?.sources[0]).toBe(before?.sources[0]);
    back.settle();
    expect(titlesIn(back)).toEqual(['A', 'B', 'C']);
  });

  it('T16 closed, it asks for nothing more, and what comes late is dropped', async () => {
    const t = await setup();
    const films = await entry(t);
    t.transport.holding = true;
    const visit = t.cards.open('movie', films, null);
    await rest(t);
    t.transport.release();
    await rest(t);
    const left = visit.state.get();
    expect(t.transport.pending()).toEqual(['2:get_vod_streams:6240']);
    visit.close();
    await rest(t);
    expect(t.transport.requests.map(({ n, aborted }) => [n, aborted])).toEqual([
      [1, false],
      [2, true],
    ]);
    t.transport.holding = false;
    t.clock.advance(CARD_LIMITS.overtakeAfterMs);
    visit.retry();
    visit.sort(aToZ);
    visit.settle();
    await rest(t);
    expect(t.transport.requests).toHaveLength(2);
    expect(visit.state.get()).toBe(left);
    expect(t.holds.filter((one) => one.startsWith('hold'))).toHaveLength(2);
    expect(t.holds.filter((one) => one.startsWith('release'))).toHaveLength(2);
  });

  it('T17 an account that joins goes on the entry; one that leaves or changes server opens it again', async () => {
    const t = await setup({ statuses: { 3: EXPIRED } });
    const visit = t.cards.open('movie', await entry(t), null);
    await rest(t);
    expect(cardsIn(t, visit)).toHaveLength(8);
    const says = (n: number, state: 'active' | 'expired'): void =>
      t.views.update((views) =>
        views.map((view) =>
          view.id === t.id(n) ? { ...view, status: { ...view.status, state } } : view,
        ),
      );
    // Account 3 joins: its films come after those shown. Then account 2 leaves: another entry.
    says(3, 'active');
    const joined = t.cards.open('movie', await entry(t), null);
    expect(cardsIn(t, joined)).toHaveLength(8);
    expect(comingIn(t, joined)).toEqual([3]);
    await rest(t);
    expect(cardsIn(t, joined)).toEqual(WHOLE);
    says(2, 'expired');
    const less = t.cards.open('movie', await entry(t), null);
    await rest(t);
    expect(cardsIn(t, less)).toHaveLength(6);
    // Account 3 is on another server, its library kept: the same category ID, other films.
    replaced.add(3);
    const moved = t.cards.open('movie', await entry(t), null);
    expect(moved.state.get()).toEqual({ s: 'loading' });
    await rest(t);
    expect(cardsIn(t, moved)).toHaveLength(6);
  });

  it('T17b one alone is left, the account in use having ended: HD and 4K are two cards (US-71 AC12), one again with the other back', async () => {
    const t = await setup({
      films: { 2: ['Example (2020)', 'Example 4K (2020)'] },
      statuses: { 1: EXPIRED, 3: EXPIRED },
    });
    const visit = t.cards.open('movie', await entry(t, 'movie', [2, '6240']), null);
    await rest(t);
    expect(cardsIn(t, visit)).toEqual(['2:624001', '2:624002']);
    t.views.update((views) =>
      views.map((view) =>
        view.id === t.id(1) ? { ...view, status: { ...view.status, state: 'active' } } : view,
      ),
    );
    const both = t.cards.open('movie', await entry(t, 'movie', [2, '6240']), null);
    await rest(t);
    expect(cardsIn(t, both)).toContain('2:624001 2:624002');
  });

  it('T17 while accounts are still to answer, one that is missing keeps its films; at the end it doesn’t', async () => {
    const t = await setup();
    const whole = await entry(t);
    const of = (...accounts: readonly number[]): CategoryGroup => ({
      ...whole,
      members: accounts.map((n) => {
        const found = whole.members.find(({ accountId }) => accountId === t.id(n));
        if (found === undefined) throw new Error(`no account ${String(n)}`);
        return found;
      }),
    });
    // Account 2 answers first, then 1, then 3: each joins what is shown.
    const first = t.cards.open('movie', of(2), null, true);
    await rest(t);
    const shown = cardsIn(t, first);
    expect(shown.length).toBeGreaterThan(0);
    t.cards.open('movie', of(1, 2), null, true);
    await rest(t);
    const visit = t.cards.open('movie', of(1, 2, 3), null);
    expect(cardsIn(t, visit).length).toBeGreaterThan(shown.length);
    await rest(t);
    const all = cardsIn(t, visit);
    expect(all).toHaveLength(WHOLE.length);
    expect(askedIn(t)).toEqual(['2:6240', '1:6140', '3:6340']);
    visit.close();
    // Back, the rail coming account by account again: everything is there at once.
    const back = t.cards.open('movie', of(1), null, true);
    expect(cardsIn(t, back)).toEqual(all);
    expect(cardsIn(t, t.cards.open('movie', of(1, 2, 3), null))).toEqual(all);
    // The whole rail without account 3: its films go.
    const less = t.cards.open('movie', of(1, 2), null);
    expect(less.state.get()).toEqual({ s: 'loading' });
    await rest(t);
    expect(cardsIn(t, less).length).toBeLessThan(all.length);
    // Another account in use: its pictures come first, so it is read anew.
    expect(t.cards.open('movie', of(2, 1), null).state.get()).toEqual({ s: 'loading' });
  });

  it('T19 left while accounts were coming and opened again, they go on joining', async () => {
    const t = await setup();
    const films = await entry(t);
    t.transport.holding = true;
    const visit = t.cards.open('movie', films, null);
    await rest(t);
    t.transport.release();
    await rest(t);
    visit.close();
    t.clear();
    t.transport.holding = false;
    const back = t.cards.open('movie', films, null);
    expect(cardsIn(t, back)).toHaveLength(5);
    expect(comingIn(t, back)).toEqual([2, 3]);
    await rest(t);
    expect(askedIn(t)).toEqual(['2:6240', '3:6340']);
    expect(cardsIn(t, back)).toEqual(WHOLE);
  });

  it('T19 so does a first list left when half of it was read: no card is lost, none is twice', async () => {
    const names = numbered(100, 120);
    const t = await setup({ films: { 1: names, 2: names.slice(0, 60), 3: [] } });
    const films = await entry(t);
    const visit = t.cards.open('movie', films, null);
    await task(t);
    visit.close();
    await rest(t);
    expect(cardsIn(t, visit)).toHaveLength(50);
    t.clear();
    const back = t.cards.open('movie', films, null);
    const least: number[] = [];
    const stop = back.state.subscribe(() => least.push(ready(back).cards.length));
    await rest(t);
    stop();
    expect(Math.min(...least)).toBeGreaterThanOrEqual(50);
    const all = cardsIn(t, back);
    expect(all).toHaveLength(120);
    expect(all.filter((card) => card.includes(' '))).toHaveLength(60);
    expect(titlesIn(back)).toEqual(names.map((name) => name.slice('Example '.length, -7)));
    // The first list was in the cache.
    expect(askedIn(t)).toEqual(['2:6240', '3:6340']);
  });

  it('T19 its category is empty when it is read again, and it is left in any task: its old films go', async () => {
    for (let tasks = 1; tasks <= 6; tasks += 1) {
      const t = await setup({ films: { 1: numbered(100, 120) } });
      const group = await entry(t);
      const members = group.members.filter(({ accountId }) => accountId === t.id(1));
      const [member] = members;
      if (member === undefined) throw new Error('no member');
      const films = { ...group, members };
      const visit = t.cards.open('movie', films, null);
      await task(t);
      visit.close();
      expect(cardsIn(t, visit)).toHaveLength(50);
      t.clock.advance(13 * HOUR);
      give(1, []);
      await t.titles.movie.items(member);
      await rest(t);
      const back = t.cards.open('movie', films, null);
      for (let i = 0; i < tasks; i += 1) await task(t);
      back.close();
      await rest(t);
      const last = t.cards.open('movie', films, null);
      await rest(t);
      expect([tasks, cardsIn(t, last), comingIn(t, last)]).toEqual([tasks, [], []]);
      t.cards.forget();
      t.close();
    }
  });

  it('T19 and another account’s, the first one being slow: the cards held at Back stay', async () => {
    const t = await setup({ films: { 1: numbered(100, 60), 2: numbered(200, 300), 3: [] } });
    const films = await entry(t);
    t.transport.holding = true;
    const visit = t.cards.open('movie', films, null);
    await rest(t);
    t.clock.advance(CARD_LIMITS.overtakeAfterMs);
    await rest(t);
    t.transport.release(2);
    await task(t);
    expect(cardsIn(t, visit)).toHaveLength(50);
    visit.close();
    t.clear();
    t.transport.holding = false;
    const back = t.cards.open('movie', films, null);
    back.hold(4);
    const seen = new Set<string>();
    const stop = back.state.subscribe(() => seen.add(titlesIn(back).slice(0, 4).join(' ')));
    await rest(t);
    stop();
    expect([...seen]).toEqual(['200 201 202 203']);
    expect(comingIn(t, back)).toEqual([]);
    // As if it had not been left: account 2's, then what account 1 adds.
    const written = [...numbered(200, 300), ...numbered(100, 60)];
    expect(titlesIn(back)).toEqual(written.map((name) => name.slice('Example '.length, -7)));
    expect(askedIn(t)).toEqual(['1:6140', '3:6340']);
  });

  it('T19 what is shown of a list left half read stays while it is read again, in any order', async () => {
    const t = await setup({ films: { 1: numbered(100, 400).reverse(), 2: [], 3: [] } });
    const films = await entry(t);
    const visit = t.cards.open('movie', films, aToZ);
    await task(t);
    await task(t);
    visit.sort(zToA);
    visit.hold(4);
    t.clock.advance(CARD_LIMITS.publishEveryMs);
    await task(t);
    const { cards, waiting } = ready(visit);
    expect(waiting).toBeGreaterThan(0);
    visit.close();
    await rest(t);
    // Back puts things in their places, and so does another order: no card goes.
    const back = t.cards.open('movie', films, zToA);
    expect(titlesIn(back)).toEqual([...titlesIn(back)].sort().reverse());
    expect(ready(back).cards).toHaveLength(cards.length);
    back.sort(null);
    expect(ready(back).cards).toHaveLength(cards.length);
    back.hold(4);
    await rest(t);
    expect(titlesIn(back).slice(0, 4)).toEqual(['149', '148', '147', '146']);
    back.settle();
    expect(titlesIn(back)).toEqual(Array.from({ length: 400 }, (_, i) => String(499 - i)));
  });

  it('T19 so does it when its account’s list before it was empty, and it takes over 3 s', async () => {
    const second: FixtureCategory = {
      id: 6145,
      name: 'FR: EXAMPLE FILMS',
      items: numbered(100, 120).map((name, at) => ({ id: 614501 + at, name })),
    };
    const t = await setup({ films: { 1: [], 2: [], 3: [] }, more: { 1: [second] } });
    const films = await entry(t);
    const visit = t.cards.open('movie', films, null);
    await vi.waitFor(async () => {
      await task(t);
      expect(cardsIn(t, visit)).toHaveLength(50);
    });
    visit.close();
    await rest(t);
    const back = t.cards.open('movie', films, null);
    const least: number[] = [];
    const stop = back.state.subscribe(() => least.push(ready(back).cards.length));
    t.clock.advance(CARD_LIMITS.overtakeAfterMs);
    await rest(t);
    stop();
    expect(Math.min(...least)).toBeGreaterThanOrEqual(50);
    expect(cardsIn(t, back)).toHaveLength(120);
  });

  it('T19 left in any task and opened again, sorted in any task: the same cards in the end', async () => {
    const names = numbered(100, 60);
    for (let tasks = 1; tasks <= 14; tasks += 1) {
      for (const what of ['left', 'sorted'] as const) {
        const t = await setup({ films: { 1: names, 2: numbered(130, 60), 3: numbered(170, 30) } });
        const films = await entry(t);
        let visit = t.cards.open('movie', films, what === 'left' ? zToA : aToZ);
        for (let i = 0; i < tasks; i += 1) await task(t);
        if (what === 'left') {
          visit.close();
          visit = t.cards.open('movie', films, zToA);
        } else {
          visit.sort(zToA);
        }
        await rest(t);
        expect(titlesIn(visit)).toEqual(Array.from({ length: 100 }, (_, i) => String(199 - i)));
        expect(ready(visit)).toMatchObject({ waiting: 0, coming: [], apart: [] });
        expect(ready(visit).cards.flatMap(({ sources }) => sources)).toHaveLength(150);
        t.cards.forget();
        t.close();
      }
    }
    current = undefined;
    // 28 entries: half a second alone, over 2 s when the build container is busy.
  }, 30_000);
});

it('T20 the cards held are those shown, until they are let go', async () => {
  const t = await setup();
  const films = await entry(t);
  expect(t.cards.held()).toEqual([]);
  const visit = t.cards.open('movie', films, null);
  await rest(t);
  const { cards } = ready(visit);
  visit.close();
  expect(t.cards.held()).toBe(cards);
  t.cards.forget();
  expect(t.cards.held()).toEqual([]);
});

it('T18 no log line holds a title, a category, an account or a host', async () => {
  const t = await setup({ limits: { maxCopies: 6 } });
  const films = await entry(t);
  t.transport.tooLarge.add('3:6340');
  t.cards.open('movie', films, null);
  await rest(t);
  expect(t.log.lines.map(({ fields }) => fields)).toEqual([
    { code: 'CATEGORY_TOO_LARGE', op: 'load-category' },
    { kind: 'movie', lists: 1, apart: 2, copies: 5, cards: 5, ms: 0 },
  ]);
  const lines = JSON.stringify(t.log.lines);
  for (const secret of [t.id(1), t.id(3), 'provider.example', 'USER', 'PASS', 'Example', '6140']) {
    expect(lines).not.toContain(secret);
  }
});
