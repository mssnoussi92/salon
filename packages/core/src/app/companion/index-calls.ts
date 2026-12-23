// The search index's calls to the companion (CORE-01e; ADR-0011 §1; 03 §3.4.8, §4.4, §6.2): ask for
// a build, ask how it goes, stop it. When to call them is CORE-16's, and so is `search`, whose route is
// there (CMP-03b). `items` is the data worker's (CMP-05: core/data/index-pages.ts).
//
// - Each has 10 s and is never retried here. `ensure` can be asked again at any time: the companion
//   joins a build that runs, and answers `ready` when the index is fresh.
// - Every refusal, no answer and an answer that isn't an index's: COMPANION_UNAVAILABLE, with
//   `httpStatus` when something answered. A device that knows it is offline says DEVICE_OFFLINE.
// - With `retryAfterMs`, the refusal means "later", not "not there": on `ensure`, a 503 while
//   another account's build runs. A 404 on `status`: nobody has built that index, or it is gone.
// - `ensure` sends the account's login. Nothing here logs, and an error names fields, never values.
import { fail, type OperationId } from '../../domain/index.ts';
import type {
  CompanionClient,
  HttpRequest,
  HttpResponse,
  HttpTransport,
  IndexStatus,
} from '../../ports/index.ts';
import { IndexStatusSchema, parseWith } from '../../schemas/index.ts';
import { jsonOf, unanswered } from './answers.ts';

const INDEX_CALL_TIMEOUT_MS = 10_000;
/** A status is about 200 B. */
const MAX_BYTES = 16_000;
const OP: OperationId = 'search';

export interface IndexCallsDeps {
  /** The platform's transport on the main thread, as CORE-12's client. */
  readonly http: Pick<HttpTransport, 'send'>;
  /** `Platform.companionBaseUrl()`: same-origin `/api/v1` on the web. */
  readonly baseUrl: string;
}

/** The builds' part of `CompanionClient.index` (core/ports). */
export type IndexCalls = Pick<CompanionClient['index'], 'ensure' | 'status' | 'cancel'>;

export function createIndexCalls(deps: IndexCallsDeps): IndexCalls {
  const index = `${deps.baseUrl.replace(/\/+$/, '')}/index`;

  /** A 2xx answer; every other end rejects as said above. */
  async function ask(
    request: Pick<HttpRequest, 'url' | 'method' | 'headers' | 'body' | 'endpoint'>,
  ): Promise<HttpResponse> {
    let response: HttpResponse;
    try {
      response = await deps.http.send({
        ...request,
        timeoutMs: INDEX_CALL_TIMEOUT_MS,
        maxBytes: MAX_BYTES,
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
  const post = (path: string, body: unknown, endpoint: string): Promise<HttpResponse> =>
    ask({
      url: `${index}${path}`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      endpoint,
    });

  async function read(response: HttpResponse): Promise<IndexStatus> {
    let text: string;
    try {
      text = await response.text();
    } catch (caught) {
      throw unanswered(caught, OP);
    }
    const parsed = parseWith(IndexStatusSchema, jsonOf(text));
    if (parsed.ok) return parsed.value;
    throw fail('COMPANION_UNAVAILABLE', OP, {
      httpStatus: response.status,
      details: parsed.error.slice(0, 4).join(' '),
    });
  }

  return {
    async ensure({ type, config, secrets }) {
      return read(await post('/builds', { type, config, secrets }, 'index-ensure'));
    },
    async status(indexId) {
      return read(
        await ask({ url: `${index}/${indexId}`, method: 'GET', endpoint: 'index-status' }),
      );
    },
    async cancel(indexId) {
      await post(`/builds/${indexId}/cancel`, {}, 'index-cancel');
    },
  };
}
