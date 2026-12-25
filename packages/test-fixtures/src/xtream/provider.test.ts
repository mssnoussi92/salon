// The Xtream provider (CORE-04b) on the fixture panel: every account and list fixture of QA-01b,
// one test per quirk they carry (US-55 AC6), and every scenario that reaches the account check or
// a list, through FixtureTransport behind the real RequestScheduler (CORE-06), composed as the
// data runtime composes them: the provider sends through the scheduler, which wraps the raw
// transport. Placeholders only (AGENTS.md rule 2). The details and now/next fixtures (CORE-04c)
// are in details.test.ts.
import type {
  AccountStatus,
  AppError,
  CatalogueKind,
  Category,
  ItemSummary,
} from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { FIXTURE_IDS, FIXTURE_PASSWORD, FIXTURE_USERNAME } from './constants.ts';
import { DEVICE_NOW, S, collect, dataPartial, failureOf, flush, setupProvider } from './harness.ts';
import {
  XTREAM_FIXTURES,
  type AccountExpectation,
  type ListExpectation,
  type XtreamQuirk,
} from './manifest.ts';
import type { FixtureTransport } from './transport.ts';

const ADDED = 1_764_547_200 * S;

const setup = (secrets?: { username: string; password: string }) =>
  setupProvider(secrets === undefined ? {} : { secrets });

const CATEGORY_KIND: Partial<Record<string, CatalogueKind>> = {
  get_live_categories: 'live',
  get_vod_categories: 'movie',
  get_series_categories: 'series',
};
const ITEM_KIND: Partial<Record<string, CatalogueKind>> = {
  get_live_streams: 'live',
  get_vod_streams: 'movie',
  get_series: 'series',
};
const kindOf = (call: string, table: Partial<Record<string, CatalogueKind>>): CatalogueKind => {
  const kind = table[call];
  if (kind === undefined) throw new Error(`no kind for ${call}`);
  return kind;
};

const ACCOUNT_CASES = XTREAM_FIXTURES.flatMap((f) =>
  f.expect.kind === 'account' ? [{ path: f.path, expected: f.expect }] : [],
) satisfies { path: string; expected: AccountExpectation }[];
const LIST_CASES = XTREAM_FIXTURES.flatMap((f) =>
  f.expect.kind === 'list' ? [{ path: f.path, call: f.call, id: f.id, expected: f.expect }] : [],
) satisfies { path: string; call: string; id: string | undefined; expected: ListExpectation }[];

// ---- helpers for the quirk checks ----------------------------------------------------------------

async function accountFrom(path: string): Promise<AccountStatus> {
  const { transport, provider } = setup();
  transport.use({ fixture: path }, { route: 'account' });
  return provider.checkAccount();
}

/** A list call answered with an account fixture's body (the account block instead of a list). */
async function listAnsweredWith(path: string): Promise<AppError> {
  const { transport, provider } = setup();
  transport.use({ fixture: path }, { route: 'get_vod_categories' });
  return failureOf(provider.listCategories('movie'));
}

const categories = (kind: CatalogueKind): Promise<Category[]> =>
  setup().provider.listCategories(kind);

async function items(kind: CatalogueKind, categoryId: string): Promise<ItemSummary[]> {
  return (await collect(setup().provider.listItems(kind, categoryId))).flat();
}

const live = (): Promise<ItemSummary[]> => items('live', FIXTURE_IDS.liveCategory);
const films = (): Promise<ItemSummary[]> => items('movie', FIXTURE_IDS.vodCategory);
const series = (): Promise<ItemSummary[]> => items('series', FIXTURE_IDS.seriesCategory);

function byId<T extends { readonly id: string }>(list: readonly T[], id: string): T {
  const found = list.find((entry) => entry.id === id);
  if (found === undefined) throw new Error(`no ${id}`);
  return found;
}

/** A scenario answering every call: what the account check and the lists reject with. */
async function notXtreamOn(scenario: Parameters<FixtureTransport['use']>[0]): Promise<AppError[]> {
  const { transport, provider } = setup();
  transport.use(scenario);
  return [
    await failureOf(provider.checkAccount()),
    await failureOf(provider.listCategories('live')),
    await failureOf(collect(provider.listItems('movie', FIXTURE_IDS.vodCategory))),
  ];
}

const ITEM_KEYS = [
  'kind',
  'id',
  'name',
  'title',
  'year',
  'image',
  'rating',
  'addedAt',
  'categoryIds',
  'container',
  'adult',
  'num',
  'epgChannelId',
  'archiveDays',
];
const CATEGORY_KEYS = ['kind', 'id', 'name', 'parentId', 'order', 'adult', 'langTags'];
const STATUS_KEYS = [
  'state',
  'rawState',
  'expiresAt',
  'isTrial',
  'maxConnections',
  'activeConnections',
  'allowedFormats',
  'createdAt',
  'serverTimezone',
  'clockOffsetMs',
  'message',
  'checkedAt',
];
const foreignKeys = (objects: readonly object[], known: readonly string[]): string[] =>
  objects.flatMap((object) => Object.keys(object).filter((key) => !known.includes(key)));

/**
 * One check per quirk an account, list or error fixture carries (US-55 AC6: "Each quirk has an
 * automated test with sample data"). The details quirks (episodes, EPG, codecs) are checked in
 * details.test.ts. They run in the `it.each` below. Built by a function, not a top-level object literal, so
 * `vitest/no-standalone-expect` sees their expects inside a function.
 */
function quirkChecks(): Partial<Record<XtreamQuirk, () => Promise<void>>> {
  return {
    'numbers-as-strings': async () => {
      expect(await accountFrom('account/active.json')).toMatchObject({
        maxConnections: 1,
        activeConnections: 0,
        isTrial: false,
        expiresAt: 1_799_366_400 * S,
        createdAt: ADDED,
      });
      const channels = await live();
      expect(byId(channels, '91002').num).toBe(2);
      expect(byId(channels, '91011').archiveDays).toBe(3);
      expect(byId(await films(), '92001')).toMatchObject({ year: 2021, rating: 7.2 });
      expect(byId(await series(), '93001')).toMatchObject({ year: 2022, rating: 8.1 });
    },
    'mixed-id-types': async () => {
      expect((await categories('live')).map((c) => c.id)).toContain('9103');
      const channels = await live();
      expect(byId(channels, '91001').categoryIds).toStrictEqual(['9101']);
      expect(byId(channels, '91011').categoryIds).toStrictEqual(['9101']);
      expect(byId(channels, '91006').categoryIds).toStrictEqual(['9101', '9104']);
      const ids = [...channels, ...(await films()), ...(await series())].flatMap((i) => [
        i.id,
        ...i.categoryIds,
      ]);
      expect(ids.every((id) => typeof id === 'string')).toBe(true);
    },
    'null-and-missing': async () => {
      const channels = await live();
      expect(byId(channels, '91004')).toStrictEqual({
        kind: 'live',
        id: '91004',
        name: 'FR: Example News Four',
        title: 'FR: Example News Four',
        categoryIds: ['9101'],
        num: 4,
      });
      expect(byId(channels, '91003')).toStrictEqual({
        kind: 'live',
        id: '91003',
        name: 'FR: Example News Three',
        title: 'FR: Example News Three',
        categoryIds: ['9101'],
        num: 3,
      });
      expect(byId(await categories('live'), '9104').parentId).toBeUndefined();
      expect((await accountFrom('account/no-expiry.json')).expiresAt).toBeNull();
      expect(byId(await series(), '93004')).toStrictEqual({
        kind: 'series',
        id: '93004',
        name: 'Example Series Four',
        title: 'Example Series Four',
        categoryIds: ['9301'],
      });
    },
    'empty-strings': async () => {
      const two = byId(await live(), '91002');
      expect(['image', 'epgChannelId', 'archiveDays'].filter((key) => key in two)).toStrictEqual(
        [],
      );
      expect(byId(await films(), '92003')).toStrictEqual({
        kind: 'movie',
        id: '92003',
        name: 'Example Film Three [مترجم]',
        // The clean title (US-29b): the marker is off, and stays in the name.
        title: 'Example Film Three',
        categoryIds: ['9201'],
        container: 'avi',
      });
      const status = await accountFrom('account/no-expiry.json');
      expect(['isTrial', 'maxConnections', 'message'].filter((key) => key in status)).toStrictEqual(
        [],
      );
    },
    'empty-object-as-array': async () => {
      const status = await accountFrom('account/no-expiry.json');
      expect(
        ['serverTimezone', 'clockOffsetMs', 'allowedFormats'].filter((key) => key in status),
      ).toStrictEqual([]);
      expect(status.state).toBe('active');
    },
    'unknown-fields': async () => {
      const all = [...(await live()), ...(await films()), ...(await series())];
      expect(foreignKeys(all, ITEM_KEYS)).toStrictEqual([]);
      const lists = [...(await categories('live')), ...(await categories('movie'))];
      expect(foreignKeys(lists, CATEGORY_KEYS)).toStrictEqual([]);
      expect(foreignKeys([await accountFrom('account/active.json')], STATUS_KEYS)).toStrictEqual(
        [],
      );
    },
    'direct-source': async () => {
      const text = JSON.stringify([await live(), await films()]);
      expect(text).not.toContain('direct');
      expect(text).not.toContain('edge.provider.example');
    },
    'credential-image-url': async () => {
      expect('image' in byId(await live(), '91007')).toBe(false);
      const text = JSON.stringify([await live(), await films(), await series()]);
      expect(text).not.toContain(FIXTURE_USERNAME);
      expect(text).not.toContain(FIXTURE_PASSWORD);
    },
    'non-http-image-url': async () => {
      const channels = await live();
      expect('image' in byId(channels, '91008')).toBe(false);
      expect(byId(channels, '91011').image).toBe('https://images.example/logo/91011.png');
      expect(byId(channels, '91001').image).toBe('http://images.example/logo/91001.png');
    },
    'malformed-items': async () => {
      const { log, provider } = setup();
      const pages = await collect(provider.listItems('live', FIXTURE_IDS.liveCategory));
      expect(pages.flat()).toHaveLength(9);
      expect(dataPartial(log)).toStrictEqual([
        {
          code: 'DATA_PARTIAL',
          op: 'load-category',
          endpoint: 'get_live_streams',
          kind: 'live',
          categoryId: FIXTURE_IDS.liveCategory,
          entries: 13,
          skipped: 4,
        },
      ]);
    },
    'added-formats': async () => {
      const channels = await live();
      expect(byId(channels, '91001').addedAt).toBe(ADDED);
      // A formatted date, read as UTC (UNVERIFIED: the server's zone).
      expect(byId(channels, '91006').addedAt).toBe(Date.UTC(2025, 11, 1, 10));
      expect(byId(await films(), '92002').addedAt).toBe(ADDED);
      // Series: `last_modified`.
      expect(byId(await series(), '93001').addedAt).toBe(ADDED);
    },
    'duplicate-fields': async () => {
      // `year` empty: `releaseDate`, then `release_date`.
      const two = byId(await series(), '93002');
      expect(two.year).toBe(2021);
      expect('rating' in two).toBe(false);
      expect(byId(await films(), '92005').year).toBe(2020);
    },
    'php-escapes': async () => {
      const list = await categories('series');
      expect(byId(list, '9305').name).toBe('Example Drama / Comedy');
      expect(byId(list, '9302').name).toBe('Example Turkish Series | مسلسلات تركية [مترجم]');
      expect(byId(list, '9304').name).toBe('مسلسلات عربية مثال');
    },
    'adult-flags': async () => {
      const list = await categories('movie');
      expect([byId(list, '9205').adult, byId(list, '9204').adult]).toStrictEqual([true, false]);
      // "Example Adult" has no flag: the keyword rule is the domain's (US-49 AC1), not the source's.
      expect(byId(await categories('live'), '9105').adult).toBe(false);
      const movies = await films();
      expect([byId(movies, '92006').adult, byId(movies, '92001').adult]).toStrictEqual([
        true,
        false,
      ]);
      expect(byId(await live(), '91006').adult).toBe(false);
    },
    'empty-list': async () => {
      const { log, provider, transport } = setup();
      expect(
        await collect(provider.listItems('live', FIXTURE_IDS.emptyLiveCategory)),
      ).toStrictEqual([]);
      expect(dataPartial(log)).toStrictEqual([]);
      expect(transport.requests()).toHaveLength(1);
    },
    'refused-login': async () => {
      const { provider, transport } = setup();
      transport.use({ fixture: 'account/refused.json' }, { route: 'account' });
      expect(await failureOf(provider.checkAccount())).toStrictEqual({
        code: 'AUTH_REFUSED',
        op: 'check-account',
      });
      // US-04 AC2, US-55 AC4: never retried, even behind the scheduler.
      expect(transport.requests()).toHaveLength(1);
      expect(transport.requests()[0]?.retry).toBe('never');
      expect((await listAnsweredWith('account/refused.json')).code).toBe('AUTH_REFUSED');
    },
    'expired-account': async () => {
      expect((await accountFrom('account/expired.json')).state).toBe('expired');
      expect((await listAnsweredWith('account/expired.json')).code).toBe('ACCOUNT_EXPIRED');
    },
    'expired-by-date': async () => {
      expect(await accountFrom('account/expired-by-date.json')).toMatchObject({
        state: 'expired',
        rawState: 'Active',
      });
      expect((await listAnsweredWith('account/expired-by-date.json')).code).toBe('ACCOUNT_EXPIRED');
    },
    'disabled-account': async () => {
      expect((await accountFrom('account/disabled.json')).state).toBe('disabled');
      expect((await listAnsweredWith('account/disabled.json')).code).toBe('ACCOUNT_DISABLED');
    },
    'banned-account': async () => {
      expect((await accountFrom('account/banned.json')).state).toBe('banned');
      expect((await listAnsweredWith('account/banned.json')).code).toBe('ACCOUNT_DISABLED');
    },
    'unknown-status': async () => {
      expect(await accountFrom('account/unknown-status.json')).toMatchObject({
        state: 'unknown',
        rawState: 'Suspended',
      });
      expect((await listAnsweredWith('account/unknown-status.json')).code).toBe('NOT_XTREAM');
    },
    'html-instead-of-json': async () => {
      const errors = await notXtreamOn('html');
      expect(errors.map((e) => [e.code, e.details])).toStrictEqual([
        ['NOT_XTREAM', 'html'],
        ['NOT_XTREAM', 'html'],
        ['NOT_XTREAM', 'html'],
      ]);
    },
    'empty-body': async () => {
      const errors = await notXtreamOn('empty-body');
      expect(errors.map((e) => e.details)).toStrictEqual([
        'empty-body',
        'empty-body',
        'empty-body',
      ]);
    },
    'null-body': async () => {
      const errors = await notXtreamOn('null-body');
      expect(errors.map((e) => e.details)).toStrictEqual(['null-body', 'null-body', 'null-body']);
    },
    'truncated-json': async () => {
      const errors = await notXtreamOn('truncated-json');
      expect(errors.map((e) => [e.code, e.details])).toStrictEqual([
        ['NOT_XTREAM', 'not-json'],
        ['NOT_XTREAM', 'not-json'],
        ['NOT_XTREAM', 'not-json'],
      ]);
    },
  };
}

const QUIRK_CHECKS = quirkChecks();

// ---- the tests -----------------------------------------------------------------------------------

describe('the account check on every account fixture (ONB-06, US-04, US-09)', () => {
  it.each(ACCOUNT_CASES)('$path', async ({ path, expected }) => {
    const status = await accountFrom(path);
    expect(status).toMatchObject(expected.status);
    expect((expected.absent ?? []).filter((key) => key in status)).toStrictEqual([]);
    expect(status.checkedAt).toBe(DEVICE_NOW);
    const text = JSON.stringify(status);
    expect(text).not.toContain(FIXTURE_USERNAME);
    expect(text).not.toContain(FIXTURE_PASSWORD);
  });

  it.each(ACCOUNT_CASES.filter((c) => c.expected.code !== undefined))(
    '$path on a list call → its 03 §6.1 row',
    async ({ path, expected }) => {
      expect(await listAnsweredWith(path)).toStrictEqual({
        code: expected.code,
        op: 'load-categories',
      });
    },
  );

  it('the clock offset is the server time minus the device time (US-09 AC3)', async () => {
    expect((await accountFrom('account/active.json')).clockOffsetMs).toBe(30_000);
  });

  it('wrong credentials are refused on every call (the panel answers auth: 0)', async () => {
    // The second placeholder account (SEC-08): the fixture panel knows only USER / PASS.
    const { provider } = setup({ username: 'USER_2', password: 'PASS_2' });
    expect((await failureOf(provider.checkAccount())).code).toBe('AUTH_REFUSED');
    expect((await failureOf(provider.listCategories('series'))).code).toBe('AUTH_REFUSED');
  });
});

describe('every list fixture: kept IDs in panel order, broken entries skipped and logged', () => {
  it.each(LIST_CASES)('$path', async ({ call, id, expected }) => {
    const { log, provider } = setup();
    const categoryKind = CATEGORY_KIND[call];
    const listed: readonly { readonly id: string }[] =
      categoryKind === undefined
        ? (await collect(provider.listItems(kindOf(call, ITEM_KIND), id ?? ''))).flat()
        : await provider.listCategories(categoryKind);
    expect(listed.map((entry) => entry.id)).toStrictEqual(expected.ids);
    const logged =
      expected.skipped === 0 ? [] : [{ entries: expected.entries, skipped: expected.skipped }];
    expect(
      dataPartial(log).map((fields) => ({
        entries: fields?.['entries'],
        skipped: fields?.['skipped'],
      })),
    ).toStrictEqual(logged);
  });

  it('categories keep panel order and leave langTags for the classifier (CORE-18a)', async () => {
    const list = await categories('live');
    expect(list.map((c) => c.order)).toStrictEqual(list.map((_, i) => i));
    expect(list.every((c) => c.kind === 'live' && c.langTags.length === 0)).toBe(true);
    expect(byId(list, '9106').parentId).toBe('9101');
  });
});

describe('the TMDB number of the lists (CMP-06)', () => {
  const numbersFor = async (role: 'server' | 'device', kind: CatalogueKind, id: string) => {
    const [items = []] = await collect(setupProvider({ role }).provider.listItems(kind, id));
    expect(items.length).toBeGreaterThan(0);
    return items.flatMap((item) => ('tmdbId' in item ? [[item.id, item.tmdbId]] : []));
  };

  it('is read on the home server, where the provider gives one', async () => {
    // 92002, 92003 and 92006 to 92009 say 0, nothing, "0", IMDb's and null.
    expect(await numbersFor('server', 'movie', FIXTURE_IDS.vodCategory)).toStrictEqual([
      ['92001', 2_000_092_001],
      ['92005', 2_000_092_005],
    ]);
    expect(await numbersFor('server', 'series', FIXTURE_IDS.seriesCategory)).toStrictEqual([
      ['93001', 2_000_093_001],
      ['93006', 2_000_093_006],
    ]);
  });

  it('never is on a device', async () => {
    expect(await numbersFor('device', 'movie', FIXTURE_IDS.vodCategory)).toStrictEqual([]);
    expect(await numbersFor('device', 'series', FIXTURE_IDS.seriesCategory)).toStrictEqual([]);
  });
});

describe('one test per quirk (US-55 AC6)', () => {
  const carried = new Set(
    XTREAM_FIXTURES.filter((f) => f.expect.kind !== 'movie' && f.expect.kind !== 'series')
      .filter((f) => f.expect.kind !== 'epg')
      .flatMap((f) => f.quirks),
  );

  it('every quirk of an account, list or error fixture has a check', () => {
    expect([...carried].filter((quirk) => QUIRK_CHECKS[quirk] === undefined)).toStrictEqual([]);
  });

  it.each([...carried].sort())('%s', async (quirk) => {
    expect.hasAssertions();
    await QUIRK_CHECKS[quirk]?.();
  });
});

describe('through the RequestScheduler (CORE-06; 03 §6.2)', () => {
  it('the lists are retried 3 times after a 429, then PROVIDER_DOWN with Retry-After', async () => {
    const { clock, provider, transport } = setup();
    transport.use('rate-limited');
    const result = failureOf(provider.listCategories('movie'));
    await clock.advance(20_000);
    expect(await result).toStrictEqual({
      code: 'PROVIDER_DOWN',
      op: 'load-categories',
      httpStatus: 429,
      retryAfterMs: 2_000,
    });
    expect(transport.requests()).toHaveLength(4);
  });

  it.each([503, 521])('items are retried 3 times after %i, then PROVIDER_DOWN', async (status) => {
    const { clock, provider, transport } = setup();
    transport.use('server-error', { status });
    const result = failureOf(collect(provider.listItems('movie', FIXTURE_IDS.vodCategory)));
    await clock.advance(20_000);
    expect(await result).toStrictEqual({
      code: 'PROVIDER_DOWN',
      op: 'load-category',
      httpStatus: status,
    });
    expect(transport.requests()).toHaveLength(4);
  });

  it.each(['rate-limited', 'server-error', 'reset'] as const)(
    'the account check is never retried: %s',
    async (scenario) => {
      const { clock, provider, transport } = setup();
      transport.use(scenario);
      const result = failureOf(provider.checkAccount());
      await clock.advance(20_000);
      expect((await result).code).toBe(
        scenario === 'reset' ? 'PROVIDER_UNREACHABLE' : 'PROVIDER_DOWN',
      );
      expect(transport.requests()).toHaveLength(1);
    },
  );

  it('a timeout: the account check fails at 10 s, a list after its retries (US-04 AC4)', async () => {
    const check = setup();
    check.transport.use('timeout');
    const account = failureOf(check.provider.checkAccount());
    await check.clock.advance(10_000);
    expect(await account).toStrictEqual({ code: 'PROVIDER_UNREACHABLE', op: 'check-account' });
    expect(check.transport.requests().map((r) => r.timeoutMs)).toStrictEqual([10_000]);

    const list = setup();
    list.transport.use('timeout');
    const items = failureOf(collect(list.provider.listItems('live', FIXTURE_IDS.liveCategory)));
    await list.clock.advance(4 * 30_000 + 10_000);
    expect(await items).toStrictEqual({ code: 'PROVIDER_UNREACHABLE', op: 'load-category' });
    expect(list.transport.requests()).toHaveLength(4);
  });

  it.each([
    ['unreachable', 'PROVIDER_UNREACHABLE', 4],
    ['offline', 'DEVICE_OFFLINE', 1],
  ] as const)('%s → %s after %i request(s)', async (scenario, code, requests) => {
    const { clock, provider, transport } = setup();
    transport.use(scenario);
    const result = failureOf(provider.listCategories('series'));
    await clock.advance(10_000);
    expect(await result).toStrictEqual({ code, op: 'load-categories' });
    expect(transport.requests()).toHaveLength(requests);
  });

  it('an abort rejects at once and cancels the exchange (03 §3.4.3)', async () => {
    const { provider, transport } = setup();
    transport.use('slow', { latencyMs: 5_000 });
    const controller = new AbortController();
    const result = failureOf(
      collect(provider.listItems('movie', FIXTURE_IDS.vodCategory, { signal: controller.signal })),
    );
    await flush();
    controller.abort();
    expect(await result).toStrictEqual({ code: 'UNKNOWN', op: 'load-category' });
    expect(transport.stats().aborted).toBe(1);
  });

  it('the caller’s lane reaches the transport; absent, the row’s lane is the scheduler’s', async () => {
    const { provider, transport } = setup();
    await provider.checkAccount({ priority: 'background' });
    await provider.listCategories('live', { priority: 'visible' });
    await collect(provider.listItems('live', FIXTURE_IDS.arabicLiveCategory));
    expect(transport.requests().map((r) => [r.op, r.endpoint, r.priority, r.retry])).toStrictEqual([
      ['check-account', 'player_api', 'background', 'never'],
      ['load-categories', 'get_live_categories', 'visible', undefined],
      ['load-category', 'get_live_streams', undefined, undefined],
    ]);
  });

  it('never more than 4 requests at a time (US-55 AC4)', async () => {
    const { clock, provider, transport } = setup();
    transport.use('slow', { latencyMs: 100 });
    const calls = Promise.all([
      provider.listCategories('live'),
      provider.listCategories('movie'),
      provider.listCategories('series'),
      collect(provider.listItems('live', FIXTURE_IDS.liveCategory)),
      collect(provider.listItems('live', FIXTURE_IDS.arabicLiveCategory)),
      collect(provider.listItems('movie', FIXTURE_IDS.vodCategory)),
    ]);
    await clock.advance(1_000);
    expect(await calls).toHaveLength(6);
    expect(transport.stats().maxInFlight).toBe(4);
  });
});

describe('big categories, one at a time (US-55 AC1)', () => {
  it('the 2,000-channel category comes in 4 pages of 500, and no list is unfiltered', async () => {
    const { log, provider, transport } = setup();
    const pages = await collect(provider.listItems('live', FIXTURE_IDS.largeLiveCategory));
    expect(pages.map((page) => page.length)).toStrictEqual([500, 500, 500, 500]);
    expect(new Set(pages.flat().map((item) => item.id)).size).toBe(2_000);
    expect(dataPartial(log)).toStrictEqual([]);
    expect(transport.stats().unfilteredLists).toBe(0);
  });

  it('the 5,000-film category comes in 10 pages', async () => {
    const pages = await collect(setup().provider.listItems('movie', FIXTURE_IDS.largeVodCategory));
    expect(pages).toHaveLength(10);
    expect(
      pages.flat().every((item) => item.kind === 'movie' && item.container !== undefined),
    ).toBe(true);
  });

  it('an empty category ID sends nothing (never the whole catalogue)', async () => {
    const { provider, transport } = setup();
    expect((await failureOf(collect(provider.listItems('movie', '')))).code).toBe('UNKNOWN');
    expect(transport.requests()).toHaveLength(0);
    expect(transport.stats().unfilteredLists).toBe(0);
  });
});

describe('no credentials leave the provider (03 §3.1 rule 6; AGENTS.md rule 12)', () => {
  it('in results, errors and log fields', async () => {
    const { clock, log, provider, transport } = setup();
    const outputs: unknown[] = [
      await provider.checkAccount(),
      await provider.listCategories('live'),
      await collect(provider.listItems('live', FIXTURE_IDS.liveCategory)),
    ];
    transport.use('server-error', { route: 'api' });
    const failed = failureOf(provider.listCategories('movie'));
    await clock.advance(20_000);
    outputs.push(await failed, log.entries);
    const text = JSON.stringify(outputs);
    expect(text).not.toContain(FIXTURE_USERNAME);
    expect(text).not.toContain(FIXTURE_PASSWORD);
    expect(provider.secretsForRedaction()).toStrictEqual([FIXTURE_USERNAME, FIXTURE_PASSWORD]);
  });
});
