// The contract of the actors (US-75; ADR-0024 §9.2) as this companion keeps it: the tests of
// packages/core/src/app/salon/people.spec.test.ts, by the same names and over the same titles, which
// that one asks of the mock. Here the device's own client asks the real routes, over index files and a
// film database on loopback. Every title and every person is invented.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { RequestListener } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createIndexCalls, createPeopleCalls } from '@salon/core/app';
import { toAppError, type IndexId, type PersonId } from '@salon/core/domain';
import type { HttpTransport, TitlesPage, TitlesRequest } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ask } from '../../test-support.ts';
import { category, item } from '../search-index/index.test-support.ts';
import { GAP_MS } from '../tmdb/client.ts';
import { mockTmdb, type Invented, type InventedPerson } from '../tmdb/tmdb.test-support.ts';
import { photoOf, putTitles, startWithPeople, type WithPeople } from './people.test-support.ts';

const [MARCHELIN, NAMESAKE, SAMIR, STRANGER, GONE] = [1, 2, 3, 4, 5];
const PEOPLE: readonly InventedPerson[] = [
  { id: MARCHELIN, name: 'Théo Marchelin', photo: '/aB3.jpg' },
  { id: NAMESAKE, name: 'Théo Marchelin' },
  { id: SAMIR, name: 'سمير الورداني', photo: '/cD4.jpg' },
  { id: STRANGER, name: 'Nobody Here' },
  { id: GONE, name: 'Somebody Else' },
];
const movie = (id: number, name: string, list = '1', adult = false) =>
  item('movie', String(id), name, { categoryIds: [list], addedAt: id * 1_000, adult });

/** The film database's numbers of both accounts' titles: `Lantern` is in each. */
const ONE = {
  items: [
    movie(1, 'Lantern (2019)'),
    movie(2, 'Harbour (2026)'),
    movie(3, 'Quince'),
    movie(4, 'Umbrella (2024)'),
    movie(5, 'Kettle (2025)'),
    movie(6, 'Thimble (2025)', '1', true),
    movie(7, 'Cloud (2023)', '2'),
  ],
  filmOf: { '1': 11, '2': 12, '3': 13, '4': 14, '5': 15, '6': 16, '7': 17 },
};
const TWO = {
  items: [movie(1, 'Jasmine (2021)'), movie(2, 'Lantern (2019)')],
  filmOf: { '1': 18, '2': 11 },
};
const TITLES: readonly Invented[] = [
  { id: 11, original: 'Lantern', cast: [[MARCHELIN, 'Le capitaine Brenn'], [SAMIR]] },
  { id: 12, original: 'Harbour', cast: [[MARCHELIN]] },
  { id: 13, original: 'Quince', cast: [[MARCHELIN, 'Self']] },
  { id: 14, original: 'Umbrella', cast: [[NAMESAKE]] },
  { id: 15, original: 'Kettle' },
  { id: 16, original: 'Thimble', cast: [[MARCHELIN]] },
  { id: 17, original: 'Cloud', cast: [[MARCHELIN]] },
  { id: 18, original: 'Jasmine', cast: [[SAMIR], [MARCHELIN]] },
  // In no account: where the IDs of the last two come from.
  { id: 19, original: 'Elsewhere', cast: [[STRANGER], [GONE]] },
];

let folder: string;
let test: WithPeople | undefined;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'salon-people-spec-'));
});
afterEach(async () => {
  await test?.close();
  rmSync(folder, { recursive: true, force: true });
});

const indexIdOf = (n: number) => String(n).repeat(32) as IndexId;
const filmsWith = (person: PersonId, more: Partial<TitlesRequest> = {}): TitlesRequest => ({
  kind: 'movie',
  where: { person },
  order: 'year',
  excludeCategoryIds: [],
  includeAdultItems: false,
  offset: 0,
  limit: 100,
  ...more,
});

async function setup(sorted: readonly number[] = [1, 2]) {
  for (const [at, { items, filmOf }] of [ONE, TWO].entries()) {
    const n = at + 1;
    await putTitles(folder, {
      ...{ indexId: indexIdOf(n), items, builtAt: 1_798_000_000_000 },
      categories: [category('movie', '1'), category('movie', '2')],
      filmOf: sorted.includes(n) ? filmOf : undefined,
    });
  }
  // A third one, for the IDs of those who are in no title of the two.
  await putTitles(folder, {
    ...{ indexId: indexIdOf(3), items: [movie(1, 'Elsewhere (2020)')], builtAt: 1 },
    ...{ categories: [], filmOf: { '1': 19 } },
  });
  const say = mockTmdb(TITLES, PEOPLE);
  const answer = { isDatabaseSilent: false, isGone: false };
  const films: RequestListener = (req, res) => {
    const url = req.url ?? '';
    if (answer.isDatabaseSilent) return void res.writeHead(500).end();
    const isGone = answer.isGone && url.startsWith(`/3/person/${String(GONE)}?`);
    const { status, body } = isGone ? { status: 404, body: {} } : say(url);
    res.writeHead(status).end(JSON.stringify(body));
  };
  const photo: RequestListener = (_req, res) =>
    void (answer.isDatabaseSilent ? res.writeHead(500).end() : res.end(photoOf(9_000)));
  const running = await startWithPeople(folder, films, { photo });
  test = running;
  const http: Pick<HttpTransport, 'send'> = {
    async send({ url, method = 'GET', headers = {}, body }) {
      // The next request to the film database may leave at once.
      running.clock.pass(GAP_MS);
      const payload = body === undefined ? {} : { payload: body };
      const said = await ask(running.app, { url, method, headers: { ...headers }, ...payload });
      const text = () => Promise.resolve(said.payload);
      return { status: said.statusCode, finalUrl: url, text };
    },
  };
  const deps = { http, baseUrl: '/api/v1' };
  const people = createPeopleCalls(deps);
  const index = createIndexCalls(deps);
  const cast = (n: number, itemId: string) => people.cast(indexIdOf(n), { kind: 'movie', itemId });
  const idIn = async (n: number, itemId: string, at: number): Promise<PersonId> => {
    const its = (await cast(n, itemId)).people[at];
    if (its === undefined) throw new Error('nobody there');
    return its.person;
  };
  const statusOf = async (asked: Promise<unknown>): Promise<number | undefined> => {
    try {
      await asked;
      return 200;
    } catch (caught) {
      return toAppError(caught, 'search').httpStatus;
    }
  };
  return {
    ...{ answer, people, cast, statusOf },
    titles: (n: number, request: TitlesRequest) => index.titles(indexIdOf(n), request),
    marchelin: () => idIn(1, '1', 0),
    namesake: () => idIn(1, '4', 0),
    samir: () => idIn(1, '1', 1),
    stranger: () => idIn(3, '1', 0),
    gone: () => idIn(3, '1', 1),
  };
}
const titlesOf = ({ items }: TitlesPage) => items.map(({ title }) => title);

describe('who plays in a title', () => {
  it('has each person with an ID, a name as it is written, and the role when there is one', async () => {
    const { cast, marchelin, samir } = await setup();
    const [person, other] = [await marchelin(), await samir()];
    expect(await cast(1, '1')).toEqual({
      people: [
        { person, name: 'Théo Marchelin', hasPhoto: true, role: 'Le capitaine Brenn' },
        { person: other, name: 'سمير الورداني', hasPhoto: true },
      ],
    });
  });

  it('tells "nobody" from "nobody can tell yet"', async () => {
    const { cast } = await setup([1]);
    expect(await cast(1, '5')).toEqual({ people: [] });
    expect(await cast(2, '1')).toEqual({ people: [], isSorted: false });
  });
});

describe('the titles with somebody', () => {
  it('are the newest first, one without a year last, without what the household hides', async () => {
    const { titles, marchelin } = await setup();
    const hidden = filmsWith(await marchelin(), { excludeCategoryIds: ['2'] });
    const page = await titles(1, hidden);
    expect(titlesOf(page)).toEqual(['Harbour', 'Lantern', 'Quince']);
    expect(page).toMatchObject({ total: 3, scores: [2026, 2019, 0] });
    expect(page.isSorted).toBeUndefined();
  });

  it('are another person’s when the name is the same', async () => {
    const { titles, namesake } = await setup();
    expect(titlesOf(await titles(1, filmsWith(await namesake())))).toEqual(['Umbrella']);
  });

  it('of two accounts go into one order by their years', async () => {
    const { titles, marchelin } = await setup();
    const request = filmsWith(await marchelin(), { limit: 2 });
    const pages = await Promise.all([1, 2].map((n) => titles(n, request)));
    const all = pages.flatMap(({ items, scores = [] }) =>
      items.map(({ title }, at) => [title, scores[at] ?? 0] as const),
    );
    expect(all.sort(([, a], [, b]) => b - a)).toEqual([
      ...[['Harbour', 2026] as const, ['Cloud', 2023] as const],
      ...[['Jasmine', 2021] as const, ['Lantern', 2019] as const],
    ]);
  });

  it('tells "none here" from "nobody can tell yet"', async () => {
    const { titles, stranger, marchelin } = await setup([1]);
    const none = await titles(1, filmsWith(await stranger()));
    expect([none.total, none.isSorted]).toEqual([0, undefined]);
    const unsaid = await titles(2, filmsWith(await marchelin()));
    expect([unsaid.items, unsaid.total, unsaid.isSorted]).toEqual([[], 0, false]);
  });
});

describe('what an error is about', () => {
  it('the film database is silent: 503 wherever somebody is asked about, and never an empty answer', async () => {
    const s = await setup();
    const person = await s.marchelin();
    s.answer.isDatabaseSilent = true;
    expect(await s.statusOf(s.cast(1, '2'))).toBe(503);
    expect(await s.statusOf(s.people.person(person))).toBe(503);
    expect(await s.statusOf(s.people.photo(person, 'row'))).toBe(503);
    expect(await s.statusOf(s.titles(1, filmsWith(person)))).toBe(503);
    // The other questions don't need it.
    expect(await s.statusOf(s.titles(1, filmsWith(person, { where: {} })))).toBe(200);
  });

  it('an ID that the home server never gave: 404, but 400 in a question of titles, where a 404 is "no such index"', async () => {
    const s = await setup();
    const nobody = 'f'.repeat(32) as PersonId;
    expect(await s.statusOf(s.people.person(nobody))).toBe(404);
    expect(await s.statusOf(s.people.photo(nobody, 'window'))).toBe(404);
    expect(await s.statusOf(s.titles(1, filmsWith(nobody)))).toBe(400);
  });

  it('somebody whom the film database has no more: 404, and no title has them', async () => {
    const s = await setup();
    const person = await s.gone();
    s.answer.isGone = true;
    expect(await s.statusOf(s.people.person(person))).toBe(404);
    const page = await s.titles(1, filmsWith(person));
    expect(page).toMatchObject({ items: [], total: 0, scores: [] });
    // Which isn't "nobody can tell yet".
    expect(page.isSorted).toBeUndefined();
  });

  it('somebody without a photo: 404, as their name says already', async () => {
    const s = await setup();
    const [known, without] = [await s.samir(), await s.namesake()];
    expect(await s.people.person(without)).toMatchObject({ hasPhoto: false });
    expect(await s.statusOf(s.people.photo(without, 'row'))).toBe(404);
    expect(await s.people.photo(known, 'row')).toMatchObject({ type: 'image/jpeg' });
  });
});

it('the two files have the same tests', () => {
  const namesIn = (url: URL) =>
    readFileSync(url, 'utf8')
      .split('\n')
      .flatMap((line) => /^ {2}it\((.*), async \(\) => \{$/.exec(line)?.[1] ?? []);
  const core = '../../../../../packages/core/src/app/salon/people.spec.test.ts';
  const theirs = namesIn(new URL(core, import.meta.url));
  expect(theirs).toHaveLength(10);
  expect(namesIn(new URL(import.meta.url))).toEqual(theirs);
});
