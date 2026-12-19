// The fetch transport (CORE-04d; 03 §3.4.2, §6.1, §6.2; ADR-0004 §7) in a real Chromium against
// QA-02's mock provider, CORS on unless a test closes it: the byte guard on the `huge` scenario,
// with and without `Content-Length`; timeouts, aborts and failures from latency and error
// injection; 429 and 5xx with `Retry-After` exposed and not. Placeholders only (USER / PASS).
import type { AppError } from '@salon/core/domain';
import { MB, START_MAX_CATEGORY_BYTES, type HttpRequest } from '@salon/core/ports';
import { beforeEach, describe, expect, it } from 'vitest';
import { createWebClock } from '../clock/index.ts';
import { createFetchTransport, type FetchFunction } from './fetch-transport.ts';
import { MockPanel, failureOf } from './test-support.ts';

const mock = MockPanel.of('fetch');
const clock = createWebClock();
const transport = createFetchTransport({ clock });
const TV = START_MAX_CATEGORY_BYTES.tv;

/** QA-01b's films (`vod-streams/9201.json`) and QA-04's 5,000-film category. */
const FILMS = { action: 'get_vod_streams', category_id: '9201' };
const LARGE = { action: 'get_vod_streams', category_id: '1002' };

function request(
  params: Readonly<Record<string, string>>,
  extra: Partial<HttpRequest> = {},
): HttpRequest {
  return {
    url: mock.apiUrl(params),
    timeoutMs: 10_000,
    endpoint: params['action'] ?? 'player_api',
    op: 'load-category',
    ...extra,
  };
}

/** The whole answer: status and text. */
async function read(req: HttpRequest, via = transport) {
  const response = await via.send(req);
  return { response, text: await response.text() };
}

/** Every failure a test saw, to check none holds a credential. */
const seen: AppError[] = [];
async function failed(promise: Promise<unknown>): Promise<AppError> {
  const error = await failureOf(promise);
  seen.push(error);
  return error;
}

/** Resolves after `ms` of real time. */
const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    clock.after(ms, resolve);
  });

beforeEach(async () => {
  await mock.reset();
});

describe('answers', () => {
  it('reads a category as text, with its status, type and URL, and parses nothing', async () => {
    expect(transport.kind).toBe('fetch');
    expect(transport.canSetRestrictedHeaders).toBe(false);
    const req = request(FILMS, { maxBytes: TV });
    const { response, text } = await read(req);
    expect(response.status).toBe(200);
    expect(response.contentType).toBe('application/json');
    expect(response.finalUrl).toBe(req.url);
    expect(response.retryAfterMs).toBeUndefined();
    expect(Array.isArray(JSON.parse(text))).toBe(true);
    // A body is read once: asking again gives the same text.
    expect(await response.text()).toBe(text);
  });

  it('resolves on any status and hands HTML over: NOT_XTREAM is the source’s to see', async () => {
    await mock.use({ scenario: 'html', options: { times: 1 } });
    const html = await read(request(FILMS));
    expect(html.response.status).toBe(200);
    expect(html.response.contentType).toMatch(/^text\/html/);
    expect(html.text.startsWith('<!doctype html>')).toBe(true);
    await mock.use({ reply: { status: 404, body: 'Not found' }, options: { times: 1 } });
    expect((await read(request(FILMS))).response.status).toBe(404);
    await mock.use({ scenario: 'empty-body', options: { times: 1 } });
    expect((await read(request(FILMS))).text).toBe('');
  });

  it('follows the panel’s 302: finalUrl is where the answer came from', async () => {
    const url = mock.streamUrl('live', '91001', 'm3u8');
    const { response, text } = await read({ ...request({}), url, op: 'play', endpoint: 'stream' });
    expect(response.status).toBe(200);
    expect(response.finalUrl).toMatch(/\/play\/[A-Za-z0-9]+\/91001\.m3u8$/);
    expect(text.startsWith('#EXTM3U')).toBe(true);
  });

  it('sends a form body with its safelisted type, still a simple request', async () => {
    const { response, text } = await read({
      url: `${mock.url}/player_api.php`,
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'username=USER&password=PASS&action=get_vod_categories',
      timeoutMs: 10_000,
      endpoint: 'get_vod_categories',
      op: 'load-categories',
    });
    expect(response.status).toBe(200);
    expect(Array.isArray(JSON.parse(text))).toBe(true);
  });

  it('needs no CORS preflight: panels may not answer one', async () => {
    await read(request(FILMS, { maxBytes: TV }));
    await read(request({}, { op: 'check-account', retry: 'never' }));
    expect(await mock.counters()).toMatchObject({ apiRequests: 2, preflights: 0 });
  });
});

describe('429 and 5xx resolve; Retry-After only when CORS exposes it (03 §6.2)', () => {
  it.each([
    ['rate-limited', 429],
    ['server-error', 503],
  ])('%s: %i, with Retry-After hidden, then exposed', async (scenario, status) => {
    await mock.use({ scenario, options: { retryAfterMs: 3_000 } });
    const hidden = await read(request(FILMS));
    expect(hidden.response.status).toBe(status);
    expect(hidden.response.retryAfterMs).toBeUndefined();
    await mock.configure({ exposeRetryAfter: true });
    const exposed = await read(request(FILMS));
    expect(exposed.response.status).toBe(status);
    expect(exposed.response.retryAfterMs).toBe(3_000);
  });
});

describe('the byte guard (ADR-0004 §7, US-26 AC5)', () => {
  /** The size of an answer, read without a guard. */
  async function sizeOf(params: Readonly<Record<string, string>>): Promise<number> {
    return new TextEncoder().encode((await read(request(params))).text).length;
  }

  it('huge, with Content-Length: refused before a byte of the body is read', async () => {
    await mock.use({ scenario: 'huge' });
    const whole = await sizeOf(FILMS);
    expect(whole).toBeGreaterThan(6 * MB);
    expect(await failed(transport.send(request(FILMS, { maxBytes: TV })))).toStrictEqual({
      code: 'CATEGORY_TOO_LARGE',
      op: 'load-category',
      approxBytes: whole,
    });
  });

  it('huge, chunked: the streamed counter stops just past the limit, before any text', async () => {
    await mock.configure({ chunkedApi: true });
    await mock.use({ scenario: 'huge' });
    const whole = await sizeOf(FILMS);
    const response = await transport.send(request(FILMS, { maxBytes: TV }));
    const error = await failed(response.text());
    expect([error.code, error.op]).toEqual(['CATEGORY_TOO_LARGE', 'load-category']);
    expect(error.approxBytes).toBeGreaterThan(TV);
    expect(error.approxBytes).toBeLessThan(TV + MB);
    expect(error.approxBytes).toBeLessThan(whole);
  });

  it.each([false, true])(
    'a category at the limit opens, one byte above it does not (chunked: %s)',
    async (chunkedApi) => {
      await mock.configure({ chunkedApi });
      const size = await sizeOf(LARGE);
      expect(size).toBeLessThan(TV);
      const at = await read(request(LARGE, { maxBytes: size }));
      expect(JSON.parse(at.text)).toHaveLength(5_000);
      const below = transport.send(request(LARGE, { maxBytes: size - 1 }));
      const error = await failed(chunkedApi ? (await below).text() : below);
      expect([error.code, error.approxBytes]).toEqual(['CATEGORY_TOO_LARGE', size]);
    },
  );

  it('without a body stream the fallback still refuses before decoding', async () => {
    const noStream: FetchFunction = async (url, init) => {
      const response = await fetch(url, init);
      Object.defineProperty(response, 'body', { value: undefined });
      return response;
    };
    const old = createFetchTransport({ clock, fetch: noStream });
    await mock.configure({ chunkedApi: true });
    expect(JSON.parse((await read(request(LARGE, { maxBytes: TV }), old)).text)).toHaveLength(
      5_000,
    );
    await mock.use({ scenario: 'huge' });
    const whole = await sizeOf(FILMS);
    const response = await old.send(request(FILMS, { maxBytes: TV }));
    expect(await failed(response.text())).toStrictEqual({
      code: 'CATEGORY_TOO_LARGE',
      op: 'load-category',
      approxBytes: whole,
    });
  });
});

describe('timeouts: the whole exchange, body included (03 §6.2)', () => {
  const TIMEOUT = { code: 'PROVIDER_UNREACHABLE', op: 'load-category', details: 'timeout' };

  it.each([
    ['no answer at all', { scenario: 'timeout' }],
    ['headers after the timeout', { scenario: 'slow', options: { latencyMs: 3_000 } }],
  ])('%s: PROVIDER_UNREACHABLE at the timeout', async (_, rule) => {
    await mock.use(rule);
    const start = clock.monotonic();
    expect(await failed(transport.send(request(FILMS, { timeoutMs: 200 })))).toStrictEqual(TIMEOUT);
    const took = clock.monotonic() - start;
    expect(took).toBeGreaterThanOrEqual(190);
    expect(took).toBeLessThan(2_000);
  });

  // The headers come at once and the body 3 s later: the timeout falls between them. The mock
  // answers from Vitest’s main process, and with the whole suite running its headers once took
  // longer than the second test’s 100 ms (`PROVIDER_UNREACHABLE` from `send()`; CHORE-FLAKE-9). A
  // second for the headers (the whole answer in the third test), and still 1.5 s before the body.
  const HEADERS_IN_TIME = { timeoutMs: 1_000 };

  it('a body still coming at the timeout fails while it is read', async () => {
    await mock.use({ scenario: 'ok', options: { bodyLatencyMs: 3_000 } });
    const response = await transport.send(request(FILMS, HEADERS_IN_TIME));
    expect(response.status).toBe(200);
    expect(await failed(response.text())).toStrictEqual(TIMEOUT);
  });

  it('a body never read is let go at the timeout', async () => {
    await mock.use({ scenario: 'ok', options: { bodyLatencyMs: 3_000 } });
    const response = await transport.send(request(FILMS, HEADERS_IN_TIME));
    await pause(HEADERS_IN_TIME.timeoutMs + 500);
    expect(await failed(response.text())).toStrictEqual(TIMEOUT);
  });

  it('a body read in time stops the timer', async () => {
    const response = await transport.send(request(FILMS, HEADERS_IN_TIME));
    const text = await response.text();
    await pause(HEADERS_IN_TIME.timeoutMs + 100);
    expect(await response.text()).toBe(text);
  });
});

describe('aborts: the caller’s signal (03 §3.4.3)', () => {
  it('an aborted signal rejects at once and sends nothing', async () => {
    const controller = new AbortController();
    controller.abort();
    const req = request(FILMS, { signal: controller.signal });
    expect(await failed(transport.send(req))).toStrictEqual({
      code: 'UNKNOWN',
      op: 'load-category',
    });
    expect((await mock.counters()).apiRequests).toBe(0);
  });

  it('before the headers, and while the body is read', async () => {
    await mock.use({ scenario: 'slow', options: { latencyMs: 3_000, times: 1 } });
    const early = new AbortController();
    const waiting = transport.send(request(FILMS, { signal: early.signal }));
    clock.after(50, () => {
      early.abort();
    });
    expect(await failed(waiting)).toStrictEqual({ code: 'UNKNOWN', op: 'load-category' });
    await mock.use({ scenario: 'ok', options: { bodyLatencyMs: 3_000 } });
    const late = new AbortController();
    const response = await transport.send(request(FILMS, { signal: late.signal }));
    late.abort();
    expect(await failed(response.text())).toStrictEqual({ code: 'UNKNOWN', op: 'load-category' });
  });

  it('an abort after the body was read changes nothing', async () => {
    const controller = new AbortController();
    const { response, text } = await read(request(FILMS, { signal: controller.signal }));
    controller.abort();
    expect(await response.text()).toBe(text);
  });
});

describe('network failures (03 §6.1)', () => {
  const UNREACHABLE = { code: 'PROVIDER_UNREACHABLE', op: 'load-category' };

  it('a dropped connection is PROVIDER_UNREACHABLE while online', async () => {
    await mock.use({ scenario: 'unreachable' });
    expect(await failed(transport.send(request(FILMS)))).toStrictEqual(UNREACHABLE);
  });

  it('the same failure is DEVICE_OFFLINE when the device says it is offline', async () => {
    await mock.use({ scenario: 'offline' });
    const offline = createFetchTransport({ clock, isOnline: () => false });
    expect(await failed(offline.send(request(FILMS)))).toStrictEqual({
      code: 'DEVICE_OFFLINE',
      op: 'load-category',
    });
  });

  it.each([false, true])(
    'a body cut short fails while it is read (chunked: %s)',
    async (chunkedApi) => {
      await mock.configure({ chunkedApi });
      await mock.use({ scenario: 'reset' });
      const response = await transport.send(request(LARGE));
      expect(await failed(response.text())).toStrictEqual(UNREACHABLE);
    },
  );

  it('a panel that closes CORS looks unreachable to a page', async () => {
    await mock.configure({ cors: 'off' });
    expect(await failed(transport.send(request(FILMS)))).toStrictEqual(UNREACHABLE);
  });
});

describe('no credential in any error (AGENTS.md rule 12)', () => {
  it('every failure above holds only a code, the op and fixed fields', () => {
    expect(seen.length).toBeGreaterThan(10);
    const text = JSON.stringify(seen);
    for (const secret of ['USER', 'PASS', 'username', 'password', 'http']) {
      expect(text).not.toContain(secret);
    }
  });
});
