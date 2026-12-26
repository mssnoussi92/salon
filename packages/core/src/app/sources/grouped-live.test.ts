// Grouped Live TV's specifications (CORE-19d; ADR-0020 §4; OD-15 item 1): G2–G8, G11, G12 and G14,
// the design PR's `it.todo` (formerly in sources.test.ts) with their IDs kept, and the cases its
// build added. G1 and G13 are grouped-live-setting.test.ts's; G9, G10 and G15 are
// grouped-live-favourites.test.ts's. They run against the real data runtime behind the in-process RPC
// under CORE-19a's pool, AccountsView, and a real salon-library (grouped-live.test-support.ts). The
// panels answer from QA-02b's three overlapping catalogues: account 1 is catalogue a (the account in
// use), 2 is b, 3 is c. The rows' rules themselves are grouping.test.ts's. Placeholders only
// (AGENTS.md rule 2).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { failureOf, flush, NOW } from '../../data/catalogue.test-support.ts';
import {
  createCategoryReader,
  fail,
  libraryKeyOf,
  sourceKeyOf,
  type SourcePrefs,
} from '../../domain/index.ts';
import { RETRY_MS } from '../../data/tag-rules.ts';
import { ACTIVE, HOUR } from '../accounts/accounts.test-support.ts';
import { EXPIRED, lateTagger } from './finder.test-support.ts';
import {
  notesIn,
  railOf,
  rowsIn,
  setupGrouped,
  type GroupedSetup,
  type TestGrouped,
} from './grouped-live.test-support.ts';
import { zapEntriesOfRows } from './grouping.ts';
import type { GroupedChange, GroupedChannels, GroupedRail, LiveGroup } from './types.ts';

interface FixtureCategory {
  readonly id: number;
  readonly name: string;
  readonly items: readonly { readonly id: number; readonly name: string }[];
}
interface FixtureCatalogue {
  readonly live: readonly FixtureCategory[];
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

let fixtures: Fixtures;
let current: TestGrouped | undefined;
let catalogues: Map<number, FixtureCatalogue>;

beforeAll(async () => {
  fixtures = await vi.importActual<Fixtures>('../../../../test-fixtures/accounts/index.ts');
});

afterEach(() => {
  // Non-negotiable 5: no request of any spec listed a whole catalogue.
  const whole = current?.transport.requests.filter((request) => request.whole) ?? [];
  current?.close();
  current = undefined;
  if (whole.length > 0) throw new Error(`a whole catalogue was listed: ${whole[0]?.call ?? ''}`);
});

interface Setup extends Omit<GroupedSetup, 'answer'> {
  /** Marks what account `n`'s panel flags adult: a category or a channel, by its ID. */
  readonly flagged?: Readonly<Record<number, string>>;
}

async function setup({ flagged, ...o }: Setup = {}): Promise<TestGrouped> {
  const { a, b, c } = fixtures.MOCK_ACCOUNT_CATALOGUES;
  catalogues = new Map([
    [1, a],
    [2, b],
    [3, c],
  ]);
  current = await setupGrouped({
    answer: (n, action, params, now) => {
      const catalogue = catalogues.get(n);
      if (catalogue === undefined) return undefined;
      const answer = fixtures.accountAnswer(catalogue, action, params, now);
      const id = flagged?.[n];
      if (id === undefined || !Array.isArray(answer)) return answer;
      const field = action === 'get_live_categories' ? 'category_id' : 'stream_id';
      return answer.map((one: Readonly<Record<string, unknown>>) =>
        String(one[field]) === id ? { ...one, is_adult: '1' } : one,
      );
    },
    ...o,
  });
  return current;
}

/** Account `n`'s panel lists more live categories after its own. */
function addLive(n: number, ...extra: readonly FixtureCategory[]): void {
  const base = catalogues.get(n);
  if (base === undefined) throw new Error(`no catalogue ${String(n)}`);
  catalogues.set(n, { ...base, live: [...base.live, ...extra] });
}

/** The entry that holds account `n`'s category. */
function entry(t: TestGrouped, rail: GroupedRail, n: number, categoryId: string): LiveGroup {
  const found = rail.groups.find((group) =>
    group.members.some((m) => m.accountId === t.id(n) && m.category.id === categoryId),
  );
  if (found === undefined) throw new Error(`no entry holds ${String(n)}:${categoryId}`);
  return found;
}

/** What `onChanged` said, `rail`, `favourites` or `<n>:<categoryId>`. */
function changesOf(t: TestGrouped): { readonly seen: string[]; readonly stop: () => void } {
  const seen: string[] = [];
  const stop = t.grouped.onChanged((change: GroupedChange) => {
    seen.push(
      change.what === 'channels'
        ? `${String(t.number(change.accountId))}:${change.categoryId}`
        : change.what,
    );
  });
  return { seen, stop };
}

const NEWS = 'FR | Example News: 1:6110 2:6210 3:6310';
/** The rail of a, b and c with the default choices: German is another language, so hidden. */
const RAIL = [
  NEWS,
  'FR | Example Sports: 1:6111 2:6211',
  'AR | أخبار مثال: 1:6113 2:6213 3:6313',
  'Example Kids | أطفال مثال: 1:6114 3:6314',
  'Example Tunisia تونس: 1:6115 2:6214',
  'Example Sports HD: 2:6212',
  'Example Sports | رياضة مثال: 3:6311',
];

const prefsOf = (t: Parameters<NonNullable<GroupedSetup['seed']>>[0], n: number): SourcePrefs => ({
  libraryKey: t.key(n),
  sort: {},
  showAdult: false,
  updatedAt: NOW,
});

const ADULT: FixtureCategory = {
  id: 6119,
  name: 'Example 18+',
  items: [{ id: 611901, name: 'Example Night' }],
};

describe('the rail (ADR-0020 §4.2, §4.3)', () => {
  it('G2, G4: one entry per category key: the account in use has it first, in its order, then account by account', async () => {
    const t = await setup();
    const rail = await t.grouped.rail();
    expect(railOf(t, rail)).toEqual(RAIL);
    expect(rail.notes).toEqual([]);
    // One list per account, and nothing else.
    expect(t.sent(2)).toEqual(['get_live_categories']);
    expect(t.sent(3)).toEqual(['get_live_categories']);
  });

  it('G4: with account 3 in use its order leads, then 1 and 2 in the saved order', async () => {
    const t = await setup();
    t.use(3);
    expect(railOf(t, await t.grouped.rail())).toEqual([
      'French Example News: 3:6310 1:6110 2:6210',
      'Example Sports | رياضة مثال: 3:6311',
      'AR - أخبار مثال: 3:6313 1:6113 2:6213',
      'Example Kids | أطفال مثال: 3:6314 1:6114',
      'FR | Example Sports: 1:6111 2:6211',
      'Example Tunisia تونس: 1:6115 2:6214',
      'Example Sports HD: 2:6212',
    ]);
  });

  it('G2: several categories of one account with one key are members of one entry, read one after the other', async () => {
    const t = await setup();
    addLive(2, {
      id: 6215,
      name: 'FR: Example News',
      items: [
        { id: 621501, name: 'FR: Example Région HD' },
        { id: 621001, name: 'Example Info HD' },
      ],
    });
    const rail = await t.grouped.rail();
    expect(railOf(t, rail)[0]).toBe('FR | Example News: 1:6110 2:6210 2:6215 3:6310');

    t.transport.holding = true;
    const opened = t.grouped.channels(entry(t, rail, 1, '6110'));
    await flush();
    expect(t.transport.pending()).toEqual([
      '1:get_live_streams:6110',
      '2:get_live_streams:6210',
      '3:get_live_streams:6310',
    ]);
    t.transport.release();
    await flush();
    expect(t.transport.pending()).toEqual(['2:get_live_streams:6215']);
    t.transport.release();
    const rows = rowsIn(t, await opened);
    expect(rows).toContain('1:611005 2:621501');
    // b lists Info HD in both: one source of the row.
    expect(rows[0]).toBe('1:611001 2:621001 2:621002 3:631001');
  });

  it("G3: each member under its own library's switches and overrides; an entry shows when one does", async () => {
    const t = await setup({
      seed: async (s) => {
        // On b's server: Arabic off, and the untagged sports hidden by hand. On c's: German shown.
        await s.library.repo.setSourcePrefs({
          ...prefsOf(s, 2),
          contentLanguages: { fr: true, ar: false, en: true, sub: true },
        });
        const override = { kind: 'live', reason: 'user', updatedAt: NOW } as const;
        await s.library.repo.setCategoryPref({
          ...override,
          libraryKey: s.key(2),
          categoryId: '6212',
          visibility: 'hide',
          nameSnapshot: 'example sports hd',
        });
        await s.library.repo.setCategoryPref({
          ...override,
          libraryKey: s.key(3),
          categoryId: '6312',
          visibility: 'show',
          nameSnapshot: 'de example sports',
        });
      },
    });
    expect(railOf(t, await t.grouped.rail())).toEqual([
      NEWS,
      'FR | Example Sports: 1:6111 2:6211',
      // Hidden on a, shown on c: the entry keeps a's place.
      'DE | Example Sports: (1:6112) 3:6312',
      'AR | أخبار مثال: 1:6113 (2:6213) 3:6313',
      'Example Kids | أطفال مثال: 1:6114 3:6314',
      'Example Tunisia تونس: 1:6115 (2:6214)',
      'Example Sports | رياضة مثال: 3:6311',
    ]);
  });

  it('G3: an adult category shows for the server whose adult switch is on, its channels marked adult', async () => {
    const t = await setup({
      accounts: [1, 2],
      seed: (s) => s.library.repo.setSourcePrefs({ ...prefsOf(s, 2), showAdult: true }),
      // a's panel flags it; b's says it by the name only: adult both, so one entry.
      flagged: { 1: '6119' },
    });
    addLive(1, ADULT);
    addLive(2, { ...ADULT, id: 6219, items: [{ id: 621901, name: 'Example Night HD' }] });
    // The account in use's list was read before its panel had it.
    const rail = await t.grouped.rail({ forceRefresh: true });
    const adult = entry(t, rail, 2, '6219');
    expect(adult.members.map((member) => member.visible)).toEqual([false, true]);
    t.clear();
    const { rows } = await t.grouped.channels(adult);
    expect(rowsIn(t, { rows })).toEqual(['2:621901']);
    expect(rows[0]?.sources[0].item.adult).toBe(true);
    // G5: the hidden member is not read.
    expect(t.sent(1)).toEqual([]);
  });

  it('two accounts on one server share its choices, each judged in its own list', async () => {
    const t = await setup({ sharing: { 2: 1, 3: 1 } });
    await t.languages.setSelection({ fr: false, ar: true, en: true, sub: true });
    expect(railOf(t, await t.grouped.rail())).toEqual(RAIL.slice(2));
  });
});

describe('an entry (ADR-0020 §4.5, §4.6, §4.8)', () => {
  it('G5: one category per account, side by side, in the `visible` lane', async () => {
    const t = await setup();
    const rail = await t.grouped.rail();
    t.clear();
    await t.grouped.channels(entry(t, rail, 1, '6110'));
    expect(t.transport.requests.map(({ n, call, priority }) => [n, call, priority])).toEqual([
      [1, 'get_live_streams:6110', 'visible'],
      [2, 'get_live_streams:6210', 'visible'],
      [3, 'get_live_streams:6310', 'visible'],
    ]);
  });

  it('G7, G8: one row per channel with its sources, the first account leading; the zap order names each account', async () => {
    const t = await setup();
    const news = entry(t, await t.grouped.rail(), 1, '6110');
    const { rows } = await t.grouped.channels(news);
    expect(rowsIn(t, { rows })).toEqual([
      '1:611001 2:621001 2:621002 3:631001',
      '1:611002 3:631002',
      '1:611003 2:621003 3:631003',
      '1:611004 2:621004',
      '1:611005',
    ]);
    t.use(2);
    const again = await t.grouped.channels(entry(t, await t.grouped.rail(), 1, '6110'));
    expect(
      zapEntriesOfRows(again.rows).map(({ accountId, itemKey }) => [
        accountId === undefined ? 0 : t.number(accountId),
        itemKey,
      ]),
    ).toEqual([
      [2, `${t.key(2)}|live|621001`],
      [2, `${t.key(2)}|live|621003`],
      [2, `${t.key(2)}|live|621004`],
      [1, `${t.key(1)}|live|611002`],
      [1, `${t.key(1)}|live|611005`],
    ]);
  });

  it('G6: a member too big for the device, or a panel that is down, gets a note; the others show', async () => {
    const t = await setup();
    t.transport.tooLarge.add('2:6210');
    const rail = await t.grouped.rail();
    t.transport.failing.add('3:get_live_streams');
    const news = entry(t, rail, 1, '6110');
    const opened = await t.grouped.channels(news);
    expect(notesIn(t, opened)).toEqual(['2:CATEGORY_TOO_LARGE', '3:PROVIDER_DOWN']);
    expect(rowsIn(t, opened)).toEqual(['1:611001', '1:611002', '1:611003', '1:611004', '1:611005']);
    // Said once in the log until the account answers.
    await t.grouped.channels(news);
    const codes = (): unknown[] => t.log.lines.map(({ fields }) => fields);
    const op = 'load-category';
    expect(codes()).toEqual([
      { code: 'CATEGORY_TOO_LARGE', op },
      { code: 'PROVIDER_DOWN', op },
    ]);
  });

  it('G6: an account that is down, or whose secrets are gone, is left out of the rail with a note', async () => {
    const t = await setup();
    t.transport.failing.add('2:get_live_categories');
    t.secrets.delete(t.id(3));
    const rail = await t.grouped.rail();
    expect(notesIn(t, rail)).toEqual(['2:PROVIDER_DOWN', '3:STORAGE_LOST']);
    expect(railOf(t, rail)).toHaveLength(5);
  });

  it('when no account answers it rejects with the first one’s failure, as the plain lists do', async () => {
    const t = await setup({ accounts: [1, 2] });
    const news = entry(t, await t.grouped.rail(), 1, '6110');
    t.transport.tooLarge.add('1:6110');
    t.transport.failing.add('2:get_live_streams');
    const failure = await failureOf(t.grouped.channels(news));
    expect(failure).toMatchObject({ code: 'CATEGORY_TOO_LARGE', op: 'load-category' });
  });

  it("a panel that doesn't answer holds nobody back: onPartial gives what is in, in the final order", async () => {
    const t = await setup();
    const rail = await t.grouped.rail();
    t.transport.holding = true;
    const soFar: string[][] = [];
    const opened = t.grouped.channels(entry(t, rail, 1, '6110'), {
      onPartial: (partial: GroupedChannels) => soFar.push(rowsIn(t, partial)),
    });
    await flush();
    expect(soFar).toEqual([]);
    t.transport.release(3);
    await flush();
    t.transport.release(2);
    await flush();
    const both = ['2:621001 2:621002 3:631001', '2:621003 3:631003', '2:621004', '3:631002'];
    expect(soFar).toEqual([['3:631001', '3:631002', '3:631003'], both]);
    t.transport.failing.add('1:get_live_streams');
    t.transport.release(1);
    const final = await opened;
    expect(rowsIn(t, final)).toEqual(both);
    expect(notesIn(t, final)).toEqual(['1:PROVIDER_DOWN']);
    expect(soFar).toHaveLength(2);
  });

  it('an adult channel of an ordinary category hides with its own server’s adult categories', async () => {
    const t = await setup({ accounts: [1, 2], flagged: { 1: '611001', 2: '621001' } });
    const news = entry(t, await t.grouped.rail(), 1, '6110');
    const info = async (): Promise<string | undefined> =>
      rowsIn(t, await t.grouped.channels(news)).find((row) => row.includes('2:621002'));
    expect(await info()).toBe('2:621002');
    await t.languages.setShowAdult(true);
    expect(await info()).toBe('1:611001 2:621002');
  });

  it('an abort rejects, sends nothing more, and lets every hold go', async () => {
    const t = await setup();
    const rail = await t.grouped.rail();
    t.clear();
    t.transport.holding = true;
    const away = new AbortController();
    const partial = vi.fn();
    const opened = failureOf(
      t.grouped.channels(entry(t, rail, 1, '6110'), { signal: away.signal, onPartial: partial }),
    );
    await flush();
    away.abort();
    expect(await opened).toMatchObject({ code: 'UNKNOWN', op: 'load-category' });
    await flush();
    expect(t.transport.requests.map((request) => request.aborted)).toEqual([true, true, true]);
    expect(t.holds.filter((hold) => hold.startsWith('hold'))).toHaveLength(3);
    expect(t.holds.filter((hold) => hold.startsWith('release'))).toHaveLength(3);
    expect(partial).not.toHaveBeenCalled();
    expect(t.log.lines).toEqual([]);

    // Aborted before it starts: nothing is held.
    t.clear();
    await failureOf(t.grouped.rail({ signal: away.signal }));
    expect(t.holds).toEqual([]);
  });

  it('G14: its holds are `read`, let go with the answer; the account in use opens nothing twice', async () => {
    const t = await setup();
    const opened: string[] = [];
    t.pool.open.subscribe((ids) => opened.push(ids.map((id) => t.number(id)).join(' ')));
    const rail = await t.grouped.rail();
    await t.grouped.channels(entry(t, rail, 1, '6110'));
    expect(opened).toEqual(['1 2', '1 2 3']);
    expect([...new Set(t.holds)].sort()).toEqual([
      'hold:read:1',
      'hold:read:2',
      'hold:read:3',
      'release:1',
      'release:2',
      'release:3',
    ]);
    expect(t.holds.filter((hold) => hold.startsWith('hold'))).toHaveLength(6);
  });
});

describe('more accounts than the pool keeps lookup sessions (ADR-0020 §1.4)', () => {
  /** Accounts 1 to `count`, on catalogues a, b, c, a, …, with their requests held. */
  async function many(count: number): Promise<{ t: TestGrouped; all: readonly string[] }> {
    const accounts = Array.from({ length: count }, (_, i) => i + 1);
    const t = await setup({ accounts, slowSecrets: true });
    const { a, b, c } = fixtures.MOCK_ACCOUNT_CATALOGUES;
    for (const n of accounts) catalogues.set(n, [c, a, b][n % 3] ?? a);
    t.transport.holding = true;
    return { t, all: accounts.map(String) };
  }

  /** Answers what the panels hold, one round after the other, until it settles. */
  async function answered<T>(t: TestGrouped, asked: Promise<T>): Promise<T> {
    let settled = false;
    const end = (): void => {
      settled = true;
    };
    asked.then(end, end);
    for (let rounds = 0; !settled && rounds < 50; rounds += 1) {
      await flush();
      t.transport.release();
    }
    return asked;
  }

  /** The requests as `<n>`, or `<n> aborted`. */
  const requests = (t: TestGrouped): string[] =>
    t.transport.requests.map(({ n, aborted }) => `${String(n)}${aborted ? ' aborted' : ''}`).sort();

  it.each([5, 6, 7, 9])(
    '%i accounts: the rail, then an entry, read each one once and leave none out',
    async (count) => {
      const { t, all } = await many(count);
      const rail = await answered(t, t.grouped.rail());
      expect(notesIn(t, rail)).toEqual([]);
      // The account in use's list is in already (setupFinder).
      expect(requests(t)).toEqual(all.slice(1));
      const news = entry(t, rail, 1, '6110');
      expect(news.members.map(({ accountId }) => String(t.number(accountId)))).toEqual(all);

      t.clear();
      const opened = await answered(t, t.grouped.channels(news));
      expect(notesIn(t, opened)).toEqual([]);
      expect(requests(t)).toEqual(all);
      const from = opened.rows[0]?.sources.map(({ accountId }) => String(t.number(accountId)));
      expect([...new Set(from)]).toEqual(all);
    },
  );

  it.each([6, 9])(
    '%i accounts: an entry opened while the rail is being read cuts none of its reads off',
    async (count) => {
      const { t, all } = await many(count);
      const news = entry(t, await answered(t, t.grouped.rail()), 1, '6110');
      t.clear();
      const rail = t.grouped.rail({ forceRefresh: true });
      await flush();
      const opened = t.grouped.channels(news);
      await flush();
      // Two of the rail's accounts answer: it goes on to the next ones, the entry still reads.
      for (const n of [2, 1]) {
        t.transport.release(n);
        await flush();
      }
      const [again, channels] = await answered(t, Promise.all([rail, opened]));
      expect([...notesIn(t, again), ...notesIn(t, channels)]).toEqual([]);
      expect(requests(t)).toEqual([...all, ...all].sort());
    },
  );

  it.each([7, 9])(
    '%i accounts: the film and series rails asked for while the live one is being read cut none of its reads off',
    async (count) => {
      const { t, all } = await many(count);
      const live = t.grouped.rail();
      await flush();
      const titles = [t.titles.movie.rail(), t.titles.series.rail()];
      const rails = await answered(t, Promise.all([live, ...titles]));
      expect(rails.flatMap((rail) => notesIn(t, rail))).toEqual([]);
      expect(requests(t)).toEqual([1, 2, 3].flatMap(() => all.slice(1)).sort());
      for (const { groups } of rails) {
        expect(groups[0]?.members.map(({ accountId }) => String(t.number(accountId)))).toEqual(all);
      }
    },
  );

  it('22 accounts, 19 that never answer: the others are in within seconds; one that takes 9 s joins, and nothing is asked twice', async () => {
    const { t } = await many(22);
    t.transport.holding = false;
    // The two that answer come last, and the slow one is among the first.
    const alive = [1, 21, 22];
    t.transport.pace = (n) => (alive.includes(n) ? 0 : n === 2 ? 9_000 : 'never');
    const partial: number[][] = [];
    const away = new AbortController();
    const rail = failureOf(
      t.grouped.rail({
        signal: away.signal,
        onPartial: ({ groups }) =>
          partial.push((groups[0]?.members ?? []).map(({ accountId }) => t.number(accountId))),
      }),
    );
    const passing = async (ms: number): Promise<void> => {
      for (let left = ms; left > 0; left -= 100) {
        t.clock.advance(100);
        await flush();
      }
    };
    await flush();
    await passing(5_000);
    expect(partial[partial.length - 1]).toEqual(alive);
    await passing(4_500);
    expect(partial[partial.length - 1]).toEqual([1, 2, 21, 22]);
    expect(requests(t)).toEqual(Array.from({ length: 21 }, (_, i) => String(i + 2)).sort());
    // Left: what waits is given up.
    away.abort();
    await rail;
    expect(t.transport.requests.filter(({ to }) => to === undefined)).toEqual([]);
  });

  it('an abort: the accounts still waiting are never held, and the next call reads them all', async () => {
    const { t, all } = await many(7);
    const away = new AbortController();
    const rail = failureOf(t.grouped.rail({ signal: away.signal }));
    await flush();
    away.abort();
    expect(await rail).toMatchObject({ code: 'UNKNOWN', op: 'load-categories' });
    await flush();
    const held = t.holds.filter((hold) => hold.startsWith('hold'));
    // Account 1's list needs no request: it answered, and account 5 took its turn.
    expect(held.sort()).toEqual([1, 2, 3, 4, 5].map((n) => `hold:read:${String(n)}`));
    expect(t.holds.filter((hold) => hold.startsWith('release'))).toHaveLength(held.length);

    t.clear();
    const again = await answered(t, t.grouped.rail());
    expect(notesIn(t, again)).toEqual([]);
    expect(requests(t)).toEqual(all.slice(1));
  });
});

describe('hide this category (ADR-0020 §4.4)', () => {
  it('G11: a `hide` override for every visible member in its own library, and one change', async () => {
    const t = await setup();
    const rail = await t.grouped.rail();
    const { seen } = changesOf(t);
    await t.grouped.hide(entry(t, rail, 1, '6110'));
    expect(seen).toEqual(['rail']);
    expect(railOf(t, await t.grouped.rail())).toEqual(RAIL.slice(1));
    const written = await Promise.all(
      [1, 2, 3].map((n) => t.library.repo.categoryPrefs(t.key(n), 'live')),
    );
    expect(
      written.map((prefs) =>
        prefs.map(({ categoryId, visibility, nameSnapshot, reason }) => [
          categoryId,
          visibility,
          nameSnapshot,
          reason,
        ]),
      ),
    ).toEqual([
      [['6110', 'hide', 'fr example news', 'user']],
      [['6210', 'hide', 'fr example news', 'user']],
      [['6310', 'hide', 'french example news', 'user']],
    ]);
    // The app's own service knows at once: the account in use alone doesn't show it either.
    expect(t.languages.state.get().overrides.live).toHaveLength(1);
  });

  it('G11: a hidden member gets no override; accounts on one server write once', async () => {
    const t = await setup({ sharing: { 3: 2 } });
    catalogues.set(3, fixtures.MOCK_ACCOUNT_CATALOGUES.b);
    await t.choices.of(t.key(1)).setOverride(
      'live',
      {
        kind: 'live',
        id: '6111',
        name: 'FR | Example Sports',
        order: 0,
        adult: false,
        langTags: ['fr'],
      },
      'hide',
    );
    const rail = await t.grouped.rail();
    const sports = entry(t, rail, 2, '6211');
    expect(railOf(t, { groups: [sports], notes: [] })).toEqual([
      'France Example Sports: (1:6111) 2:6211 3:6211',
    ]);
    const write = vi.spyOn(t.library.repo, 'setCategoryPref');
    await t.grouped.hide(sports);
    expect(write.mock.calls.map(([pref]) => [pref.libraryKey, pref.categoryId])).toEqual([
      [t.key(2), '6211'],
    ]);
  });

  it('G11: two categories of one account written alike are both hidden, and stay so', async () => {
    const t = await setup({ accounts: [1, 2] });
    // The same folded name: a write that took the first one's override for its own would undo it.
    addLive(2, { id: 6215, name: 'FR | EXAMPLE NEWS', items: [] });
    addLive(2, { id: 6216, name: 'fr | Example News', items: [] });
    const rail = await t.grouped.rail();
    await t.grouped.hide(entry(t, rail, 1, '6110'));
    const prefs = await t.library.repo.categoryPrefs(t.key(2), 'live');
    expect(prefs.map((pref) => pref.categoryId).sort()).toEqual(['6210', '6215', '6216']);
    expect(railOf(t, await t.grouped.rail())).toEqual([
      ...['FR | Example Sports: 1:6111 2:6211', 'AR | أخبار مثال: 1:6113 2:6213'],
      ...['Example Kids | أطفال مثال: 1:6114', 'Example Tunisia تونس: 1:6115 2:6214'],
      'Example Sports HD: 2:6212',
    ]);
  });

  it('a write that fails rejects; what was hidden stays, the entry shows with the others', async () => {
    const t = await setup();
    const rail = await t.grouped.rail();
    const { seen } = changesOf(t);
    const write = t.library.repo.setCategoryPref.bind(t.library.repo);
    vi.spyOn(t.library.repo, 'setCategoryPref').mockImplementation((pref) =>
      pref.libraryKey === t.key(2)
        ? Promise.reject(fail('STORAGE_FULL', 'save-library'))
        : write(pref),
    );
    const failure = await failureOf(t.grouped.hide(entry(t, rail, 1, '6110')));
    expect(failure).toMatchObject({ code: 'STORAGE_FULL', op: 'save-library' });
    expect(seen).toEqual(['rail']);
    expect(railOf(t, await t.grouped.rail())[0]).toBe('fr - EXAMPLE NEWS: (1:6110) 2:6210 3:6310');
  });
});

describe('what changes behind the screen (ADR-0020 §4; onChanged)', () => {
  it("a list that changed: the rail, or the one member's channels; a list that didn't says nothing", async () => {
    const t = await setup();
    const rail = await t.grouped.rail();
    await t.grouped.channels(entry(t, rail, 1, '6110'));
    const { seen, stop } = changesOf(t);
    // 13 h later every list is stale: shown at once, read again behind.
    t.clock.advance(13 * HOUR);
    const b = catalogues.get(2);
    catalogues.set(2, {
      ...(b as FixtureCatalogue),
      live: (b as FixtureCatalogue).live.map((category) =>
        category.id === 6210
          ? { ...category, items: [{ id: 621009, name: 'Example Extra' }, ...category.items] }
          : category,
      ),
    });
    addLive(3, { id: 6319, name: 'Example Extra', items: [] });
    await t.grouped.channels(entry(t, await t.grouped.rail(), 1, '6110'));
    await flush();
    expect([...seen].sort()).toEqual(['2:6210', 'rail']);
    expect(railOf(t, await t.grouped.rail())).toContain('Example Extra: 3:6319');

    stop();
    t.clock.advance(13 * HOUR);
    addLive(2, { id: 6218, name: 'Example More', items: [] });
    await t.grouped.rail();
    await flush();
    expect(seen).toHaveLength(2);
  });

  it('the language rules came after the lists: the rail is right at once, with nothing asked again', async () => {
    const tagger = lateTagger();
    const t = await setup({ tagger });
    // Nobody knows a language yet, so nothing is hidden for one.
    expect(railOf(t, await t.grouped.rail())).not.toEqual(RAIL);
    const { seen } = changesOf(t);
    const asked = t.transport.requests.length;
    tagger.works = true;
    t.clock.advance(RETRY_MS.first);
    await flush();
    expect(seen).toContain('rail');
    expect(railOf(t, await t.grouped.rail())).toEqual(RAIL);
    expect(t.transport.requests).toHaveLength(asked);
  });

  it('what the names say came after the lists: the rail has it, also when no name says a language', async () => {
    const tagger = lateTagger(createCategoryReader());
    const t = await setup({ accounts: [1, 2], tagger });
    // No language in either of account 2's names: its tags are the same before and after.
    catalogues.set(2, {
      live: [
        { id: 6201, name: 'Sports', items: [] },
        { id: 6202, name: 'Kids', items: [] },
      ],
    });
    const themes = async (): Promise<unknown[]> =>
      (await t.grouped.rail()).groups
        .flatMap(({ members }) => members)
        .filter(({ accountId }) => accountId === t.id(2))
        .map(({ category }) => category.about?.themes);
    expect(await themes()).toEqual([undefined, undefined]);
    const { seen } = changesOf(t);
    const asked = t.transport.requests.length;
    tagger.works = true;
    t.clock.advance(RETRY_MS.first);
    await flush();
    expect(seen).toContain('rail');
    expect(await themes()).toEqual([['sport'], ['kids']]);
    expect(t.transport.requests).toHaveLength(asked);
  });

  it("a library's choices changed: the app's for the account in use, its own for another", async () => {
    const t = await setup();
    await t.grouped.rail();
    const { seen } = changesOf(t);
    const none = { fr: false, ar: false, en: false, sub: false };
    await t.languages.setSelection(none);
    expect(seen).toEqual(['rail']);
    expect(railOf(t, await t.grouped.rail())[0]).toBe('fr - EXAMPLE NEWS: (1:6110) 2:6210 3:6310');
  });

  it('G12: an account that expires, is removed or added, or moves to another server changes the rail', async () => {
    const t = await setup();
    await t.grouped.rail();
    const { seen } = changesOf(t);
    const views = t.views.get();
    // A check that changed nothing here.
    t.views.set([...views]);
    expect(seen).toEqual([]);

    t.views.set(views.map((view, i) => (i === 1 ? { ...view, status: EXPIRED } : view)));
    expect(seen).toHaveLength(1);
    expect(railOf(t, await t.grouped.rail())[0]).toBe('FR | Example News: 1:6110 3:6310');
    t.views.set(views.slice(0, 1));
    expect(seen).toHaveLength(2);
    expect(railOf(t, await t.grouped.rail())).toHaveLength(5);
    t.views.set(views.map((view) => ({ ...view, status: ACTIVE })));
    expect(seen).toHaveLength(3);
    expect(railOf(t, await t.grouped.rail())).toEqual(RAIL);

    // Account 2 replaced by one on another server: its list is the new one's.
    const port = 8099;
    const sourceKey = sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port });
    t.change(2, { sourceKey, libraryKey: libraryKeyOf(sourceKey) });
    expect(seen).toHaveLength(4);
  });

  it('G12: an account replaced under a read is read again, once, on its new session', async () => {
    const t = await setup({ accounts: [1, 2] });
    t.transport.holding = true;
    const rail = t.grouped.rail();
    await flush();
    expect(t.transport.pending()).toEqual(['2:get_live_categories']);
    catalogues.set(2, fixtures.MOCK_ACCOUNT_CATALOGUES.c);
    await t.pool.drop(t.id(2));
    await flush();
    t.transport.holding = false;
    t.transport.release();
    expect(railOf(t, await rail)[0]).toBe('FR | Example News: 1:6110 2:6310');
    expect(t.holds.filter((hold) => hold === 'hold:read:2')).toHaveLength(2);
  });

  it('a switch: the rail again, in the new order, each library still under its own choices', async () => {
    const t = await setup();
    await t.grouped.rail();
    // Hidden on b through its own service, before b's account is the one in use.
    await t.grouped.hide(entry(t, await t.grouped.rail(), 2, '6212'));
    const { seen } = changesOf(t);
    t.use(2);
    await t.languages.ready();
    expect(seen.length).toBeGreaterThan(0);
    const names = railOf(t, await t.grouped.rail());
    expect(names[0]).toBe('fr - EXAMPLE NEWS: 2:6210 1:6110 3:6310');
    expect(names).not.toContain('Example Sports HD: 2:6212');
  });

  it('a listener that an earlier one stops isn’t called; dispose ends them all', async () => {
    const t = await setup();
    await t.grouped.rail();
    const calls: string[] = [];
    let stopSecond = (): void => undefined;
    t.grouped.onChanged(() => {
      calls.push('first');
      stopSecond();
    });
    stopSecond = t.grouped.onChanged(() => calls.push('second'));
    await t.languages.setShowAdult(true);
    expect(calls).toEqual(['first']);
    t.grouped.dispose();
    await t.languages.setShowAdult(false);
    t.views.update((views) => views.slice(0, 1));
    expect(calls).toEqual(['first']);
  });
});

it('P1: no log line of a rail, an entry and a hide holds an account, a host, a user or a name', async () => {
  const t = await setup();
  t.transport.tooLarge.add('2:6210');
  t.secrets.delete(t.id(3));
  const rail = await t.grouped.rail();
  await t.grouped.channels(entry(t, rail, 1, '6110'));
  await t.grouped.hide(entry(t, rail, 1, '6110'));
  const lines = JSON.stringify([...t.log.lines, ...t.library.log.lines]);
  expect(t.log.lines.length).toBeGreaterThan(0);
  for (const secret of [t.id(1), t.id(2), t.id(3), 'provider.example', 'USER', 'PASS', 'Example']) {
    expect(lines).not.toContain(secret);
  }
});
