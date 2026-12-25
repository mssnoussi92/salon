// The repository as the data runtime composes it (03 §3.3): CORE-04b's Xtream provider, sending
// through CORE-06's RequestScheduler, over a fake raw transport that answers placeholder JSON. The
// fixture-driven quirk tests of the provider itself live in @salon/test-fixtures.
import { describe, expect, it } from 'vitest';
import { createCategoryTagger, fail } from '../domain/index.ts';
import { MB, type HttpRequest, type HttpResponse, type HttpTransport } from '../ports/index.ts';
import { createXtreamProvider } from '../sources/xtream/index.ts';
import type { Revalidated } from './api.ts';
import { CACHE_STORES, openCatalogueCache } from './catalogue-cache.ts';
import { CATALOGUE_TTL_MS, createCatalogueRepository } from './catalogue-repository.ts';
import {
  ACCOUNT,
  failureOf,
  flush,
  NOW,
  RecordingLogger,
  testClock,
} from './catalogue.test-support.ts';
import { createMemoryStorage } from './memory-storage.test-support.ts';
import { createRequestScheduler } from './request-scheduler.ts';
import { createTagRules } from './tag-rules.ts';

// Placeholders only (AGENTS.md rule 2).
const BASE = 'http://provider.example:8080';
const USER = 'USER';
const PASS = 'PASS';

/**
 * Answers `player_api.php` by action and category. A category in `sizes` is that many bytes: past
 * the request's `maxBytes` it hits the byte guard, as the raw transport does (CORE-04d).
 */
class PanelTransport implements HttpTransport {
  readonly kind = 'fetch';
  readonly canSetRestrictedHeaders = false;
  readonly requests: HttpRequest[] = [];
  readonly answers = new Map<string, unknown>();
  readonly sizes = new Map<string, number>();

  send(request: HttpRequest): Promise<HttpResponse> {
    this.requests.push(request);
    const query = new URL(request.url).searchParams;
    const category = query.get('category_id');
    const size = category === null ? undefined : this.sizes.get(category);
    if (size !== undefined && request.maxBytes !== undefined && size > request.maxBytes) {
      return Promise.reject(fail('CATEGORY_TOO_LARGE', request.op, { approxBytes: size }));
    }
    const key = `${query.get('action') ?? ''}${category === null ? '' : `:${category}`}`;
    const body = JSON.stringify(this.answers.get(key) ?? []);
    return Promise.resolve({
      status: 200,
      finalUrl: request.url,
      text: () => Promise.resolve(body),
    });
  }

  query(i: number): URLSearchParams {
    return new URL(this.requests[i]?.url ?? BASE).searchParams;
  }
}

async function compose() {
  const clock = testClock();
  const log = new RecordingLogger();
  const transport = new PanelTransport();
  const http = createRequestScheduler({ transport, clock, log, random: () => 0 });
  const source = createXtreamProvider(
    { config: { baseUrl: BASE }, secrets: { username: USER, password: PASS } },
    { http, clock, log, role: 'device', maxCategoryBytes: 4 * MB },
  );
  const storage = createMemoryStorage();
  const db = await openCatalogueCache({ storage, log });
  // The same limit as the provider's guard, as the data runtime gives both (OD-13 item 3).
  const repo = createCatalogueRepository({
    tagRules: createTagRules({ tagger: createCategoryTagger(), clock, log }),
    accountId: ACCOUNT,
    source,
    db,
    clock,
    log,
    maxCategoryBytes: 4 * MB,
  });
  const events: Revalidated[] = [];
  repo.onRevalidated((event) => events.push(event));
  /** Every stored record, as text. */
  const stored = (): string =>
    JSON.stringify(Object.values(CACHE_STORES).map((store) => storage.rows('salon-cache', store)));
  return { clock, log, transport, http, repo, events, stored };
}

const FILMS = [
  {
    stream_id: 101,
    name: 'FR - Example Film',
    stream_icon: `${BASE}/images/poster-101.jpg`,
    container_extension: 'mp4',
    category_id: '1',
  },
  {
    stream_id: '102',
    name: 'Example Film 2',
    // An image URL that holds the account's credentials is dropped by the adapter.
    stream_icon: `${BASE}/images/${USER}/${PASS}/poster-102.jpg`,
    container_extension: 'mkv',
    category_id: '1',
  },
];

describe('the repository over the Xtream provider and the RequestScheduler', () => {
  it('stores tagged categories and one category’s films, with no credential in any record', async () => {
    const { transport, repo, stored } = await compose();
    transport.answers.set('get_vod_categories', [
      { category_id: '1', category_name: 'FR | Example Films', parent_id: 0 },
      { category_id: '2', category_name: 'Example Kids', parent_id: 0 },
    ]);
    transport.answers.set('get_vod_streams:1', FILMS);
    const categories = await repo.categories('movie', { priority: 'user' });
    expect(categories.data.map((c) => [c.id, c.langTags])).toEqual([
      ['1', ['fr']],
      ['2', []],
    ]);
    const films = await repo.items('movie', '1', { priority: 'user' });
    expect(films.data.map((f) => [f.id, f.image])).toEqual([
      ['101', `${BASE}/images/poster-101.jpg`],
      ['102', undefined],
    ]);
    expect(transport.requests.map((r) => [r.op, r.priority, r.endpoint, r.maxBytes])).toEqual([
      ['load-categories', 'user', 'get_vod_categories', undefined],
      // The profile's byte guard reaches the raw transport through the scheduler (ADR-0004 §7).
      ['load-category', 'user', 'get_vod_streams', 4 * MB],
    ]);
    // One category at a time (US-55 AC1): never get_vod_streams without a category.
    expect(transport.query(1).get('category_id')).toBe('1');
    await flush();
    const text = stored();
    expect(text).toContain('Example Films');
    for (const secret of [USER, PASS, 'username', 'password']) expect(text).not.toContain(secret);
  });

  it('revalidates in the background lane and emits nothing when the panel answers the same', async () => {
    const { clock, transport, repo, events } = await compose();
    transport.answers.set('get_vod_streams:1', FILMS);
    await repo.items('movie', '1');
    clock.advance(CATALOGUE_TTL_MS.items + 1);
    expect(await repo.items('movie', '1')).toMatchObject({
      stale: true,
      origin: 'cache',
      fetchedAt: NOW,
    });
    await flush();
    expect(transport.requests.map((r) => r.priority)).toEqual([undefined, 'background']);
    expect(events).toEqual([]);
    transport.answers.set('get_vod_streams:1', FILMS.slice(0, 1));
    clock.advance(CATALOGUE_TTL_MS.items + 1);
    await repo.items('movie', '1');
    await flush();
    expect(events).toEqual([
      { ref: { store: 'items', kind: 'movie', categoryId: '1' }, changed: true },
    ]);
  });

  it('downloads a too-large category once, then answers from the oversize marker', async () => {
    const { transport, http, repo } = await compose();
    transport.sizes.set('9', 6 * MB);
    const tooLarge = { code: 'CATEGORY_TOO_LARGE', op: 'load-category', approxBytes: 6 * MB };
    expect(await failureOf(repo.items('series', '9'))).toEqual(tooLarge);
    await flush();
    expect(await failureOf(repo.items('series', '9'))).toEqual(tooLarge);
    // Never retried by the scheduler (ADR-0004 §7), never asked again by the repository.
    expect(transport.requests).toHaveLength(1);
    expect(http.stats().inFlight).toBe(0);
  });

  it('shares one request between two screens asking for the same category', async () => {
    const { transport, repo } = await compose();
    transport.answers.set('get_live_streams:4', [
      { stream_id: 7, name: 'Example Channel', num: 1 },
    ]);
    const [a, b] = await Promise.all([repo.items('live', '4'), repo.items('live', '4')]);
    expect(a.data).toEqual(b.data);
    expect(transport.requests).toHaveLength(1);
  });
});
