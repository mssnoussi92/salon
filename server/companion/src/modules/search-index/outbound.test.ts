// The guard on real sockets (CMP-03a; DESIGN.md §8, G1 to G13): loopback servers stand for the
// public addresses (`allowLoopback`) and 192.0.2.7 for one at home; nothing leaves this machine. The
// time is the test's own clock, so a limit is reached by saying so.
import type { RequestListener, ServerResponse } from 'node:http';
import { createServer as createTcpServer, BlockList, type AddressInfo } from 'node:net';
import tls from 'node:tls';
import { inspect } from 'node:util';
import { gzipSync } from 'node:zlib';
import { createRequestScheduler } from '@salon/core/data';
import { AppFailure, CATALOGUE_KINDS, type AppError, type OperationId } from '@salon/core/domain';
import type { Clock, HttpRequest, HttpTransport, Logger } from '@salon/core/ports';
import { createXtreamProvider } from '@salon/core/sources/xtream';
import { startMockProvider, type MockProvider } from '@salon/test-fixtures/mock-provider';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../../config.ts';
import { STAGING_ENV } from '../../test-support.ts';
import { addressRuleOf, type AddressRule } from './address.ts';
import {
  certificateFor,
  namesOf,
  startPanel,
  type Names,
  type Panel,
  type PanelOptions,
} from './outbound.test-support.ts';
import {
  createOutboundTransport,
  LIST_TIMEOUT_MS,
  MAX_TEXT_BYTES,
  SMALL_TIMEOUT_MS,
} from './outbound.ts';
import type { Unbroken } from './worker-end.ts';

const LOGIN = 'username=USER&password=PASS';
const HOME = '192.0.2.7';
const PUBLIC: AddressRule = { ownNetworks: [new BlockList()], allowLoopback: true };
const SERVER: AddressRule = { ...PUBLIC, allowLoopback: false };

/** Memory enough for any answer; G13 has less. */
const roomy = (): number => Infinity;
/** Nobody ends this thread (worker-end.ts). */
const unbroken: Unbroken = (make) => make();

const undo: (() => unknown)[] = [];
afterEach(async () => {
  for (const one of undo.splice(0).reverse()) await one();
});

async function panel(answer: RequestListener, options?: PanelOptions): Promise<Panel> {
  const started = await startPanel(answer, options);
  undo.push(started.close);
  return started;
}

/** A clock that stands still until `pass`; `Retry-After` dates count from its `now`. */
function testClock() {
  let time = 0;
  const timers = new Map<() => void, number>();
  return {
    now: () => 1_798_000_000_000 + time,
    after(ms: number, fn: () => void) {
      timers.set(fn, time + ms);
      return () => {
        timers.delete(fn);
      };
    },
    pass(ms: number) {
      time += ms;
      for (const [fn, at] of timers) if (at <= time && timers.delete(fn)) fn();
    },
    waiting: () => timers.size,
  };
}

function guard({
  rule = PUBLIC,
  names = namesOf({ 'provider.example': ['127.0.0.1'] }),
  clock = testClock(),
  room = roomy,
}: {
  rule?: AddressRule;
  names?: Names;
  clock?: ReturnType<typeof testClock>;
  room?: () => number;
} = {}) {
  const { addressesOf } = names;
  const transport = createOutboundTransport({ rule, clock, addressesOf, room, unbroken });
  return { transport, names, clock };
}

const api = (host: string, port: number, scheme = 'http') =>
  `${scheme}://${host}:${port}/player_api.php?${LOGIN}&action=get_vod_streams`;

const requestOf = (url: string, extra: Partial<HttpRequest> = {}): HttpRequest => ({
  url,
  timeoutMs: 30_000,
  endpoint: 'get_vod_streams',
  op: 'load-category',
  ...extra,
});

async function read(transport: HttpTransport, url: string, extra?: Partial<HttpRequest>) {
  const response = await transport.send(requestOf(url, extra));
  return { ...response, text: await response.text() };
}

/** How it failed. G10 looks at every one of them for the host, its address and the login. */
async function failure(asked: Promise<unknown>): Promise<AppError> {
  const caught: unknown = await asked.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(caught instanceof AppFailure)) throw new Error(`no AppFailure: ${inspect(caught)}`);
  const everything = inspect(caught, { showHidden: true, depth: null }) + String(caught.stack);
  for (const word of ['provider.example', 'home.example', '127.0.0', HOME, 'USER', 'PASS']) {
    expect(everything).not.toContain(word);
  }
  return caught.error;
}

const UNREACHABLE = { code: 'PROVIDER_UNREACHABLE', op: 'load-category' };
const REFUSED = { ...UNREACHABLE, details: 'not-allowed' };
const TIMEOUT = { ...UNREACHABLE, details: 'timeout' };

const ok: RequestListener = (_req, res) => {
  res.setHeader('Content-Type', 'application/json').end('[]');
};
const redirectTo =
  (location: string, status = 302): RequestListener =>
  (_req, res) => {
    res.writeHead(status, { Location: location }).end();
  };
/** Real sockets, and 100 MB of text, on a machine that may be busy with every other test. */
vi.setConfig({ testTimeout: 60_000 });
const SOON = { timeout: 10_000 };
const pause = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

describe('G1 connects to the address it checked, though the name gives another one next time', () => {
  it('asks once a request, and goes where the first answer said', async () => {
    const first = await panel(ok);
    const second = await panel(ok, { host: '127.0.0.2', port: first.port });
    const names = namesOf({ 'provider.example': [['127.0.0.1'], ['127.0.0.2'], [HOME]] });
    const { transport } = guard({ names });
    const url = api('provider.example', first.port);

    await read(transport, url);
    expect(names.asked).toEqual(['provider.example']);
    expect([first.asked.length, second.asked.length]).toEqual([1, 0]);
    await read(transport, url);
    expect([first.asked.length, second.asked.length]).toEqual([1, 1]);
    // The name now points at home: checked again, not remembered.
    expect(await failure(read(transport, url))).toEqual(REFUSED);
    expect([first.connections().all, second.connections().all]).toEqual([1, 1]);
  });
});

describe('G2 refuses a name when one of its IPv4 addresses may not be connected to', () => {
  it.each([
    ['the second one', ['127.0.0.1', HOME]],
    ['the first one', [HOME, '127.0.0.1']],
    ['the last of many', ['127.0.0.1', '127.0.0.2', '127.0.0.3', HOME]],
    ['the only one', [HOME]],
  ])('%s', async (_which, addresses) => {
    const { port, connections } = await panel(ok);
    const { transport } = guard({ names: namesOf({ 'provider.example': addresses }) });
    expect(await failure(read(transport, api('provider.example', port)))).toEqual(REFUSED);
    expect(connections().all).toBe(0);
  });

  it('and one of the household, public or not', async () => {
    const lan = new BlockList();
    lan.addSubnet('8.8.4.0', 24, 'ipv4');
    const { transport } = guard({
      rule: { ownNetworks: [lan], allowLoopback: true },
      names: namesOf({ 'provider.example': ['127.0.0.1', '8.8.4.9'] }),
    });
    expect(await failure(read(transport, api('provider.example', 80)))).toEqual(REFUSED);
  });

  it('but takes one whose addresses are all fine', async () => {
    const { port } = await panel(ok);
    const names = namesOf({ 'provider.example': ['127.0.0.1', '127.0.0.2'] });
    expect((await read(guard({ names }).transport, api('provider.example', port))).text).toBe('[]');
  });
});

describe('G3 refuses an address in the URL, however it is written: decimal, octal, hex, IPv6', () => {
  it.each([
    '127.0.0.1',
    '127.0.0.1.',
    '2130706433',
    '0x7f000001',
    '017700000001',
    '0177.0.0.1',
    '0x7f.1',
    '127.1',
    '%31%32%37.0.0.1',
    '\uff11\uff12\uff17.0.0.1',
    '[::1]',
    '[::ffff:127.0.0.1]',
    '[::ffff:7f00:1]',
    '[2606:4700::1111]',
  ])('%s', async (host) => {
    const { port, connections } = await panel(ok);
    const { transport, names } = guard({ rule: SERVER });
    expect(await failure(read(transport, api(host, port)))).toEqual(REFUSED);
    expect(names.asked).toEqual([]);
    expect(connections().all).toBe(0);
  });

  it('reads one that may be asked in the same ways', async () => {
    const { port } = await panel(ok);
    const { transport } = guard();
    for (const host of ['127.0.0.1', '2130706433', '0x7f.1']) {
      const { finalUrl } = await read(transport, api(host, port));
      expect(new URL(finalUrl).hostname).toBe('127.0.0.1');
    }
    expect(await failure(read(transport, api('[::1]', port)))).toEqual(REFUSED);
  });
});

describe('G4 asks for /player_api.php with GET over http or https, and nothing else, ever', () => {
  it('a bare GET that takes gzip and wants no second request on its connection', async () => {
    const seen: Record<string, unknown>[] = [];
    const { port, asked } = await panel((req, res) => {
      seen.push(req.headers);
      ok(req, res);
    });
    const { transport } = guard();
    expect(transport.canSetRestrictedHeaders).toBe(false);
    const url = api('provider.example', port);
    expect(await read(transport, url)).toEqual({
      status: 200,
      finalUrl: url,
      contentType: 'application/json',
      text: '[]',
    });
    expect(asked).toEqual([`GET /player_api.php?${LOGIN}&action=get_vod_streams`]);
    expect(seen).toEqual([
      {
        host: `provider.example:${port}`,
        accept: '*/*',
        'accept-encoding': 'gzip',
        'user-agent': 'Salon',
        connection: 'close',
      },
    ]);
  });

  it.each<[string, Partial<HttpRequest>]>([
    ['POST', { method: 'POST' }],
    ['PUT', { method: 'PUT' }],
    ['a body', { body: 'x' }],
    ['a header', { headers: { Host: 'home.example' } }],
  ])('not %s', async (_what, extra) => {
    const { port, connections } = await panel(ok);
    const { transport } = guard();
    expect(await failure(read(transport, api('provider.example', port), extra))).toEqual(REFUSED);
    expect(connections().all).toBe(0);
  });

  it.each([
    'http://provider.example:PORT/',
    'http://provider.example:PORT/live/USER/PASS/1.ts',
    'http://provider.example:PORT/player_api.php/',
    'http://provider.example:PORT//player_api.php',
    'http://provider.example:PORT/%70layer_api.php',
    'http://provider.example:PORT/api2/json?/player_api.php',
    'http://provider.example:PORT/admin#/player_api.php',
    'http://USER:PASS@provider.example:PORT/player_api.php',
    'http://USER@provider.example:PORT/player_api.php',
    'http://:PASS@provider.example:PORT/player_api.php',
    'ftp://provider.example:PORT/player_api.php',
    'file:///player_api.php',
    'provider.example/player_api.php',
  ])('not %s', async (url) => {
    const { port, connections } = await panel(ok);
    const { transport, names } = guard();
    expect(await failure(read(transport, url.replace('PORT', String(port))))).toEqual(REFUSED);
    expect(names.asked).toEqual([]);
    expect(connections().all).toBe(0);
  });

  describe('over https', () => {
    const { key, cert } = certificateFor('provider.example');
    const trust = (): void => {
      const before = tls.getCACertificates('default');
      tls.setDefaultCACertificates([...before, cert]);
      undo.push(() => {
        tls.setDefaultCACertificates(before);
      });
    };
    const names = namesOf({ 'provider.example': ['127.0.0.1'], 'other.example': ['127.0.0.1'] });

    it('checks the certificate against the name, not the address', async () => {
      const { port } = await panel(ok, { tls: { key, cert } });
      const { transport } = guard({ names });
      const url = api('provider.example', port, 'https');
      expect(await failure(read(transport, url))).toEqual(UNREACHABLE);
      trust();
      expect((await read(transport, url)).text).toBe('[]');
      expect(await failure(read(transport, api('other.example', port, 'https')))).toEqual(
        UNREACHABLE,
      );
    });

    it('goes from http to https, and never back: the login would go in clear', async () => {
      trust();
      const plain = await panel(ok);
      const back = await panel(redirectTo(api('provider.example', plain.port)), {
        tls: { key, cert },
      });
      const onwards = await panel(ok, { tls: { key, cert } });
      const up = await panel(redirectTo(api('provider.example', onwards.port, 'https')));
      const { transport } = guard({ names });
      expect((await read(transport, api('provider.example', up.port))).text).toBe('[]');
      expect(await failure(read(transport, api('provider.example', back.port, 'https')))).toEqual(
        REFUSED,
      );
      expect(back.asked).toHaveLength(1);
      expect(plain.connections().all).toBe(0);
    });
  });
});

describe('G5 follows 3 redirects at most, each checked like the first URL, its path too', () => {
  /** Sends `/player_api.php?hop=n` on to `n + 1` until `hops`, then answers. */
  const chain =
    (hops: number): RequestListener =>
    (req, res) => {
      const hop = Number(new URL(req.url ?? '', 'http://x').searchParams.get('hop') ?? 0);
      if (hop < hops) redirectTo(`/player_api.php?hop=${hop + 1}`)(req, res);
      else ok(req, res);
    };

  it('three, then no more', async () => {
    const three = await panel(chain(3));
    const { transport } = guard();
    const { finalUrl } = await read(transport, api('provider.example', three.port));
    expect(finalUrl).toBe(`http://provider.example:${three.port}/player_api.php?hop=3`);
    const four = await panel(chain(4));
    expect(await failure(read(transport, api('provider.example', four.port)))).toEqual({
      ...UNREACHABLE,
      details: 'redirects',
    });
    expect(four.asked).toHaveLength(4);
  });

  it.each([301, 302, 303, 307, 308])('%i, to another host and another port', async (status) => {
    const target = await panel(ok);
    const { port } = await panel(redirectTo(api('cdn.example', target.port), status));
    const names = namesOf({ 'provider.example': ['127.0.0.1'], 'cdn.example': ['127.0.0.1'] });
    const { transport } = guard({ names });
    const { finalUrl } = await read(transport, api('provider.example', port));
    expect(finalUrl).toBe(api('cdn.example', target.port));
    expect(names.asked).toEqual(['provider.example', 'cdn.example']);
  });

  it.each([
    ['a name at home', 'http://home.example:PORT/player_api.php'],
    ['a name with one address at home', 'http://both.example:PORT/player_api.php'],
    ['an address at home', `http://${HOME}:PORT/player_api.php`],
    ['one in decimal', 'http://3221225991:PORT/player_api.php'],
    ['one in octal', 'http://0300.0.02.07:PORT/player_api.php'],
    ['one in hexadecimal', 'http://0xc0000207:PORT/player_api.php'],
    ['one in IPv6', 'http://[::ffff:c000:207]:PORT/player_api.php'],
    ['user info', 'http://USER:PASS@provider.example:PORT/player_api.php'],
    ['another path', '/api2/json/nodes'],
    ['a stream', 'http://provider.example:PORT/live/USER/PASS/1.ts'],
    ['another scheme', 'file:///player_api.php'],
    ['what is no URL', 'http://:PORT/'],
  ])('not to %s', async (_what, location) => {
    const target = await panel(ok);
    const { port } = await panel(redirectTo(location.replace('PORT', String(target.port))));
    const names = namesOf({
      'provider.example': ['127.0.0.1'],
      'home.example': [HOME],
      'both.example': ['127.0.0.1', HOME],
    });
    expect(await failure(read(guard({ names }).transport, api('provider.example', port)))).toEqual(
      REFUSED,
    );
    expect(target.connections().all).toBe(0);
  });

  it('checks the name again at every step, though it is the same one', async () => {
    const { port, asked } = await panel(chain(1));
    const names = namesOf({ 'provider.example': [['127.0.0.1'], [HOME]] });
    expect(await failure(read(guard({ names }).transport, api('provider.example', port)))).toEqual(
      REFUSED,
    );
    expect(asked).toHaveLength(1);
  });

  it('does not wait for what a redirect says beside its address', async () => {
    const target = await panel(ok);
    const { port, connections } = await panel((_req, res) => {
      res.writeHead(302, { Location: api('provider.example', target.port) }).write('Moved');
    });
    expect((await read(guard().transport, api('provider.example', port))).text).toBe('[]');
    await expect.poll(() => connections().open, SOON).toBe(0);
  });

  it('hands over a redirect that says nowhere, and any other status, as they are', async () => {
    const { transport } = guard();
    for (const status of [302, 304, 404, 503]) {
      const { port } = await panel((_req, res) => res.writeHead(status).end());
      expect((await read(transport, api('provider.example', port))).status).toBe(status);
    }
  });
});

// One long string, which is weighed fastest: with coverage on, 100 MB of spaces take 10 s.
describe('G6 gives up at 100 MB of text, however small it was on the wire', () => {
  it('counts what the gzip answer grows to', async () => {
    const long = Buffer.alloc(MAX_TEXT_BYTES + 1, 'a');
    long.write('"');
    const small = gzipSync(long);
    expect(small.length).toBeLessThan(200_000);
    const { port, connections } = await panel((_req, res) => {
      res.setHeader('Content-Encoding', 'gzip').end(small);
    });
    const error = await failure(read(guard().transport, api('provider.example', port)));
    expect(error).toMatchObject({ code: 'CATEGORY_TOO_LARGE', op: 'load-category' });
    expect(MAX_TEXT_BYTES).toBe(100_000_000);
    expect(error.approxBytes).toBe(MAX_TEXT_BYTES + 1);
    await expect.poll(() => connections().open, SOON).toBe(0);
  });

  it('stops in the middle of an answer that has no end, and keeps a smaller limit', async () => {
    const megabyte = Buffer.alloc(1_000_000, 'a');
    let sent = 0;
    const { port, connections } = await panel((_req, res) => {
      res.write('"');
      const more = (): void => {
        while (!res.destroyed) {
          sent += 1;
          if (!res.write(megabyte)) {
            res.once('drain', more);
            return;
          }
        }
      };
      more();
    });
    const { transport } = guard();
    const url = api('provider.example', port);
    const error = await failure(read(transport, url, { maxBytes: 3_000_000 }));
    expect(error.code).toBe('CATEGORY_TOO_LARGE');
    expect(error.approxBytes).toBeGreaterThan(3_000_000);
    expect(error.approxBytes).toBeLessThan(4_000_000);
    await expect.poll(() => connections().open, SOON).toBe(0);
    const before = sent;
    expect((await failure(read(transport, url, { maxBytes: 1e12 }))).approxBytes).toBeLessThan(
      101_000_000,
    );
    expect(sent - before).toBeLessThan(130);
  });

  it('takes one of exactly the limit', async () => {
    const { port } = await panel((_req, res) => res.end('12345'));
    const { transport } = guard();
    const url = api('provider.example', port);
    expect((await read(transport, url, { maxBytes: 5 })).text).toBe('12345');
    expect((await failure(read(transport, url, { maxBytes: 4 }))).approxBytes).toBe(5);
  });
});

describe('G7 gives up after 90 s for a whole list and 10 s for a small answer, trickling or silent', () => {
  /** A byte every few milliseconds, for ever: one a minute, on the test's clock. */
  const trickle = (res: ServerResponse, bytes: Buffer, write: (byte: Buffer) => void): void => {
    let at = 0;
    const timer = setInterval(() => {
      write(bytes.subarray(at, at + 1));
      at = (at + 1) % bytes.length;
    }, 2);
    res.once('close', () => {
      clearInterval(timer);
    });
  };
  const noise = gzipSync(Buffer.from(Array.from({ length: 5_000 }, (_, i) => (i * i) % 251)));
  const servers: Record<string, RequestListener> = {
    'says nothing': () => undefined,
    'trickles its headers': (_req, res) => {
      const { socket } = res;
      socket?.write('HTTP/1.1 200 OK\r\nX-Slow: ');
      trickle(res, Buffer.from('x'), (byte) => socket?.write(byte));
    },
    'trickles its text': (_req, res) => {
      res.writeHead(200);
      trickle(res, Buffer.from('[1,'), (byte) => res.write(byte));
    },
    'trickles a gzip answer': (_req, res) => {
      res.writeHead(200, { 'Content-Encoding': 'gzip' });
      trickle(res, noise, (byte) => res.write(byte));
    },
    'stops in the middle': (_req, res) => {
      res.writeHead(200, { 'Content-Length': '100' }).write('[1,');
    },
  };
  const LIST: OperationId = 'load-category';
  const SMALL: OperationId = 'load-categories';

  it.each(
    Object.keys(servers).flatMap((how) => [
      [how, LIST, 90_000] as const,
      [how, SMALL, 10_000] as const,
    ]),
  )('a provider that %s: %s ends at %i ms', async (how, op, limit) => {
    const { port, asked, connections } = await panel(servers[how] ?? ok);
    const { transport, clock } = guard();
    let settled = false;
    const answer = read(transport, api('provider.example', port), { op }).finally(() => {
      settled = true;
    });
    const failed = failure(answer);
    await expect.poll(() => asked.length, SOON).toBe(1);
    clock.pass(limit - 1);
    await pause(30);
    expect(settled).toBe(false);
    clock.pass(1);
    expect(await failed).toEqual({ ...TIMEOUT, op });
    expect(clock.waiting()).toBe(0);
    await expect.poll(() => connections().open, SOON).toBe(0);
  });

  it('is one limit for all the redirects, and for a name that is never looked up', async () => {
    const silent = await panel(() => undefined);
    const { port } = await panel(redirectTo(api('provider.example', silent.port)));
    const { transport, clock } = guard();
    const failed = failure(read(transport, api('provider.example', port), { op: SMALL }));
    await expect.poll(() => silent.asked.length, SOON).toBe(1);
    clock.pass(SMALL_TIMEOUT_MS);
    expect(await failed).toEqual({ ...TIMEOUT, op: SMALL });

    const addressesOf = vi.fn(() => new Promise<never>(() => undefined));
    const stuck = createOutboundTransport({
      rule: PUBLIC,
      clock,
      addressesOf,
      room: roomy,
      unbroken,
    });
    const waiting = failure(read(stuck, api('provider.example', port)));
    await expect.poll(() => addressesOf.mock.calls.length, SOON).toBe(1);
    clock.pass(LIST_TIMEOUT_MS);
    expect(await waiting).toEqual(TIMEOUT);
  });

  it('keeps a shorter time when it is asked for a small answer', async () => {
    const { port, asked } = await panel(() => undefined);
    const { transport, clock } = guard();
    const failed = failure(
      read(transport, api('provider.example', port), { op: 'load-epg', timeoutMs: 5_000 }),
    );
    await expect.poll(() => asked.length, SOON).toBe(1);
    clock.pass(5_000);
    expect(await failed).toMatchObject({ details: 'timeout' });
  });
});

describe('G8 reads gzip and plain answers, and characters cut between two chunks', () => {
  const text = '[{"name":"قناة مثال · Étrange 🎬"}]';
  const byteByByte =
    (headers: Readonly<Record<string, string>>, bytes: Buffer): RequestListener =>
    async (_req, res) => {
      res.writeHead(200, headers);
      res.socket?.setNoDelay();
      for (const byte of bytes) {
        res.write(Buffer.from([byte]));
        await pause();
      }
      res.end();
    };

  it.each<[string, Readonly<Record<string, string>>, Buffer]>([
    ['plain', {}, Buffer.from(text)],
    ['gzip', { 'Content-Encoding': 'gzip' }, gzipSync(text)],
    ['GZIP', { 'Content-Encoding': 'GZIP' }, gzipSync(text)],
    ['a byte order mark', {}, Buffer.from(`\ufeff${text}`)],
  ])('%s, one byte at a time', async (_how, headers, bytes) => {
    const { port } = await panel(byteByByte(headers, bytes));
    expect((await read(guard().transport, api('provider.example', port))).text).toBe(text);
  });

  it.each([
    ['of one byte a letter', 'Phare 12, '],
    ['of more', 'منارة é 🎬, '],
  ])('a list of 3 MB %s, plain and gzip, is whole', async (_what, words) => {
    const long = JSON.stringify([words.repeat(3_200_000 / Buffer.byteLength(words))]);
    const bytes = Buffer.from(long);
    const { port } = await panel((req, res) => {
      if (req.url?.includes('zipped') !== true) return res.end(bytes);
      return res.writeHead(200, { 'Content-Encoding': 'gzip' }).end(gzipSync(bytes));
    });
    const { transport } = guard();
    for (const how of ['plain', 'zipped']) {
      const { text: got } = await read(transport, `${api('provider.example', port)}&how=${how}`);
      // Not `toBe`: a failure would print all of it.
      expect(got === long, how).toBe(true);
    }
  });

  it.each([200, 503])(
    'nothing at all, though it says gzip: a bare %s is an answer',
    async (status) => {
      const { port } = await panel((_req, res) =>
        res.writeHead(status, { 'Content-Encoding': 'gzip', 'Retry-After': '3' }).end(),
      );
      const answer = await read(guard().transport, api('provider.example', port));
      expect(answer).toMatchObject({ status, text: '', retryAfterMs: 3_000 });
    },
  );

  it.each<[string, RequestListener]>([
    [
      'cut before its first byte',
      (_req, res) => {
        res.writeHead(200, { 'Content-Length': '100' }).flushHeaders();
        setTimeout(() => res.destroy(), 20);
      },
    ],
    [
      'cut in the middle',
      (_req, res) => {
        res.writeHead(200, { 'Content-Length': '100' }).write('[1,', () => res.destroy());
      },
    ],
    [
      'gzip cut in the middle',
      (_req, res) => {
        const half = gzipSync(text).subarray(0, 30);
        res.writeHead(200, { 'Content-Encoding': 'gzip' }).end(half);
      },
    ],
    [
      'no gzip, though it says so',
      (_req, res) => {
        res.writeHead(200, { 'Content-Encoding': 'gzip' }).end(text);
      },
    ],
  ])('%s: no answer rather than a part of one', async (_what, answer) => {
    const { port } = await panel(answer);
    expect(await failure(read(guard().transport, api('provider.example', port)))).toEqual(
      UNREACHABLE,
    );
  });

  it('Retry-After, in seconds or as a date; nothing when it is neither', async () => {
    const { transport, clock } = guard();
    const waits: (number | undefined)[] = [];
    const date = new Date(clock.now() + 5_000).toUTCString();
    for (const value of ['3', date, 'Sun, 06 Nov 1994 08:49:37 GMT', 'soon', '-1']) {
      const { port } = await panel((_req, res) =>
        res.writeHead(429, { 'Retry-After': value }).end(),
      );
      waits.push((await read(transport, api('provider.example', port))).retryAfterMs);
    }
    expect(waits).toEqual([3_000, 5_000, undefined, undefined, undefined]);
  });
});

describe('G9 has one connection open at a time, and none once an answer is read', () => {
  it('for requests sent together, their redirects included', async () => {
    const panels: Panel[] = [];
    let peak = 0;
    const count = () => panels.reduce((sum, { connections }) => sum + connections().open, 0);
    const slowly =
      (answer: RequestListener): RequestListener =>
      async (req, res) => {
        // The connection before this one goes in this time; one opened beside it stays, and counts.
        for (let looks = 0; looks < 100 && (looks === 0 || count() > 1); looks += 1) {
          await pause(10);
        }
        peak = Math.max(peak, count());
        answer(req, res);
      };
    panels.push(await panel(slowly(ok)));
    panels.push(await panel(slowly(redirectTo(api('provider.example', panels[0]?.port ?? 0)))));
    const url = api('provider.example', panels[1]?.port ?? 0);
    const { transport } = guard();
    await Promise.all([1, 2, 3].map(() => read(transport, url)));
    expect(panels.map(({ connections }) => connections().all)).toEqual([3, 3]);
    expect(peak).toBe(1);
    await expect.poll(count, SOON).toBe(0);
  });

  it('closes one whose text nobody asks for, and goes on after a failure', async () => {
    const { port, connections } = await panel((_req, res) => {
      res.writeHead(200, { Connection: 'keep-alive', 'Content-Length': '2' }).end('[]');
    });
    const { transport } = guard({
      names: namesOf({ 'provider.example': ['127.0.0.1'], 'home.example': [HOME] }),
    });
    await transport.send(requestOf(api('provider.example', port)));
    await expect.poll(() => connections(), SOON).toEqual({ open: 0, all: 1 });
    const failed = failure(read(transport, api('home.example', port)));
    expect((await read(transport, api('provider.example', port))).text).toBe('[]');
    expect(await failed).toEqual(REFUSED);
  });

  it('closes it when the caller aborts, and never opens one for a request aborted before', async () => {
    const { port, asked, connections } = await panel(() => undefined);
    const { transport, clock } = guard();
    const url = api('provider.example', port);
    const [first, second] = [new AbortController(), new AbortController()];
    const failed = [first, second].map(({ signal }) => failure(read(transport, url, { signal })));
    await expect.poll(() => asked.length, SOON).toBe(1);
    second.abort();
    first.abort();
    const aborted = { code: 'UNKNOWN', op: 'load-category' };
    expect(await Promise.all(failed)).toEqual([aborted, aborted]);
    expect(clock.waiting()).toBe(0);
    await expect.poll(() => connections(), SOON).toEqual({ open: 0, all: 1 });
  });
});

describe('G10 a refused address looks like an unreachable provider, and no error names it', () => {
  it('the same code as a closed port, a name that does not exist and a dropped connection', async () => {
    const closed = await startPanel(ok);
    await closed.close();
    const dropped = await panel((req) => req.socket.destroy());
    const { transport } = guard({
      names: namesOf({ 'provider.example': ['127.0.0.1'], 'home.example': [HOME] }),
    });
    const errors = [
      await failure(read(transport, api('home.example', 80))),
      await failure(read(transport, api(HOME, 80))),
      await failure(read(transport, api('provider.example', closed.port))),
      await failure(read(transport, api('nowhere.provider.example', 80))),
      await failure(read(transport, api('provider.example', dropped.port))),
    ];
    expect(new Set(errors.map(({ code }) => code))).toEqual(new Set(['PROVIDER_UNREACHABLE']));
    // The word is for the log: the API answers with the code alone (types.ts, IndexAnswer).
    expect(errors.map(({ details }) => details)).toEqual([
      'not-allowed',
      'not-allowed',
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('a server that speaks another protocol, or changes to one', async () => {
    for (const reply of [
      'SSH-2.0-x\r\n',
      'HTTP/1.1 101 X\r\nUpgrade: x\r\nConnection: Upgrade\r\n\r\n',
    ]) {
      const server = createTcpServer((socket) => {
        socket.on('error', () => undefined).once('data', () => socket.write(reply));
        undo.push(() => socket.destroy());
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      undo.push(() => server.close());
      const { port } = server.address() as AddressInfo;
      expect(await failure(read(guard().transport, api('provider.example', port)))).toEqual(
        UNREACHABLE,
      );
    }
  });
});

const realClock: Clock = {
  now: Date.now,
  monotonic: () => performance.now(),
  // The scheduler's retries at once: only the guard's own limits are long.
  after(ms, fn) {
    const timer = setTimeout(fn, ms >= SMALL_TIMEOUT_MS ? ms : 0);
    return () => {
      clearTimeout(timer);
    };
  },
};

/** Every title of the mock as a build reads them: the source, the scheduler, the guard. */
async function titlesOf(mock: MockProvider, rule: AddressRule): Promise<number[]> {
  const nobody = () => undefined;
  const log: Logger = { debug: nobody, info: nobody, warn: nobody, error: nobody };
  const transport = createOutboundTransport({ rule, clock: realClock, room: roomy, unbroken });
  const http = createRequestScheduler({ transport, clock: realClock, log });
  const source = createXtreamProvider(
    { config: { baseUrl: mock.url }, secrets: mock.credentials },
    { http, clock: realClock, log, role: 'server' },
  );
  const counts: number[] = [];
  for (const kind of CATALOGUE_KINDS) {
    let count = (await source.listCategories(kind)).length;
    for await (const page of source.listAllItems?.(kind) ?? []) count += page.length;
    counts.push(count);
  }
  return counts;
}

describe('G11 reaches the mock provider as `dev`, and never as `prod` or `staging`', () => {
  const ruleOf = (instance: string) =>
    addressRuleOf(loadConfig({ ...STAGING_ENV, SALON_INSTANCE: instance }));

  it('dev reads its lists, also when its API redirects (G5)', async () => {
    const mock = await startMockProvider({ catalogue: 'a' });
    undo.push(() => mock.close());
    const counts = await titlesOf(mock, ruleOf('dev'));
    expect(Math.min(...counts)).toBeGreaterThan(0);
    expect(mock.requests()).toHaveLength(6);
    mock.configure({ redirectApi: `http://localhost:${mock.port}` });
    expect(await titlesOf(mock, ruleOf('dev'))).toEqual(counts);
    expect(mock.requests()).toHaveLength(18);
  });

  it.each(['prod', 'staging'])('%s asks it for nothing', async (instance) => {
    const mock = await startMockProvider({ catalogue: 'a' });
    undo.push(() => mock.close());
    const error = await failure(titlesOf(mock, ruleOf(instance)));
    expect(error).toEqual({ ...REFUSED, op: 'load-categories' });
    expect(mock.requests()).toEqual([]);
  });

  it.each(['prod', 'staging', 'dev'])('%s never asks the LAN or the tailnet', (instance) => {
    const { ownNetworks } = ruleOf(instance);
    expect(ownNetworks.map((network) => network.check('192.0.2.9'))).toContain(true);
    expect(ownNetworks.map((network) => network.check('100.100.100.100'))).toContain(true);
  });
});

describe('G12 a name with a public IPv4 and any IPv6 address is reached over IPv4', () => {
  it.each(['2606:4700::1111', '::1', 'fd00::7'])('beside %s', async (ipv6) => {
    const { port } = await panel(ok);
    const { transport } = guard({ names: namesOf({ 'provider.example': [ipv6, '127.0.0.1'] }) });
    expect((await read(transport, api('provider.example', port))).text).toBe('[]');
  });

  it('one with only IPv6 is unreachable, and an IPv4 address at home still refuses the name', async () => {
    const names = namesOf({
      'provider.example': ['2606:4700::1111'],
      'home.example': ['2606:4700::1111', '127.0.0.1', HOME],
    });
    const { transport } = guard({ names });
    expect(await failure(read(transport, api('provider.example', 80)))).toEqual(UNREACHABLE);
    expect(await failure(read(transport, api('home.example', 80)))).toEqual(REFUSED);
  });
});

describe('G13 refuses an answer that needs more memory than there is, before all of it has come', () => {
  const ROOM = 1_000_000;
  const TOO_HEAVY = { code: 'CATEGORY_TOO_LARGE', op: 'load-category', details: 'too-heavy' };

  it.each([
    ['plain', {}, (bytes: Buffer) => bytes],
    ['gzip', { 'Content-Encoding': 'gzip' }, (bytes: Buffer) => gzipSync(bytes)],
  ])('%s: a small text with a million empty lists in it', async (_how, headers, sent) => {
    // It never ends: what is refused is what has come.
    const { port, connections } = await panel((_req, res) => {
      res.writeHead(200, headers).write(sent(Buffer.from(`[${'[],'.repeat(1_000_000)}`)));
    });
    const { transport, clock } = guard({ room: () => ROOM });
    const error = await failure(read(transport, api('provider.example', port)));
    expect(error).toMatchObject(TOO_HEAVY);
    expect(error.approxBytes).toBeLessThan(200_000);
    expect(clock.waiting()).toBe(0);
    await expect.poll(() => connections().open, SOON).toBe(0);
  });

  it('asks how much there is for each answer, when it begins to come', async () => {
    const { port, asked } = await panel(ok);
    const rooms = [100, 1];
    const askedAt: number[] = [];
    const { transport } = guard({
      room() {
        askedAt.push(asked.length);
        return rooms.shift() ?? 0;
      },
    });
    const url = api('provider.example', port);
    expect((await read(transport, url)).text).toBe('[]');
    expect(await failure(read(transport, url))).toEqual({ ...TOO_HEAVY, approxBytes: 2 });
    expect(askedAt).toEqual([1, 2]);
  });
});
