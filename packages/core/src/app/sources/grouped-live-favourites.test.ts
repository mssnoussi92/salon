// Grouped Live TV's favourites, stars and now/next (CORE-19d2; ADR-0020 §4.7, §4.8, §10.2, §10.4):
// G9, G10 and G15 with their IDs, and the cases the build added. Over the real data runtime, a real
// salon-library and QA-02b's catalogues, as grouped-live.test.ts: account 1 has catalogue a and is
// in use, 2 has b, 3 has c. Placeholders only (AGENTS.md rule 2).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { failureOf, flush, NOW } from '../../data/catalogue.test-support.ts';
import { fail } from '../../domain/index.ts';
import { librarySnapshotOf } from '../library/snapshot.ts';
import { EXPIRED } from './finder.test-support.ts';
import {
  channel,
  rowsIn,
  setupGrouped,
  starredBy,
  starsIn,
  storedBy,
  type GroupedSetup,
  type TestGrouped,
} from './grouped-live.test-support.ts';
import { entryHolding } from './grouping.ts';
import { deferred } from './sources.test-support.ts';
import type { GroupedChannel } from './types.ts';

type Catalogue = Readonly<Record<string, unknown>>;
interface Fixtures {
  readonly MOCK_ACCOUNT_CATALOGUES: Readonly<Record<'a' | 'b' | 'c', Catalogue>>;
  readonly accountAnswer: (
    catalogue: Catalogue,
    action: string,
    params: Readonly<Record<string, string | undefined>>,
    now: number,
  ) => unknown;
}

let fixtures: Fixtures;
let current: TestGrouped | undefined;

beforeAll(async () => {
  fixtures = await vi.importActual<Fixtures>('../../../../test-fixtures/accounts/index.ts');
});

afterEach(() => {
  const whole = current?.transport.requests.some((request) => request.whole) ?? false;
  current?.close();
  current = undefined;
  if (whole) throw new Error('a whole catalogue was listed');
});

/** Accounts on one server have its catalogue; past account 3 the catalogues start again. */
async function setup(o: Omit<GroupedSetup, 'answer'> = {}): Promise<TestGrouped> {
  const { a, b, c } = fixtures.MOCK_ACCOUNT_CATALOGUES;
  current = await setupGrouped({
    answer: (n, action, params, now) => {
      const catalogue = [c, a, b][(o.sharing?.[n] ?? n) % 3] ?? a;
      return fixtures.accountAnswer(catalogue, action, params, now);
    },
    ...o,
  });
  return current;
}

/** The rows of the entry that holds account 1's `FR | Example News`. */
async function news(t: TestGrouped): Promise<readonly GroupedChannel[]> {
  const { groups } = await t.grouped.rail();
  const group = entryHolding(groups, t.id(1), '6110');
  if (group === undefined) throw new Error('no news entry');
  return (await t.grouped.channels(group)).rows;
}

/** The row of `rows` that has a source with this item ID. */
function rowOf(rows: readonly GroupedChannel[], id: string): GroupedChannel {
  const row = rows.find(({ sources }) => sources.some(({ item }) => item.id === id));
  if (row === undefined) throw new Error(`no row has ${id}`);
  return row;
}

/** How often `onChanged` said each thing. */
function counted(t: TestGrouped): Record<'rail' | 'channels' | 'favourites', number> {
  const seen = { rail: 0, channels: 0, favourites: 0 };
  t.grouped.onChanged(({ what }) => {
    seen[what] += 1;
  });
  return seen;
}

const FR = { langTags: ['fr'] } as const;
const INFO_A = channel('611001', 'FR: Example Info HD');
const REGION_A = channel('611005', 'FR: Example Région');
const INFO_B = channel('621002', 'Example Info FHD');
const TUNIS_B = channel('621401', 'Example Tunis | قناة تونس مثال');
const DEBATS_C = channel('631003', 'Example Debats 1080p');

describe('the Favourites entry (ADR-0020 §4.7, §10.2)', () => {
  it('G10: every library, one row per channel, the account in use first, and no request', async () => {
    const t = await setup({
      seed: starredBy({
        // Starred before account 1's: the order is library by library all the same.
        2: [[TUNIS_B], [INFO_B, FR]],
        1: [
          [REGION_A, FR],
          [INFO_A, FR],
        ],
        3: [[DEBATS_C, FR]],
      }),
    });
    const rows = await t.grouped.favourites();
    expect(rowsIn(t, { rows })).toEqual(['1:611005', '1:611001 2:621002', '2:621401', '3:631003']);
    expect(rowOf(rows, '621002').sources[1]).toEqual({
      accountId: t.id(2),
      libraryKey: t.key(2),
      item: channel('621002', 'Example Info FHD'),
      itemKey: `${t.key(2)}|live|621002`,
      langHint: ['fr'],
    });
    expect(starsIn(t, rows)).toHaveLength(4);
    expect(t.transport.requests).toEqual([]);
    expect(t.holds).toEqual([]);
  });

  it('G10: a server shared by two accounts is read once and plays from the one in use on it, else the first', async () => {
    let reads = (): number => 0;
    const t = await setup({
      sharing: { 3: 2 },
      seed: async (s) => {
        await starredBy({ 1: [[INFO_A, FR]], 2: [[INFO_B, FR], [TUNIS_B]] })(s);
        const spy = vi.spyOn(s.library.repo, 'favourites');
        reads = () => spy.mock.calls.length;
      },
    });
    expect(rowsIn(t, { rows: await t.grouped.favourites() })).toEqual([
      '1:611001 2:621002',
      '2:621401',
    ]);
    await t.grouped.favourites();
    // The app's own, then the other server's.
    expect(reads()).toBe(2);
    t.use(3);
    expect(rowsIn(t, { rows: await t.grouped.favourites() })).toEqual([
      '3:621002 1:611001',
      '3:621401',
    ]);
  });

  it('an account that takes no part gives none; a library that can’t be read gives none, with its code logged', async () => {
    const t = await setup({
      statuses: { 3: EXPIRED },
      seed: async (s) => {
        await starredBy({ 1: [[INFO_A]], 2: [[TUNIS_B]], 3: [[DEBATS_C]] })(s);
        const read = s.library.repo.favourites.bind(s.library.repo);
        vi.spyOn(s.library.repo, 'favourites').mockImplementation((key, kind) =>
          key === s.key(2) ? Promise.reject(fail('STORAGE_LOST', 'load-library')) : read(key, kind),
        );
      },
    });
    expect(rowsIn(t, { rows: await t.grouped.favourites() })).toEqual(['1:611001']);
    expect(t.log.lines.map(({ fields }) => fields)).toEqual([{ code: 'STORAGE_LOST' }]);
  });

  it('each under its own library’s choices: the adult switch, and a category hidden by hand', async () => {
    const night = channel('621901', 'Example Night', { adult: true, categoryIds: ['6219'] });
    const t = await setup({
      seed: async (s) => {
        await starredBy({
          1: [[{ ...night, id: '611901' }]],
          2: [[night], [{ ...TUNIS_B, categoryIds: ['6214'] }]],
        })(s);
        await s.library.repo.setSourcePrefs({
          libraryKey: s.key(2),
          sort: {},
          showAdult: true,
          updatedAt: NOW,
        });
      },
    });
    const shown = async (): Promise<string[]> => rowsIn(t, { rows: await t.grouped.favourites() });
    // Account 1's server hides its adult channels.
    expect(await shown()).toEqual(['2:621901', '2:621401']);
    const seen = counted(t);
    const { groups } = await t.grouped.rail();
    const tunisia = entryHolding(groups, t.id(2), '6214');
    if (tunisia === undefined) throw new Error('no entry');
    await t.grouped.hide(tunisia);
    expect(seen).toEqual({ rail: 1, channels: 0, favourites: 1 });
    expect(await shown()).toEqual(['2:621901']);
    await t.languages.setShowAdult(true);
    expect(await shown()).toEqual(['1:611901 2:621901']);
  });
});

describe('the star of a row (ADR-0020 §4.7)', () => {
  it("G9: a row is a favourite when one source is; on writes the first source's, in its own library", async () => {
    const t = await setup({ seed: starredBy({ 3: [[DEBATS_C, FR]] }) });
    const rows = await news(t);
    expect(starsIn(t, rows)).toEqual(['1:611003 2:621003 3:631003']);

    const seen = counted(t);
    const before = t.grouped.starred.get();
    const stored = deferred<void>();
    const write = t.library.repo.setFavourite.bind(t.library.repo);
    vi.spyOn(t.library.repo, 'setFavourite').mockImplementation(async (item, on) => {
      await stored.promise;
      return write(item, on);
    });
    const saving = t.grouped.setFavourite(rowOf(rows, '621001'), true);
    await flush();
    // Before it is stored, for a list that shows the row already.
    expect(starsIn(t, rows)).toHaveLength(2);
    expect(t.grouped.starred.get()).not.toBe(before);
    expect(seen.favourites).toBe(0);
    stored.resolve();
    await saving;
    expect(seen).toEqual({ rail: 0, channels: 0, favourites: 1 });
    expect(await Promise.all([1, 2, 3].map((n) => storedBy(t, n)))).toEqual([
      ['611001'],
      [],
      ['631003'],
    ]);
    // Home and the plain Live TV know it: the library of the account in use is the app's.
    expect(t.app.favourites.live.get()).toMatchObject([
      { snapshot: { title: 'FR: Example Info HD', langTags: ['fr'] } },
    ]);
  });

  it("G9: off clears every source's, each in its own library, as one change", async () => {
    const t = await setup({
      seed: starredBy({ 1: [[INFO_A, FR]], 2: [[INFO_B, FR], [TUNIS_B]], 3: [[DEBATS_C, FR]] }),
    });
    const [row] = await t.grouped.favourites();
    if (row === undefined) throw new Error('no favourite');
    expect(rowsIn(t, { rows: [row] })).toEqual(['1:611001 2:621002']);
    const seen = counted(t);
    await t.grouped.setFavourite(row, false);
    expect(seen).toEqual({ rail: 0, channels: 0, favourites: 1 });
    expect(await Promise.all([1, 2, 3].map((n) => storedBy(t, n)))).toEqual([
      [],
      ['621401'],
      ['631003'],
    ]);
    expect(rowsIn(t, { rows: await t.grouped.favourites() })).toEqual(['2:621401', '3:631003']);
  });

  it('G9: two accounts on one server have one star: written once, cleared once', async () => {
    const t = await setup({ accounts: [1, 2], sharing: { 2: 1 } });
    const rows = await news(t);
    const row = rowOf(rows, '611001');
    expect(rowsIn(t, { rows: [row] })).toEqual(['1:611001 2:611001']);
    const write = vi.spyOn(t.library.repo, 'setFavourite');
    await t.grouped.setFavourite(row, true);
    await t.grouped.setFavourite(row, false);
    expect(write.mock.calls.map(([{ itemKey }, on]) => [itemKey, on])).toEqual([
      [`${t.key(1)}|live|611001`, true],
      [`${t.key(1)}|live|611001`, false],
    ]);
  });

  it('a write that fails puts that star back and rejects; the other sources stay cleared', async () => {
    const t = await setup({
      accounts: [1, 2],
      seed: starredBy({ 1: [[INFO_A, FR]], 2: [[INFO_B, FR]] }),
    });
    const rows = await news(t);
    const row = rowOf(rows, '611001');
    const write = t.library.repo.setFavourite.bind(t.library.repo);
    vi.spyOn(t.library.repo, 'setFavourite').mockImplementation((item, on) =>
      item.libraryKey === t.key(2)
        ? Promise.reject(fail('STORAGE_FULL', 'save-library'))
        : write(item, on),
    );
    const seen = counted(t);
    expect(await failureOf(t.grouped.setFavourite(row, false))).toMatchObject({
      code: 'STORAGE_FULL',
      op: 'save-library',
    });
    expect(seen.favourites).toBe(1);
    expect(starsIn(t, rows)).toHaveLength(1);
    expect(rowsIn(t, { rows: await t.grouped.favourites() })).toEqual(['2:621002']);
  });

  it('a star pressed elsewhere (the player, Home) draws the rows again', async () => {
    const t = await setup();
    const rows = await news(t);
    const seen = counted(t);
    const drawn: number[] = [];
    t.grouped.starred.subscribe((has) => drawn.push(rows.filter(has).length));
    await t.app.setFavourite(librarySnapshotOf(t.key(1), REGION_A, FR), true);
    expect(drawn).toEqual([1]);
    expect(seen).toEqual({ rail: 0, channels: 0, favourites: 1 });
  });

  it('a channel of another server starred, then cleared, by another service: its star and the Favourites entry follow, nothing read again', async () => {
    const t = await setup({ seed: starredBy({ 2: [[TUNIS_B]] }) });
    const rows = await news(t);
    await t.grouped.favourites();
    const read = vi.spyOn(t.library.repo, 'favourites');
    const seen = counted(t);
    const drawn: number[] = [];
    t.grouped.starred.subscribe((has) => drawn.push(rows.filter(has).length));
    // The player and the pages of another account's item star through the app's LibraryService.
    await t.app.setFavourite(librarySnapshotOf(t.key(2), INFO_B, FR), true);
    await flush();
    expect(drawn).toEqual([1]);
    expect(seen).toEqual({ rail: 0, channels: 0, favourites: 1 });
    expect(rowsIn(t, { rows: await t.grouped.favourites() })).toEqual(['2:621401', '2:621002']);
    await t.app.setFavourite(librarySnapshotOf(t.key(2), INFO_B, FR), false);
    await flush();
    expect(drawn).toEqual([1, 0]);
    expect(seen).toEqual({ rail: 0, channels: 0, favourites: 2 });
    expect(rowsIn(t, { rows: await t.grouped.favourites() })).toEqual(['2:621401']);
    expect(read).not.toHaveBeenCalled();
  });

  it('a film starred there says nothing here; nor does a library nobody has read, which is read when asked', async () => {
    const t = await setup({ seed: starredBy({ 3: [[DEBATS_C, FR]] }) });
    const seen = counted(t);
    await t.app.setFavourite(librarySnapshotOf(t.key(3), INFO_B), true);
    await flush();
    expect(seen.favourites).toBe(0);
    expect(rowsIn(t, { rows: await t.grouped.favourites() })).toEqual(['3:631003', '3:621002']);
    const drawn = vi.fn();
    t.grouped.starred.subscribe(drawn);
    await t.app.setFavourite(
      librarySnapshotOf(t.key(3), { ...INFO_B, kind: 'movie', id: '634001' }),
      true,
    );
    await flush();
    expect(seen.favourites).toBe(0);
    expect(drawn).not.toHaveBeenCalled();
  });

  it('a star pressed here while another service writes the same channel: what is stored last shows', async () => {
    const t = await setup({ seed: starredBy({ 2: [[INFO_B, FR]] }) });
    const [row] = await t.grouped.favourites();
    if (row === undefined) throw new Error('no favourite');
    const first = deferred<void>();
    const write = t.library.repo.setFavourite.bind(t.library.repo);
    vi.spyOn(t.library.repo, 'setFavourite').mockImplementationOnce(async (item, on) => {
      await first.promise;
      return write(item, on);
    });
    const seen = counted(t);
    // Off here, slow; on again elsewhere meanwhile, then off as asked here.
    const cleared = t.grouped.setFavourite(row, false);
    await flush();
    await t.app.setFavourite(librarySnapshotOf(t.key(2), INFO_B, FR), true);
    await flush();
    expect(starsIn(t, [row])).toEqual([]);
    first.resolve();
    await cleared;
    await flush();
    expect(await storedBy(t, 2)).toEqual([]);
    expect(starsIn(t, [row])).toEqual([]);
    expect(await t.grouped.favourites()).toEqual([]);
    expect(seen.favourites).toBe(1);
  });

  it('a switch: every star stays, and the app’s service knows those of the server it moves to', async () => {
    const t = await setup({ seed: starredBy({ 1: [[INFO_A, FR]] }) });
    const rows = await news(t);
    await t.grouped.setFavourite(rowOf(rows, '621004'), true);
    const own = rowOf(await t.grouped.favourites(), '611004');
    // Its first source is account 1's; account 2's own copy is starred alone.
    const [, copy] = rowOf(rows, '621004').sources;
    if (copy === undefined) throw new Error('no copy');
    await t.grouped.setFavourite({ key: own.key, sources: [copy] }, true);
    const seen = counted(t);
    t.use(2);
    await t.grouped.favourites();
    expect(t.app.favourites.live.get().map(({ itemKey }) => itemKey)).toEqual([copy.itemKey]);
    expect(seen.favourites).toBeGreaterThan(0);
    expect(starsIn(t, await news(t))).toEqual([
      '2:621001 2:621002 1:611001 3:631001',
      '2:621004 1:611004',
    ]);
    // Off again, there and here.
    await t.grouped.setFavourite(own, false);
    await t.grouped.setFavourite({ key: own.key, sources: [copy] }, false);
    expect(await storedBy(t, 1)).toEqual(['611001']);
    expect(await storedBy(t, 2)).toEqual([]);
  });

  it('a switch: said once, when the server’s favourites are read, never while they fill', async () => {
    const t = await setup({ seed: starredBy({ 2: [[INFO_B, FR], [TUNIS_B]] }) });
    const asked: number[] = [];
    t.grouped.onChanged(({ what }) => {
      if (what === 'favourites') asked.push(t.app.favourites.live.get().length);
    });
    t.use(2);
    await flush();
    expect(asked).toEqual([2]);
  });

  it('a star pressed on the server in use is still there after a switch away from it', async () => {
    const t = await setup({ seed: starredBy({ 2: [[INFO_B, FR]] }) });
    // Account 2's server read here first, then it is the app's, then it is read here again.
    await t.grouped.favourites();
    t.use(2);
    await t.app.ready();
    await t.app.setFavourite(librarySnapshotOf(t.key(2), TUNIS_B), true);
    t.use(1);
    expect(rowsIn(t, { rows: await t.grouped.favourites() })).toEqual(['2:621002', '2:621401']);
  });

  it('a row of a list read before a switch: off still clears every source’s', async () => {
    const t = await setup({ seed: starredBy({ 1: [[INFO_A, FR]] }) });
    const row = rowOf(await news(t), '611001');
    t.use(2);
    await t.app.ready();
    await t.grouped.setFavourite(row, false);
    expect(await storedBy(t, 1)).toEqual([]);
  });

  it('dispose: a star pressed elsewhere says nothing any more', async () => {
    const t = await setup();
    await news(t);
    const seen = counted(t);
    const drawn = vi.fn();
    t.grouped.starred.subscribe(drawn);
    t.grouped.dispose();
    await t.app.setFavourite(librarySnapshotOf(t.key(1), REGION_A), true);
    expect(seen.favourites).toBe(0);
    expect(drawn).not.toHaveBeenCalled();
  });
});

describe('now/next by account (ADR-0020 §4.8)', () => {
  it("G15: another account's from its own panel, under a `lookup` hold; the setting has no say", async () => {
    const t = await setup();
    await t.setting.setSetting(false);
    const rows = await news(t);
    t.clear();
    const [, first] = rowOf(rows, '621001').sources;
    if (first === undefined) throw new Error('no source of account 2');
    const answer = await t.grouped.nowNext(first.accountId, [first.item]);
    expect([...answer.keys()]).toEqual(['621001']);
    expect(answer.get('621001')?.[0]?.title).toMatch(/^Example Programme/);
    expect(t.transport.requests.map(({ n, call }) => `${String(n)}:${call}`)).toEqual([
      '2:get_short_epg:621001',
    ]);
    expect(t.holds).toEqual(['hold:lookup:2', 'release:2']);
  });

  it('G15: the account in use’s through its open session', async () => {
    const t = await setup();
    const rows = await news(t);
    t.clear();
    const { accountId, item } = rowOf(rows, '611001').sources[0];
    expect((await t.grouped.nowNext(accountId, [item])).size).toBe(1);
    expect(t.sent(1)).toEqual(['get_short_epg:611001']);
    expect(t.holds).toEqual([]);
  });

  it('waits its turn behind the lists; an abort meanwhile rejects with nothing held', async () => {
    const t = await setup({ accounts: [1, 2, 3, 4, 5, 6] });
    t.transport.holding = true;
    const rail = t.grouped.rail();
    await flush();
    t.holds.length = 0;
    const away = new AbortController();
    const asked = (o?: { readonly signal: AbortSignal }) =>
      t.grouped.nowNext(t.id(6), [channel('631001', 'Example Info')], o);
    const left = failureOf(asked({ signal: away.signal }));
    const stayed = asked();
    await flush();
    expect(t.holds.filter((hold) => hold.endsWith(':6'))).toEqual([]);
    away.abort();
    expect(await left).toMatchObject({ code: 'UNKNOWN', op: 'load-epg' });
    t.transport.holding = false;
    t.transport.release();
    expect((await rail).notes).toEqual([]);
    expect((await stayed).size).toBe(1);
    expect(t.transport.requests.some(({ aborted }) => aborted)).toBe(false);
  });

  it('a panel that is down rejects as the plain lists do, op `load-epg`', async () => {
    const t = await setup();
    t.secrets.delete(t.id(2));
    const failure = await failureOf(t.grouped.nowNext(t.id(2), [INFO_B]));
    expect(failure).toMatchObject({ code: 'STORAGE_LOST', op: 'load-epg' });
  });
});

it('P1: no log line of the favourites, a star or now/next holds an account, a host, a user or a name', async () => {
  const t = await setup({
    seed: async (s) => {
      await starredBy({ 1: [[INFO_A, FR]] })(s);
      vi.spyOn(s.library.repo, 'setFavourite').mockRejectedValue(
        fail('STORAGE_FULL', 'save-library'),
      );
      const read = s.library.repo.favourites.bind(s.library.repo);
      vi.spyOn(s.library.repo, 'favourites').mockImplementation((key, kind) =>
        key === s.key(1) ? read(key, kind) : Promise.reject(fail('STORAGE_LOST', 'load-library')),
      );
    },
  });
  t.secrets.delete(t.id(3));
  const [row] = await t.grouped.favourites();
  if (row === undefined) throw new Error('no favourite');
  await failureOf(t.grouped.setFavourite(row, false));
  await failureOf(t.grouped.nowNext(t.id(3), [DEBATS_C]));
  const lines = JSON.stringify([...t.log.lines, ...t.library.log.lines]);
  expect(t.log.lines.length).toBeGreaterThan(0);
  for (const secret of [t.id(1), t.id(2), t.id(3), 'provider.example', 'USER', 'PASS', 'Example']) {
    expect(lines).not.toContain(secret);
  }
});
