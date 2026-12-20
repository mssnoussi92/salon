// The app's own Xtream source (`xtreamFactory`, CORE-04) against the several-accounts mocks over
// HTTP (QA-02b): each account's panel reads as the app reads a provider, with that account's
// placeholder credentials and nothing of another's; an expired account and another account's
// credentials fail as the classifier and the account check expect. A small Node `fetch` transport
// stands in for the platform's (`FetchTransport` is tested against the mock in platform-web).
import { AppFailure, type AppError, type ItemSummary } from '@salon/core/domain';
import type { Clock, HttpTransport, SourceProvider } from '@salon/core/ports';
import { xtreamFactory } from '@salon/core/sources/xtream';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { MOCK_ACCOUNT_CATALOGUES, type MockCatalogueName } from '../accounts/catalogues.ts';
import { RecordingLogger } from '../src/xtream/harness.ts';
import { MockProvider, startMockAccounts } from './server.ts';

const clock: Clock = {
  now: () => Date.now(),
  monotonic: () => performance.now(),
  after(ms, fn) {
    const handle = setTimeout(fn, ms);
    return () => {
      clearTimeout(handle);
    };
  },
};

/** Any status resolves; the body is read once (no byte guard: these lists are small). */
const http: HttpTransport = {
  kind: 'fetch',
  canSetRestrictedHeaders: false,
  async send(request) {
    const response = await fetch(request.url, {
      method: request.method ?? 'GET',
      ...(request.signal === undefined ? {} : { signal: request.signal }),
    });
    const body = await response.text();
    const contentType = response.headers.get('content-type');
    return {
      status: response.status,
      finalUrl: response.url,
      ...(contentType === null ? {} : { contentType }),
      text: () => Promise.resolve(body),
    };
  },
};

let mocks: Record<MockCatalogueName, MockProvider>;

beforeAll(async () => {
  const [a, b, c] = await startMockAccounts(['a', 'b', 'c']);
  if (a === undefined || b === undefined || c === undefined) throw new Error('three mocks');
  mocks = { a, b, c };
});
afterEach(() => {
  for (const mock of Object.values(mocks)) mock.reset();
});
afterAll(async () => {
  await Promise.all(Object.values(mocks).map((mock) => mock.close()));
});

/** The provider the data runtime makes for an account saved with this mock's address. */
function providerFor(
  name: MockCatalogueName,
  secrets = MOCK_ACCOUNT_CATALOGUES[name].credentials,
): SourceProvider {
  const config = xtreamFactory.parseConfig({ baseUrl: mocks[name].url });
  if (!config.ok) throw new Error('the mock address was refused');
  return xtreamFactory.create(
    { config: config.value, secrets },
    { http, clock, log: new RecordingLogger(), role: 'device', maxCategoryBytes: 12_000_000 },
  );
}

async function items(provider: SourceProvider, kind: 'live' | 'movie' | 'series', id: string) {
  const out: ItemSummary[] = [];
  for await (const page of provider.listItems(kind, id)) out.push(...page);
  return out;
}

async function failureOf(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (caught) {
    if (caught instanceof AppFailure) return caught.error;
    throw caught;
  }
  throw new Error('expected an AppFailure');
}

describe("the app's Xtream source reads each account's panel", () => {
  it.each(['a', 'b', 'c'] as const)(
    'account %s: Active, its categories of each kind, in order',
    async (name) => {
      const provider = providerFor(name);
      const catalogue = MOCK_ACCOUNT_CATALOGUES[name];
      expect((await provider.checkAccount()).state).toBe('active');
      expect((await provider.listCategories('live')).map((c) => [c.id, c.name])).toEqual(
        catalogue.live.map((c) => [String(c.id), c.name]),
      );
      expect((await provider.listCategories('movie')).map((c) => c.name)).toEqual(
        catalogue.vod.map((c) => c.name),
      );
      expect((await provider.listCategories('series')).map((c) => c.name)).toEqual(
        catalogue.series.map((c) => c.name),
      );
      expect(provider.sourceKey).toBe(`xtream:${mocks[name].url}`);
    },
  );

  it("one category's channels, films with their year or none, series", async () => {
    const b = providerFor('b');
    expect((await items(b, 'live', '6210')).map((i) => [i.id, i.name, i.epgChannelId])).toEqual([
      ['621001', 'Example Info HD', 'example-info'],
      ['621002', 'Example Info FHD', 'example-info'],
      ['621003', 'EXAMPLE DEBATS HD', 'example-debats'],
      ['621004', 'Example Monde HEVC', 'example-monde'],
    ]);
    expect((await items(b, 'movie', '6240')).map((i) => [i.name, i.year, i.container])).toEqual([
      ['Example Grand Film [MULTI] 2021', undefined, 'mp4'],
      ['EXAMPLE LE FILM ETRANGE 2018', undefined, 'mp4'],
      ['Example Petit Film (2010)', 2010, 'mp4'],
      ['Example Night Story', 2022, 'mp4'],
      ['EXAMPLE VOYAGE', undefined, 'mp4'],
    ]);
    const a = providerFor('a');
    expect((await items(a, 'movie', '6140')).find((i) => i.id === '614002')?.container).toBe('mkv');
    expect((await items(providerFor('c'), 'series', '6370')).map((i) => [i.name, i.year])).toEqual([
      ['Example Saga', undefined],
      ['Example Famille (2019)', 2019],
    ]);
  });

  it("a series' seasons and episodes, a film's detail, a channel's now and next", async () => {
    const b = providerFor('b');
    const saga = await b.getSeriesDetail?.('627001');
    expect(saga?.episodes.map((e) => [e.id, e.season, e.number])).toEqual([
      ['627001101', 1, 1],
      ['627001102', 1, 2],
      ['627001103', 1, 3],
      ['627001201', 2, 1],
      ['627001202', 2, 2],
      ['627001203', 2, 3],
      ['627001301', 3, 1],
      ['627001302', 3, 2],
    ]);
    const film = await b.getMovieDetail?.('624003');
    expect(film?.summary).toMatchObject({ id: '624003', name: 'Example Petit Film (2010)' });
    const [channel] = await items(b, 'live', '6210');
    if (channel === undefined) throw new Error('no channel');
    const programmes = (await b.getNowNext?.(channel)) ?? [];
    expect(programmes.length).toBeGreaterThan(0);
    expect(programmes[0]?.title).toMatch(/^Example Programme [1-6]$/);
  });

  it("plays from the account's own address with its own account: the panel answers the 302", async () => {
    const c = providerFor('c');
    const source = await c.resolvePlayback({ kind: 'live', id: '631001' }, { liveFormat: 'm3u8' });
    expect(source.url.startsWith(`${mocks.c.url}/live/`)).toBe(true);
    const answer = await fetch(source.url, { redirect: 'manual' });
    expect(answer.status).toBe(302);
    await answer.body?.cancel();
    expect(mocks.c.counters().streamStarts).toBe(1);
    expect(mocks.a.counters().streamStarts + mocks.b.counters().streamStarts).toBe(0);
  });

  it("an expired account fails its lists as ACCOUNT_EXPIRED; another account's credentials are refused", async () => {
    mocks.c.configure({ accountState: 'expired' });
    const c = providerFor('c');
    expect((await c.checkAccount()).state).toBe('expired');
    expect((await failureOf(c.listCategories('live'))).code).toBe('ACCOUNT_EXPIRED');
    const wrong = providerFor('b', MOCK_ACCOUNT_CATALOGUES.a.credentials);
    expect((await failureOf(wrong.checkAccount())).code).toBe('AUTH_REFUSED');
    expect((await failureOf(wrong.listCategories('live'))).code).toBe('AUTH_REFUSED');
  });
});
