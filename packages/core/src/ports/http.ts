// The transport sources use, and the RequestScheduler that wraps it (03 §3.4.2, §6.2;
// ADR-0004 §4, §7). Contract file (CORE-01): a change needs an ADR.
// v0.1: browser fetch. In the Android app: `native`, through `/native/` and `http.send`
// (ports/native.ts, ADR-0021 §3). Later: a companion proxy (Stalker, HTTPS mode).
import type { OperationId } from '../domain/index.ts';

/** Lanes, served in this order (03 §6.2). */
export const REQUEST_PRIORITIES = ['user', 'visible', 'background'] as const;
export type RequestPriority = (typeof REQUEST_PRIORITIES)[number];

export interface HttpRequest {
  /** Holds credentials for Xtream: never logged raw (the Logger redacts it), never stored. */
  readonly url: string;
  /** `PUT`: what a phone sends to a TV's code (ADR-0012 §1). */
  readonly method?: 'GET' | 'POST' | 'PUT';
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  /** The whole exchange, body included; the raw transport enforces it. */
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
  /**
   * Counted while the body is read; the transport aborts past it, before parsing (ADR-0004 §7).
   * The streamed counter is the normal path: whether Chromium 79 exposes `Content-Length` on a
   * cross-origin response is UNVERIFIED. Devices set it from the profile's
   * `limits.maxCategoryBytes` for category contents.
   */
  readonly maxBytes?: number;
  /** Absent: the lane of the request's 03 §6.2 row. */
  readonly priority?: RequestPriority;
  /** `never`: a refused login and every account check are never retried (03 §6.2). */
  readonly retry?: 'default' | 'never';
  /** What is being called, for logs only, e.g. `get_vod_streams`. Never a URL and never credentials. */
  readonly endpoint: string;
  /**
   * What the app is doing. It picks the scheduler's policy row (03 §6.2: one op per row, so
   * `core/data` never knows a provider's action names) and is the op of the AppError a failure
   * becomes (the transport is an adapter, 04 §7.3).
   */
  readonly op: OperationId;
}

export interface HttpResponse {
  readonly status: number;
  /** After redirects. May hold credentials, like the request URL. */
  readonly finalUrl: string;
  readonly contentType?: string;
  /**
   * `Retry-After` in ms, when the transport could read it. It is not a CORS-safelisted response
   * header: browser fetch sees it only if the provider lists it in `Access-Control-Expose-Headers`,
   * so on the web the 1, 2, 4 s backoff is the normal case (03 §6.2).
   */
  readonly retryAfterMs?: number;
  /**
   * May reject with an AppFailure for `request.op`: `CATEGORY_TOO_LARGE` from the streamed counter,
   * or `PROVIDER_UNREACHABLE` when `timeoutMs` runs out while the body is read.
   */
  text(): Promise<string>;
}

/**
 * Any HTTP status resolves. Failures reject with an AppFailure for `request.op`:
 * `PROVIDER_UNREACHABLE` (timeout, DNS, refused connection), `DEVICE_OFFLINE` (the device reports
 * offline), `CATEGORY_TOO_LARGE` with `approxBytes` (past `maxBytes`). After an abort the promise
 * rejects too; the caller that aborted ignores it (it checks `signal.aborted`).
 */
export interface HttpTransport {
  readonly kind: 'fetch' | 'native' | 'companion-proxy';
  /** False for browser fetch: it can't set `Cookie` or `User-Agent` (Stalker needs native or a proxy). */
  readonly canSetRestrictedHeaders: boolean;
  send(request: HttpRequest): Promise<HttpResponse>;
}

/**
 * The one scheduler per data runtime (ADR-0004 §4, ADR-0008 §1; CORE-06). It *is* an HttpTransport,
 * so sources can't tell it from the raw one: at most 4 requests at a time in the data runtime
 * (03 §3.3, US-55 AC4), lanes in priority order, the 03 §6.2 timeouts and retry counts per `op`,
 * backoff on network errors, 429 and 5xx (1, 2, 4 s; `HttpResponse.retryAfterMs` up to 8 s), never a
 * retry after a byte-limit abort or for `retry: 'never'`. A slot is held until the body has been
 * read or has failed. After the last retry it resolves with the last 429 or 5xx response, as the
 * raw transport would. It throttles nothing per account: SessionService paces the account checks
 * (03 §2.3). No circuit breaker (CTO M-4).
 */
export interface RequestScheduler extends HttpTransport {
  /** Requests in flight and waiting per lane: for Diagnostics and for the "at most 4" tests. */
  stats(): {
    readonly inFlight: number;
    readonly queued: Readonly<Record<RequestPriority, number>>;
  };
}
