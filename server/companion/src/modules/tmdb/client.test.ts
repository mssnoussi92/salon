// The way to TMDB on real sockets (CMP-06; docs/briefs/CMP-06.md §7): a server on loopback stands for
// it, with a certificate for its name, and nothing leaves this machine. The time is the test's own,
// so a wait ends when the test says so. Every film is invented, the key too.
import type { RequestListener, ServerResponse } from 'node:http';
import { inspect } from 'node:util';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createTmdbClient,
  GAP_MS,
  LONGEST_WAIT_MS,
  MAX_ANSWER_BYTES,
  TIMEOUT_MS,
  WAIT_MS,
  type TmdbClient,
} from './client.ts';
import { lookUp } from './look-up.ts';
import { questionOf } from './question.ts';
import {
  mockTmdb,
  startMockTmdb,
  testClock,
  TOKEN,
  type MockServer,
} from './tmdb.test-support.ts';

vi.setConfig({ testTimeout: 60_000 });
const SOON = { timeout: 10_000 };
const NOW = 1_798_000_000_000;

const undo: (() => unknown)[] = [];
afterEach(async () => {
  for (const one of undo.splice(0).reverse()) await one();
});

async function start(answer: RequestListener, name?: string) {
  const server = await startMockTmdb(answer, name);
  undo.push(server.close);
  const clock = testClock();
  const client = createTmdbClient({ token: TOKEN, clock, agent: server.agent });
  return { server, clock, client };
}

const never = new AbortController().signal;
/** Whatever it is, it must not be in a failure: `ask` looks for it. */
const TITLE = 'Fog over Brumeval';
const ask = async (client: TmdbClient, signal = never) => {
  const result = await client.get('search/movie', { query: TITLE }, signal);
  const said = result.ok ? '' : inspect(result, { showHidden: true, depth: null });
  for (const word of ['KEY-PART', 'Brumeval', 'themoviedb', '127.0.0']) {
    expect(said).not.toContain(word);
  }
  return result;
};
const failure = (code: string, more = {}) => ({ ok: false, error: { code, ...more } });

const json =
  (value: unknown, status = 200, headers = {}): RequestListener =>
  (_req, res) => {
    res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
    res.end(JSON.stringify(value));
  };
const ok = json({ page: 1 });
const OK = { ok: true, value: { page: 1 } };

/** The next request may leave, and nothing else has happened: the answer is out, its timer gone. */
const nextTurn = (clock: ReturnType<typeof testClock>) => {
  clock.pass(GAP_MS);
};

describe('a request', () => {
  it('goes to the address of the documentation, the key in one header and nowhere else', async () => {
    const { server, client } = await start(ok);
    expect(await ask(client)).toEqual(OK);
    expect(server.asked).toEqual(['GET /3/search/movie?query=Fog+over+Brumeval']);
    expect(server.headers).toEqual([
      {
        accept: 'application/json',
        'accept-encoding': 'gzip',
        authorization: `Bearer ${TOKEN}`,
        connection: 'keep-alive',
        host: 'api.themoviedb.org',
        'user-agent': 'Salon',
      },
    ]);
  });

  it('isn’t sent to a server that can’t prove its name', async () => {
    const { server, client } = await start(ok, 'provider.example');
    expect(await ask(client)).toEqual(failure('unavailable'));
    expect(server.asked).toEqual([]);
  });

  it('reads an answer that is compressed', async () => {
    const { client } = await start((_req, res) => {
      res.setHeader('Content-Encoding', 'gzip').end(gzipSync('{"page":1}'));
    });
    expect(await ask(client)).toEqual(OK);
  });

  it('is unzipped in one piece, whoever ends the worker, and its bytes are counted as they came', async () => {
    const zipped = gzipSync('{"page":1}');
    const server = await startMockTmdb((_req, res) => {
      res.setHeader('Content-Encoding', 'gzip').end(zipped);
    });
    undo.push(server.close);
    let unbroken = 0;
    const client = createTmdbClient({
      token: TOKEN,
      clock: testClock(),
      agent: server.agent,
      unbroken: (make) => {
        unbroken += 1;
        return make();
      },
    });
    expect(client.sent()).toEqual({ requests: 0, bytes: 0 });
    expect(await ask(client)).toEqual(OK);
    expect(unbroken).toBe(1);
    expect(client.sent()).toEqual({ requests: 1, bytes: zipped.length });
  });

  it('has a connection of its own when no test gives one, and none before it is asked', async () => {
    const client = createTmdbClient({ token: TOKEN, clock: testClock() });
    expect(await ask(client, AbortSignal.abort())).toEqual(failure('stopped'));
    client.close();
  });
});

describe('a refusal, and an answer that is none', () => {
  it.each([
    [401, 'refused'],
    [403, 'refused'],
    [404, 'not-found'],
    [400, 'unavailable'],
    [500, 'unavailable'],
    [503, 'unavailable'],
    [204, 'unavailable'],
  ])('%i is “%s”, and the next one is asked all the same', async (status, code) => {
    let isFirst = true;
    const { client, clock } = await start((req, res) => {
      if (isFirst) json({ status_message: `${TITLE} ${TOKEN}` }, status)(req, res);
      else ok(req, res);
      isFirst = false;
    });
    expect(await ask(client)).toEqual(failure(code));
    nextTurn(clock);
    expect(await ask(client)).toEqual(OK);
  });

  it('follows no redirect: not to another server, nor to another page of this one', async () => {
    const other = await start(ok);
    for (const location of [
      `https://api.themoviedb.org:${other.server.port}/3/search/movie`,
      '/3/search/movie?page=2',
    ]) {
      const { server, client } = await start((_req, res) => {
        res.writeHead(302, { Location: location }).end();
      });
      expect(await ask(client)).toEqual(failure('unavailable'));
      expect(server.asked).toHaveLength(1);
    }
    expect(other.server.connections().all).toBe(0);
  });

  it('is over with its status: a body that never ends isn’t waited for', async () => {
    const { server, client } = await start((_req, res) => {
      res.writeHead(503).write('later');
    });
    expect(await ask(client)).toEqual(failure('unavailable'));
    await vi.waitFor(() => expect(server.connections().open).toBe(0), SOON);
  });

  it('is no JSON', async () => {
    const { client } = await start((_req, res) => {
      res.end('<html>');
    });
    expect(await ask(client)).toEqual(failure('bad-answer'));
  });

  it('ends in the middle, or is compressed and damaged', async () => {
    const cut = await start((_req, res) => {
      res.writeHead(200, { 'Content-Length': 100 }).write('{"page"');
      setTimeout(() => res.destroy(), 20);
    });
    expect(await ask(cut.client)).toEqual(failure('unavailable'));
    const damaged = await start((_req, res) => {
      res.setHeader('Content-Encoding', 'gzip').end('no gzip at all');
    });
    expect(await ask(damaged.client)).toEqual(failure('unavailable'));
  });

  it('is too large, as it is or once it is unzipped', async () => {
    const text = JSON.stringify('x'.repeat(MAX_ANSWER_BYTES));
    for (const zipped of [false, true]) {
      const { client } = await start((_req, res) => {
        if (zipped) res.setHeader('Content-Encoding', 'gzip');
        res.end(zipped ? gzipSync(text) : text);
      });
      expect(await ask(client)).toEqual(failure('too-large'));
    }
    const { client } = await start((_req, res) => {
      res.end(JSON.stringify('x'.repeat(MAX_ANSWER_BYTES - 2)));
    });
    expect(await ask(client)).toMatchObject({ ok: true });
  });

  it.each([
    ['nothing at all', () => undefined],
    ['the start of an answer', (res: ServerResponse) => res.write('{"page"')],
  ])('hangs after %s: it is given up after 10 s, and its connection closed', async (_, begin) => {
    const { server, client, clock } = await start((_req, res) => {
      begin(res);
    });
    let isOver = false;
    const asked = ask(client).finally(() => {
      isOver = true;
    });
    await vi.waitFor(() => expect(server.asked).toHaveLength(1), SOON);
    clock.pass(TIMEOUT_MS - 1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(isOver).toBe(false);
    clock.pass(1);
    expect(await asked).toEqual(failure('timeout'));
    await vi.waitFor(() => expect(server.connections().open).toBe(0), SOON);
    expect(clock.waiting()).toBe(0);
  });
});

describe('the pace', () => {
  it('is one request at a time and 4 a second, on one connection, whoever asks', async () => {
    let open = 0;
    let most = 0;
    const leftAt: number[] = [];
    const { server, client, clock } = await start((req, res) => {
      open += 1;
      most = Math.max(most, open);
      leftAt.push(clock.monotonic());
      setTimeout(() => {
        open -= 1;
        ok(req, res);
      }, 5);
    });
    const all = Promise.all(Array.from({ length: 5 }, () => ask(client)));
    for (let left = 1; left <= 5; left += 1) {
      await vi.waitFor(() => expect(server.asked).toHaveLength(left), SOON);
      // Its answer is out, and the next one, if there is one, waits for its turn alone.
      const waiting = left < 5 ? 1 : 0;
      await vi.waitFor(() => expect(open + clock.waiting()).toBe(waiting), SOON);
      clock.pass(GAP_MS - 1);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(server.asked).toHaveLength(left);
      clock.pass(1);
    }
    expect(await all).toEqual(Array.from({ length: 5 }, () => OK));
    expect(leftAt).toEqual([0, 250, 500, 750, 1_000]);
    expect(most).toBe(1);
    expect(server.connections().all).toBe(1);
  });

  it.each([
    ['3', 3_000],
    [new Date(NOW + 60_000).toUTCString(), 60_000],
    [undefined, WAIT_MS],
    ['0', WAIT_MS],
    ['soon', WAIT_MS],
    ['99999999', LONGEST_WAIT_MS],
  ])('waits as a 429 says: Retry-After %s', async (told, waitMs) => {
    let isFirst = true;
    const { server, client, clock } = await start((req, res) => {
      if (isFirst) json({}, 429, told === undefined ? {} : { 'Retry-After': told })(req, res);
      else ok(req, res);
      isFirst = false;
    });
    expect(await ask(client)).toEqual(failure('limited', { waitMs }));
    const next = ask(client);
    await vi.waitFor(() => expect(clock.waiting()).toBe(1), SOON);
    clock.pass(waitMs - 1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(server.asked).toHaveLength(1);
    clock.pass(1);
    expect(await next).toEqual(OK);
  });
});

it('a 429 whose time is nearly over doesn’t shorten the pace', async () => {
  // A date has no milliseconds: this one is 40 ms ahead of the clock.
  const soon = new Date(Math.ceil((NOW + 1) / 1_000) * 1_000);
  const clock = testClock(soon.getTime() - 40);
  let isFirst = true;
  const server = await startMockTmdb((req, res) => {
    if (isFirst) json({}, 429, { 'Retry-After': soon.toUTCString() })(req, res);
    else ok(req, res);
    isFirst = false;
  });
  undo.push(server.close);
  const client = createTmdbClient({ token: TOKEN, clock, agent: server.agent });
  expect(await ask(client)).toEqual(failure('limited', { waitMs: 40 }));
  const next = ask(client);
  await vi.waitFor(() => expect(clock.waiting()).toBe(1), SOON);
  clock.pass(GAP_MS - 1);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(server.asked).toHaveLength(1);
  clock.pass(1);
  expect(await next).toEqual(OK);
});

describe('a stop', () => {
  it('ends a request that is under way, and those that wait behind it', async () => {
    const { server, client } = await start(() => undefined);
    const stop = new AbortController();
    const asked = [ask(client, stop.signal), ask(client, stop.signal)];
    await vi.waitFor(() => expect(server.asked).toHaveLength(1), SOON);
    stop.abort();
    expect(await Promise.all(asked)).toEqual([failure('stopped'), failure('stopped')]);
    expect(server.asked).toHaveLength(1);
    await vi.waitFor(() => expect(server.connections().open).toBe(0), SOON);
  });

  it('ends a wait at once, and leaves no timer', async () => {
    const { server, client, clock } = await start(json({}, 429, { 'Retry-After': '3600' }));
    await ask(client);
    const stop = new AbortController();
    const waiting = ask(client, stop.signal);
    await vi.waitFor(() => expect(clock.waiting()).toBe(1), SOON);
    stop.abort();
    expect(await waiting).toEqual(failure('stopped'));
    expect(clock.waiting()).toBe(0);
    expect(server.asked).toHaveLength(1);
  });
});

describe('what leaves the house (US-73 AC2)', () => {
  /** All that the server got, of every request. */
  const everything = ({ asked, headers }: MockServer): string => JSON.stringify([asked, headers]);

  it('is the title and the year, or the number, and the key', async () => {
    const answer = mockTmdb([{ id: 2_000_000_001, original: TITLE, date: '2021-03-05' }]);
    const { server, client, clock } = await start((req, res) => {
      const { status, body } = answer(req.url ?? '');
      json(body, status)(req, res);
    });
    const film = {
      kind: 'movie',
      id: '7001',
      name: `EN - ${TITLE} (2021)`,
      title: TITLE,
      year: 2021,
      categoryIds: ['41'],
      image: 'http://provider.example/7001.jpg',
      genre: 'Drame',
    } as const;
    for (const item of [film, { ...film, tmdbId: 2_000_000_001 }]) {
      const question = questionOf(item, ['en']);
      const found = question && (await lookUp(client, question, never));
      expect(found).toMatchObject({ ok: true, value: { year: 122 } });
      nextTurn(clock);
    }
    expect(server.asked).toEqual([
      'GET /3/search/movie?query=Fog+over+Brumeval&primary_release_year=2021&language=en-US',
      'GET /3/movie/2000000001?append_to_response=translations',
    ]);
    for (const word of ['7001', '41', 'provider', 'Drame', 'EN - ']) {
      expect(everything(server)).not.toContain(word);
    }
    expect(server.asked.join()).not.toContain('KEY-PART');
  });
});
