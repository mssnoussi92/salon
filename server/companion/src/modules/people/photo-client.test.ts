// The way to the film database's image server (UI-23 PR 4b, A5; ADR-0024 §9.2), on real sockets: a server
// on loopback stands for it, with a certificate for its name. A photo is some bytes that begin as a JPEG
// does: nobody's face is here.
import type { RequestListener } from 'node:http';
import { inspect } from 'node:util';
import { afterEach, expect, it, vi } from 'vitest';
import { TIMEOUT_MS, WAIT_MS } from '../tmdb/client.ts';
import { startMockTmdb, testClock } from '../tmdb/tmdb.test-support.ts';
import { AT_ONCE, createPhotoClient, MAX_PHOTO_BYTES } from './photo-client.ts';
import { photoOf } from './people.test-support.ts';

vi.setConfig({ testTimeout: 60_000 });
const SOON = { timeout: 10_000 };
const PATH = '/aB3.jpg';
const PHOTO = photoOf(9_000);

const undo: (() => unknown)[] = [];
afterEach(async () => {
  for (const one of undo.splice(0).reverse()) await one();
});

async function start(answer: RequestListener, name = 'image.tmdb.org') {
  const server = await startMockTmdb(answer, name);
  const clock = testClock();
  const client = createPhotoClient({ clock, idleMs: 1_000, to: server.to });
  undo.push(async () => {
    client.close();
    await server.close();
  });
  const get = async (size: 'row' | 'window' = 'row', signal = new AbortController().signal) => {
    const answered = await client.get(PATH, size, signal);
    const said = answered.ok ? '' : inspect(answered, { showHidden: true, depth: null });
    for (const word of ['aB3', 'tmdb', '127.0.0']) expect(said).not.toContain(word);
    return answered;
  };
  return { server, clock, client, get };
}
const failure = (code: string, more = {}) => ({ ok: false, error: { code, ...more } });
const gives =
  (body: Buffer, status = 200, headers = {}): RequestListener =>
  (_req, res) =>
    void res.writeHead(status, headers).end(body);

it('asks for one of two sizes, and has no key to send', async () => {
  const { server, get } = await start(gives(PHOTO));
  const photo = await get();
  expect(photo.ok && PHOTO.equals(photo.value)).toBe(true);
  await get('window');
  expect(server.asked).toEqual(['GET /t/p/w185/aB3.jpg', 'GET /t/p/h632/aB3.jpg']);
  expect(server.headers[0]).toEqual({
    accept: 'image/jpeg',
    connection: 'keep-alive',
    host: 'image.tmdb.org',
    'user-agent': 'Salon',
  });
});

it('isn’t sent to a server that can’t prove its name', async () => {
  const { server, get } = await start(gives(PHOTO), 'provider.example');
  expect(await get()).toEqual(failure('unavailable'));
  expect(server.asked).toEqual([]);
});

it.each([
  ['a redirect', gives(PHOTO, 302, { Location: 'https://elsewhere.example/' }), 'unavailable'],
  // Never `refused`, which would be the owner's key.
  ['a no', gives(PHOTO, 403), 'unavailable'],
  ['a server in trouble', gives(PHOTO, 500), 'unavailable'],
  ['none there', gives(PHOTO, 404), 'not-found'],
  ['something else than a JPEG', gives(Buffer.from('<svg onload="x()"/>')), 'bad-answer'],
  ['nothing', gives(Buffer.alloc(0)), 'bad-answer'],
  ['one that is too large', gives(photoOf(MAX_PHOTO_BYTES + 1)), 'too-large'],
] as const)('%s is a failure, and a code alone', async (_what, answer, code) => {
  const { server, get } = await start(answer);
  expect(await get()).toEqual(failure(code));
  expect(server.asked).toHaveLength(1);
});

it('the largest one there may be is taken', async () => {
  const { get } = await start(gives(photoOf(MAX_PHOTO_BYTES)));
  expect(await get()).toMatchObject({ ok: true });
});

it('a 429 says how long, or 10 s when it doesn’t', async () => {
  let headers = {};
  const { get } = await start((_req, res) => void res.writeHead(429, headers).end());
  expect(await get()).toEqual(failure('limited', { waitMs: WAIT_MS }));
  headers = { 'Retry-After': '7' };
  expect(await get()).toEqual(failure('limited', { waitMs: 7_000 }));
});

it('ends after 10 s, and when it is told to', async () => {
  const { server, clock, get } = await start(() => undefined);
  const slow = get();
  await vi.waitFor(() => expect(server.asked).toHaveLength(1), SOON);
  clock.pass(TIMEOUT_MS);
  expect(await slow).toEqual(failure('timeout'));
  const told = new AbortController();
  const stopped = get('row', told.signal);
  await vi.waitFor(() => expect(server.asked).toHaveLength(2), SOON);
  told.abort();
  expect(await stopped).toEqual(failure('stopped'));
});

it('four at a time', async () => {
  const waiting: (() => void)[] = [];
  const { client } = await start((_req, res) => {
    waiting.push(() => res.end(PHOTO));
  });
  const never = new AbortController().signal;
  const all = Array.from({ length: 6 }, () => client.get(PATH, 'row', never));
  await vi.waitFor(() => expect(waiting).toHaveLength(AT_ONCE), SOON);
  for (const one of waiting.splice(0)) one();
  await vi.waitFor(() => expect(waiting).toHaveLength(6 - AT_ONCE), SOON);
  for (const one of waiting.splice(0)) one();
  expect((await Promise.all(all)).every(({ ok }) => ok)).toBe(true);
});
