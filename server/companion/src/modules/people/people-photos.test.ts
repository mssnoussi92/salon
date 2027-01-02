// The photos as the companion has them (UI-23 PR 4b: A3, A5; ADR-0024 §9.2): which are asked, where their
// address comes from, and what is kept. Two servers on loopback stand for the film database's. The time
// is the test's own, every person is invented, and no photo shows anybody.
import type { RequestListener } from 'node:http';
import type { PersonId } from '@salon/core/domain';
import { afterEach, expect, it, vi } from 'vitest';
import { GAP_MS } from '../tmdb/client.ts';
import {
  mockTmdb,
  startMockTmdb,
  testClock,
  TOKEN,
  type Invented,
  type InventedPerson,
} from '../tmdb/tmdb.test-support.ts';
import {
  createPeople,
  KEEPS_MS,
  KEEPS_PHOTO_BYTES,
  QUESTION_MS,
  TRIES_AGAIN_MS,
} from './people.ts';
import { photoOf } from './people.test-support.ts';
import { createPersonIds } from './person-id.ts';
import { MAX_PHOTO_BYTES } from './photo-client.ts';

vi.setConfig({ testTimeout: 60_000 });
const SOON = { timeout: 10_000 };
const PHOTO = photoOf(9_000);
const ID_KEY = Buffer.alloc(32, 7);
/** With the photo of another. */
const TWIN = 13;

const PEOPLE: readonly InventedPerson[] = [
  { id: 11, name: 'Théo Marchelin', photo: '/aB3.jpg' },
  { id: 12, name: 'Ada Quill' },
  ...Array.from({ length: 30 }, (_, at) => ({
    ...{ id: 100 + at, name: `Somebody ${at}`, photo: `/p${at}.jpg` },
  })),
  { id: TWIN, name: 'Théo Marchelin', photo: '/aB3.jpg' },
];
const TITLES: readonly Invented[] = [
  { id: 1, original: 'Fog over Brumeval', cast: [[11], [12]] },
  { id: 2, original: 'Quince', cast: PEOPLE.slice(2, 17).map(({ id }) => [id] as const) },
  { id: 3, original: 'Harbour', cast: PEOPLE.slice(17, 32).map(({ id }) => [id] as const) },
];

const undo: (() => unknown)[] = [];
afterEach(async () => {
  for (const one of undo.splice(0).reverse()) await one();
});

interface Servers {
  readonly photo?: RequestListener;
  /** The film database itself: `say` gives the answer that it has. */
  readonly facts?: (
    ...args: [...Parameters<RequestListener>, say: (res: Parameters<RequestListener>[1]) => void]
  ) => void;
}

async function start({
  photo = (_req, res) => void res.end(PHOTO),
  facts = (_req, res, say) => {
    say(res);
  },
}: Servers = {}) {
  const say = mockTmdb(TITLES, PEOPLE);
  const server = await startMockTmdb((req, res) => {
    facts(req, res, (to) => {
      const { status, body } = say(req.url ?? '');
      to.writeHead(status).end(JSON.stringify(body));
    });
  });
  const images = await startMockTmdb(photo, 'image.tmdb.org');
  undo.push(server.close, images.close);
  const clock = testClock();
  const key = {
    isRefused: false,
    state: () => (key.isRefused ? ('refused' as const) : ('present' as const)),
    read: () => TOKEN,
    refused: () => {
      key.isRefused = true;
    },
    accepted: () => {
      key.isRefused = false;
    },
  };
  const lines: unknown[] = [];
  const logged = (message: string, fields?: object) => void lines.push({ message, ...fields });
  const people = createPeople({
    ...{ key, hasNotice: true, idKey: ID_KEY, clock },
    ...{ log: { info: logged, warn: logged }, agent: server.agent, photosFrom: images.to },
  });
  undo.push(() => {
    people.close();
  });
  const castOf = async (film: number): Promise<PersonId[]> => {
    clock.pass(GAP_MS);
    const cast = await people.castOf('movie', film);
    if (!cast.ok) throw new Error('no cast');
    return cast.value.map(({ person }) => person);
  };
  return { server, images, clock, key, lines, people, castOf };
}
const silent = (more = {}) => ({ ok: false, error: { code: 'silent', ...more } });
const NOBODY = { ok: false, error: { code: 'nobody' } };

it('the address is the one that the cast gave: nothing more is asked of the film database', async () => {
  const { server, images, people, castOf } = await start();
  const [person] = (await castOf(1)) as [PersonId];
  const row = await people.photoOf(person, 'row');
  expect(row.ok && PHOTO.equals(row.value)).toBe(true);
  await people.photoOf(person, 'window');
  await people.photoOf(person, 'row');
  // Each size once.
  expect(images.asked).toEqual(['GET /t/p/w185/aB3.jpg', 'GET /t/p/h632/aB3.jpg']);
  expect(server.asked).toHaveLength(1);
  expect(images.headers.every((headers) => headers.authorization === undefined)).toBe(true);
});

it('somebody without a photo has none, and an ID of nobody asks nothing', async () => {
  const { server, images, people, castOf } = await start();
  const [, without] = (await castOf(1)) as [PersonId, PersonId];
  expect(await people.photoOf(without, 'row')).toEqual(NOBODY);
  const guessed = await people.photoOf('ab'.repeat(16) as PersonId, 'row');
  expect(guessed).toEqual({ ok: false, error: { code: 'not-ours' } });
  expect([server.asked.length, images.asked.length]).toEqual([1, 0]);
});

it('one whose address is forgotten: the person is asked for once more, without their titles', async () => {
  const { server, images, clock, people, castOf } = await start();
  const [person, without] = (await castOf(1)) as [PersonId, PersonId];
  clock.pass(KEEPS_MS);
  expect(await people.photoOf(person, 'row')).toMatchObject({ ok: true });
  clock.pass(GAP_MS);
  expect(await people.photoOf(without, 'row')).toEqual(NOBODY);
  await people.photoOf(person, 'window');
  await people.photoOf(without, 'window');
  expect(server.asked.slice(1)).toEqual([
    'GET /3/person/11?language=en-US',
    'GET /3/person/12?language=en-US',
  ]);
  expect(images.asked).toHaveLength(2);
});

it('each night, when a stretch has emptied the memory: a device still has the row, and gets its photos', async () => {
  const { server, people, clock, castOf } = await start();
  const [person] = (await castOf(1)) as [PersonId];
  await people.photoOf(person, 'row');
  people.makeRoom();
  expect(people.bytes()).toBe(0);
  clock.pass(GAP_MS);
  expect(await people.photoOf(person, 'row')).toMatchObject({ ok: true, value: PHOTO });
  expect(server.asked.slice(1)).toEqual(['GET /3/person/11?language=en-US']);
});

it('the 10 s are for both of its requests', async () => {
  let answer = (): void => undefined;
  let isSlow = false;
  const { server, images, clock, people, castOf } = await start({
    photo: () => undefined,
    facts: (_req, res, say) => {
      answer = () => {
        say(res);
      };
      if (!isSlow) answer();
    },
  });
  const [person] = (await castOf(1)) as [PersonId];
  clock.pass(KEEPS_MS);
  isSlow = true;
  const asking = people.photoOf(person, 'row');
  await vi.waitFor(() => expect(server.asked).toHaveLength(2), SOON);
  clock.pass(QUESTION_MS - 1_000);
  answer();
  await vi.waitFor(() => expect(images.asked).toHaveLength(1), SOON);
  // Somebody else has the address by now, and joins with 10 s of their own.
  const later = people.photoOf(person, 'row');
  clock.pass(1_000);
  expect(await asking).toEqual(silent());
  expect(await later).toEqual(silent());
  expect(images.asked).toHaveLength(1);
});

it('who joins a photo that another asked for waits no longer than their own 10 s', async () => {
  let address = (): void => undefined;
  const { images, clock, people, lines, castOf } = await start({
    photo: () => undefined,
    facts: (req, res, say) => {
      address = () => {
        address = () => undefined;
        say(res);
      };
      if (!req.url?.startsWith('/3/person/')) address();
    },
  });
  const [known] = (await castOf(1)) as [PersonId];
  clock.pass(GAP_MS);
  // The same photo, of somebody whose address is asked for first, and takes 6 s.
  const joins = people.photoOf(createPersonIds(ID_KEY).idOf(TWIN), 'row');
  clock.pass(6_000);
  const asks = people.photoOf(known, 'row');
  let isOver = false;
  void asks.then(() => (isOver = true));
  await vi.waitFor(() => expect(images.asked).toHaveLength(1), SOON);
  await vi.waitFor(() => {
    address();
    expect(lines).toContainEqual(expect.objectContaining({ what: 'face' }));
  }, SOON);
  clock.pass(QUESTION_MS - 6_000);
  expect(await joins).toEqual(silent());
  expect([isOver, images.asked.length]).toEqual([false, 1]);
  clock.pass(6_000);
  expect(await asks).toEqual(silent());
});

it('two who ask for the same one share one request, and four leave at a time', async () => {
  const waiting: (() => void)[] = [];
  const { images, people, castOf } = await start({
    photo: (_req, res) => {
      waiting.push(() => res.end(PHOTO));
    },
  });
  const row = await castOf(2);
  const all = [...row, ...row].map((person) => people.photoOf(person, 'row'));
  await vi.waitFor(() => expect(images.asked).toHaveLength(4), SOON);
  const over = Promise.all(all);
  const answering = setInterval(() => {
    for (const one of waiting.splice(0)) one();
  }, 5);
  expect((await over).every(({ ok }) => ok)).toBe(true);
  clearInterval(answering);
  expect(images.asked).toHaveLength(row.length);
  expect(images.connections().all).toBeLessThanOrEqual(4);
});

it('4 MB at most, the one unused for longest first out', async () => {
  const { images, people, castOf } = await start({
    photo: (_req, res) => void res.end(photoOf(MAX_PHOTO_BYTES)),
  });
  const all = [...(await castOf(2)), ...(await castOf(3))];
  for (const person of all) expect(await people.photoOf(person, 'row')).toMatchObject({ ok: true });
  expect(people.bytes()).toBeGreaterThan(KEEPS_PHOTO_BYTES - MAX_PHOTO_BYTES);
  expect(people.bytes()).toBeLessThan(KEEPS_PHOTO_BYTES + 64 * 1024);
  expect(images.asked).toHaveLength(30);
  await people.photoOf(all.at(-1) as PersonId, 'row');
  expect(images.asked).toHaveLength(30);
  await people.photoOf(all[0] as PersonId, 'row');
  expect(images.asked).toHaveLength(31);
});

it.each([
  ['a build', 'buildStarts', 'buildEnds'],
  ['a stretch of the passes', 'stretchStarts', 'stretchEnds'],
] as const)(
  'the start of %s empties them, and while it runs none is kept',
  async (_, starts, ends) => {
    const { images, people, castOf } = await start();
    const [person] = (await castOf(1)) as [PersonId];
    await people.photoOf(person, 'row');
    people[starts]();
    expect(people.bytes()).toBe(0);
    await castOf(1);
    const facts = people.bytes();
    await people.photoOf(person, 'row');
    await people.photoOf(person, 'row');
    // What the process has at its highest: the cast that was asked for a moment ago, and no photo.
    expect([images.asked.length, people.bytes()]).toEqual([3, facts]);
    people[ends]();
    await people.photoOf(person, 'row');
    await people.photoOf(person, 'row');
    expect(images.asked).toHaveLength(4);
  },
);

it('a photo that was asked for before a build starts isn’t kept either, when it comes in it', async () => {
  let answer = (): void => undefined;
  const { images, people, castOf } = await start({
    photo: (_req, res) => void (answer = () => void res.end(PHOTO)),
  });
  const [person] = (await castOf(1)) as [PersonId];
  const asked = people.photoOf(person, 'row');
  await vi.waitFor(() => expect(images.asked).toHaveLength(1), SOON);
  people.buildStarts();
  answer();
  expect(await asked).toMatchObject({ ok: true });
  expect(people.bytes()).toBe(0);
});

it('the image server’s no is no word on the owner’s key, and its 429 is about the photos alone', async () => {
  let status = 403;
  const { images, clock, key, lines, people, castOf } = await start({
    photo: (_req, res) => void res.writeHead(status, { 'Retry-After': '30' }).end(),
  });
  const [person] = (await castOf(1)) as [PersonId];
  expect(await people.photoOf(person, 'row')).toEqual(silent());
  expect(key.isRefused).toBe(false);
  status = 429;
  expect(await people.photoOf(person, 'row')).toEqual(silent({ retryAfterMs: 30_000 }));
  clock.pass(10_000);
  expect(await people.photoOf(person, 'row')).toEqual(silent({ retryAfterMs: 20_000 }));
  expect(images.asked).toHaveLength(2);
  expect(await castOf(2)).toHaveLength(15);
  // Neither whose nor where.
  expect(JSON.stringify(lines)).not.toMatch(/aB3|Marchelin|image/);
});

it('a photo that isn’t there any more is an answer', async () => {
  const { images, people, castOf } = await start({
    photo: (_req, res) => void res.writeHead(404).end(),
  });
  const [person] = (await castOf(1)) as [PersonId];
  expect(await people.photoOf(person, 'row')).toEqual(NOBODY);
  expect(await people.photoOf(person, 'row')).toEqual(NOBODY);
  expect(images.asked).toHaveLength(1);
});

it('a key that is refused takes them all away, and no photo tries it again', async () => {
  let isRefused = false;
  const { server, images, clock, key, people, castOf } = await start({
    facts: (_req, res, say) => void (isRefused ? res.writeHead(401).end() : say(res)),
  });
  const [person] = (await castOf(1)) as [PersonId];
  await people.photoOf(person, 'row');
  isRefused = true;
  // As a pass finds it: this page tries it once, with the question for the address.
  key.refused();
  clock.pass(GAP_MS);
  expect(await people.photoOf(person, 'row')).toEqual(silent());
  expect(await people.photoOf(person, 'row')).toEqual(silent());
  expect([people.bytes(), server.asked.length, images.asked.length]).toEqual([0, 2, 1]);
  isRefused = false;
  clock.pass(TRIES_AGAIN_MS);
  expect(await people.photoOf(person, 'row')).toMatchObject({ ok: true });
  expect([server.asked.length, images.asked.length]).toEqual([3, 2]);
});
