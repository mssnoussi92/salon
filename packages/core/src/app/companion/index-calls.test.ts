// The index's calls (CORE-01e; ADR-0011 §1; 03 §6.2): what goes to the companion, and what each
// answer means. A transport the test answers: the routes are CMP-03a's. Placeholders only (rule 2).
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  fail,
  parseIndexId,
  parsePersonId,
  type IndexId,
  type PersonId,
} from '../../domain/index.ts';
import type {
  CompanionClient,
  HttpRequest,
  HttpResponse,
  SearchRequest,
  SearchResults,
  Shelves,
  ShelvesRequest,
  TitlesPage,
  TitlesRequest,
} from '../../ports/index.ts';
import { createIndexCalls, type IndexCalls, type IndexCallsDeps } from './index-calls.ts';

const INDEX = parseIndexId('0123456789abcdef0123456789abcdef') as IndexId;
const SOURCE = {
  type: 'xtream',
  config: { baseUrl: 'http://provider.example:8080' },
  secrets: { username: 'USER', password: 'PASS' },
} as const;
const REQUEST: SearchRequest = {
  q: 'quill',
  kinds: ['live', 'movie'],
  excludeCategoryIds: { movie: ['7'] },
  includeAdultItems: false,
  limitPerKind: 50,
};
const FOUND: SearchResults = {
  scope: 'full',
  groups: {
    movie: [
      {
        kind: 'movie',
        id: '1',
        name: 'Quill',
        title: 'Quill',
        categoryIds: ['8'],
        langTags: ['fr'],
        rank: 1,
      },
    ],
  },
};
const FILTER: TitlesRequest = {
  kind: 'movie',
  where: { ratingMin: 8, languages: ['fr'] },
  excludeCategoryIds: ['7'],
  includeAdultItems: false,
  offset: 100,
  limit: 100,
};
const PAGE: TitlesPage = {
  items: [
    { kind: 'movie', id: '1', name: 'Quill', title: 'Quill', categoryIds: ['8'], langTags: ['fr'] },
  ],
  total: 101,
  builtAt: 1_700_000_000_000,
};
const RAIL: ShelvesRequest = {
  kind: 'movie',
  where: { languages: ['fr'] },
  excludeCategoryIds: ['7'],
  includeAdultItems: false,
};
const SHELVES: Shelves = {
  isSorted: true,
  builtAt: 1_700_000_000_000,
  shelves: [
    { origin: 'ar', years: { '2026': 12 }, scored: 3 },
    { origin: 'ar', region: 'tunisia', years: { '2026': 2 } },
  ],
  languages: { ar: 12 },
};
const BUILDING = { indexId: INDEX, state: 'building', step: 'categories' } as const;

function answer(
  status: number,
  body: unknown = '',
  extra: Partial<HttpResponse> = {},
): HttpResponse {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return { status, finalUrl: 'http://192.0.2.10', text: () => Promise.resolve(text), ...extra };
}

function setup(given: HttpResponse | Error) {
  const requests: HttpRequest[] = [];
  const http: IndexCallsDeps['http'] = {
    send(request) {
      requests.push(request);
      return given instanceof Error ? Promise.reject(given) : Promise.resolve(given);
    },
  };
  return { calls: createIndexCalls({ http, baseUrl: '/api/v1/' }), requests };
}

const CALLS: readonly [string, (calls: IndexCalls) => Promise<unknown>][] = [
  ['ensure', (calls) => calls.ensure(SOURCE)],
  ['status', (calls) => calls.status(INDEX)],
  ['cancel', (calls) => calls.cancel(INDEX)],
  ['search', (calls) => calls.search(INDEX, REQUEST)],
  ['titles', (calls) => calls.titles(INDEX, FILTER)],
  ['shelves', (calls) => calls.shelves(INDEX, RAIL)],
];
const guards = {
  timeoutMs: 10_000,
  maxBytes: 16_000,
  priority: 'user',
  retry: 'never',
  op: 'search',
};
const json = { 'Content-Type': 'application/json' };

it('are the port’s, but `items`, the data worker’s', () => {
  expectTypeOf<IndexCalls>().toEqualTypeOf<Omit<CompanionClient['index'], 'items'>>();
});

describe('what is sent, once', () => {
  it('ensure posts the source and its login, and nothing else it was given', async () => {
    const { calls, requests } = setup(answer(202, BUILDING));
    const account = { ...SOURCE, nickname: 'Living room' };
    await expect(calls.ensure(account)).resolves.toEqual(BUILDING);
    expect(requests).toEqual([
      {
        url: '/api/v1/index/builds',
        method: 'POST',
        headers: json,
        body: JSON.stringify(SOURCE),
        endpoint: 'index-ensure',
        ...guards,
      },
    ]);
  });

  it('ensure says that nobody asked for it, only when it is told so (US-72)', async () => {
    const { calls, requests } = setup(answer(202, BUILDING));
    await calls.ensure({ ...SOURCE, onceADay: true });
    expect(requests[0]?.body).toBe(JSON.stringify({ ...SOURCE, onceADay: true }));
  });

  it('status is a bare GET of the index', async () => {
    const { calls, requests } = setup(answer(200, BUILDING));
    await expect(calls.status(INDEX)).resolves.toEqual(BUILDING);
    expect(requests).toEqual([
      {
        url: `/api/v1/index/${INDEX}`,
        method: 'GET',
        endpoint: 'index-status',
        ...guards,
      },
    ]);
  });

  it('cancel posts an empty JSON object to the build, and 204 is the end of it', async () => {
    const { calls, requests } = setup(answer(204));
    await expect(calls.cancel(INDEX)).resolves.toBeUndefined();
    expect(requests).toEqual([
      {
        url: `/api/v1/index/builds/${INDEX}/cancel`,
        method: 'POST',
        headers: json,
        body: '{}',
        endpoint: 'index-cancel',
        ...guards,
      },
    ]);
  });

  it('S21 search posts the question to one index, with 3 s and 256 KB for the answer', async () => {
    const { calls, requests } = setup(answer(200, FOUND));
    const { signal } = new AbortController();
    await expect(calls.search(INDEX, REQUEST, signal)).resolves.toEqual(FOUND);
    expect(requests).toEqual([
      {
        url: `/api/v1/index/${INDEX}/search`,
        method: 'POST',
        headers: json,
        body: JSON.stringify(REQUEST),
        endpoint: 'index-search',
        signal,
        ...guards,
        timeoutMs: 3_000,
        maxBytes: 256 * 1_024,
      },
    ]);
  });

  it('titles posts the filter to one index, guarded as a search', async () => {
    const { calls, requests } = setup(answer(200, PAGE));
    const { signal } = new AbortController();
    await expect(calls.titles(INDEX, FILTER, signal)).resolves.toEqual(PAGE);
    expect(requests).toEqual([
      {
        url: `/api/v1/index/${INDEX}/titles`,
        method: 'POST',
        headers: json,
        body: JSON.stringify(FILTER),
        endpoint: 'index-titles',
        signal,
        ...guards,
        timeoutMs: 3_000,
        maxBytes: 256 * 1_024,
      },
    ]);
  });
});

describe('what the rail of films and series asks (US-74)', () => {
  it('shelves posts one question to one index, guarded as a search', async () => {
    const { calls, requests } = setup(answer(200, SHELVES));
    const { signal } = new AbortController();
    await expect(calls.shelves(INDEX, RAIL, signal)).resolves.toEqual(SHELVES);
    expect(requests).toEqual([
      {
        url: `/api/v1/index/${INDEX}/shelves`,
        method: 'POST',
        headers: json,
        body: JSON.stringify(RAIL),
        endpoint: 'index-shelves',
        signal,
        ...guards,
        timeoutMs: 3_000,
        maxBytes: 256 * 1_024,
      },
    ]);
  });

  it('the best of a group goes as it is, and its scores come back', async () => {
    const top = { ...PAGE, scores: [812] };
    const { calls, requests } = setup(answer(200, top));
    const request: TitlesRequest = { ...FILTER, where: { origins: ['ar'] }, order: 'top' };
    await expect(calls.titles(INDEX, request)).resolves.toEqual(top);
    expect(JSON.parse(String(requests[0]?.body))).toEqual(request);
  });
});

describe('the titles with an actor (US-75)', () => {
  it('have the time that the film database has of the home server', async () => {
    const person = parsePersonId('fedcba9876543210fedcba9876543210') as PersonId;
    const { calls, requests } = setup(answer(200, { ...PAGE, scores: [2024] }));
    await calls.titles(INDEX, { ...FILTER, where: { person }, order: 'year' });
    await calls.titles(INDEX, { ...FILTER, order: 'year' });
    expect(requests.map(({ timeoutMs, maxBytes }) => [timeoutMs, maxBytes])).toEqual([
      [12_000, 256 * 1_024],
      [3_000, 256 * 1_024],
    ]);
    expect(JSON.parse(String(requests[0]?.body))).toMatchObject({
      where: { person },
      order: 'year',
    });
  });
});

describe('what Salon’s own categories ask (US-72)', () => {
  it('goes as it is, 1,000 categories too, and the genres counted come back', async () => {
    const genres = { comedy: 12, drama: 30 };
    const { calls, requests } = setup(answer(200, { ...PAGE, genres }));
    const request: TitlesRequest = {
      ...FILTER,
      where: null,
      alsoIn: Array.from({ length: 1_000 }, (_, at) => String(1_000_000 + at)),
      alsoMarkedAdult: true,
      unsaid: true,
      countGenres: true,
    };
    await expect(calls.titles(INDEX, request)).resolves.toEqual({ ...PAGE, genres });
    expect(JSON.parse(String(requests[0]?.body))).toEqual(request);
  });

  it('refused by a companion that can’t answer it: an error, and never a page', async () => {
    const refusal = answer(400, { error: 'invalid-body', fields: ['alsoIn'] });
    await expect(
      setup(refusal).calls.titles(INDEX, { ...FILTER, alsoIn: ['7'] }),
    ).rejects.toMatchObject({ error: { code: 'COMPANION_UNAVAILABLE', httpStatus: 400 } });
  });
});

describe('what an answer means', () => {
  it('a failed build is an answer, not a refusal: its error is in the status', async () => {
    const failed = { indexId: INDEX, state: 'failed', error: 'PROVIDER_DOWN', builtAt: 1 };
    await expect(setup(answer(200, failed)).calls.ensure(SOURCE)).resolves.toEqual(failed);
  });

  it('"later": another account’s build runs, and Retry-After says when to ask again', async () => {
    const busy = answer(503, { error: 'build-running' }, { retryAfterMs: 15_000 });
    await expect(setup(busy).calls.ensure(SOURCE)).rejects.toMatchObject({
      error: {
        code: 'COMPANION_UNAVAILABLE',
        op: 'search',
        httpStatus: 503,
        retryAfterMs: 15_000,
      },
    });
  });

  it('the server had its build of the day: 409, and how long that lasts (US-72)', async () => {
    const used = answer(409, { error: 'server-day-used' }, { retryAfterMs: 3_600_000 });
    await expect(setup(used).calls.ensure({ ...SOURCE, onceADay: true })).rejects.toHaveProperty(
      'error',
      {
        code: 'COMPANION_UNAVAILABLE',
        op: 'search',
        httpStatus: 409,
        retryAfterMs: 3_600_000,
      },
    );
  });

  describe.each(CALLS)('%s', (_, call) => {
    it.each([404, 429, 502])('rejects on %i with the status, and no "later"', async (status) => {
      const failure: unknown = await call(setup(answer(status, 'x')).calls).catch(
        (caught: unknown) => caught,
      );
      expect(failure).toHaveProperty('error', {
        code: 'COMPANION_UNAVAILABLE',
        op: 'search',
        httpStatus: status,
      });
    });

    it('says the companion isn’t there without an answer, never the provider', async () => {
      const silent = fail('PROVIDER_UNREACHABLE', 'search', { details: 'timeout' });
      await expect(call(setup(silent).calls)).rejects.toHaveProperty('error', {
        code: 'COMPANION_UNAVAILABLE',
        op: 'search',
        details: 'timeout',
      });
    });

    it('says the device is offline when it is', async () => {
      const { calls } = setup(fail('DEVICE_OFFLINE', 'search'));
      await expect(call(calls)).rejects.toMatchObject({ error: { code: 'DEVICE_OFFLINE' } });
    });
  });

  it.each([
    ['a page', '<html>', ''],
    ['another index’s shape', { ...BUILDING, indexId: 'USER', state: 'queued' }, 'indexId state'],
  ])('refuses %s, naming the fields and never a value', async (_, body, details) => {
    await expect(setup(answer(200, body)).calls.status(INDEX)).rejects.toHaveProperty('error', {
      code: 'COMPANION_UNAVAILABLE',
      op: 'search',
      httpStatus: 200,
      details,
    });
  });

  it('S21 refuses an answer that isn’t a search’s, naming the fields and never a value', async () => {
    const other = { scope: 'all', groups: { movie: [{ id: 'USER' }] } };
    const failure: unknown = await setup(answer(200, other))
      .calls.search(INDEX, REQUEST)
      .catch((caught: unknown) => caught);
    expect(failure).toMatchObject({ error: { code: 'COMPANION_UNAVAILABLE', httpStatus: 200 } });
    expect(JSON.stringify(failure)).toMatch(/scope/);
    expect(JSON.stringify(failure)).not.toMatch(/USER|quill/);
  });

  it('takes a page of more than 50 KB: a title too large for one is sent alone', async () => {
    const large = {
      ...PAGE,
      items: PAGE.items.map((one) => ({ ...one, name: 'Q'.repeat(60_000) })),
    };
    const page = await setup(answer(200, large)).calls.titles(INDEX, FILTER);
    expect(page.items[0]?.name).toHaveLength(60_000);
  });

  it('refuses an answer that isn’t a page of titles, naming the fields and never a value', async () => {
    const failure: unknown = await setup(answer(200, { ...PAGE, total: 'USER' }))
      .calls.titles(INDEX, FILTER)
      .catch((caught: unknown) => caught);
    expect(failure).toMatchObject({ error: { code: 'COMPANION_UNAVAILABLE', httpStatus: 200 } });
    expect(JSON.stringify(failure)).toMatch(/total/);
    expect(JSON.stringify(failure)).not.toMatch(/USER|Quill/);
  });

  it('refuses an answer that is cut', async () => {
    const cut = answer(200, '', {
      text: () => Promise.reject(fail('PROVIDER_UNREACHABLE', 'search')),
    });
    await expect(setup(cut).calls.status(INDEX)).rejects.toMatchObject({
      error: { code: 'COMPANION_UNAVAILABLE' },
    });
  });
});
