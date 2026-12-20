// Several accounts on ephemeral ports (QA-02b; ADR-0020 §8): one mock per account catalogue with
// its own placeholder account and its own connections, and the per-account controls a browser
// check sets through each mock's control API: busy (ACCOUNT_BUSY), the account's state (expired,
// …) and a stream that fails. The catalogues themselves are tested in accounts/accounts.test.ts.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readXtreamFixture } from '../src/xtream/node-store.ts';
import { describeMock, parseCliArgs } from './cli.ts';
import { DEFAULT_CONFIG, parseConfigPatch } from './config.ts';
import { MockProvider, startMockAccounts, startMockProvider } from './server.ts';
import { open, send, type OpenReply } from './test-client.ts';

const clock = { now: Date.UTC(2026, 11, 20, 9, 30) };
let a: MockProvider;
let b: MockProvider;
let c: MockProvider;
let mocks: MockProvider[];

beforeAll(async () => {
  mocks = await startMockAccounts(['a', 'b', 'c'], { now: () => clock.now });
  [a, b, c] = mocks as [MockProvider, MockProvider, MockProvider];
});
afterEach(() => {
  for (const mock of mocks) mock.reset();
});
afterAll(async () => {
  await Promise.all(mocks.map((mock) => mock.close()));
});

type Json = Record<string, unknown>;
const api = async (mock: MockProvider, params: Record<string, string> = {}): Promise<unknown> =>
  JSON.parse((await send(mock.apiUrl(params))).text);
const control = (mock: MockProvider, what: 'config' | 'use' | 'reset', body: unknown = {}) =>
  send(`${mock.url}/__mock/${what}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
/** A stream URL's answer status, without following the 302. */
const streamStatus = async (
  mock: MockProvider,
  kind: 'live' | 'movie' | 'series',
  id: string,
  ext = 'ts',
): Promise<number> => (await send(mock.streamUrl(kind, id, ext))).status;

/** A live `.ts` stream held open: it takes its account's one connection until closed. */
async function holdLive(mock: MockProvider, id: string): Promise<OpenReply> {
  const redirect = await send(mock.streamUrl('live', id, 'ts'));
  expect(redirect.status).toBe(302);
  const reply = await open(redirect.headers.location ?? '');
  expect(reply.status).toBe(200);
  await reply.firstBytes();
  return reply;
}

async function closed(reply: OpenReply, mock: MockProvider): Promise<void> {
  reply.close();
  await vi.waitFor(() => {
    expect(mock.counters().openConnections).toBe(0);
  });
}

describe('one mock per account', () => {
  it('each on its own port, with its catalogue and placeholder account', () => {
    expect(new Set(mocks.map((m) => m.port)).size).toBe(3);
    expect(mocks.map((m) => [m.catalogue, m.credentials])).toEqual([
      ['a', { username: 'USER', password: 'PASS' }],
      ['b', { username: 'USER2', password: 'PASS2' }],
      ['c', { username: 'USER3', password: 'PASS3' }],
    ]);
    expect(b.apiUrl()).toBe(`${b.url}/player_api.php?username=USER2&password=PASS2`);
    expect(c.streamUrl('live', '631001', 'm3u8')).toBe(`${c.url}/live/USER3/PASS3/631001.m3u8`);
  });

  it("answers the account check with its own user name, and refuses another account's credentials", async () => {
    const check = (await api(b)) as { user_info: Json };
    expect(check.user_info).toMatchObject({
      username: 'USER2',
      password: 'PASS2',
      status: 'Active',
    });
    const wrong = await send(`${b.url}/player_api.php?username=USER&password=PASS`);
    expect(wrong.text).toBe(readXtreamFixture('account/refused.json'));
    expect(
      (await send(`${b.url}/live/USER/PASS/621001.ts`)).status,
      "a's credentials on b's stream URL",
    ).toBe(401);
  });

  it('serves its own catalogue only: never the standard fixtures or another account', async () => {
    const names = async (mock: MockProvider) =>
      ((await api(mock, { action: 'get_live_categories' })) as Json[]).map(
        (x) => x['category_name'],
      );
    expect(await names(a)).toContain('FR | Example News');
    expect(await names(b)).toContain('fr - EXAMPLE NEWS');
    expect(await names(c)).toContain('French Example News');
    const news = (await api(b, { action: 'get_live_streams', category_id: '6210' })) as Json[];
    expect(news.map((x) => x['stream_id'])).toEqual([621001, 621002, 621003, 621004]);
    expect(await api(b, { action: 'get_live_streams', category_id: '9101' })).toEqual([]);
    expect(await api(b, { action: 'get_live_streams', category_id: '6110' })).toEqual([]);
    expect(await api(b, { action: 'get_vod_info', vod_id: '92001' })).toEqual([]);
    expect(await api(b, { action: 'get_series_info', series_id: '627001' })).toMatchObject({
      info: { name: 'FR - Example Saga' },
    });
    expect(b.counters()).toMatchObject({ apiRequests: 6, unfilteredLists: 0 });
    expect(a.counters().apiRequests).toBe(1);
  });

  it('gives each channel the same now and next in every account, from the mock clock', async () => {
    const titles = async (mock: MockProvider, id: string) =>
      (
        (await api(mock, { action: 'get_short_epg', stream_id: id, limit: '2' })) as {
          epg_listings: Json[];
        }
      ).epg_listings.map((l) => [l['start_timestamp'], l['title']]);
    const fromA = await titles(a, '611001');
    expect(fromA).toHaveLength(2);
    expect(fromA[0]?.[0]).toBe(String(Date.UTC(2026, 11, 20, 9) / 1000));
    expect(await titles(b, '621001')).toEqual(fromA);
    expect(await api(b, { action: 'get_short_epg', stream_id: '611001' })).toEqual({
      epg_listings: [],
    });
  });

  it("answers 302 for its own streams, 404 for another account's or the standard IDs", async () => {
    expect(await streamStatus(b, 'live', '621001')).toBe(302);
    expect(await streamStatus(b, 'movie', '624002', 'mp4')).toBe(302);
    expect(await streamStatus(b, 'series', '627001302', 'mp4')).toBe(302);
    expect(await streamStatus(b, 'live', '611001')).toBe(404);
    expect(await streamStatus(b, 'movie', '92001', 'mp4')).toBe(404);
    expect(await streamStatus(b, 'series', '627101103', 'mp4')).toBe(404);
    expect(b.counters()).toMatchObject({ streamStarts: 3, failedStreams: 3, streamRefusals: 0 });
  });

  it('counts its own connections: one stream on each account at once is no second stream', async () => {
    const onA = await holdLive(a, '611001');
    const onB = await holdLive(b, '621001');
    expect(await streamStatus(a, 'live', '611002')).toBe(403);
    expect(a.counters()).toMatchObject({ activeStreams: 1, streamRefusals: 1 });
    expect(b.counters()).toMatchObject({ activeStreams: 1, streamRefusals: 0 });
    await closed(onA, a);
    await closed(onB, b);
  });

  it('keeps no credentials in its request log', async () => {
    await api(c, { action: 'get_live_categories' });
    await streamStatus(c, 'live', '631001');
    const log = JSON.stringify(c.requests());
    expect(log).not.toMatch(/USER3|PASS3/);
  });

  it('starts nothing for an empty or repeated list, and closes what started when one fails', async () => {
    await expect(startMockAccounts([])).rejects.toThrow('each account catalogue once');
    await expect(startMockAccounts(['a', 'a'])).rejects.toThrow('each account catalogue once');
    // This file's b holds b.port, so the second of the two can't start (a's, if it started, closes).
    await expect(startMockAccounts(['a', 'b'], { port: b.port - 1 })).rejects.toThrow();
    await expect(startMockProvider({ catalogue: 'd' as 'a' })).rejects.toThrow('unknown catalogue');
  });
});

describe('busy: another screen holds the account (ACCOUNT_BUSY)', () => {
  it('refuses every new stream of that account as secondStream says; the others play', async () => {
    expect((await control(b, 'config', { busy: true })).status).toBe(200);
    expect(b.config().busy).toBe(true);
    expect(await streamStatus(b, 'live', '621001')).toBe(403);
    expect(await streamStatus(b, 'movie', '624001', 'mp4')).toBe(403);
    expect(b.counters()).toMatchObject({ streamRefusals: 2, streamStarts: 0 });
    expect(((await api(b)) as { user_info: Json }).user_info['status']).toBe('Active');
    expect(await streamStatus(a, 'live', '611001')).toBe(302);
    expect(await streamStatus(c, 'live', '631001')).toBe(302);
    b.configure({ secondStream: 'refuse-503' });
    expect(await streamStatus(b, 'live', '621001')).toBe(503);
    b.configure({ secondStream: 'allow' });
    expect(await streamStatus(b, 'live', '621001')).toBe(403);
    b.configure({ busy: false });
    expect(await streamStatus(b, 'live', '621001')).toBe(302);
  });

  it('lets a stream already holding its connection play on', async () => {
    const playing = await holdLive(b, '621001');
    b.configure({ busy: true });
    expect(await streamStatus(b, 'live', '621002')).toBe(403);
    expect(b.counters()).toMatchObject({ openConnections: 1, activeStreams: 1 });
    await closed(playing, b);
  });
});

describe('accountState: the panel no longer serves the account', () => {
  it('answers the account block on every call and 403 on every stream; reset makes it Active again', async () => {
    const given = await send(c.streamUrl('live', '631001', 'm3u8'));
    expect(given.status).toBe(302);
    expect((await control(c, 'config', { accountState: 'expired' })).status).toBe(200);
    const check = (await api(c)) as { user_info: Json };
    expect(check.user_info).toMatchObject({ username: 'USER3', status: 'Expired' });
    expect(await api(c, { action: 'get_live_categories' })).toEqual(check);
    expect(await api(c, { action: 'get_vod_info', vod_id: '634001' })).toEqual(check);
    expect(await streamStatus(c, 'live', '631001')).toBe(403);
    expect((await send(given.headers.location ?? '')).status, 'a token given before').toBe(403);
    expect(c.counters()).toMatchObject({ failedStreams: 2, streamRefusals: 0 });
    // Wrong credentials are still refused as such, and the other accounts are untouched.
    expect(await send(`${c.url}/player_api.php?username=USER&password=PASS`)).toMatchObject({
      text: readXtreamFixture('account/refused.json'),
    });
    expect(((await api(a)) as { user_info: Json }).user_info['status']).toBe('Active');
    c.configure({ accountState: 'disabled' });
    expect(((await api(c)) as { user_info: Json }).user_info['status']).toBe('Disabled');
    expect((await control(c, 'reset')).status).toBe(200);
    expect(((await api(c)) as { user_info: Json }).user_info['status']).toBe('Active');
    expect(await streamStatus(c, 'live', '631001')).toBe(302);
  });

  it('lets a scenario added with use() answer first', async () => {
    a.configure({ accountState: 'banned' });
    a.use('expires-soon', { times: 1 });
    expect(((await api(a)) as { user_info: Json }).user_info).toMatchObject({
      username: 'USER',
      status: 'Active',
    });
    expect(((await api(a)) as { user_info: Json }).user_info['status']).toBe('Banned');
  });
});

describe('failStreams: one item whose stream fails', () => {
  it('answers failStatus for those IDs on that account only, before and after the 302', async () => {
    const given = await send(a.streamUrl('live', '611001', 'm3u8'));
    expect(given.status).toBe(302);
    expect((await control(a, 'config', { failStreams: ['611001', '614002'] })).status).toBe(200);
    expect(await streamStatus(a, 'live', '611001')).toBe(404);
    expect(await streamStatus(a, 'movie', '614002', 'mkv')).toBe(404);
    expect(await streamStatus(a, 'live', '611002')).toBe(302);
    expect(
      (await send(given.headers.location ?? '')).status,
      'the playing stream fails at its next request',
    ).toBe(404);
    expect(a.counters()).toMatchObject({ failedStreams: 3 });
    a.configure({ failStatus: 503 });
    expect(await streamStatus(a, 'live', '611001')).toBe(503);
    expect(await streamStatus(b, 'live', '621001')).toBe(302);
  });

  it('works on the standard catalogue too', async () => {
    const mock = await startMockProvider({ failStreams: ['92001'], failStatus: 502 });
    try {
      expect(await streamStatus(mock, 'movie', '92001', 'mp4')).toBe(502);
      expect(await streamStatus(mock, 'movie', '92002', 'mp4')).toBe(302);
      expect(mock.credentials).toEqual({ username: 'USER', password: 'PASS' });
      expect(mock.catalogue).toBe('standard');
    } finally {
      await mock.close();
    }
  });
});

describe('the new settings and command-line options', () => {
  it('default to an active, free account with no failing stream', () => {
    expect(DEFAULT_CONFIG).toMatchObject({
      accountState: 'active',
      busy: false,
      failStreams: [],
      failStatus: 404,
    });
    expect(
      parseConfigPatch({
        accountState: 'expired',
        busy: true,
        failStreams: ['1'],
        failStatus: 500,
      }),
    ).toEqual({ accountState: 'expired', busy: true, failStreams: ['1'], failStatus: 500 });
  });

  it('refuse bad values with the field name', async () => {
    expect(() => parseConfigPatch({ accountState: 'gone' })).toThrow('accountState');
    expect(() => parseConfigPatch({ busy: 'yes' })).toThrow('busy');
    expect(() => parseConfigPatch({ failStreams: '611001' })).toThrow('failStreams');
    expect(() => parseConfigPatch({ failStreams: [611001] })).toThrow('failStreams');
    expect(() => parseConfigPatch({ failStreams: ['../x'] })).toThrow('failStreams');
    expect(() => parseConfigPatch({ failStatus: 302 })).toThrow('failStatus');
    expect(() => parseConfigPatch({ failStatus: 600 })).toThrow('failStatus');
    expect((await control(b, 'config', { busy: 1 })).status).toBe(400);
  });

  it('--catalogue and --accounts', () => {
    expect(parseCliArgs(['--catalogue=b'])).toEqual({
      port: 8899,
      host: '127.0.0.1',
      catalogue: 'b',
    });
    expect(parseCliArgs(['--accounts', 'a,b,c', '--port=0'])).toEqual({
      port: 0,
      host: '127.0.0.1',
      accounts: ['a', 'b', 'c'],
    });
    expect(parseCliArgs(['--accounts=c,a'])).toMatchObject({ accounts: ['c', 'a'] });
    expect(() => parseCliArgs(['--catalogue=d'])).toThrow('--catalogue');
    expect(() => parseCliArgs(['--accounts=a,a'])).toThrow('--accounts');
    expect(() => parseCliArgs(['--accounts=a,standard'])).toThrow('--accounts');
    expect(() => parseCliArgs(['--accounts=a', '--catalogue=b'])).toThrow('not both');
  });

  it('prints each address with its catalogue and placeholder account', () => {
    expect(describeMock(b)).toBe(
      `mock provider: ${b.url} (catalogue b "Example B", account USER2 / PASS2; state at ${b.url}/__mock/state)\n`,
    );
    expect(
      describeMock({
        url: 'http://127.0.0.1:8899',
        catalogue: 'standard',
        credentials: { username: 'USER', password: 'PASS' },
      }),
    ).toBe(
      'mock provider: http://127.0.0.1:8899 (catalogue standard, account USER / PASS; state at http://127.0.0.1:8899/__mock/state)\n',
    );
  });
});
