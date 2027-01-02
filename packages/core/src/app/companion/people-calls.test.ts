// The actors' calls (US-75; ADR-0024 §9.2): what goes to the companion, and what an answer means. A
// transport the test answers, and people that don't exist.
import { describe, expect, it } from 'vitest';
import {
  fail,
  parseIndexId,
  parsePersonId,
  type IndexId,
  type PersonId,
} from '../../domain/index.ts';
import type { HttpRequest, HttpResponse } from '../../ports/index.ts';
import { createPeopleCalls, type PeopleCalls } from './people-calls.ts';

const INDEX = parseIndexId('0123456789abcdef0123456789abcdef') as IndexId;
const PERSON = parsePersonId('fedcba9876543210fedcba9876543210') as PersonId;
const CAST = {
  people: [{ person: PERSON, name: 'Théo Marchelin', role: 'Brenn (voice)', hasPhoto: true }],
};
const SOMEBODY = { name: 'Théo Marchelin', hasPhoto: true };
const PHOTO = { type: 'image/jpeg', data: 'cGhvdG8=' };

function setup(status: number, body: unknown, more: Partial<HttpResponse> = {}) {
  const requests: HttpRequest[] = [];
  const text = (): Promise<string> => Promise.resolve(JSON.stringify(body));
  const calls = createPeopleCalls({
    baseUrl: '/api/v1/',
    http: {
      send(request) {
        requests.push(request);
        return Promise.resolve({ status, finalUrl: 'http://192.0.2.10', text, ...more });
      },
    },
  });
  return { calls, requests };
}

const guards = {
  timeoutMs: 12_000,
  maxBytes: 64 * 1_024,
  priority: 'user',
  retry: 'never',
  op: 'search',
};
const CALLS: readonly [string, unknown, (calls: PeopleCalls) => Promise<unknown>][] = [
  ['cast', CAST, (calls) => calls.cast(INDEX, { kind: 'movie', itemId: '41' })],
  ['person', SOMEBODY, (calls) => calls.person(PERSON)],
  ['photo', PHOTO, (calls) => calls.photo(PERSON, 'row')],
];

describe('what is sent, once', () => {
  it('who plays in a title: a question to its index', async () => {
    const { calls, requests } = setup(200, CAST);
    const { signal } = new AbortController();
    const request = { kind: 'series', itemId: '41' } as const;
    await expect(calls.cast(INDEX, request, signal)).resolves.toEqual(CAST);
    expect(requests).toEqual([
      {
        url: `/api/v1/index/${INDEX}/cast`,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        endpoint: 'people-cast',
        signal,
        ...guards,
      },
    ]);
  });

  it('who somebody is, by the ID alone', async () => {
    const { calls, requests } = setup(200, SOMEBODY);
    await expect(calls.person(PERSON)).resolves.toEqual(SOMEBODY);
    expect(requests).toEqual([
      { url: `/api/v1/people/${PERSON}`, method: 'GET', endpoint: 'people-person', ...guards },
    ]);
  });

  it('their photo, in one of two sizes', async () => {
    const { calls, requests } = setup(200, PHOTO);
    await expect(calls.photo(PERSON, 'window')).resolves.toEqual(PHOTO);
    expect(requests).toEqual([
      {
        url: `/api/v1/people/${PERSON}/photo?size=window`,
        method: 'GET',
        endpoint: 'people-photo',
        ...guards,
        maxBytes: 1_024 * 1_024,
      },
    ]);
  });
});

describe.each(CALLS)('what an answer to %s means', (_, body, call) => {
  it('each refusal keeps its number: the film database’s 503 is no 404', async () => {
    for (const status of [400, 404, 429, 502, 503]) {
      await expect(call(setup(status, { error: 'x' }).calls)).rejects.toHaveProperty('error', {
        code: 'COMPANION_UNAVAILABLE',
        op: 'search',
        httpStatus: status,
      });
    }
  });

  it('the film database wants a pause, and says how long', async () => {
    const limited = setup(503, { error: 'film-database' }, { retryAfterMs: 9_000 });
    await expect(call(limited.calls)).rejects.toMatchObject({
      error: { httpStatus: 503, retryAfterMs: 9_000 },
    });
  });

  it('a wrong answer names the fields and never what they hold', async () => {
    const wrong = { people: [{ person: 'USER', name: 1 }], name: 7, type: 'USER', data: 'USER;' };
    const failure: unknown = await call(setup(200, wrong).calls).catch((caught: unknown) => caught);
    expect(failure).toMatchObject({ error: { code: 'COMPANION_UNAVAILABLE', httpStatus: 200 } });
    expect(JSON.stringify(failure)).not.toMatch(/USER/);
    await expect(call(setup(200, body).calls)).resolves.toEqual(body);
  });

  it('no answer is the home server’s, and a device that is offline says so', async () => {
    const silent = (code: 'PROVIDER_UNREACHABLE' | 'DEVICE_OFFLINE') =>
      createPeopleCalls({
        baseUrl: '/api/v1',
        http: { send: () => Promise.reject(fail(code, 'search')) },
      });
    await expect(call(silent('PROVIDER_UNREACHABLE'))).rejects.toHaveProperty('error', {
      code: 'COMPANION_UNAVAILABLE',
      op: 'search',
    });
    await expect(call(silent('DEVICE_OFFLINE'))).rejects.toMatchObject({
      error: { code: 'DEVICE_OFFLINE' },
    });
  });
});
