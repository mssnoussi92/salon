// The search index's calls to the companion (CORE-01e, CORE-16; ADR-0011 §1, §2; 03 §3.4.8, §4.4,
// §6.2): ask for a build, ask how it goes, stop it, search, and read the titles that meet a filter
// (US-64). When to call them is core/app/search's to say, and core/app/smart's. `items` is the data
// worker's (CMP-05: core/data/index-pages.ts). `shelves` is the rail's of films and series (US-74).
//
// - None is ever retried here. A search and a page of titles have 3 s, the others 10 s. `ensure` can
//   be asked again at any time: the companion joins a build that runs, and answers `ready` when the
//   index is fresh.
// - Every refusal, no answer and an answer that isn't an index's: COMPANION_UNAVAILABLE, with
//   `httpStatus` when something answered. A device that knows it is offline says DEVICE_OFFLINE.
// - With `retryAfterMs`, the refusal means "later", not "not there": on `ensure`, a 503 while
//   another account's build runs. A 409 is `ensure`'s alone: the provider's server had its build of the
//   day, and `retryAfterMs` is what is left of it (`onceADay`). A 404 on `status` and `search`: nobody has built that index, or it
//   is gone. On `titles` and `shelves` it may also be there without what a filter asks (a file of
//   format 1).
// - `ensure` sends the account's login. Nothing here logs, and an error names fields, never values.
import { fail, type OperationId, type Result } from '../../domain/index.ts';
import type {
  CompanionClient,
  HttpRequest,
  HttpResponse,
  HttpTransport,
  IndexStatus,
} from '../../ports/index.ts';
import {
  IndexStatusSchema,
  parseWith,
  SearchResultsSchema,
  ShelvesSchema,
  TitlesPageSchema,
} from '../../schemas/index.ts';
import { jsonOf, unanswered } from './answers.ts';

/** A status is about 200 B. */
const BUILDS = { timeoutMs: 10_000, maxBytes: 16_000 } as const;
/**
 * The companion's answer is under 50 KB (ADR-0011 §2), but for one title that is larger alone: a page
 * of titles has it all the same. After 3 s the opened categories answer a search, and a smart category
 * goes on without the account.
 */
const SEARCH = { timeoutMs: 3_000, maxBytes: 256 * 1024 } as const;
const OP: OperationId = 'search';

export interface IndexCallsDeps {
  /** The platform's transport on the main thread, as CORE-12's client. */
  readonly http: Pick<HttpTransport, 'send'>;
  /** `Platform.companionBaseUrl()`: same-origin `/api/v1` on the web. */
  readonly baseUrl: string;
}

/** `CompanionClient.index` (core/ports) but `items`. */
export type IndexCalls = Omit<CompanionClient['index'], 'items'>;

type Request = Pick<HttpRequest, 'url' | 'method' | 'headers' | 'body' | 'endpoint' | 'signal'>;

const statusOf = (body: unknown): Result<IndexStatus, readonly string[]> =>
  parseWith(IndexStatusSchema, body);

export function createIndexCalls(deps: IndexCallsDeps): IndexCalls {
  const index = `${deps.baseUrl.replace(/\/+$/, '')}/index`;

  /** A 2xx answer; every other end rejects as said above. */
  async function ask(
    request: Request,
    guards: typeof BUILDS | typeof SEARCH = BUILDS,
  ): Promise<HttpResponse> {
    let response: HttpResponse;
    try {
      response = await deps.http.send({
        ...request,
        ...guards,
        priority: 'user',
        retry: 'never',
        op: OP,
      });
    } catch (caught) {
      throw unanswered(caught, OP);
    }
    const { status: httpStatus, retryAfterMs } = response;
    if (httpStatus >= 200 && httpStatus <= 299) return response;
    throw fail('COMPANION_UNAVAILABLE', OP, {
      httpStatus,
      ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
    });
  }

  /** The companion takes JSON only (its CSRF guard). */
  const post = (path: string, body: unknown, endpoint: string): Request => ({
    url: `${index}${path}`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    endpoint,
  });

  async function read<T>(
    response: HttpResponse,
    parse: (body: unknown) => Result<T, readonly string[]>,
  ): Promise<T> {
    let text: string;
    try {
      text = await response.text();
    } catch (caught) {
      throw unanswered(caught, OP);
    }
    const parsed = parse(jsonOf(text));
    if (parsed.ok) return parsed.value;
    throw fail('COMPANION_UNAVAILABLE', OP, {
      httpStatus: response.status,
      details: parsed.error.slice(0, 4).join(' '),
    });
  }

  /** A question to one index, that its signal can take back. */
  async function askIndex<T>(
    request: Request,
    signal: AbortSignal | undefined,
    parse: (body: unknown) => Result<T, readonly string[]>,
  ): Promise<T> {
    return read(await ask({ ...request, ...(signal && { signal }) }, SEARCH), parse);
  }

  return {
    async ensure({ type, config, secrets, onceADay }) {
      const source = { type, config, secrets, ...(onceADay === undefined ? {} : { onceADay }) };
      const request = post('/builds', source, 'index-ensure');
      return read(await ask(request), statusOf);
    },
    async status(indexId) {
      const request: Request = {
        url: `${index}/${indexId}`,
        method: 'GET',
        endpoint: 'index-status',
      };
      return read(await ask(request), statusOf);
    },
    async cancel(indexId) {
      await ask(post(`/builds/${indexId}/cancel`, {}, 'index-cancel'));
    },
    search: (indexId, request, signal) =>
      askIndex(post(`/${indexId}/search`, request, 'index-search'), signal, (body) =>
        parseWith(SearchResultsSchema, body),
      ),
    titles: (indexId, request, signal) =>
      askIndex(post(`/${indexId}/titles`, request, 'index-titles'), signal, (body) =>
        parseWith(TitlesPageSchema, body),
      ),
    shelves: (indexId, request, signal) =>
      askIndex(post(`/${indexId}/shelves`, request, 'index-shelves'), signal, (body) =>
        parseWith(ShelvesSchema, body),
      ),
  };
}
