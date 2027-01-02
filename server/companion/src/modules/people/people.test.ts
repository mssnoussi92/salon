// The film database asked when a page opens (UI-23 PR 4a: A2, A3, A4, A7; ADR-0024 §9.2), on real
// sockets: a server on loopback stands for it, and nothing leaves this machine. The time is the test's
// own. Every film, series and person is invented, the key too.
import type { RequestListener } from 'node:http';
import type { PersonId } from '@salon/core/domain';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TmdbKeyState } from '../../tmdb-key.ts';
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
  KEEPS_BYTES,
  KEEPS_IN_BUILD_MS,
  KEEPS_MS,
  QUESTION_MS,
  TRIES_AGAIN_MS,
} from './people.ts';

vi.setConfig({ testTimeout: 60_000 });
const SOON = { timeout: 10_000 };
const ID_KEY = Buffer.alloc(32, 7);

const PEOPLE: readonly InventedPerson[] = [
  { id: 11, name: 'Théo Marchelin', photo: '/aB3.jpg' },
  { id: 12, name: 'سمير الورداني' },
  { id: 13, name: 'Ada Quill' },
  { id: 14, name: 'Ada Quill' },
  { id: 15, name: 'Nobody Here', adult: true },
];
const TITLES: readonly Invented[] = [
  { id: 1, original: 'Fog over Brumeval', cast: [[11, 'Brenn'], [12], [15, 'X']] },
  // The same number as the film's: films and series have theirs apart.
  {
    path: 'tv',
    id: 1,
    original: 'The Lantern House',
    cast: [
      [
        13,
        [
          ['A guest', 1],
          ['Vale', 9],
        ],
      ],
    ],
  },
  { id: 2, original: 'Quince', cast: [[14, 'Vale']] },
  { path: 'tv', id: 3, original: 'An evening with', genres: [10767], cast: [[11, 'Self']] },
  { id: 4, original: 'Nobody in it' },
];

const undo: (() => unknown)[] = [];
afterEach(async () => {
  for (const one of undo.splice(0).reverse()) await one();
});

interface Setting {
  readonly answer?: RequestListener;
  readonly state?: TmdbKeyState;
  readonly hasNotice?: boolean;
}
async function start({ answer, state = 'present', hasNotice = true }: Setting = {}) {
  const say = mockTmdb(TITLES, PEOPLE);
  const server = await startMockTmdb(
    answer ??
      ((req, res) => {
        const { status, body } = say(req.url ?? '');
        res.writeHead(status).end(JSON.stringify(body));
      }),
  );
  undo.push(server.close);
  const clock = testClock();
  const key = {
    now: state,
    state: () => key.now,
    read: () => (key.now === 'missing' ? undefined : TOKEN),
    refused: () => {
      key.now = 'refused';
    },
    accepted: () => {
      key.now = 'present';
    },
  };
  const lines: unknown[] = [];
  const logged = (message: string, fields?: object) => void lines.push({ message, ...fields });
  const log = { info: logged, warn: logged };
  const make = () =>
    createPeople({ key, hasNotice, idKey: ID_KEY, clock, log, agent: server.agent });
  const people = make();
  undo.push(() => {
    people.close();
  });
  /** The next request may leave at once. */
  const next = () => {
    clock.pass(GAP_MS);
  };
  return { server, clock, key, lines, people, make, next };
}
type Started = Awaited<ReturnType<typeof start>>;

/** Of the cast: who somebody is here. */
async function idIn({ people, next }: Started, film: number, at = 0): Promise<PersonId> {
  next();
  const cast = await people.castOf('movie', film);
  if (!cast.ok || cast.value[at] === undefined) throw new Error('nobody there');
  return cast.value[at].person;
}
const ANY_ID = expect.any(String) as PersonId;
const silent = (more = {}) => ({ ok: false, error: { code: 'silent', ...more } });

describe('A2 who plays in a title', () => {
  it('a film’s, by one request with the key in a header', async () => {
    const { people, server } = await start();
    expect(await people.castOf('movie', 1)).toEqual({
      ok: true,
      value: [
        { person: ANY_ID, name: 'Théo Marchelin', role: 'Brenn', hasPhoto: true },
        { person: ANY_ID, name: 'سمير الورداني', hasPhoto: false },
      ],
    });
    expect(server.asked).toEqual(['GET /3/movie/1/credits?language=en-US']);
    expect(server.headers[0]?.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('a series’ of every season, and its number is another one than the film’s', async () => {
    const { people, server } = await start();
    const cast = await people.castOf('series', 1);
    expect(cast).toMatchObject({ value: [{ name: 'Ada Quill', role: 'Vale' }] });
    expect(server.asked).toEqual(['GET /3/tv/1/aggregate_credits?language=en-US']);
  });

  it('of a series whose whole cast is too long, those of its last season', async () => {
    const say = mockTmdb(TITLES, PEOPLE);
    const { people, server, next } = await start({
      answer: (req, res) => {
        const isAll = req.url?.includes('aggregate_credits') === true;
        res.end(
          isAll ? `"${'x'.repeat(2 * 1024 * 1024)}"` : JSON.stringify(say(req.url ?? '').body),
        );
      },
    });
    const asking = people.castOf('series', 1);
    await vi.waitFor(() => {
      next();
      expect(server.asked).toHaveLength(2);
    }, SOON);
    expect(await asking).toMatchObject({ value: [{ name: 'Ada Quill', role: 'A guest' }] });
    expect(server.asked[1]).toBe('GET /3/tv/1/credits?language=en-US');
  });

  it('nobody is an answer, and so is a title that it doesn’t have', async () => {
    const { people, next } = await start();
    expect(await people.castOf('movie', 4)).toEqual({ ok: true, value: [] });
    next();
    expect(await people.castOf('movie', 99)).toEqual({ ok: true, value: [] });
  });
});

describe('A4 what somebody plays in', () => {
  it('films and series, without a talk show', async () => {
    const started = await start();
    const person = await idIn(started, 1);
    started.next();
    expect(await started.people.personOf(person)).toEqual({
      ok: true,
      value: {
        name: 'Théo Marchelin',
        photo: '/aB3.jpg',
        titles: { movie: new Set([1]), series: new Set() },
      },
    });
    expect(started.server.asked[1]).toBe(
      'GET /3/person/11?language=en-US&append_to_response=combined_credits',
    );
  });
});

describe('A7 whose ID it is', () => {
  it('two people of one name have two, and each is read back after a restart', async () => {
    const started = await start();
    const { people, make, next } = started;
    const other = await idIn(started, 2);
    next();
    const cast = await people.castOf('series', 1);
    const one = cast.ok ? cast.value[0]?.person : undefined;
    expect(one).not.toBe(other);
    const again = make();
    undo.push(() => {
      again.close();
    });
    expect(await again.personOf(other)).toMatchObject({
      value: { titles: { movie: new Set([2]) } },
    });
  });

  it('one that nobody here gave asks nothing', async () => {
    const { people, server } = await start();
    const guessed = 'ab'.repeat(16) as PersonId;
    expect(await people.personOf(guessed)).toEqual({ ok: false, error: { code: 'not-ours' } });
    expect(server.asked).toEqual([]);
  });

  it('somebody whom the film database has no more is another thing, and is kept as an answer', async () => {
    let isGone = false;
    const say = mockTmdb(TITLES, PEOPLE);
    const started = await start({
      answer: (req, res) => {
        const { status, body } = isGone ? { status: 404, body: {} } : say(req.url ?? '');
        res.writeHead(status).end(JSON.stringify(body));
      },
    });
    const person = await idIn(started, 1);
    isGone = true;
    started.next();
    const nobody = { ok: false, error: { code: 'nobody' } };
    expect(await started.people.personOf(person)).toEqual(nobody);
    expect(await started.people.personOf(person)).toEqual(nobody);
    expect(started.server.asked).toHaveLength(2);
  });
});

describe('A3 what is kept, and what is asked again', () => {
  it('an answer for seven days, then it is asked again', async () => {
    const { people, server, clock } = await start();
    await people.castOf('movie', 1);
    clock.pass(KEEPS_MS - 1);
    await people.castOf('movie', 1);
    expect(server.asked).toHaveLength(1);
    clock.pass(1);
    await people.castOf('movie', 1);
    expect(server.asked).toHaveLength(2);
    expect(people.bytes()).toBeGreaterThan(0);
    expect(people.bytes()).toBeLessThan(KEEPS_BYTES);
  });

  it('two who ask the same thing share one request', async () => {
    const { people, server } = await start();
    const [a, b] = await Promise.all([people.castOf('movie', 1), people.castOf('movie', 1)]);
    expect(a).toEqual(b);
    expect(server.asked).toHaveLength(1);
  });

  it('a build empties it, and while one runs an answer stays for a minute', async () => {
    const { people, server, clock, next } = await start();
    await people.castOf('movie', 1);
    people.buildStarts();
    expect(people.bytes()).toBe(0);
    next();
    await people.castOf('movie', 1);
    await people.castOf('movie', 1);
    expect(server.asked).toHaveLength(2);
    clock.pass(KEEPS_IN_BUILD_MS);
    people.buildEnds();
    await people.castOf('movie', 1);
    clock.pass(KEEPS_IN_BUILD_MS);
    await people.castOf('movie', 1);
    expect(server.asked).toHaveLength(3);
  });

  it('whatever else needs the memory has it, and what is asked after it is kept as ever', async () => {
    const { people, server, clock } = await start();
    await people.castOf('movie', 1);
    people.makeRoom();
    expect(people.bytes()).toBe(0);
    clock.pass(GAP_MS);
    await people.castOf('movie', 1);
    clock.pass(KEEPS_MS - 1);
    await people.castOf('movie', 1);
    expect(server.asked).toHaveLength(2);
  });

  it('one that comes after a build has started stays for a minute too', async () => {
    let answer = (): void => undefined;
    const { people, server, clock } = await start({
      answer: (_req, res) => {
        answer = () => res.end('{"cast":[]}');
      },
    });
    const asking = people.castOf('movie', 1);
    await vi.waitFor(() => expect(server.asked).toHaveLength(1), SOON);
    people.buildStarts();
    answer();
    expect(await asking).toEqual({ ok: true, value: [] });
    clock.pass(KEEPS_IN_BUILD_MS);
    const again = people.castOf('movie', 1);
    await vi.waitFor(() => expect(server.asked).toHaveLength(2), SOON);
    answer();
    await again;
  });

  it('a failure is never kept, nor taken for nobody', async () => {
    let isDown = true;
    const say = mockTmdb(TITLES, PEOPLE);
    const { people, next, lines } = await start({
      answer: (req, res) => {
        if (isDown) res.writeHead(500).end();
        else res.end(JSON.stringify(say(req.url ?? '').body));
      },
    });
    expect(await people.castOf('movie', 1)).toEqual(silent());
    isDown = false;
    next();
    expect(await people.castOf('movie', 1)).toMatchObject({ ok: true });
    // Neither whom nor what, and not the key.
    expect(lines).toEqual([
      { message: 'film database page question failed', what: 'movie', code: 'unavailable' },
      { message: 'film database page question answered', what: 'movie', ms: 0 },
    ]);
  });

  it('something else than a cast is a failure', async () => {
    const { people } = await start({ answer: (_req, res) => void res.end('{"page":1}') });
    expect(await people.castOf('movie', 1)).toEqual(silent());
  });

  it('a question ends after 10 s, and the next one is asked', async () => {
    const { people, server, clock } = await start({ answer: () => undefined });
    const asking = people.castOf('movie', 1);
    await vi.waitFor(() => expect(server.asked).toHaveLength(1), SOON);
    clock.pass(QUESTION_MS);
    expect(await asking).toEqual(silent());
    void people.castOf('movie', 1);
    await vi.waitFor(() => expect(server.asked).toHaveLength(2), SOON);
  });

  it('the 10 s are for the whole answer, also when it takes two requests', async () => {
    let answer = (): void => undefined;
    const { people, server, clock } = await start({
      answer: (req, res) => {
        if (req.url?.includes('aggregate_credits') !== true) return;
        answer = () => res.end(`"${'x'.repeat(2 * 1024 * 1024)}"`);
      },
    });
    const asking = people.castOf('series', 1);
    await vi.waitFor(() => expect(server.asked).toHaveLength(1), SOON);
    clock.pass(QUESTION_MS - 1_000);
    answer();
    await vi.waitFor(() => expect(server.asked).toHaveLength(2), SOON);
    // The second one alone would have ten more.
    clock.pass(1_000);
    expect(await asking).toEqual(silent());
  });

  it('after a 429 nothing is asked for as long as it says, and what is kept still answers', async () => {
    let isBusy = false;
    const say = mockTmdb(TITLES, PEOPLE);
    const { people, server, clock, next } = await start({
      answer: (req, res) => {
        if (isBusy) res.writeHead(429, { 'Retry-After': '30' }).end();
        else res.end(JSON.stringify(say(req.url ?? '').body));
      },
    });
    await people.castOf('movie', 1);
    isBusy = true;
    next();
    expect(await people.castOf('movie', 2)).toEqual(silent({ retryAfterMs: 30_000 }));
    clock.pass(20_000);
    expect(await people.castOf('movie', 2)).toEqual(silent({ retryAfterMs: 10_000 }));
    expect(await people.castOf('movie', 1)).toMatchObject({ ok: true });
    expect(server.asked).toHaveLength(2);
    isBusy = false;
    clock.pass(10_000);
    expect(await people.castOf('movie', 2)).toMatchObject({ ok: true });
  });
});

describe('when it isn’t asked', () => {
  /** The film database with a mood: `status` in the place of its answers. */
  async function startWithMood(setting: Omit<Setting, 'answer'> = {}) {
    const mood: { status?: number; headers?: Record<string, string> } = {};
    const say = mockTmdb(TITLES, PEOPLE);
    const test = await start({
      ...setting,
      answer: (req, res) => {
        if (mood.status !== undefined) res.writeHead(mood.status, mood.headers).end();
        else res.end(JSON.stringify(say(req.url ?? '').body));
      },
    });
    return { ...test, mood };
  }

  it('a key that is refused: silent at once for an hour, and what came by it goes', async () => {
    const { people, server, clock, next, mood } = await startWithMood();
    await people.castOf('movie', 1);
    mood.status = 401;
    next();
    expect(await people.castOf('movie', 2)).toEqual(silent());
    clock.pass(TRIES_AGAIN_MS - 1);
    expect(await people.castOf('movie', 1)).toEqual(silent());
    expect(people.bytes()).toBe(0);
    expect(server.asked).toHaveLength(2);
    // What a device reads once a start doesn't change for it.
    expect(people.isOn()).toBe(true);
  });

  it('an hour later one question tries it again, and another no is another hour', async () => {
    const { people, server, clock, mood } = await startWithMood();
    mood.status = 403;
    await people.castOf('movie', 1);
    clock.pass(TRIES_AGAIN_MS);
    const both = await Promise.all([people.castOf('movie', 1), people.castOf('movie', 2)]);
    expect([both, server.asked.length]).toEqual([[silent(), silent()], 2]);
    clock.pass(TRIES_AGAIN_MS - 1);
    expect(await people.castOf('movie', 1)).toEqual(silent());
    expect(server.asked).toHaveLength(2);
  });

  it('the questions of one page wait for the one that tries it, and all have their answer', async () => {
    const test = await startWithMood();
    const { people, server, clock, mood, next } = test;
    const person = await idIn(test, 1);
    mood.status = 403;
    next();
    await people.castOf('movie', 2);
    clock.pass(TRIES_AGAIN_MS);
    delete mood.status;
    const page = [people.personOf(person), people.personOf(person), people.castOf('movie', 2)];
    // The third leaves after the first has its answer, and after the pause between two.
    await vi.waitFor(() => expect(server.asked).toHaveLength(3), SOON);
    await page[0];
    next();
    expect(await Promise.all(page)).toMatchObject([{ ok: true }, { ok: true }, { ok: true }]);
    expect(server.asked).toHaveLength(4);
  });

  it('only a no costs another hour: after a 500 or a pause the next question tries it', async () => {
    const { people, server, clock, mood, next } = await startWithMood();
    mood.status = 403;
    await people.castOf('movie', 1);
    clock.pass(TRIES_AGAIN_MS);
    mood.status = 500;
    expect(await people.castOf('movie', 1)).toEqual(silent());
    next();
    Object.assign(mood, { status: 429, headers: { 'retry-after': '30' } });
    expect(await people.castOf('movie', 1)).toEqual(silent({ retryAfterMs: 30_000 }));
    clock.pass(10_000);
    expect(await people.castOf('movie', 1)).toEqual(silent({ retryAfterMs: 20_000 }));
    expect(server.asked).toHaveLength(3);
    clock.pass(20_000);
    delete mood.status;
    expect(await people.castOf('movie', 1)).toMatchObject({ ok: true });
  });

  it('a key that a pass found refused is tried by the next page', async () => {
    const { people, key, server } = await startWithMood({ state: 'refused' });
    expect(people.isOn()).toBe(true);
    expect(await people.castOf('movie', 1)).toMatchObject({ ok: true });
    expect([key.now, server.asked.length]).toEqual(['present', 1]);
  });

  it.each([{ state: 'missing' }, { hasNotice: false }] as const)(
    '%j: nothing leaves',
    async (setting) => {
      const { people, server } = await start(setting);
      expect(people.isOn()).toBe(false);
      expect(await people.castOf('movie', 1)).toEqual(silent());
      expect(server.asked).toEqual([]);
    },
  );

  it('at the companion’s end what is asked stops, and nothing is asked any more', async () => {
    const { people, server } = await start({ answer: () => undefined });
    const asking = people.castOf('movie', 1);
    await vi.waitFor(() => expect(server.asked).toHaveLength(1), SOON);
    people.close();
    expect(await asking).toEqual(silent());
    expect(people.isOn()).toBe(false);
    expect(await people.castOf('movie', 1)).toEqual(silent());
    expect(server.asked).toHaveLength(1);
  });
});
