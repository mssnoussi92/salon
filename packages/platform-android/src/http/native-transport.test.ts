// @vitest-environment node
// Node's own fetch types: happy-dom's Response has no real stream.
import { createFakeSalonNative } from '@salon/test-fixtures/salon-native';
import { describe, expect, it, vi } from 'vitest';
import { AppFailure, type AppError, type ErrorCode } from '@salon/core/domain';
import {
  NATIVE_GET,
  NATIVE_HTTP_FAILURES,
  type HttpRequest,
  type NativeHttpResult,
} from '@salon/core/ports';
import { createRequestScheduler } from '@salon/core/data';
import {
  SECRETS,
  SECRET_URL,
  flush,
  greeted,
  handClock,
  keptLog,
  type HandClock,
} from '../page.test-support.ts';
import {
  createNativeTransport,
  createRequestNames,
  listenForAborts,
  tellAborts,
  type NativeTransportDeps,
} from './index.ts';

const { ask, answer } = NATIVE_GET;
const request = (extra: Partial<HttpRequest> = {}): HttpRequest => ({
  url: SECRET_URL,
  timeoutMs: 5000,
  endpoint: 'get_vod_streams',
  op: 'load-category',
  ...extra,
});

interface Asked {
  readonly path: string;
  readonly headers: Headers;
  readonly signal: AbortSignal;
  readonly redirect: RequestInit['redirect'];
  /** The headers of the app's answer. */
  respond(headers?: Record<string, string>, status?: number): void;
  chunk(text: string): void;
  finish(): void;
  cut(): void;
}

/** The app's `/native/`: a test answers each request, headers first, then the body in pieces. */
function nativePath() {
  const asked: Asked[] = [];
  const send: NonNullable<NativeTransportDeps['fetch']> = (path, init) =>
    new Promise((resolve, reject) => {
      const signal = init.signal as AbortSignal;
      let body: ReadableStreamDefaultController<Uint8Array> | undefined;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          body = controller;
        },
      });
      signal.addEventListener('abort', () => {
        const gone = new DOMException(SECRET_URL, 'AbortError');
        reject(gone);
        try {
          body?.error(gone);
        } catch {
          // Closed already.
        }
      });
      asked.push({
        path,
        headers: new Headers(init.headers),
        signal,
        redirect: init.redirect,
        respond: (headers = {}, status = 200) =>
          resolve(
            new Response(stream, { status, headers: { [answer.status]: '200', ...headers } }),
          ),
        chunk: (text) => body?.enqueue(new TextEncoder().encode(text)),
        finish: () => body?.close(),
        cut: () => body?.error(new TypeError(SECRET_URL)),
      });
    });
  const at = (index: number): Asked => {
    const found = asked[index];
    if (found === undefined) throw new Error(`no request ${String(index)}`);
    return found;
  };
  return { asked, send, at };
}

function setup(o: { online?: boolean; clock?: HandClock } & Partial<NativeTransportDeps> = {}) {
  const native = nativePath();
  const clock = o.clock ?? handClock();
  const abort = vi.fn();
  const transport = createNativeTransport({
    clock,
    names: createRequestNames(new Uint8Array([1, 171])),
    abort,
    isOnline: () => o.online ?? true,
    fetch: native.send,
    ...(o.bridge === undefined ? {} : { bridge: o.bridge }),
  });
  return { ...native, clock, abort, transport };
}

/** The failure, after checking that it holds nothing of the address. */
async function failure(promise: Promise<unknown>): Promise<AppError> {
  const caught = await promise.then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(caught).toBeInstanceOf(AppFailure);
  const { error: found } = caught as AppFailure;
  expect(`${String(caught)} ${JSON.stringify(caught)}`).not.toMatch(SECRETS);
  return found;
}

const CODES: Record<(typeof NATIVE_HTTP_FAILURES)[number], ErrorCode> = {
  offline: 'DEVICE_OFFLINE',
  unreachable: 'PROVIDER_UNREACHABLE',
  timeout: 'PROVIDER_UNREACHABLE',
  'too-large': 'CATEGORY_TOO_LARGE',
  aborted: 'UNKNOWN',
  refused: 'PROVIDER_UNREACHABLE',
};

describe('GET', () => {
  it('asks its own host, with the address in a header and nowhere else', async () => {
    const { transport, at, abort, clock } = setup();
    const sent = transport.send(
      request({ maxBytes: 900, headers: { accept: 'application/json', cookie: 'x=1' } }),
    );
    const one = at(0);
    expect(one.path).toBe(NATIVE_GET.path);
    expect(one.headers.get(ask.url)).toBe(SECRET_URL);
    expect(one.headers.get(ask.request)).toBe('01ab-1');
    expect(one.headers.get(ask.timeoutMs)).toBe('7000');
    expect(one.headers.get(ask.maxBytes)).toBe(String(900 + 1024 * 1024));
    expect(one.redirect).toBe('error');
    expect(one.headers.get('accept')).toBe('application/json');
    expect(one.headers.get('cookie')).toBeNull();
    one.respond({
      [answer.status]: '429',
      [answer.finalUrl]: 'http://provider.example:8080/moved',
      [answer.retryAfter]: '3',
      'content-type': 'application/json',
    });
    one.chunk('{"é"');
    one.chunk(':1}');
    one.finish();
    const response = await sent;
    expect(response).toMatchObject({
      status: 429,
      finalUrl: 'http://provider.example:8080/moved',
      contentType: 'application/json',
      retryAfterMs: 3000,
    });
    await expect(response.text()).resolves.toBe('{"é":1}');
    await expect(response.text()).resolves.toBe('{"é":1}');
    expect(abort).not.toHaveBeenCalled();
    expect(clock.pending).toBe(0);
  });

  it('writes an address in ASCII, as a header needs', async () => {
    const { transport, at } = setup();
    void transport.send(request({ url: 'http://provider.example:8080/é?q=ش' })).catch(() => 0);
    await flush();
    expect(at(0).headers.get(ask.url)).toMatch(/^[\x21-\x7e]+$/);
  });

  it.each(['nonsense', 'file:///x', 'ws://provider.example'])(
    'sends nothing to %s',
    async (url) => {
      const { transport, asked } = setup();
      expect((await failure(transport.send(request({ url })))).code).toBe('PROVIDER_UNREACHABLE');
      expect(asked).toHaveLength(0);
    },
  );

  it.each(NATIVE_HTTP_FAILURES)('gives the error of the web for %s', async (told) => {
    const { transport, at, abort } = setup();
    const sent = failure(transport.send(request()));
    at(0).respond({ [answer.failure]: told, [answer.approxBytes]: '1234' });
    const found = await sent;
    expect(found.code).toBe(CODES[told]);
    expect(found.op).toBe('load-category');
    expect(found.details).toBe(told === 'timeout' ? 'timeout' : undefined);
    expect(found.approxBytes).toBe(told === 'too-large' ? 1234 : undefined);
    expect(abort).not.toHaveBeenCalled();
  });

  it.each([
    ['a page with no app behind it', { [answer.status]: '' }, 200],
    ['a refusal of the app', {}, 403],
    ['a status that is none', { [answer.status]: '9999' }, 200],
    ['a failure of a newer app', { [answer.status]: '', [answer.failure]: 'eclipsed' }, 200],
  ])('is unreachable for %s', async (_what, headers, status) => {
    const { transport, at } = setup();
    const sent = failure(transport.send(request()));
    at(0).respond(headers, status);
    expect((await sent).code).toBe('PROVIDER_UNREACHABLE');
  });

  it('stops at the time limit, body included, and tells the app', async () => {
    const { transport, at, abort, clock } = setup();
    const sent = transport.send(request());
    at(0).respond();
    at(0).chunk('[');
    const body = failure((await sent).text());
    await clock.advance(5000);
    const found = await body;
    expect(found).toMatchObject({ code: 'PROVIDER_UNREACHABLE', details: 'timeout' });
    expect(at(0).signal.aborted).toBe(true);
    expect(abort).toHaveBeenCalledWith('01ab-1');
  });

  it('counts the bytes itself, whatever the app let through', async () => {
    const { transport, at, abort } = setup();
    const sent = transport.send(request({ maxBytes: 5 }));
    at(0).respond();
    at(0).chunk('éééé');
    const found = await failure((await sent).text());
    expect(found).toMatchObject({ code: 'CATEGORY_TOO_LARGE', approxBytes: 8 });
    expect(abort).toHaveBeenCalledTimes(1);
  });

  it('counts first when the app cuts a body at the limit it was given', async () => {
    const { transport, at } = setup();
    const sent = transport.send(request({ maxBytes: 100_000 }));
    const one = at(0);
    one.respond();
    const body = failure((await sent).text());
    // As the app does: the piece that passes the limit isn't handed over, the body breaks.
    const limit = Number(one.headers.get(ask.maxBytes));
    const piece = 'x'.repeat(64 * 1024);
    for (let bytes = piece.length; !one.signal.aborted; bytes += piece.length) {
      if (bytes > limit) {
        one.cut();
        break;
      }
      one.chunk(piece);
      await flush();
    }
    expect(await body).toMatchObject({
      code: 'CATEGORY_TOO_LARGE',
      approxBytes: 2 * piece.length,
    });
  });

  it('times out first when the app cuts a body at the time it was given', async () => {
    const { transport, at, clock } = setup();
    const sent = transport.send(request());
    const one = at(0);
    one.respond();
    const body = failure((await sent).text());
    const limit = Number(one.headers.get(ask.timeoutMs));
    expect(limit).toBeGreaterThan(5000);
    clock.after(limit, () => one.signal.aborted || one.cut());
    await clock.advance(limit);
    expect((await body).details).toBe('timeout');
  });

  it('asks the app for no longer than the contract allows', async () => {
    const { transport, at } = setup();
    void transport
      .send(request({ timeoutMs: 600_000, maxBytes: Number.MAX_SAFE_INTEGER }))
      .catch(() => 0);
    await flush();
    expect(at(0).headers.get(ask.timeoutMs)).toBe('600000');
    expect(at(0).headers.get(ask.maxBytes)).toBe(String(Number.MAX_SAFE_INTEGER));
  });

  it('gives up when the caller does: before, while waiting, in the body', async () => {
    const { transport, at, asked, abort } = setup();
    const before = AbortSignal.abort();
    expect((await failure(transport.send(request({ signal: before })))).code).toBe('UNKNOWN');
    expect(asked).toHaveLength(0);

    const waiting = new AbortController();
    const first = failure(transport.send(request({ signal: waiting.signal })));
    waiting.abort();
    expect((await first).code).toBe('UNKNOWN');

    const reading = new AbortController();
    const second = transport.send(request({ signal: reading.signal }));
    at(1).respond();
    const body = failure((await second).text());
    reading.abort();
    expect((await body).code).toBe('UNKNOWN');
    expect(abort.mock.calls).toEqual([['01ab-1'], ['01ab-2']]);
  });

  it('says a cut body is unreachable, or offline when the device is', async () => {
    for (const online of [true, false]) {
      const { transport, at } = setup({ online });
      const sent = transport.send(request());
      at(0).respond();
      const body = failure((await sent).text());
      at(0).cut();
      expect((await body).code).toBe(online ? 'PROVIDER_UNREACHABLE' : 'DEVICE_OFFLINE');
    }
  });
});

describe('under the scheduler (PERF-TURNS-1)', () => {
  const to = (host: number): HttpRequest =>
    request({ url: `http://provider${String(host)}.example:8080/x`, priority: 'user' });

  function scheduled() {
    const native = setup();
    const log = keptLog();
    const scheduler = createRequestScheduler({
      transport: native.transport,
      clock: native.clock,
      log,
      random: () => 0,
    });
    const send = (r: HttpRequest): void => void scheduler.send(r).catch(() => undefined);
    return { ...native, scheduler, send, log };
  }

  it('has 4 requests open to one server at most, however long they wait', async () => {
    const { asked, send, clock } = scheduled();
    for (let i = 0; i < 10; i += 1) send(to(1));
    await clock.advance(1000);
    await clock.advance(1000);
    expect(asked).toHaveLength(4);
  });

  it('has 24 open at most, to servers that keep them waiting', async () => {
    const { asked, send, clock, scheduler } = scheduled();
    for (let i = 0; i < 40; i += 1) send(to(i));
    expect(asked).toHaveLength(4);
    for (let i = 0; i < 40; i += 1) await clock.advance(100);
    for (let i = 0; i < 24; i += 1) await clock.advance(20);
    expect(asked.length).toBeLessThanOrEqual(24);
    expect(asked.length).toBeGreaterThan(4);
    expect(scheduler.stats().inFlight).toBe(asked.length);
  });

  it('reads 4 bodies at most, and logs no address', async () => {
    const { asked, at, send, log } = scheduled();
    for (let i = 0; i < 6; i += 1) send(to(i));
    for (let i = 0; i < 4; i += 1) at(i).respond();
    await flush();
    expect(asked).toHaveLength(4);
    at(0).finish();
    await vi.waitFor(() => expect(asked).toHaveLength(5));
    expect(log.text()).not.toMatch(/provider\d*\.example/);
  });
});

describe('POST and PUT', () => {
  const post = (extra: Partial<HttpRequest> = {}): HttpRequest =>
    request({
      method: 'POST',
      body: '{"a":1}',
      headers: { 'Content-Type': 'application/json' },
      ...extra,
    });
  const good: NativeHttpResult = {
    ok: true,
    status: 201,
    finalUrl: 'http://provider.example:8080/made',
    contentType: 'application/json',
    retryAfter: '2',
    body: 'done',
  };

  async function withApp(http?: () => NativeHttpResult | Promise<NativeHttpResult>) {
    const joined = await greeted(createFakeSalonNative(http === undefined ? {} : { http }));
    const { transport, asked } = setup({ bridge: joined.bridge, clock: joined.clock });
    return { ...joined, transport, asked };
  }

  it('go by the bridge, never by /native/', async () => {
    const { transport, app, asked } = await withApp(() => good);
    const response = await transport.send(post({ method: 'PUT', maxBytes: 100 }));
    expect(response).toMatchObject({ status: 201, finalUrl: good.finalUrl, retryAfterMs: 2000 });
    await expect(response.text()).resolves.toBe('done');
    expect(asked).toHaveLength(0);
    expect(app.heard[app.heard.length - 1]).toMatchObject({
      type: 'http.send',
      method: 'PUT',
      url: SECRET_URL,
      body: '{"a":1}',
      maxBytes: 100,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  it.each(NATIVE_HTTP_FAILURES)('give the error of the web for %s', async (told) => {
    const { transport } = await withApp(() => ({ ok: false, failure: told }));
    expect((await failure(transport.send(post()))).code).toBe(CODES[told]);
  });

  it('keep the byte guard', async () => {
    const { transport } = await withApp(() => good);
    const found = await failure(transport.send(post({ maxBytes: 3 })));
    expect(found.code).toBe('CATEGORY_TOO_LARGE');
  });

  it('are given up and timed as a GET is', async () => {
    const { transport, clock, log } = await withApp(() => new Promise(() => undefined));
    const caller = new AbortController();
    const first = failure(transport.send(post({ signal: caller.signal })));
    caller.abort();
    expect((await first).code).toBe('UNKNOWN');
    const second = failure(transport.send(post()));
    await clock.advance(5000);
    expect((await second).details).toBe('timeout');
    await clock.advance(60_000);
    expect(log.text()).not.toMatch(SECRETS);
  });

  it('fail without a bridge: the worker sends none', async () => {
    const { transport, asked } = setup();
    expect((await failure(transport.send(post()))).code).toBe('PROVIDER_UNREACHABLE');
    expect(asked).toHaveLength(0);
  });
});

describe('giving up from the worker', () => {
  it('passes by the page to the app, and nothing else does', async () => {
    const { app, bridge } = await greeted(createFakeSalonNative());
    const { port1, port2 } = new MessageChannel();
    listenForAborts(
      { addEventListener: (type, listener) => port1.addEventListener(type, listener) },
      bridge,
    );
    port1.start();
    port2.postMessage({ rpc: 1 });
    port2.postMessage('salonNativeAbort');
    port2.postMessage({ salonNativeAbort: 7 });
    port2.postMessage(null);
    tellAborts(port2)('01ab-9');
    await vi.waitFor(() => expect(app.heard).toHaveLength(2));
    expect(app.heard[1]).toMatchObject({ type: 'http.abort', request: '01ab-9' });
    port1.close();
  });
});

it('never gives one name twice, over pages and threads', () => {
  const [page, worker] = [
    createRequestNames(new Uint8Array([1])),
    createRequestNames(new Uint8Array([2])),
  ];
  expect(new Set([page(), page(), worker(), worker()]).size).toBe(4);
});
