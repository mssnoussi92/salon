// The mock provider on an ephemeral port: every action and scenario, the control API and CORS.
// Streams, ranges, HLS and the connection rule are in streams-http.test.ts.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { FIXTURE_IDS } from '../src/xtream/constants.ts';
import { readXtreamFixture } from '../src/xtream/node-store.ts';
import { FIXTURE_SCENARIOS } from '../src/xtream/responder.ts';
import { DEFAULT_CONFIG } from './config.ts';
import { MockProvider, startMockProvider } from './server.ts';
import { open, send } from './test-client.ts';

const HUGE_BYTES = 256 * 1024;
let mock: MockProvider;

beforeAll(async () => {
  mock = await startMockProvider({ hugeMinBytes: HUGE_BYTES });
});
afterEach(() => {
  mock.reset();
});
afterAll(async () => {
  await mock.close();
});

const api = (params: Record<string, string> = {}) => send(mock.apiUrl(params));
const json = (text: string): unknown => JSON.parse(text);

describe('player_api.php', () => {
  it('answers the account check and every action from the hand-written fixtures', async () => {
    const cases: [Record<string, string>, string][] = [
      [{}, 'account/active.json'],
      [{ action: 'get_live_categories' }, 'categories/live.json'],
      [{ action: 'get_vod_categories' }, 'categories/vod.json'],
      [{ action: 'get_series_categories' }, 'categories/series.json'],
      [
        { action: 'get_live_streams', category_id: FIXTURE_IDS.liveCategory },
        'live-streams/9101.json',
      ],
      [
        { action: 'get_vod_streams', category_id: FIXTURE_IDS.vodCategory },
        'vod-streams/9201.json',
      ],
      [{ action: 'get_series', category_id: FIXTURE_IDS.seriesCategory }, 'series/9301.json'],
      [{ action: 'get_vod_info', vod_id: FIXTURE_IDS.movie }, 'vod-info/92001.json'],
      [
        { action: 'get_series_info', series_id: FIXTURE_IDS.seriesEpisodesObject },
        'series-info/93001.json',
      ],
      [
        { action: 'get_series_info', series_id: FIXTURE_IDS.seriesEpisodesArray },
        'series-info/93003.json',
      ],
      [{ action: 'get_short_epg', stream_id: FIXTURE_IDS.epgChannel }, 'short-epg/91001.json'],
    ];
    for (const [params, fixture] of cases) {
      const reply = await api(params);
      expect(reply.status, fixture).toBe(200);
      expect(reply.headers['content-type'], fixture).toBe('application/json');
      expect(reply.text, fixture).toBe(readXtreamFixture(fixture));
      expect(reply.headers['content-length'], fixture).toBe(String(reply.body.length));
    }
    expect(mock.counters()).toMatchObject({ apiRequests: cases.length, unfilteredLists: 0 });
  });

  it("serves QA-04's 2,000-channel and 5,000-film categories", async () => {
    const live = await api({
      action: 'get_live_streams',
      category_id: FIXTURE_IDS.largeLiveCategory,
    });
    expect(json(live.text)).toHaveLength(2_000);
    const films = await api({
      action: 'get_vod_streams',
      category_id: FIXTURE_IDS.largeVodCategory,
    });
    expect(json(films.text)).toHaveLength(5_000);
  });

  it('serves the huge category, above the size it was started with', async () => {
    const reply = await api({
      action: 'get_vod_streams',
      category_id: FIXTURE_IDS.hugeVodCategory,
    });
    expect(reply.status).toBe(200);
    expect(reply.body.length).toBeGreaterThan(HUGE_BYTES);
    expect(Array.isArray(json(reply.text))).toBe(true);
  });

  it('answers [] to an unknown action and ID, an empty EPG, and refuses wrong credentials', async () => {
    expect((await api({ action: 'get_everything' })).text).toBe('[]');
    expect((await api({ action: 'get_vod_streams', category_id: '424242' })).text).toBe('[]');
    expect((await api({ action: 'get_short_epg', stream_id: '424242' })).text).toBe(
      '{"epg_listings":[]}',
    );
    const wrong = await send(`${mock.url}/player_api.php?username=USER&password=PASS_2`);
    expect(wrong.text).toBe(readXtreamFixture('account/refused.json'));
  });

  it('counts item lists asked without a category (never from a device)', async () => {
    await api({ action: 'get_vod_streams' });
    await api({ action: 'get_series', category_id: '' });
    await api({ action: 'get_live_categories' });
    expect(mock.counters()).toMatchObject({ apiRequests: 3, unfilteredLists: 2 });
  });

  it('answers player_api.php in chunks, without Content-Length, with chunkedApi (CORE-04d)', async () => {
    mock.configure({ chunkedApi: true });
    const params = { action: 'get_vod_streams', category_id: FIXTURE_IDS.hugeVodCategory };
    const chunked = await api(params);
    expect(chunked.status).toBe(200);
    expect(chunked.headers['content-length']).toBeUndefined();
    expect(chunked.headers['transfer-encoding']).toBe('chunked');
    expect(chunked.body.length).toBeGreaterThan(HUGE_BYTES);
    // Streams keep their Content-Length: only the panel's API answers change.
    const stream = await send(mock.streamUrl('movie', FIXTURE_IDS.movie, 'mp4'));
    expect(stream.headers['content-length']).toBe('0');
    mock.configure({ chunkedApi: false });
    expect((await api(params)).headers['content-length']).toBe(String(chunked.body.length));
  });

  it('cuts a chunked answer short with the reset scenario', async () => {
    mock.configure({ chunkedApi: true });
    mock.use('reset', { route: 'get_vod_streams' });
    await expect(
      api({ action: 'get_vod_streams', category_id: FIXTURE_IDS.largeVodCategory }),
    ).rejects.toThrow();
  });

  it('sends its API to another host with redirectApi, and answers there (CMP-03a)', async () => {
    const other = `http://localhost:${mock.port}`;
    mock.configure({ redirectApi: other });
    const moved = await api({ action: 'get_vod_categories' });
    expect(moved.status).toBe(302);
    const location = moved.headers.location ?? '';
    expect(location).toBe(mock.apiUrl({ action: 'get_vod_categories' }).replace(mock.url, other));
    expect(json((await send(location)).text)).toEqual(
      json(readXtreamFixture('categories/vod.json')),
    );
    // Streams stay where they are, and a scenario still answers first.
    expect((await send(mock.streamUrl('movie', '1', 'mp4'))).headers.location).toContain(mock.url);
    mock.use('expired', { times: 1 });
    expect((await api()).status).toBe(200);
    expect((await api()).status).toBe(302);
  });

  it('takes the parameters as a form too', async () => {
    const reply = await send(`${mock.url}/player_api.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'username=USER&password=PASS&action=get_vod_categories',
    });
    expect(reply.text).toBe(readXtreamFixture('categories/vod.json'));
  });

  it('answers 404 to unknown paths and 405 to other methods', async () => {
    expect((await send(`${mock.url}/`)).status).toBe(404);
    expect((await send(`${mock.url}/get.php?username=USER&password=PASS`)).status).toBe(404);
    const put = await send(mock.apiUrl(), { method: 'PUT' });
    expect(put.status).toBe(405);
    expect(put.headers.allow).toBe('GET, HEAD, POST, OPTIONS');
    const head = await send(mock.apiUrl(), { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(Number(head.headers['content-length'])).toBeGreaterThan(0);
    expect(head.body.length).toBe(0);
  });

  it('never keeps the URL or the credentials in its request log', async () => {
    await api({ action: 'get_vod_info', vod_id: FIXTURE_IDS.movie });
    await send(mock.streamUrl('movie', FIXTURE_IDS.movie, 'mp4'));
    const log = mock.requests();
    expect(log.map((r) => [r.seq, r.method, r.call, r.status])).toEqual([
      [1, 'GET', 'get_vod_info', 200],
      [2, 'GET', 'stream', 302],
    ]);
    expect(log[0]?.params).toEqual({ action: 'get_vod_info', vod_id: FIXTURE_IDS.movie });
    expect(log[1]?.params).toEqual({ kind: 'movie', id: FIXTURE_IDS.movie, ext: 'mp4' });
    const text = JSON.stringify(log);
    for (const secret of ['username', 'password', 'PASS', 'http'])
      expect(text).not.toContain(secret);
  });
});

describe('scenarios', () => {
  it('has every scenario of FixtureTransport', async () => {
    for (const scenario of FIXTURE_SCENARIOS) {
      expect(() => mock.use(scenario, { times: 1 }), scenario).not.toThrow();
    }
    // Five request-failing scenarios queued: reset before they meet a request.
    mock.reset();
    expect((await api()).status).toBe(200);
  });

  it('answers the account scenarios from their fixtures, on the account check only', async () => {
    for (const scenario of [
      'expired',
      'expired-by-date',
      'disabled',
      'banned',
      'unknown-status',
      'expires-soon',
    ] as const) {
      mock.use(scenario, { times: 1 });
      expect((await api({ action: 'get_live_categories' })).text).toBe(
        readXtreamFixture('categories/live.json'),
      );
      expect((await api()).text, scenario).toBe(readXtreamFixture(`account/${scenario}.json`));
    }
    mock.use('refused-login');
    expect((await api({ action: 'get_vod_categories' })).text).toBe(
      readXtreamFixture('account/refused.json'),
    );
    expect((await send(mock.streamUrl('live', '1', 'ts'))).status).toBe(302);
  });

  it('answers bodies that are not Xtream JSON', async () => {
    const cases = [
      ['html', 'errors/html-error-page.html', 'text/html; charset=UTF-8'],
      ['empty-body', 'errors/empty-body.txt', 'text/html; charset=UTF-8'],
      ['null-body', 'errors/null.json', 'application/json'],
      ['truncated-json', 'errors/truncated-json.txt', 'application/json'],
    ] as const;
    for (const [scenario, fixture, type] of cases) {
      mock.use(scenario, { times: 1 });
      const reply = await api({ action: 'get_vod_categories' });
      expect(reply.status, scenario).toBe(200);
      expect(reply.headers['content-type'], scenario).toBe(type);
      expect(reply.text, scenario).toBe(readXtreamFixture(fixture));
    }
  });

  it('answers 429 with Retry-After in seconds, then the normal answer', async () => {
    mock.use('rate-limited', { route: 'get_vod_streams', times: 1 });
    mock.use('rate-limited', { route: 'get_series', times: 1, retryAfterMs: 3_500 });
    const limited = await api({ action: 'get_vod_streams', category_id: '9201' });
    expect(limited.status).toBe(429);
    expect(limited.headers['retry-after']).toBe('2');
    expect((await api({ action: 'get_series', category_id: '9301' })).headers['retry-after']).toBe(
      '4',
    );
    expect((await api({ action: 'get_vod_streams', category_id: '9201' })).status).toBe(200);
  });

  it('answers 5xx with an HTML page, 503 unless status says otherwise', async () => {
    mock.use('server-error', { times: 1 });
    mock.use('server-error', { times: 1, status: 502, params: { category_id: '9201' } });
    const bad = await api({ action: 'get_vod_streams', category_id: '9201' });
    expect(bad.status).toBe(502);
    const unavailable = await api({ action: 'get_vod_streams', category_id: '9101' });
    expect(unavailable.status).toBe(503);
    expect(unavailable.text).toBe(readXtreamFixture('errors/server-error.html'));
  });

  it('serves the huge body on every item list with the huge scenario', async () => {
    mock.use('huge');
    const reply = await api({ action: 'get_live_streams', category_id: FIXTURE_IDS.liveCategory });
    expect(reply.body.length).toBeGreaterThan(HUGE_BYTES);
    expect((await api()).text).toBe(readXtreamFixture('account/active.json'));
  });

  it('waits latencyMs before the headers and bodyLatencyMs before the body', async () => {
    mock.use('slow', { latencyMs: 120, times: 1 });
    let started = performance.now();
    expect((await api()).status).toBe(200);
    expect(performance.now() - started).toBeGreaterThanOrEqual(100);
    mock.use('ok', { bodyLatencyMs: 120, times: 1 });
    started = performance.now();
    const reply = await open(mock.apiUrl());
    const headersAfter = performance.now() - started;
    expect(reply.status).toBe(200);
    await reply.firstBytes();
    expect(performance.now() - started).toBeGreaterThanOrEqual(100);
    expect(headersAfter).toBeLessThan(100);
    reply.close();
  });

  it('never answers on timeout, drops the connection when unreachable or offline', async () => {
    mock.use('timeout', { times: 1 });
    await expect(send(mock.apiUrl(), { timeoutMs: 150 })).rejects.toThrow('timeout');
    expect(mock.requests()[0]?.status).toBeUndefined();
    for (const scenario of ['unreachable', 'offline'] as const) {
      mock.use(scenario, { times: 1 });
      await expect(api(), scenario).rejects.toThrow();
    }
    expect((await api()).status).toBe(200);
  });

  it('cuts the body after the headers on reset', async () => {
    mock.use('reset', { times: 1 });
    const cut = await open(mock.apiUrl({ action: 'get_vod_categories' }));
    expect(cut.status).toBe(200);
    cut.close();
    mock.use('reset', { times: 1 });
    await expect(api({ action: 'get_vod_categories' })).rejects.toThrow('aborted');
    expect((await api({ action: 'get_vod_categories' })).status).toBe(200);
  });

  it('takes one-request scenarios from ?scenario=', async () => {
    const expired = await send(`${mock.apiUrl()}&scenario=expired`);
    expect(expired.text).toBe(readXtreamFixture('account/expired.json'));
    expect((await api()).text).toBe(readXtreamFixture('account/active.json'));
    const limited = await send(
      `${mock.apiUrl({ action: 'get_series_categories' })}&scenario=rate-limited`,
    );
    expect(limited.status).toBe(429);
    // A scenario for another route leaves the request alone.
    const list = await send(`${mock.apiUrl({ action: 'get_vod_categories' })}&scenario=expired`);
    expect(list.text).toBe(readXtreamFixture('categories/vod.json'));
    expect(mock.requests()[3]?.params).toEqual({ action: 'get_vod_categories' });
    expect((await send(`${mock.apiUrl()}&scenario=nope`)).status).toBe(400);
  });

  it('serves custom replies and lets the newest matching rule answer first', async () => {
    mock.use({ status: 404, body: 'gone', contentType: 'text/plain' }, { route: 'get_vod_info' });
    mock.use({ fixture: 'account/banned.json' }, { route: 'get_vod_info', times: 1 });
    const first = await api({ action: 'get_vod_info', vod_id: '1' });
    expect(first.text).toBe(readXtreamFixture('account/banned.json'));
    const second = await api({ action: 'get_vod_info', vod_id: '1' });
    expect(second.status).toBe(404);
    expect(second.text).toBe('gone');
    expect(second.headers['content-type']).toBe('text/plain');
    expect(() => mock.use({ fixture: 'account/nope.json' })).toThrow('no fixture');
  });

  it('starts with a scenario that survives reset()', async () => {
    const slow = await startMockProvider({ scenario: 'banned' });
    try {
      expect((await send(slow.apiUrl())).text).toBe(readXtreamFixture('account/banned.json'));
      slow.reset();
      expect((await send(slow.apiUrl())).text).toBe(readXtreamFixture('account/banned.json'));
    } finally {
      await slow.close();
    }
  });
});

describe('control API', () => {
  const control = (path: string, body?: unknown) =>
    send(`${mock.url}/__mock/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  it('reports the settings, counters, streams and requests', async () => {
    await api();
    await send(mock.streamUrl('movie', '7', 'mp4'));
    const state = await control('state');
    expect(state.status).toBe(200);
    expect(state.headers['access-control-allow-origin']).toBe('*');
    expect(json(state.text)).toEqual(JSON.parse(JSON.stringify(mock.state())));
    expect(mock.state()).toMatchObject({
      config: DEFAULT_CONFIG,
      counters: { apiRequests: 1, streamStarts: 1 },
      streams: [{ kind: 'movie', id: '7', ext: 'mp4', requests: 0 }],
    });
  });

  it('adds scenarios, changes settings and resets', async () => {
    expect((await control('use', { scenario: 'expired', options: { times: 1 } })).status).toBe(200);
    expect((await api()).text).toBe(readXtreamFixture('account/expired.json'));
    expect(
      (await control('use', { reply: { status: 418 }, options: { route: 'account' } })).status,
    ).toBe(200);
    expect((await api()).status).toBe(418);
    const config = await control('config', { cors: 'off', holdMs: 5_000 });
    expect(json(config.text)).toEqual({ ...DEFAULT_CONFIG, cors: 'off', holdMs: 5_000 });
    expect(mock.config().holdMs).toBe(5_000);
    expect((await send(`${mock.url}/__mock/reset`, { method: 'POST' })).status).toBe(200);
    expect(mock.config()).toEqual(DEFAULT_CONFIG);
    expect((await api()).status).toBe(200);
  });

  it('refuses bad bodies and unknown requests with a reason', async () => {
    const bad = await control('use', { scenario: 'nope' });
    expect(bad.status).toBe(400);
    expect(json(bad.text)).toEqual({ error: 'unknown scenario' });
    expect((await control('use', { reply: { fixture: 'account/nope.json' } })).status).toBe(400);
    expect((await control('config', { cors: 1 })).status).toBe(400);
    const broken = await send(`${mock.url}/__mock/use`, { method: 'POST', body: '{' });
    expect(broken.status).toBe(400);
    expect((await control('nothing')).status).toBe(404);
    expect((await control('state', {})).status).toBe(404);
  });

  it('answers preflights from any origin, whatever the CORS setting', async () => {
    mock.configure({ cors: 'off' });
    const preflight = await send(`${mock.url}/__mock/use`, {
      method: 'OPTIONS',
      headers: {
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers).toMatchObject({
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, HEAD, POST, OPTIONS',
      'access-control-allow-headers': 'content-type',
    });
  });
});

describe('CORS (G0-4)', () => {
  const stream = () => send(mock.streamUrl('movie', '1', 'mp4'));
  const playFrom = async () => {
    const location = (await stream()).headers.location ?? '';
    return send(location, { headers: { Range: 'bytes=0-9' } });
  };

  it('allows any origin on every hop by default, without exposing Retry-After', async () => {
    const answers = [await api(), await stream(), await playFrom()];
    for (const reply of answers) {
      expect(reply.headers['access-control-allow-origin']).toBe('*');
      expect(reply.headers['access-control-expose-headers']).toBeUndefined();
    }
    mock.configure({ exposeRetryAfter: true });
    mock.use('rate-limited', { times: 1 });
    expect((await api()).headers['access-control-expose-headers']).toBe('Retry-After');
  });

  it('sends no CORS header when off, and on player_api.php only when api-only', async () => {
    mock.configure({ cors: 'off' });
    for (const reply of [await api(), await stream(), await playFrom()]) {
      expect(reply.headers['access-control-allow-origin']).toBeUndefined();
    }
    mock.configure({ cors: 'api-only' });
    expect((await api()).headers['access-control-allow-origin']).toBe('*');
    expect((await stream()).headers['access-control-allow-origin']).toBeUndefined();
    expect((await playFrom()).headers['access-control-allow-origin']).toBeUndefined();
  });

  it('answers preflights as the setting says', async () => {
    const preflight = (url: string) =>
      send(url, {
        method: 'OPTIONS',
        headers: {
          Origin: 'http://app.example',
          'Access-Control-Request-Method': 'GET',
          'Access-Control-Request-Headers': 'range',
          'Access-Control-Request-Private-Network': 'true',
        },
      });
    const allowed = await preflight(mock.streamUrl('live', '1', 'm3u8'));
    expect(allowed.status).toBe(204);
    expect(allowed.headers).toMatchObject({
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'range',
      'access-control-allow-private-network': 'true',
      'access-control-max-age': '600',
    });
    mock.configure({ cors: 'api-only' });
    const closed = await preflight(mock.streamUrl('live', '1', 'm3u8'));
    expect(closed.status).toBe(204);
    expect(closed.headers['access-control-allow-origin']).toBeUndefined();
    expect((await preflight(mock.apiUrl())).headers['access-control-allow-origin']).toBe('*');
    expect(mock.counters().streamStarts).toBe(0);
    // Counted on the panel and stream routes, not on the control API (CORE-04d).
    await preflight(`${mock.url}/__mock/state`);
    expect(mock.counters()).toMatchObject({ preflights: 3, apiRequests: 0 });
    mock.reset();
    expect(mock.counters().preflights).toBe(0);
  });
});

describe('lifecycle', () => {
  it('listens on a loopback address only', async () => {
    expect(mock.url).toBe(`http://127.0.0.1:${mock.port}`);
    await expect(
      startMockProvider({ host: '192.0.2.1' as unknown as '127.0.0.1' }),
    ).rejects.toThrow('loopback');
    await expect(startMockProvider({ scenario: 'nope' as unknown as 'ok' })).rejects.toThrow(
      'unknown scenario',
    );
    await expect(startMockProvider({ holdMs: -1 })).rejects.toThrow('holdMs');
  });

  it('closes with a stream still open', async () => {
    const other = await startMockProvider({ host: 'localhost' });
    expect(other.url).toBe(`http://localhost:${other.port}`);
    const location = (await send(other.streamUrl('live', '1', 'ts'))).headers.location ?? '';
    const live = await open(location);
    await live.firstBytes();
    await other.close();
    await expect(send(other.apiUrl())).rejects.toThrow();
  });
});
