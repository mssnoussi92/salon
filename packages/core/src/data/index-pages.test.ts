// A refused category read from the companion's pages (CMP-05). Placeholders only. That the pages of
// a real index give the provider's own list is in the companion's module.test.ts.
import { describe, expect, it } from 'vitest';
import { fail, parseIndexId, parseSourceKey } from '../domain/index.ts';
import type { AppFailure, IndexId, ItemSummary, SourceKey } from '../domain/index.ts';
import { MB, type HttpRequest, type HttpResponse } from '../ports/index.ts';
import { films, item, RecordingLogger } from './catalogue.test-support.ts';
import { createIndexPages, type IndexPlace } from './index-pages.ts';

const INDEX_ID = parseIndexId('0123456789abcdef0123456789abcdef') as IndexId;
const PLACE: IndexPlace = { baseUrl: '/api/v1', indexId: INDEX_ID };
const SOURCE_KEY = parseSourceKey('xtream:http://provider.example:8080') as SourceKey;
const TV_LIMIT = 12 * MB;

interface Answer {
  readonly status?: number;
  readonly body: unknown;
}

/** A companion with one category, and how a test changes its answers. */
function companion(titles: readonly ItemSummary[]) {
  const requests: HttpRequest[] = [];
  const offsetOf = ({ url }: HttpRequest): number =>
    Number(new URL(url, 'http://salon').searchParams.get('offset'));
  const companion = {
    requests,
    offsets: () => requests.map(offsetOf),
    most: 0,
    answer: (offset: number): Answer | AppFailure => ({
      body: { items: titles.slice(offset, offset + 500), total: titles.length },
    }),
    async send(request: HttpRequest): Promise<HttpResponse> {
      requests.push(request);
      inFlight += 1;
      companion.most = Math.max(companion.most, inFlight);
      await Promise.resolve();
      inFlight -= 1;
      if (request.signal?.aborted === true) throw fail('UNKNOWN', request.op);
      const answer = companion.answer(offsetOf(request));
      if (answer instanceof Error) throw answer;
      const { status = 200, body } = answer;
      const text = typeof body === 'string' ? body : JSON.stringify(body);
      return { status, finalUrl: request.url, text: () => Promise.resolve(text) };
    },
  };
  let inFlight = 0;
  return companion;
}

function reader(http: ReturnType<typeof companion>, place: IndexPlace | undefined = PLACE) {
  const log = new RecordingLogger();
  const deps = { http, place: () => place, sourceKey: SOURCE_KEY, maxCategoryBytes: TV_LIMIT, log };
  return { log, list: createIndexPages(deps) };
}

describe('createIndexPages', () => {
  it('reads the whole category in pages of 500, four at a time after the first', async () => {
    const titles = films(4_203);
    const http = companion(titles);
    const { list, log } = reader(http);
    expect(await list('movie', '20', {})).toEqual(titles);
    expect(http.offsets()).toEqual([0, 500, 1_000, 1_500, 2_000, 2_500, 3_000, 3_500, 4_000]);
    expect(http.most).toBe(4);
    expect(http.requests[1]).toMatchObject({
      url: `/api/v1/index/${INDEX_ID}/categories/movie/20/items?offset=500&limit=500`,
      ...{ op: 'load-category', retry: 'never', timeoutMs: 10_000, maxBytes: 2 * MB },
    });
    expect(log.lines).toEqual([
      {
        level: 'info',
        message: 'a category too large was asked of the index',
        fields: { kind: 'movie', id: '20', total: 4_203, titles: 4_203 },
      },
    ]);
  });

  it('asks for one page when there is no more', async () => {
    const http = companion(films(500));
    expect(await reader(http).list('movie', '20', {})).toHaveLength(500);
    expect(http.requests).toHaveLength(1);
  });

  it('sends nothing while no index is known for the account', async () => {
    const http = companion(films(3));
    const log = new RecordingLogger();
    const list = createIndexPages({
      ...{ http, log, sourceKey: SOURCE_KEY, maxCategoryBytes: TV_LIMIT },
      place: () => undefined,
    });
    expect(await list('movie', '20', {})).toBeUndefined();
    expect(http.requests).toEqual([]);
    expect(log.lines).toEqual([]);
  });

  it('stops after the first page above the guard’s limit in titles, 340 bytes each (rule 5)', async () => {
    const longest = Math.floor(TV_LIMIT / 340);
    expect(longest).toBe(35_294);
    for (const [total, requests] of [
      [longest, 71],
      [longest + 1, 1],
      [0, 1],
    ] as const) {
      const http = companion([]);
      http.answer = (offset) => ({ body: { items: films(1, offset), total } });
      const titles = await reader(http).list('series', '7', {});
      expect(http.requests, String(total)).toHaveLength(requests);
      expect(titles?.length, String(total)).toBe(requests === 1 ? undefined : requests);
    }
  });

  it('puts the account’s own host back wherever the index hid it', async () => {
    const logo = 'http://source.invalid:8080/logo/1.png';
    const hidden: ItemSummary = {
      ...item('live', '1', 'source.invalid News'),
      image: `http://images.example/r?url=${encodeURIComponent(logo)}`,
      epgChannelId: 'news.source.invalid',
    };
    const [channel] = (await reader(companion([hidden])).list('live', '1', {})) ?? [];
    expect(channel).toEqual({
      ...item('live', '1', 'provider.example News'),
      image: 'http://images.example/r?url=http%3A%2F%2Fprovider.example%3A8080%2Flogo%2F1.png',
      epgChannelId: 'news.provider.example',
    });
  });

  it('has a title once when a new index takes over between two pages', async () => {
    const before = films(1_000);
    const http = companion(before);
    http.answer = (offset) => {
      // The new list has one title more, at its top.
      const titles = offset === 0 ? before : [...films(1, 9_999), ...before];
      return { body: { items: titles.slice(offset, offset + 500), total: titles.length } };
    };
    const ids = (await reader(http).list('movie', '20', {}))?.map(({ id }) => id) ?? [];
    expect(ids).toHaveLength(999);
    expect(new Set(ids).size).toBe(999);
  });

  it('lets the refusal stand when any page fails, and says why without a title', async () => {
    const page = { items: films(500), total: 1_200 };
    for (const [answer, why] of [
      [{ status: 404, body: { error: 'not-found' } }, ['COMPANION_UNAVAILABLE', 404]],
      [{ status: 502, body: '' }, ['COMPANION_UNAVAILABLE', 502]],
      [{ body: { items: 'x', total: 3 } }, ['COMPANION_UNAVAILABLE', 200]],
      [{ body: null }, ['COMPANION_UNAVAILABLE', 200]],
      [{ body: '<html>' }, ['UNKNOWN', null]],
      [{ body: { items: [null], total: 1_200 } }, ['UNKNOWN', null]],
      [fail('PROVIDER_UNREACHABLE', 'load-category'), ['PROVIDER_UNREACHABLE', null]],
    ] as const) {
      for (const failing of [0, 1_000]) {
        const http = companion([]);
        http.answer = (offset) => (offset === failing ? answer : { body: page });
        const { list, log } = reader(http);
        expect(await list('movie', '20', {}), why.join(' ')).toBeUndefined();
        const [code, httpStatus] = why;
        expect(log.lines).toEqual([
          {
            level: 'info',
            message: 'a category too large was asked of the index',
            fields: { kind: 'movie', id: '20', code, httpStatus },
          },
        ]);
      }
    }
  });

  it('stops asking when the caller leaves, and writes no line about it', async () => {
    const http = companion(films(9_000));
    const { list, log } = reader(http);
    const leaving = new AbortController();
    const answer = http.answer;
    http.answer = (offset) => {
      if (offset === 500) leaving.abort();
      return answer(offset);
    };
    expect(await list('movie', '20', { signal: leaving.signal })).toBeUndefined();
    expect(http.requests).toHaveLength(5);
    expect(log.lines).toEqual([]);
  });
});
