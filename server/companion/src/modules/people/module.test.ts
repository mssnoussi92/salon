// The actors over HTTP (UI-23 PR 4a and 4b: A2, A5 to A7; US-75; ADR-0024 §9.2): who plays in a title of an index,
// who somebody is, and the titles with them. The index files are put in the folder as a build and a
// stretch leave them; a server on loopback stands for the film database, and the test says the time.
// Every title and every person is invented.
import { mkdtempSync, rmSync } from 'node:fs';
import type { RequestListener } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { IndexId, ItemSummary, PersonId, SmartKind } from '@salon/core/domain';
import type { Cast, Person, TitlesPage, TitlesRequest } from '@salon/core/ports';
import {
  CastSchema,
  parseWith,
  PersonPhotoSchema,
  PersonSchema,
  TitlesPageSchema,
} from '@salon/core/schemas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REQUESTS_PER_MINUTE } from '../../limits.ts';
import { ask, limitOf } from '../../test-support.ts';
import { asFormat1, category, item, searchFor } from '../search-index/index.test-support.ts';
import { indexFileOf } from '../search-index/index-file.ts';
import { GAP_MS } from '../tmdb/client.ts';
import {
  mockTmdb,
  type Invented,
  type InventedPerson,
  type MockServer,
} from '../tmdb/tmdb.test-support.ts';
import { PHOTOS_PER_MINUTE } from './module.ts';
import { photoOf, putTitles, startWithPeople, type WithPeople } from './people.test-support.ts';
import { MAX_PHOTO_BYTES } from './photo-client.ts';

vi.setConfig({ testTimeout: 60_000 });
const SOON = { timeout: 10_000 };
const A = 'a'.repeat(32) as IndexId;
const B = 'b'.repeat(32) as IndexId;
const BUILT_AT = 1_798_000_000_000;

const PEOPLE: readonly InventedPerson[] = [
  { id: 11, name: 'Théo Marchelin', photo: '/aB3.jpg' },
  { id: 12, name: 'Ada Quill' },
  { id: 13, name: 'Ada Quill' },
];
const TITLES: readonly Invented[] = [
  {
    id: 101,
    original: 'Fog over Brumeval',
    cast: [
      [11, 'Brenn'],
      [12, 'Vale'],
    ],
  },
  { id: 102, original: 'Quince', cast: [[11], [13]] },
  { id: 103, original: 'Harbour', cast: [[11]] },
  { id: 104, original: 'Atlas', cast: [[11]] },
  { id: 105, original: 'Kettle', cast: [[11]] },
  { id: 106, original: 'Lantern' },
  { path: 'tv', id: 101, original: 'The Lantern House', cast: [[11, [['Brenn', 8]]]] },
];
const CATEGORIES = [category('movie', '1'), category('movie', '2'), category('movie', '3')];
const film = (id: number, name: string, list = '1', more: Partial<ItemSummary> = {}) =>
  item('movie', String(id), name, { categoryIds: [list], addedAt: id * 1_000, ...more });
/** The provider's own numbers, which have nothing to do with the film database's. */
const ITEMS = [
  film(1, 'Fog over Brumeval (2019)'),
  film(2, 'Quince (2024)', '2'),
  film(3, 'Harbour'),
  film(4, 'Atlas (2024)', '3'),
  film(5, 'Kettle (2021)', '1', { adult: true }),
  film(6, 'Lantern (2025)'),
  film(7, 'Ferry (2026)'),
  // A second copy of it, in another list.
  film(8, 'Fog over Brumeval (2019)', '2'),
  item('series', '9', 'The Lantern House (2020)', { categoryIds: ['1'] }),
];
const FILM_OF: Readonly<Record<string, number>> = {
  ...{ '1': 101, '2': 102, '3': 103, '4': 104, '5': 105, '6': 106, '8': 101, '9': 101 },
};

let folder: string;
let server: MockServer;
let answer: RequestListener;
/** Of the image server. Undefined: one of 9 KB. */
let photo: RequestListener | undefined;
let clock: WithPeople['clock'];
let test: WithPeople;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'salon-people-'));
  photo = undefined;
  const say = mockTmdb(TITLES, PEOPLE);
  answer = (req, res) => {
    const { status, body } = say(req.url ?? '');
    res.writeHead(status).end(JSON.stringify(body));
  };
});
afterEach(async () => {
  await test.close();
  rmSync(folder, { recursive: true, force: true });
});

/** The index of an account, as its last build left it, and sorted unless a test says otherwise. */
async function put({
  indexId = A,
  items = ITEMS,
  categories = CATEGORIES,
  isSorted = true,
} = {}): Promise<void> {
  const filmOf = isSorted ? FILM_OF : undefined;
  await putTitles(folder, { indexId, items, categories, builtAt: BUILT_AT, filmOf });
}
async function start(isOn = true): Promise<void> {
  const now: RequestListener = (req, res) => {
    answer(req, res);
  };
  test = await startWithPeople(folder, now, { isOn, ...(photo && { photo }) });
  ({ server, clock } = test);
}

const post = (path: string, payload: object, indexId = A) => {
  // The next request to the film database may leave at once.
  clock.pass(GAP_MS);
  return ask(test.app, {
    ...{ method: 'POST', url: `/api/v1/index/${indexId}/${path}`, payload },
    headers: { 'content-type': 'application/json' },
  });
};
const get = (url: string) => {
  clock.pass(GAP_MS);
  return ask(test.app, { url: `/api/v1/${url}` });
};

async function castOf(itemId: string, kind: SmartKind = 'movie'): Promise<Cast> {
  const said = await post('cast', { kind, itemId });
  if (said.statusCode !== 200) throw new Error(`${said.statusCode} ${said.body}`);
  expect(parseWith(CastSchema, said.json())).toMatchObject({ ok: true });
  return said.json<Cast>();
}
/** Who it is here, by the title that they play in and their place there. */
async function idOf(itemId: string, at = 0): Promise<PersonId> {
  const { people } = await castOf(itemId);
  return (people[at] as Cast['people'][number]).person;
}
const withPerson = (person: PersonId, more: Partial<TitlesRequest> = {}): TitlesRequest => ({
  ...{ kind: 'movie', where: { person }, excludeCategoryIds: [], includeAdultItems: false },
  ...{ order: 'year', offset: 0, limit: 100, ...more },
});
async function titlesOf(person: PersonId, more: Partial<TitlesRequest> = {}): Promise<TitlesPage> {
  const said = await post('titles', withPerson(person, more));
  if (said.statusCode !== 200) throw new Error(`${said.statusCode} ${said.body}`);
  expect(parseWith(TitlesPageSchema, said.json())).toMatchObject({ ok: true });
  return said.json<TitlesPage>();
}
const idsOf = ({ items }: TitlesPage) => items.map(({ id }) => id);

describe('A2 who plays in a title of an index', () => {
  it('a film’s and a series’, each by its own number of the film database', async () => {
    await put();
    await start();
    const { people, ...more } = await castOf('1');
    expect(people.map(({ name, role, hasPhoto }) => [name, role, hasPhoto])).toEqual([
      ['Théo Marchelin', 'Brenn', true],
      ['Ada Quill', 'Vale', false],
    ]);
    expect(more).toEqual({});
    expect((await castOf('9', 'series')).people).toMatchObject([{ name: 'Théo Marchelin' }]);
    expect(server.asked.map((one) => one.split('?')[0])).toEqual([
      'GET /3/movie/101/credits',
      'GET /3/tv/101/aggregate_credits',
    ]);
  });

  it('a title that nobody is sure of has none, one that isn’t there neither: nothing is asked', async () => {
    await put();
    await start();
    for (const id of ['7', '99', 'x']) expect(await castOf(id)).toEqual({ people: [] });
    expect(server.asked).toEqual([]);
  });

  it('before the first stretch has been through the index nobody can tell, and it says so', async () => {
    await put({ isSorted: false });
    await start();
    expect(await castOf('1')).toEqual({ people: [], isSorted: false });
    expect(server.asked).toEqual([]);
  });

  it('404 without an index, and for a file of the first format', async () => {
    await put();
    asFormat1(indexFileOf(folder, A));
    await start();
    const body = { kind: 'movie', itemId: '1' };
    for (const indexId of [A, B, 'x' as IndexId]) {
      const said = await post('cast', body, indexId);
      expect([said.statusCode, said.json()]).toEqual([404, { error: 'not-found' }]);
    }
  });

  it('400 for what isn’t a question about one title', async () => {
    await put();
    await start();
    const kind = 'movie';
    for (const body of [{}, { kind }, { kind: 'live', itemId: '1' }, { kind, itemId: 1 }]) {
      expect((await post('cast', body)).statusCode).toBe(400);
    }
  });
});

describe('A7 who somebody is', () => {
  it('the name, and whether there is a photo', async () => {
    await put();
    await start();
    const said = await get(`people/${await idOf('1')}`);
    expect(said.json<Person>()).toEqual({ name: 'Théo Marchelin', hasPhoto: true });
    expect(parseWith(PersonSchema, said.json())).toMatchObject({ ok: true });
    expect(said.headers['cache-control']).toBe('no-store');
  });

  it('404 for an ID that nobody here gave, and for what isn’t one', async () => {
    await put();
    await start();
    for (const person of ['0123456789abcdef'.repeat(2), '11', 'x%20y']) {
      const said = await get(`people/${person}`);
      expect([said.statusCode, said.json()]).toEqual([404, { error: 'not-found' }]);
    }
    expect(server.asked).toEqual([]);
  });
});

describe('A5 their photo', () => {
  it('in two sizes, in base64, and no browser keeps it', async () => {
    await put();
    await start();
    const person = await idOf('1');
    const said = await get(`people/${person}/photo?size=row`);
    const photo = parseWith(PersonPhotoSchema, said.json());
    if (!photo.ok) throw new Error('no photo');
    const bytes = Buffer.from(photo.value.data, 'base64');
    expect([bytes.byteLength, bytes.toString('hex', 0, 3)]).toEqual([9_000, 'ffd8ff']);
    expect(said.headers['cache-control']).toBe('no-store');
    expect((await get(`people/${person}/photo?size=window`)).statusCode).toBe(200);
    expect(test.photos.asked).toEqual(['GET /t/p/w185/aB3.jpg', 'GET /t/p/h632/aB3.jpg']);
  });

  it('the largest one there may be is within what the device takes', async () => {
    await put();
    photo = (_req, res) => void res.end(photoOf(MAX_PHOTO_BYTES));
    await start();
    const said = await get(`people/${await idOf('1')}/photo?size=window`);
    expect(said.statusCode).toBe(200);
    // `PHOTO.maxBytes` of core/app/companion.
    expect(said.rawPayload.byteLength).toBeLessThan(1024 * 1024);
  });

  it('404 without one and for nobody, 400 for another size: no address is asked', async () => {
    await put();
    await start();
    const without = await idOf('1', 1);
    for (const person of [without, '0123456789abcdef'.repeat(2), 'x']) {
      const said = await get(`people/${person}/photo?size=row`);
      expect([said.statusCode, said.json()]).toEqual([404, { error: 'not-found' }]);
    }
    const person = await idOf('1');
    for (const query of ['', '?size=w500', '?size=original', '?size=row&size=window']) {
      expect((await get(`people/${person}/photo${query}`)).statusCode).toBe(400);
    }
    expect(test.photos.asked).toEqual([]);
  });

  it('503 while the image server is silent, and the limit of a device is the photos’ own', async () => {
    await put();
    photo = (_req, res) => void res.writeHead(500).end();
    await start();
    const person = await idOf('1');
    const said = await get(`people/${person}/photo?size=row`);
    expect([said.statusCode, said.json()]).toEqual([503, { error: 'film-database' }]);
    expect(limitOf(said)).toEqual([PHOTOS_PER_MINUTE, PHOTOS_PER_MINUTE - 1]);
    expect(limitOf(await get(`people/${person}`))[0]).toBe(REQUESTS_PER_MINUTE);
  });
});

describe('A6 the titles with somebody', () => {
  it('the newest year first, then the newest added, and without a year at the end', async () => {
    await put();
    await start();
    const page = await titlesOf(await idOf('1'));
    expect([idsOf(page), page.scores, page.total]).toEqual([
      ['4', '2', '8', '1', '3'],
      [2024, 2024, 2019, 2019, 0],
      5,
    ]);
    expect(page).not.toHaveProperty('isSorted');
  });

  it('a page at a time, and each has the same total', async () => {
    await put();
    await start();
    const person = await idOf('1');
    const pages = [0, 2, 4].map((offset) => () => titlesOf(person, { offset, limit: 2 }));
    const ids: string[][] = [];
    for (const page of pages) {
      const one = await page();
      expect(one.total).toBe(5);
      ids.push(idsOf(one));
    }
    expect(ids).toEqual([['4', '2'], ['8', '1'], ['3']]);
    // What they play in is asked once.
    expect(server.asked.filter((one) => one.includes('/person/'))).toHaveLength(1);
  });

  it('series apart from films that have the same number', async () => {
    await put();
    await start();
    const person = await idOf('1');
    expect(idsOf(await titlesOf(person, { kind: 'series' }))).toEqual(['9']);
  });

  it('not those of a hidden list, and an adult one only where the profile has them', async () => {
    await put();
    await start();
    const person = await idOf('1');
    expect(idsOf(await titlesOf(person, { excludeCategoryIds: ['3', '2'] }))).toEqual(['1', '3']);
    const all = await titlesOf(person, { includeAdultItems: true });
    expect(idsOf(all)).toEqual(['4', '2', '5', '8', '1', '3']);
  });

  it('with another condition beside it, and in the order of every other page without `order`', async () => {
    await put();
    await start();
    const person = await idOf('1');
    const where = { person, yearFrom: 2020 };
    expect(idsOf(await titlesOf(person, { where }))).toEqual(['4', '2']);
    // JSON leaves it out.
    const plain = { ...withPerson(person), order: undefined };
    const added = (await post('titles', plain)).json<TitlesPage>();
    expect([idsOf(added), added.scores]).toEqual([['8', '4', '3', '2', '1'], undefined]);
  });

  it('two people of one name each have their own', async () => {
    await put();
    await start();
    const [one, other] = [await idOf('1', 1), await idOf('2', 1)];
    expect(one).not.toBe(other);
    expect(idsOf(await titlesOf(one))).toEqual(['8', '1']);
    expect(idsOf(await titlesOf(other))).toEqual(['2']);
  });

  it('nobody can tell before the first stretch: an empty page that says so', async () => {
    await put();
    await put({ indexId: B, isSorted: false });
    await start();
    const said = await post('titles', withPerson(await idOf('1')), B);
    expect(said.json()).toEqual({ items: [], total: 0, builtAt: BUILT_AT, isSorted: false });
  });

  it('somebody whom the film database has no more has no title, and is nobody: 404 by name alone', async () => {
    await put();
    await start();
    const person = await idOf('1');
    answer = (_req, res) => void res.writeHead(404).end('{}');
    expect(await titlesOf(person)).toEqual({ items: [], total: 0, builtAt: BUILT_AT, scores: [] });
    expect((await get(`people/${person}`)).statusCode).toBe(404);
  });

  it('400 for an ID that nobody here gave, and 404 for an index that isn’t there', async () => {
    await put();
    await start();
    const guessed = '0123456789abcdef'.repeat(2) as PersonId;
    const said = await post('titles', withPerson(guessed));
    expect([said.statusCode, said.json()]).toEqual([
      400,
      { error: 'invalid-body', fields: ['where.person'] },
    ]);
    expect(server.asked).toEqual([]);
    const person = await idOf('1');
    for (const indexId of [B, 'x' as IndexId]) {
      expect((await post('titles', withPerson(person), indexId)).statusCode).toBe(404);
    }
  });
});

describe('when the film database doesn’t answer', () => {
  it('503 for whatever asks about somebody, with how long to wait when it says so, and never an empty answer', async () => {
    await put();
    await start();
    const person = await idOf('1');
    answer = (_req, res) => void res.writeHead(500).end();
    const all = [
      () => post('cast', { kind: 'movie', itemId: '2' }),
      () => post('titles', withPerson(person)),
      // It is asked before the index is: this one isn't there.
      () => post('titles', withPerson(person), B),
      () => get(`people/${person}`),
    ];
    for (const one of all) {
      const said = await one();
      expect([said.statusCode, said.json()]).toEqual([503, { error: 'film-database' }]);
      expect(said.headers).not.toHaveProperty('retry-after');
    }
    answer = (_req, res) => void res.writeHead(429, { 'Retry-After': '30' }).end();
    for (const one of all) expect((await one()).headers['retry-after']).toMatch(/^(30|29)$/);
  });

  it('a slow one holds neither a search nor another page of the same index', async () => {
    await put();
    await start();
    const person = await idOf('1');
    let isAnswered = false;
    answer = () => undefined;
    const slow = post('titles', withPerson(person)).then((said) => {
      isAnswered = true;
      return said;
    });
    await vi.waitFor(() => expect(server.asked).toHaveLength(2), SOON);
    expect((await post('search', searchFor('quince'))).statusCode).toBe(200);
    expect((await castOf('7')).people).toEqual([]);
    expect(isAnswered).toBe(false);
    clock.pass(10_000);
    expect((await slow).statusCode).toBe(503);
  });

  it('without a key the capabilities say no, an ID still reads back, and nothing is asked', async () => {
    await put();
    await start();
    const person = await idOf('1');
    const features = async () =>
      (await get('capabilities')).json<{ features: Record<string, boolean> }>().features;
    expect(await features()).toMatchObject({ people: true, titles: true });
    await test.close();
    await start(false);
    expect(await features()).toMatchObject({ people: false, titles: true });
    expect((await post('titles', withPerson(person))).statusCode).toBe(503);
    expect((await post('cast', { kind: 'movie', itemId: '1' })).statusCode).toBe(503);
    expect(server.asked).toEqual([]);
  });
});

it('the log says neither whom, nor what, nor the film database’s numbers', async () => {
  await put();
  await start();
  const person = await idOf('1');
  await titlesOf(person);
  await get(`people/${person}`);
  await get(`people/${person}/photo?size=row`);
  // Without the two that a clock writes: 101 is in some of their digits now and then.
  const all = test.lines
    .map((line) =>
      JSON.stringify({ ...(JSON.parse(line) as object), time: undefined, ms: undefined }),
    )
    .join('\n');
  for (const word of [person, 'Marchelin', 'Brumeval', '101', 'credits', 'aB3', 'size=', A]) {
    expect(all).not.toContain(word);
  }
  expect(test.requests().map(({ route }) => route)).toEqual([
    '/api/v1/index/:indexId/cast',
    '/api/v1/index/:indexId/titles',
    '/api/v1/people/:person',
    '/api/v1/people/:person/photo',
  ]);
});
