// The CompanionClient, lite (CORE-12; ADR-0003 (b), 03 §3.4.8, §6.2): one bare GET of
// `/api/v1/capabilities` each time it is asked for, never by itself; a 404, another status, a network
// error, a timeout and a body that isn't valid all leave `capabilities` null ("no companion"); nothing
// in the way of the start.
// A fake transport (the HttpTransport port's contract: any status resolves, failures reject with
// an AppFailure, the timeout is the transport's) and a fake clock. Build IDs are made up.
import { describe, expect, expectTypeOf, it } from 'vitest';
import { fail, type AppFailure } from '../../domain/index.ts';
import type {
  CompanionClient,
  HttpRequest,
  HttpResponse,
  HttpTransport,
  LogEntry,
  ServerCapabilities,
} from '../../ports/index.ts';
import { createLogger } from '../diagnostics/logger.ts';
import type { HandoffCalls } from '../handoff/index.ts';
import { createFakeClock, flush, type FakeClock } from '../playback/testing/fake-clock.ts';
import {
  CAPABILITIES_MAX_BYTES,
  CAPABILITIES_TIMEOUT_MS,
  createCompanionClient,
  type CompanionClientDeps,
  type CompanionClientLite,
} from './companion-client.ts';
import type { IndexCalls } from './index-calls.ts';
import type { PeopleCalls } from './people-calls.ts';

const BASE = '/api/v1';
const MINUTE = 60_000;

/** What a v0.2 companion answers (03 §3.4.8). */
const BODY = {
  apiVersion: 1,
  buildId: '20261219-0900-abc1234',
  serverTime: 1_797_000_000_000,
  features: {
    handoff: true,
    searchIndex: true,
    titles: false,
    salonTitles: false,
    titleOrigins: false,
    people: false,
    relay: false,
    sync: false,
    catalogueCache: false,
    qaSink: false,
  },
  appOrigins: { lan: 'http://192.0.2.10' },
} as const;
const EXPECTED: ServerCapabilities = BODY;

/** The fake transport's answer to a request; `time` is the test's clock. */
type Answer = (request: HttpRequest, time: FakeClock) => Promise<HttpResponse>;

/** A response with this status whose body reads as `text`, or fails with it. */
function reply(status: number, text: string | AppFailure = ''): Answer {
  return (request) =>
    Promise.resolve({
      status,
      finalUrl: request.url,
      text: () => (typeof text === 'string' ? Promise.resolve(text) : Promise.reject(text)),
    });
}

const json = (value: unknown): Answer => reply(200, JSON.stringify(value));

/** Never answers; rejects as the fetch transport does once the caller aborts. */
const hang: Answer = (request) =>
  new Promise((_, reject) => {
    request.signal?.addEventListener('abort', () => {
      reject(fail('UNKNOWN', request.op));
    });
  });

/** The raw transport's contract (ports/http.ts): `timeoutMs` covers the whole exchange. */
const timesOut: Answer = (request, time) =>
  new Promise((_, reject) => {
    time.clock.after(request.timeoutMs, () => {
      reject(fail('PROVIDER_UNREACHABLE', request.op, { details: 'timeout' }));
    });
  });

/** Answers when the test says so. */
function later() {
  let answer: (response: HttpResponse) => void = () => undefined;
  const send: Answer = () =>
    new Promise((resolve) => {
      answer = resolve;
    });
  const valid = (): void => {
    answer({ status: 200, finalUrl: BASE, text: () => Promise.resolve(JSON.stringify(BODY)) });
  };
  return { send, valid };
}

function setup(answer: Answer, deps: Partial<CompanionClientDeps> = {}) {
  const time = createFakeClock();
  const log = createLogger({ thread: 'main', clock: time.clock, level: 'debug' });
  const requests: HttpRequest[] = [];
  const http: HttpTransport = {
    kind: 'fetch',
    canSetRestrictedHeaders: false,
    send: (request) => {
      requests.push(request);
      return answer(request, time);
    },
  };
  const client = createCompanionClient({ http, baseUrl: BASE, log, ...deps });
  const seen: (ServerCapabilities | null)[] = [];
  client.capabilities.subscribe((value) => seen.push(value));
  /** Every entry's message and fields, as Diagnostics would show them. */
  const logged = (): string => JSON.stringify(log.entries());
  const last = (): LogEntry | undefined => {
    const entries = log.entries();
    return entries[entries.length - 1];
  };
  return { time, log, requests, client, seen, logged, last };
}

describe('the request: a bare same-origin GET (no credential, no account data)', () => {
  it('asks /api/v1/capabilities with nothing but its method, its timeout and its guards', async () => {
    const { client, requests } = setup(reply(404));
    await client.start();
    expect(requests).toHaveLength(1);
    expect(requests[0]).toStrictEqual({
      url: '/api/v1/capabilities',
      method: 'GET',
      timeoutMs: 2_000,
      maxBytes: CAPABILITIES_MAX_BYTES,
      signal: expect.objectContaining({ aborted: false }) as unknown,
      priority: 'background',
      retry: 'never',
      endpoint: 'capabilities',
      op: 'probe-companion',
    });
    // No header, no body, no query: nothing of an account can ride along.
    expect(CAPABILITIES_TIMEOUT_MS).toBe(2_000);
    expect(requests[0]?.url).not.toContain('?');
  });

  it('joins a base URL written with a trailing slash', async () => {
    const { client, requests } = setup(reply(404), { baseUrl: 'http://192.0.2.10:8080/api/v1/' });
    await client.start();
    expect(requests[0]?.url).toBe('http://192.0.2.10:8080/api/v1/capabilities');
  });

  it('asks nothing on a platform without a companion URL', async () => {
    const { client, requests, seen } = setup(json(BODY), { baseUrl: null });
    await client.start();
    expect(requests).toEqual([]);
    expect(client.capabilities.get()).toBeNull();
    expect(seen).toEqual([]);
  });
});

describe('what each answer means', () => {
  it('a 404 (v0.1: Caddy answers it for every /api path): no companion', async () => {
    const { client, seen, last } = setup(reply(404, 'Not found'));
    await client.start();
    expect(client.capabilities.get()).toBeNull();
    expect(seen).toEqual([]);
    expect(last()).toMatchObject({
      level: 'info',
      message: 'companion: none',
      fields: { status: 404 },
    });
  });

  it('a 200 whose body validates: the capabilities, keys this client doesn’t know dropped', async () => {
    const { client, seen, last } = setup(
      json({ ...BODY, later: true, features: { ...BODY.features, newModule: true } }),
    );
    await client.start();
    expect(client.capabilities.get()).toStrictEqual(EXPECTED);
    expect(seen).toStrictEqual([EXPECTED]);
    expect(last()).toMatchObject({
      level: 'info',
      message: 'companion: present',
      fields: { buildId: BODY.buildId, features: 'handoff searchIndex' },
    });
  });

  it('any 2xx is read the same way', async () => {
    const { client } = setup(reply(203, JSON.stringify(BODY)));
    await client.start();
    expect(client.capabilities.get()).toStrictEqual(EXPECTED);
  });

  it.each([
    ['not JSON', 'not json'],
    ['an HTML page', '<!doctype html><html><body>Salon</body></html>'],
    ['blank, as an empty 204 is', ' '],
    ['cut short', JSON.stringify(BODY).slice(0, 40)],
  ])('a 200 whose body is %s: no companion; the body stays out of the log', async (_, text) => {
    const { client, seen, last, logged } = setup(reply(200, text));
    await client.start();
    expect(client.capabilities.get()).toBeNull();
    expect(seen).toEqual([]);
    expect(last()).toMatchObject({
      level: 'warn',
      message: 'companion: the capabilities are not JSON',
    });
    expect(logged()).not.toContain(text.trim() === '' ? 'never logged' : text);
  });

  it.each([
    ['another apiVersion', { ...BODY, apiVersion: 2 }, 'apiVersion'],
    ['a missing feature', { ...BODY, features: { handoff: true } }, 'features.searchIndex'],
    [
      'a feature that isn’t a boolean',
      { ...BODY, features: { ...BODY.features, sync: 'yes' } },
      'features.sync',
    ],
    ['no features at all', { apiVersion: 1, buildId: 'x', serverTime: 0 }, 'features'],
    ['an array', [BODY], ''],
    ['null', null, ''],
  ])(
    'a 200 with %s: no companion; the failing paths logged, never a value',
    async (_, body, path) => {
      const { client, seen, last, logged } = setup(json(body));
      await client.start();
      expect(client.capabilities.get()).toBeNull();
      expect(seen).toEqual([]);
      expect(last()).toMatchObject({
        level: 'warn',
        message: 'companion: the capabilities are not valid',
      });
      expect(String(last()?.fields?.['paths'])).toContain(path);
      expect(logged()).not.toContain(BODY.buildId);
      expect(logged()).not.toContain('yes');
    },
  );

  it.each([500, 502, 503, 403, 401, 301])(
    'a %i: no companion, the status logged',
    async (status) => {
      const { client, last } = setup(reply(status, JSON.stringify(BODY)));
      await client.start();
      expect(client.capabilities.get()).toBeNull();
      expect(last()).toMatchObject({
        level: 'warn',
        message: 'companion: unavailable',
        fields: { status },
      });
    },
  );

  it('a timeout: the transport gives up at 2 s, no companion, and nothing asks again by itself', async () => {
    const { time, client, requests, last } = setup(timesOut);
    let settled = false;
    void client.start().then(() => {
      settled = true;
    });
    await time.run(CAPABILITIES_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    expect(client.capabilities.get()).toBeNull();
    await time.run(1);
    expect(settled).toBe(true);
    expect(client.capabilities.get()).toBeNull();
    expect(last()).toMatchObject({
      level: 'warn',
      message: 'companion: unreachable',
      fields: { code: 'PROVIDER_UNREACHABLE', details: 'timeout' },
    });
    // No background re-probe (ADR-0003): ten minutes on, still the one request.
    await time.run(10 * MINUTE);
    expect(requests).toHaveLength(1);
  });

  it('a companion that never answers holds nothing up', async () => {
    const { time, client, requests, seen } = setup(hang);
    void client.start();
    await time.run(10 * MINUTE);
    expect(requests).toHaveLength(1);
    expect(client.capabilities.get()).toBeNull();
    expect(seen).toEqual([]);
  });

  it.each([
    [
      'refused or no route',
      fail('PROVIDER_UNREACHABLE', 'probe-companion'),
      'PROVIDER_UNREACHABLE',
    ],
    ['the device offline', fail('DEVICE_OFFLINE', 'probe-companion'), 'DEVICE_OFFLINE'],
    ['a raw error from another transport', new TypeError('Failed to fetch /api/v1'), 'UNKNOWN'],
  ])('a network error (%s): no companion, its code logged', async (_, error, code) => {
    const { client, seen, last, logged } = setup(() => Promise.reject(error));
    await client.start();
    expect(client.capabilities.get()).toBeNull();
    expect(seen).toEqual([]);
    expect(last()).toMatchObject({
      level: 'warn',
      message: 'companion: unreachable',
      fields: { code },
    });
    expect(logged()).not.toContain('Failed to fetch');
  });

  it('a transport that throws instead of rejecting: no companion', async () => {
    const { client, last } = setup(() => {
      throw fail('PROVIDER_UNREACHABLE', 'probe-companion');
    });
    await client.start();
    expect(client.capabilities.get()).toBeNull();
    expect(last()?.message).toBe('companion: unreachable');
  });

  it.each([
    ['too large', fail('CATEGORY_TOO_LARGE', 'probe-companion', { approxBytes: 20_000 })],
    ['cut while read', fail('PROVIDER_UNREACHABLE', 'probe-companion')],
  ])('a body %s: no companion', async (_, failure) => {
    const { client, last } = setup(reply(200, failure));
    await client.start();
    expect(client.capabilities.get()).toBeNull();
    expect(last()).toMatchObject({
      message: 'companion: unreachable',
      fields: { code: failure.error.code },
    });
  });

  it('never logs the URL it asked', async () => {
    const { client, logged } = setup(reply(404));
    await client.start();
    expect(logged()).not.toContain('/api/v1');
  });
});

describe('silent: a home server is expected and says nothing (Welcome’s Try again)', () => {
  it('not before an ask has ended, nor after a 404 or a valid answer', async () => {
    const none = setup(reply(404));
    const asked = none.client.start();
    expect(none.client.silent.get()).toBe(false);
    await asked;
    expect(none.client.silent.get()).toBe(false);
    const there = setup(json(BODY));
    await there.client.start();
    expect(there.client.silent.get()).toBe(false);
  });

  it('after an error, a refusal or a body that isn’t one, until it answers', async () => {
    let answer: Answer = reply(502);
    const { client } = setup((request, time) => answer(request, time));
    await client.start();
    expect(client.silent.get()).toBe(true);
    answer = json({ apiVersion: 9 });
    await client.start();
    expect(client.silent.get()).toBe(true);
    answer = () => Promise.reject(new Error('no network'));
    await client.start();
    expect(client.silent.get()).toBe(true);
    answer = json(BODY);
    await client.start();
    expect(client.silent.get()).toBe(false);
    expect(client.capabilities.get()).toEqual(EXPECTED);
  });
});

describe('one at a time, and never in the way', () => {
  it('sends nothing until start(), which returns at once while the companion keeps quiet', async () => {
    const companion = later();
    const { client, requests, seen } = setup(companion.send);
    expect(requests).toEqual([]);
    const started = client.start();
    expect(requests).toHaveLength(1);
    // One at a time: a second call shares the first.
    expect(client.start()).toBe(started);
    await flush();
    expect(client.capabilities.get()).toBeNull();
    companion.valid();
    await started;
    expect(client.capabilities.get()).toStrictEqual(EXPECTED);
    expect(seen).toHaveLength(1);
    // It has said what it can do: from now on nothing is asked again, whoever calls it.
    await client.start();
    expect(requests).toHaveLength(1);
  });

  it.each([
    ['a 404', reply(404)],
    ['a 502: it was starting again', reply(502)],
    ['no answer', () => Promise.reject(fail('PROVIDER_UNREACHABLE', 'probe-companion'))],
  ])('can be asked again after %s, and the companion is there (CORE-16)', async (_, first) => {
    let answer: Answer = first;
    const { client, requests, seen } = setup((request, time) => answer(request, time));
    await client.start();
    expect(client.capabilities.get()).toBeNull();
    answer = json(BODY);
    await client.start();
    expect(requests).toHaveLength(2);
    expect(client.capabilities.get()).toStrictEqual(EXPECTED);
    expect(seen).toStrictEqual([EXPECTED]);
  });

  it('says the same thing once in the log, however often it is asked', async () => {
    let answer: Answer = reply(404);
    const { client, requests, log } = setup((request, time) => answer(request, time));
    for (let i = 0; i < 5; i += 1) await client.start();
    answer = reply(502);
    for (let i = 0; i < 5; i += 1) await client.start();
    answer = reply(404);
    await client.start();
    expect(requests).toHaveLength(11);
    expect(log.entries().map(({ message }) => message)).toEqual([
      'companion: none',
      'companion: unavailable',
      'companion: none',
    ]);
  });

  it('dispose() aborts the ask and drops a late answer, without a warning', async () => {
    const companion = later();
    const { client, requests, seen, log } = setup(companion.send);
    const started = client.start();
    client.dispose();
    expect(requests[0]?.signal?.aborted).toBe(true);
    companion.valid();
    await started;
    expect(client.capabilities.get()).toBeNull();
    expect(seen).toEqual([]);
    expect(log.entries().filter((entry) => entry.level === 'warn')).toEqual([]);
  });

  it('an ask the transport rejects after dispose() logs nothing', async () => {
    const { client, log } = setup(hang);
    const started = client.start();
    client.dispose();
    await started;
    expect(client.capabilities.get()).toBeNull();
    expect(log.entries()).toEqual([]);
  });

  it('asks nothing once disposed', async () => {
    const { client, requests } = setup(json(BODY));
    client.dispose();
    await client.start();
    expect(requests).toEqual([]);
    expect(client.capabilities.get()).toBeNull();
  });

  it('hands out a read-only store: only the answer sets it', () => {
    const { client } = setup(reply(404));
    expect(Object.keys(client.capabilities).sort()).toEqual(['get', 'subscribe']);
  });
});

describe('the port’s other parts', () => {
  it('has no calls of its own: the handoff’s and the index’s are made beside it', () => {
    expectTypeOf<CompanionClientLite>().not.toHaveProperty('handoff');
    expectTypeOf<CompanionClientLite>().not.toHaveProperty('index');
    const { client } = setup(reply(404));
    expect(Object.keys(client).sort()).toEqual(['capabilities', 'dispose', 'silent', 'start']);
  });

  it('makes the port with them, but for `items`, the data worker’s', () => {
    type Index = CompanionClient['index'];
    expectTypeOf<
      CompanionClientLite & {
        readonly handoff: HandoffCalls;
        readonly index: IndexCalls & Pick<Index, 'items'>;
        readonly people: PeopleCalls;
      }
    >().toExtend<CompanionClient>();
    expectTypeOf<Exclude<keyof Index, keyof IndexCalls>>().toEqualTypeOf<'items'>();
  });
});
