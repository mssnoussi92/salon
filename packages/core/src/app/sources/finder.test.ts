// The source finder's specifications (CORE-19c; ADR-0020 §1.3, §1.5, §2.4, §2.5): F1–F15, the
// design PR's `it.todo` (formerly in sources.test.ts), with their IDs and titles kept, and the
// cases its build added. They run against the real data runtime behind the in-process RPC, under
// CORE-19a's pool (finder.test-support.ts), whose panels answer from QA-02b's three overlapping
// catalogues (packages/test-fixtures/accounts), read at run time as matching.fixtures.test.ts reads
// them: account 1 is catalogue a (the account in use, where the origins come from), 2 is b, 3 is c.
// Placeholders only (AGENTS.md rule 2).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { flush, NOW } from '../../data/catalogue.test-support.ts';
import { RETRY_MS } from '../../data/tag-rules.ts';
import {
  itemKeyOf,
  type AccountStatus,
  type CategoryTagger,
  type ItemSummary,
} from '../../domain/index.ts';
import { writable } from '../../ports/index.ts';
import { ACTIVE, HOUR } from '../accounts/accounts.test-support.ts';
import {
  BANNED,
  DISABLED,
  EXPIRED,
  nameOf,
  setupFinder,
  UNKNOWN_STATUS,
  type TestFinder,
  lateTagger,
} from './finder.test-support.ts';
import { FINDER_LIMITS } from './limits.ts';
import type {
  AccountSearch,
  FinderLimits,
  FindOrigin,
  FindRun,
  SourceFinderDeps,
} from './types.ts';

/** What these specs read of the fixtures (packages/test-fixtures/accounts). */
interface FixtureItem {
  readonly id: number;
  readonly name: string;
}
interface FixtureCategory {
  readonly id: number;
  readonly name: string;
  readonly items: readonly FixtureItem[];
}
interface FixtureCatalogue {
  readonly live: readonly FixtureCategory[];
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

let fixtures: Fixtures;
let current: TestFinder | undefined;
/** The catalogue each account's panel answers from, by account number. */
let catalogues: Map<number, FixtureCatalogue>;

beforeAll(async () => {
  // Test files may import the fixtures (depcruise `fixtures-in-tests-only`); read at run time, so
  // the core's types don't take in the package.
  fixtures = await vi.importActual<Fixtures>('../../../../test-fixtures/accounts/index.ts');
});

afterEach(() => {
  // Non-negotiable 5: no request of any spec listed a whole catalogue.
  const whole = current?.transport.requests.filter((r) => r.whole) ?? [];
  current?.close();
  current = undefined;
  if (whole.length > 0) throw new Error(`a whole catalogue was listed: ${whole[0]?.call ?? ''}`);
});

interface Setup {
  readonly accounts?: readonly number[];
  /** Account numbers to catalogues besides 1: a, 2: b, 3: c. */
  readonly catalogues?: Readonly<Record<number, FixtureCatalogue>>;
  readonly statuses?: Readonly<Record<number, AccountStatus>>;
  readonly limits?: Partial<FinderLimits>;
  readonly tagger?: CategoryTagger;
  readonly playback?: SourceFinderDeps['playback'];
}

async function setup(o: Setup = {}): Promise<TestFinder> {
  current?.close();
  const { a, b, c } = fixtures.MOCK_ACCOUNT_CATALOGUES;
  catalogues = new Map([
    [1, a],
    [2, b],
    [3, c],
  ]);
  for (const [n, catalogue] of Object.entries(o.catalogues ?? {})) {
    catalogues.set(Number(n), catalogue);
  }
  current = await setupFinder({
    answer: (n, action, params, now) => {
      const catalogue = catalogues.get(n);
      return catalogue === undefined
        ? undefined
        : fixtures.accountAnswer(catalogue, action, params, now);
    },
    ...o,
  });
  return current;
}

const catalogue = (name: 'a' | 'b' | 'c'): FixtureCatalogue =>
  fixtures.MOCK_ACCOUNT_CATALOGUES[name];

/** `catalogue` with more live categories after its own. */
const withLive = (base: FixtureCatalogue, ...extra: FixtureCategory[]): FixtureCatalogue => ({
  ...base,
  live: [...base.live, ...extra],
});

/** Account b's news category under two more spellings of its key: a second and a third. */
const NEWS_AGAIN: readonly FixtureCategory[] = [
  {
    id: 6215,
    name: 'FR: Example News',
    items: [{ id: 621501, name: 'FR: Example Info' }],
  },
  {
    id: 6216,
    name: 'FR - Example News',
    items: [{ id: 621601, name: 'Example Info SD' }],
  },
];

/** Account 1's channel or film, as its screen read it, as the origin. */
async function originOf(
  t: TestFinder,
  kind: 'live' | 'movie',
  categoryId: string,
  id: string,
): Promise<FindOrigin> {
  const item = await t.item(kind, categoryId, id);
  return { accountId: t.id(1), item };
}

const INFO = ['live', '6110', '611001'] as const;
const DEBATS = ['live', '6110', '611003'] as const;
const MONDE = ['live', '6110', '611004'] as const;
const CARTOON = ['live', '6114', '611401'] as const;
const PETIT_FILM = ['movie', '6140', '614004'] as const;
const GRAND_FILM = ['movie', '6140', '614001'] as const;

/** An episode of account 1's series, as the series page hands it to the player (US-33). */
function episodeOf(t: TestFinder, seriesId: string, season: number, number: number): FindOrigin {
  const code = `S0${String(season)}E0${String(number)}`;
  const item: ItemSummary = {
    kind: 'episode',
    id: `${seriesId}${String(season)}0${String(number)}`,
    name: `Example ${code}`,
    title: `Example · ${code}`,
    categoryIds: [seriesId === '617001' ? '6170' : '6171'],
    container: 'mp4',
  };
  return { accountId: t.id(1), item, episode: { seriesId, season, number } };
}

/** A row as `<n>:<state>`; a found row with its candidates as `<id>/<level>`. */
function rowsOf(rows: readonly AccountSearch[]): string[] {
  return rows.map((row) => {
    const n = nameOf(row.accountId);
    switch (row.state) {
      case 'found':
        return `${n}:found ${row.candidates.map((c) => `${c.item.id}/${c.level}`).join(' ')}`;
      case 'skipped':
        return `${n}:skipped ${row.why}`;
      case 'failed':
        return `${n}:failed ${row.error.code} ${row.error.op}`;
      default:
        return `${n}:${row.state}`;
    }
  });
}

const done = async (run: FindRun): Promise<string[]> => rowsOf(await run.done);

/** Lets every request through, held or to come, and waits for the run. */
async function drain(t: TestFinder, run: FindRun): Promise<string[]> {
  t.transport.holding = false;
  t.transport.release();
  return done(run);
}

const INFO_B = '2:found 621001/exact 621002/exact';
const INFO_C = '3:found 631001/exact';

describe('SourceFinder (ADR-0020 §2.4, §2.5; CORE-19c)', () => {
  it("F1: accounts in saved order, without the origin's; expired, banned or disabled ones (last status or countdown) are `skipped`; an `unknown` status is looked at (OD-10)", async () => {
    const t = await setup({
      accounts: [1, 3, 2, 4, 5, 6, 7, 8],
      catalogues: { 7: catalogue('b') },
      statuses: {
        4: EXPIRED,
        5: BANNED,
        6: DISABLED,
        7: UNKNOWN_STATUS,
        // Active by its last check, but its countdown has run out.
        8: { ...ACTIVE, expiresAt: NOW - 60_000 },
      },
    });
    const run = t.finder.find(await originOf(t, ...INFO), { mode: 'all' });
    expect(rowsOf(run.results.get())).toEqual([
      '3:waiting',
      '2:waiting',
      '4:skipped expired',
      '5:skipped disabled',
      '6:skipped disabled',
      '7:waiting',
      '8:skipped expired',
    ]);
    expect(await done(run)).toEqual([
      INFO_C,
      INFO_B,
      '4:skipped expired',
      '5:skipped disabled',
      '6:skipped disabled',
      '7:found 621001/exact 621002/exact',
      '8:skipped expired',
    ]);
    // Nothing was asked of the accounts left out: no hold, no request (1 is the origin's item).
    expect(t.holds.filter((h) => /:[4568]$/.test(h))).toEqual([]);
    expect([...new Set(t.transport.requests.map((r) => r.n))].sort()).toEqual([1, 2, 3, 7]);
  });

  it("F2: per account: its category list of the kind, then at most 2 categories whose key equals an origin category's key, one at a time; never a third, never another category, never listAllItems", async () => {
    const t = await setup({
      accounts: [1, 2],
      catalogues: { 2: withLive(catalogue('b'), ...NEWS_AGAIN) },
    });
    const origin = await originOf(t, ...INFO);
    t.transport.holding = true;
    const run = t.finder.find(origin, { mode: 'all' });
    await flush();
    expect(t.transport.pending()).toEqual(['2:get_live_categories']);
    t.transport.release();
    await flush();
    expect(t.transport.pending()).toEqual(['2:get_live_streams:6210']);
    t.transport.release();
    await flush();
    // The second only once the first has answered.
    expect(t.transport.pending()).toEqual(['2:get_live_streams:6215']);
    expect(await drain(t, run)).toEqual(['2:found 621001/exact 621002/exact 621501/exact']);
    expect(t.sent(2)).toEqual([
      'get_live_categories',
      'get_live_streams:6210',
      'get_live_streams:6215',
    ]);
    expect(t.transport.requests.every((r) => !r.whole)).toBe(true);
  });

  it('F3: no category with a matching key: `not-found`, with no category download', async () => {
    const t = await setup();
    const run = t.finder.find(await originOf(t, ...CARTOON), { mode: 'all' });
    expect(await done(run)).toEqual(['2:not-found', '3:found 631401/exact']);
    expect(t.sent(2)).toEqual(['get_live_categories']);
  });

  it("F4: candidates come from compareItems: best level first, then the provider's order; ties stay (Channel A HD and FHD)", async () => {
    const b = catalogue('b');
    const [news, ...others] = b.live;
    if (news === undefined) throw new Error('no news category');
    // The German version first in the provider's order: it comes last, as `differs`.
    const german = { id: 621005, name: 'DE: Example Info HD' };
    const t = await setup({
      catalogues: { 2: { ...b, live: [{ ...news, items: [german, ...news.items] }, ...others] } },
    });
    const run = t.finder.find(await originOf(t, ...INFO), { mode: 'all' });
    expect(await done(run)).toEqual(['2:found 621001/exact 621002/exact 621005/differs', INFO_C]);
    const [row] = await run.done;
    if (row?.state !== 'found') throw new Error('not found');
    const [first] = row.candidates;
    expect(first?.item).toMatchObject({ kind: 'live', id: '621001', name: 'Example Info HD' });
    expect({ ...first, item: null }).toEqual({
      accountId: t.id(2),
      item: null,
      // Under the copy's own library, with the tags of the category it was found in.
      itemKey: itemKeyOf(t.record(2).libraryKey, 'live', '621001'),
      level: 'exact',
      langHint: ['fr'],
    });
  });

  it('F5: an episode: the series found as a film is, then its detail (one request, cached 24 h), then the same season and number; none: `not-found`', async () => {
    const t = await setup();
    const saga = episodeOf(t, '617001', 2, 3);
    const run = t.finder.find(saga, { mode: 'all' });
    expect(await done(run)).toEqual(['2:found 627001203/exact', '3:found 637001203/likely']);
    expect(t.sent(2)).toEqual([
      'get_series_categories',
      'get_series:6270',
      'get_series_info:627001',
    ]);
    const [row] = await run.done;
    if (row?.state !== 'found') throw new Error('not found');
    expect(row.candidates).toHaveLength(1);
    const [episode] = row.candidates;
    expect(episode?.item).toMatchObject({ kind: 'episode', id: '627001203', container: 'mp4' });
    expect(episode?.item.title).toMatch(/ · S02E03$/);
    expect({ ...episode, item: null }).toEqual({
      accountId: t.id(2),
      item: null,
      itemKey: itemKeyOf(t.record(2).libraryKey, 'episode', '627001203'),
      level: 'exact',
      langHint: ['fr'],
      seriesId: '627001',
    });

    // b's Detective has no S1E3; c has no series category of that key (no download).
    t.clear();
    const detective = t.finder.find(episodeOf(t, '617101', 1, 3), { mode: 'all' });
    expect(await done(detective)).toEqual(['2:not-found', '3:not-found']);
    expect(t.sent(2)).toEqual(['get_series:6271', 'get_series_info:627101']);
    expect(t.sent(3)).toEqual([]);

    // Forgotten, the same episode again: every list and the detail come from the cache.
    t.finder.forget();
    t.clear();
    expect(await done(t.finder.find(saga, { mode: 'all' }))).toEqual([
      '2:found 627001203/exact',
      '3:found 637001203/likely',
    ]);
    expect(t.transport.requests).toEqual([]);
  });

  it('R2 so does the finder, for a copy in another account: its series’ year (CORE-20)', async () => {
    const t = await setup();
    const rows = await t.finder.find(episodeOf(t, '617001', 2, 3), { mode: 'all' }).done;
    const items = rows.map((row) => (row.state === 'found' ? row.candidates[0]?.item : undefined));
    // b's list says 2020; c's says no year, and neither does its episode.
    expect(items).toMatchObject([{ id: '627001203', year: 2020 }, { id: '637001203' }]);
    expect(items[1]).not.toHaveProperty('year');
  });

  it('F6: CATEGORY_TOO_LARGE from the byte guard: that account is `too-large`, its next category is not tried, and the oversize marker stops the next lookup at once', async () => {
    const t = await setup({ catalogues: { 2: withLive(catalogue('b'), ...NEWS_AGAIN) } });
    t.transport.tooLarge.add('2:6210');
    const info = await originOf(t, ...INFO);
    const debats = await originOf(t, ...DEBATS);
    t.clear();
    expect(await done(t.finder.find(info, { mode: 'all' }))).toEqual(['2:too-large', INFO_C]);
    expect(t.sent(2)).toEqual(['get_live_categories', 'get_live_streams:6210']);
    // Another channel of that category: the repository's marker answers, nothing is downloaded.
    t.clear();
    expect(await done(t.finder.find(debats, { mode: 'all' }))).toEqual([
      '2:too-large',
      '3:found 631003/exact',
    ]);
    expect(t.sent(2)).toEqual([]);
  });

  it('F7: `first` mode ends 2 s after the first exact candidate, or once every account has answered; `all` mode gives every account a row; both look at 3 servers side by side, 2 beside a picture (CORE-21b)', async () => {
    const accounts = [1, 2, 3, 4, 5];
    const more = { 4: catalogue('c'), 5: catalogue('c') };
    let t = await setup({ accounts, catalogues: more });
    let origin = await originOf(t, ...INFO);
    t.transport.holding = true;
    const first = t.finder.find(origin, { mode: 'first' });
    await flush();
    expect(rowsOf(first.results.get())).toEqual([
      '2:looking',
      '3:looking',
      '4:looking',
      '5:waiting',
    ]);
    // Account 2 has the channel; 3 and 4 have 2 s to answer.
    for (let answers = 0; answers < 2; answers += 1) {
      t.transport.release(2);
      await flush();
    }
    expect(rowsOf(first.results.get())[0]).toBe(INFO_B);
    t.clock.advance(1_999);
    await flush();
    expect(t.transport.pending()).toHaveLength(3);
    t.clock.advance(1);
    expect(await done(first)).toEqual([INFO_B, '3:waiting', '4:waiting', '5:waiting']);
    await flush();
    expect(t.transport.pending()).toEqual([]);

    // Only a `likely` copy in b (one year unknown): every account answers before it ends.
    t = await setup();
    expect(await done(t.finder.find(await originOf(t, ...PETIT_FILM), { mode: 'first' }))).toEqual([
      '2:found 624003/likely',
      '3:not-found',
    ]);

    for (const [s, servers] of [
      ['failed', 3],
      ['playing', 2],
    ] as const) {
      t = await setup({ accounts, catalogues: more, playback: writable({ s }) });
      origin = await originOf(t, ...INFO);
      let looking = 0;
      t.transport.holding = true;
      const run = t.finder.find(origin, { mode: 'all' });
      run.results.subscribe((rows) => {
        looking = Math.max(looking, rows.filter((row) => row.state === 'looking').length);
      });
      await flush();
      expect(await drain(t, run)).toEqual([
        ...[INFO_B, INFO_C, '4:found 631001/exact', '5:found 631001/exact'],
      ]);
      expect(looking).toBe(servers);
    }
  });

  it('F8: requests go in the `visible` lane, after what a person opens (CORE-21b), unless `priority` says otherwise', async () => {
    const t = await setup();
    const info = await originOf(t, ...INFO);
    t.clear();
    await t.finder.find(info, { mode: 'all' }).done;
    expect(t.transport.requests.length).toBeGreaterThan(0);
    expect(new Set(t.transport.requests.map((r) => r.priority))).toEqual(new Set(['visible']));
    const film = await originOf(t, ...GRAND_FILM);
    t.clear();
    await t.finder.find(film, { mode: 'all', priority: 'background' }).done;
    expect(t.sent(2)).toEqual(['get_vod_categories', 'get_vod_streams:6240']);
    expect(new Set(t.transport.requests.map((r) => r.priority))).toEqual(new Set(['background']));
  });

  it('F9: the signal aborts every request of the run; no request follows; `done` still resolves', async () => {
    const t = await setup();
    const origin = await originOf(t, ...INFO);
    t.clear();
    const zap = new AbortController();
    t.transport.holding = true;
    const run = t.finder.find(origin, { mode: 'all', signal: zap.signal });
    await flush();
    expect(t.transport.pending()).toEqual(['2:get_live_categories', '3:get_live_categories']);
    zap.abort();
    expect(await done(run)).toEqual(['2:waiting', '3:waiting']);
    await flush();
    expect(t.transport.requests.map((r) => r.aborted)).toEqual([true, true]);
    t.transport.holding = false;
    t.transport.release();
    await flush();
    expect(t.transport.requests).toHaveLength(2);
    // Every hold went, and nothing aborted is remembered: the next find looks again.
    expect(t.holds.filter((h) => h.startsWith('hold')).length).toBe(
      t.holds.filter((h) => h.startsWith('release')).length,
    );
    expect(await done(t.finder.find(origin, { mode: 'all' }))).toEqual([INFO_B, INFO_C]);
  });

  it("F10: results (found, not found, too large) are remembered in memory: the same origin again sends nothing for 12 h, unless that account's categories revalidate with changed: true", async () => {
    const t = await setup();
    t.transport.tooLarge.add('3:6314');
    const cartoon = await originOf(t, ...CARTOON);
    const info = await originOf(t, ...INFO);
    expect(await done(t.finder.find(cartoon, { mode: 'all' }))).toEqual([
      '2:not-found',
      '3:too-large',
    ]);
    expect(await done(t.finder.find(info, { mode: 'all' }))).toEqual([INFO_B, INFO_C]);

    // The same origins again: nothing is held or sent.
    t.clear();
    expect(await done(t.finder.find(cartoon, { mode: 'all' }))).toEqual([
      '2:not-found',
      '3:too-large',
    ]);
    expect(await done(t.finder.find(info, { mode: 'first' }))).toEqual([INFO_B, INFO_C]);
    expect(t.holds).toEqual([]);
    expect(t.transport.requests).toEqual([]);

    // 7 h later another reader (grouped Live TV) reads b's live categories, which changed.
    t.clock.advance(7 * HOUR);
    const b = catalogue('b');
    catalogues.set(2, withLive(b, { id: 6219, name: 'Example Extra', items: [] }));
    const reader = await t.pool.hold(t.id(2), 'lookup', 'load-categories');
    await t.client.catalogue(t.id(2)).categories('live', { priority: 'visible' });
    await flush();
    reader.release();
    t.clear();
    // b's live results went; c's stay.
    expect(await done(t.finder.find(info, { mode: 'all' }))).toEqual([INFO_B, INFO_C]);
    expect(t.holds).toContain('hold:lookup:2');
    expect(t.holds.filter((h) => h.endsWith(':3'))).toEqual([]);

    // After 12 h nothing is remembered.
    t.clock.advance(12 * HOUR);
    t.clear();
    await t.finder.find(cartoon, { mode: 'all' }).done;
    expect(t.holds).toEqual(
      expect.arrayContaining(['hold:lookup:1', 'hold:lookup:2', 'hold:lookup:3']),
    );
  });

  it("F11: at most 200 results are remembered, the oldest dropped first; forget(id) drops one account's", async () => {
    expect(FINDER_LIMITS.maxResults).toBe(200);
    let t = await setup({ accounts: [1, 2], limits: { maxResults: 2 } });
    const info = await originOf(t, ...INFO);
    const debats = await originOf(t, ...DEBATS);
    const monde = await originOf(t, ...MONDE);
    for (const origin of [info, debats, monde]) await t.finder.find(origin, { mode: 'all' }).done;
    t.clear();
    await t.finder.find(debats, { mode: 'all' }).done;
    expect(t.holds).toEqual([]);
    // The oldest, info's, was dropped.
    await t.finder.find(info, { mode: 'all' }).done;
    expect(t.holds).toContain('hold:lookup:2');

    t = await setup();
    const again = await originOf(t, ...INFO);
    await t.finder.find(again, { mode: 'all' }).done;
    t.finder.forget(t.id(2));
    t.clear();
    expect(await done(t.finder.find(again, { mode: 'all' }))).toEqual([INFO_B, INFO_C]);
    expect(t.holds.filter((h) => h.startsWith('hold'))).toEqual(['hold:lookup:1', 'hold:lookup:2']);
  });

  it('F12: no secrets for an account (STORAGE_LOST from the pool): `skipped` with `no-secrets`, logged once per page', async () => {
    const t = await setup();
    t.secrets.delete(t.id(3));
    expect(await done(t.finder.find(await originOf(t, ...INFO), { mode: 'all' }))).toEqual([
      INFO_B,
      '3:skipped no-secrets',
    ]);
    expect(await done(t.finder.find(await originOf(t, ...DEBATS), { mode: 'all' }))).toEqual([
      '2:found 621003/exact',
      '3:skipped no-secrets',
    ]);
    expect(t.log.find('no secrets')).toEqual([
      {
        level: 'warn',
        message: 'finder: an account has no secrets',
        fields: { code: 'STORAGE_LOST' },
      },
    ]);
    // Its logs name no account, nickname, host or credential (ADR-0020 §1.3).
    const logged = JSON.stringify(t.log.lines);
    for (const n of [1, 2, 3]) {
      expect(logged).not.toContain(t.id(n));
      expect(logged).not.toContain(t.record(n).nickname);
    }
    for (const secret of ['provider.example', 'USER', 'PASS', 'Example Info']) {
      expect(logged).not.toContain(secret);
    }
  });

  it('F13: a failed category list or detail: that account is `failed` with the AppError; the others go on', async () => {
    const t = await setup();
    t.transport.failing.add('2:get_live_categories');
    t.transport.failing.add('2:get_series_info');
    expect(await done(t.finder.find(await originOf(t, ...INFO), { mode: 'all' }))).toEqual([
      '2:failed PROVIDER_DOWN load-categories',
      INFO_C,
    ]);
    expect(await done(t.finder.find(episodeOf(t, '617001', 2, 3), { mode: 'all' }))).toEqual([
      '2:failed PROVIDER_DOWN load-detail',
      '3:found 637001203/likely',
    ]);
    // So is a category's contents.
    t.transport.failing.add('2:get_vod_streams');
    expect(await done(t.finder.find(await originOf(t, ...GRAND_FILM), { mode: 'all' }))).toEqual([
      '2:failed PROVIDER_DOWN load-category',
      '3:found 634001/exact',
    ]);
    // A failure is not remembered: the next find asks again.
    t.transport.failing.clear();
    expect(await done(t.finder.find(await originOf(t, ...INFO), { mode: 'all' }))).toEqual([
      INFO_B,
      INFO_C,
    ]);
  });

  it('categories tagged after they were read (the rules came late) are compared by their tags', async () => {
    const tagger = lateTagger();
    const t = await setup({ accounts: [1, 2], tagger });
    t.transport.failing.add('2:get_live_categories');
    const origin = await originOf(t, ...INFO);
    expect(await done(t.finder.find(origin, { mode: 'all' }))).toEqual([
      '2:failed PROVIDER_DOWN load-categories',
    ]);
    tagger.works = true;
    t.clock.advance(RETRY_MS.first);
    await flush();
    t.transport.failing.clear();
    // Account 1's list is the same answer, of the same time; account 2's has its tags from the start.
    expect(await done(t.finder.find(origin, { mode: 'all' }))).toEqual([INFO_B]);
  });

  it('F14: `exclude` leaves those accounts out entirely', async () => {
    const t = await setup();
    const run = t.finder.find(await originOf(t, ...INFO), {
      mode: 'all',
      exclude: [t.id(2)],
    });
    expect(rowsOf(run.results.get())).toEqual(['3:waiting']);
    expect(await done(run)).toEqual([INFO_C]);
    expect(t.holds.filter((h) => h.endsWith(':2'))).toEqual([]);
    expect(t.sent(2)).toEqual([]);
  });

  it("F15: each account's hold is `lookup` and is released when its part of the run ends", async () => {
    const t = await setup();
    const film = await originOf(t, ...PETIT_FILM);
    t.clear();
    await t.finder.find(film, { mode: 'first' }).done;
    // The origin's account (its cached lists), then the others, side by side.
    expect(t.holds.slice(0, 2)).toEqual(['hold:lookup:1', 'release:1']);
    expect([...t.holds].sort()).toEqual([
      ...['hold:lookup:1', 'hold:lookup:2', 'hold:lookup:3'],
      ...['release:1', 'release:2', 'release:3'],
    ]);
  });

  it('a category too big after one that gave copies: the account is `found` with those copies', async () => {
    const t = await setup({ catalogues: { 2: withLive(catalogue('b'), ...NEWS_AGAIN) } });
    t.transport.tooLarge.add('2:6215');
    const info = await originOf(t, ...INFO);
    t.clear();
    expect(await done(t.finder.find(info, { mode: 'all' }))).toEqual([INFO_B, INFO_C]);
    expect(t.sent(2)).toEqual([
      'get_live_categories',
      'get_live_streams:6210',
      'get_live_streams:6215',
    ]);
  });

  it('a session dropped under a lookup (the account replaced) is held again once', async () => {
    const t = await setup({ accounts: [1, 2] });
    const origin = await originOf(t, ...INFO);
    t.transport.holding = true;
    const run = t.finder.find(origin, { mode: 'all' });
    await flush();
    expect(t.transport.pending()).toEqual(['2:get_live_categories']);
    await t.pool.drop(t.id(2));
    await flush();
    expect(await drain(t, run)).toEqual([INFO_B]);
    expect(t.holds).toEqual([
      'hold:lookup:1',
      'release:1',
      'hold:lookup:2',
      'release:2',
      'hold:lookup:2',
      'release:2',
    ]);
  });

  it('an origin with no keyed category, or no title word, asks nothing of the other accounts', async () => {
    const t = await setup();
    const item = await t.item(...INFO);
    t.clear();
    const lost = t.finder.find(
      { accountId: t.id(1), item: { ...item, categoryIds: ['9999'] } },
      { mode: 'all' },
    );
    expect(await done(lost)).toEqual(['2:not-found', '3:not-found']);
    const untitled = t.finder.find(
      { accountId: t.id(1), item: { ...item, id: '611099', name: 'HD' } },
      { mode: 'all' },
    );
    expect(await done(untitled)).toEqual(['2:not-found', '3:not-found']);
    expect(t.holds.filter((h) => !h.endsWith(':1'))).toEqual([]);
    expect(t.transport.requests).toEqual([]);
  });
});
