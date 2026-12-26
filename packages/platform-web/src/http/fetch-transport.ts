// The browser `fetch` behind the frozen HttpTransport port (03 §3.4.2, §3.4.7; ADR-0004 §4, §7):
// the raw transport the data worker's RequestScheduler wraps (CORE-06). CORE-04d (L2).
//
// - Any HTTP status resolves; HTML instead of JSON is the source's to see (NOT_XTREAM).
// - `timeoutMs` covers the whole exchange, body included: one timer from `send()` until the body
//   is read or has failed. Past it the fetch is aborted and the request fails PROVIDER_UNREACHABLE.
// - The caller's `signal` aborts the fetch; the request then rejects with AppFailure(UNKNOWN, op),
//   which the caller ignores (it checks `signal.aborted`), as the scheduler does.
// - The byte guard (`maxBytes`, ADR-0004 §7): a readable `Content-Length` above it refuses at once;
//   otherwise a counter over the streamed body (`Response.body`, Chromium 43, Safari 10.1) aborts
//   as soon as the bytes read pass it. Either way CATEGORY_TOO_LARGE with `approxBytes`, and no
//   text is handed over, so nothing is parsed. Without a body stream the fallback reads the whole
//   body as bytes and checks it before decoding.
// - `retryAfterMs` from `Retry-After` when CORS exposes it; never otherwise (03 §6.2).
// - A failed fetch is DEVICE_OFFLINE when the device says it is offline (`navigator.onLine`),
//   else PROVIDER_UNREACHABLE: refused, DNS, CORS closed and a cut body look alike to a page.
//
// The URL holds the account's password (`HttpRequest.url`): it is never logged, and an error
// carries only its code, the op, `approxBytes` and the fixed detail `timeout`, never a message
// from fetch. The request is a simple CORS GET (no custom header), so a panel need not answer
// preflights; it sends no cookie, no Referer (03 §7.3) and bypasses the HTTP cache, which would
// keep the credential-bearing URL and the category on disk (our cache is IndexedDB, ADR-0007).
import { AppFailure, fail } from '@salon/core/domain';
import type {
  Clock,
  HttpRequest,
  HttpResponse,
  HttpTransport,
  Unsubscribe,
} from '@salon/core/ports';
import { retryAfterMs } from './retry-after.ts';

/** The one fetch call the transport makes; the global `fetch` unless a test wraps it. */
export type FetchFunction = (url: string, init: RequestInit) => Promise<Response>;

export interface FetchTransportDeps {
  /** The request timeouts (`after`) and the wall clock an HTTP-date `Retry-After` counts from. */
  readonly clock: Pick<Clock, 'now' | 'after'>;
  /** False when the device reports it is offline. Default: `navigator.onLine`. */
  readonly isOnline?: () => boolean;
  readonly fetch?: FetchFunction;
}

const nothing = (): void => undefined;

const globalFetch: FetchFunction = (url, init) => fetch(url, init);

/** `navigator.onLine` on the main thread and in a worker; online when there is no navigator. */
const navigatorOnline = (): boolean =>
  typeof navigator === 'undefined' || navigator.onLine !== false;

/** Whole bytes: `Content-Length: 4200000`. */
const WHOLE_NUMBER = /^\d+$/;

function contentLength(response: Response): number | undefined {
  const value = response.headers.get('content-length');
  return value !== null && WHOLE_NUMBER.test(value.trim()) ? Number(value) : undefined;
}

function tooLarge(request: HttpRequest, approxBytes: number): AppFailure {
  return fail('CATEGORY_TOO_LARGE', request.op, { approxBytes });
}

/**
 * One request from `send()` until its body is read or it fails: the timer and the aborts. Shared with
 * the Android app's transport (AND-03), as `readBody` is: one behaviour, one code.
 */
export class Exchange {
  readonly signal: AbortSignal;
  private readonly request: HttpRequest;
  private readonly isOnline: () => boolean;
  private readonly controller = new AbortController();
  private readonly stopTimer: Unsubscribe;
  private readonly onCallerAbort = (): void => {
    this.end(true);
  };
  private timedOut = false;
  private ended = false;

  constructor(request: HttpRequest, clock: FetchTransportDeps['clock'], isOnline: () => boolean) {
    this.request = request;
    this.isOnline = isOnline;
    this.signal = this.controller.signal;
    request.signal?.addEventListener('abort', this.onCallerAbort, { once: true });
    // 03 §6.2: the whole exchange, body included. A test may send Infinity: no timer.
    this.stopTimer = Number.isFinite(request.timeoutMs)
      ? clock.after(Math.max(0, request.timeoutMs), () => {
          this.timedOut = true;
          this.end(true);
        })
      : nothing;
  }

  /** Stops the timer and forgets the caller's signal; `abort` also cancels the fetch and its body. */
  end(abort: boolean): void {
    if (this.ended) return;
    this.ended = true;
    this.stopTimer();
    this.request.signal?.removeEventListener('abort', this.onCallerAbort);
    if (abort) this.controller.abort();
  }

  /** Ends the exchange and says why it failed. Never the error fetch gave: it may hold the URL. */
  failure(): AppFailure {
    this.end(true);
    const { op, signal } = this.request;
    if (signal?.aborted === true) return fail('UNKNOWN', op);
    if (this.timedOut) return fail('PROVIDER_UNREACHABLE', op, { details: 'timeout' });
    if (!this.isOnline()) return fail('DEVICE_OFFLINE', op);
    return fail('PROVIDER_UNREACHABLE', op);
  }
}

/** The streamed body as text, counting bytes as they arrive (ADR-0004 §7). */
async function readStream(body: ReadableStream<Uint8Array>, request: HttpRequest): Promise<string> {
  const reader = body.getReader();
  // UTF-8 whatever the Content-Type says, a leading BOM dropped: as `Response.text()` decodes.
  const decoder = new TextDecoder();
  const parts: string[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (request.maxBytes !== undefined && bytes > request.maxBytes) {
      reader.cancel().catch(nothing);
      throw tooLarge(request, bytes);
    }
    parts.push(decoder.decode(value, { stream: true }));
  }
  parts.push(decoder.decode());
  return parts.join('');
}

/** No body stream (no engine on the support list, UNVERIFIED): the bytes, checked, then decoded. */
async function readWhole(response: Response, request: HttpRequest): Promise<string> {
  const bytes = await response.arrayBuffer();
  if (request.maxBytes !== undefined && bytes.byteLength > request.maxBytes) {
    throw tooLarge(request, bytes.byteLength);
  }
  return new TextDecoder().decode(bytes);
}

export async function readBody(
  response: Response,
  request: HttpRequest,
  exchange: Exchange,
): Promise<string> {
  // `null` without a body (204, HEAD); `undefined` on an engine without body streams.
  const body = response.body as ReadableStream<Uint8Array> | null | undefined;
  try {
    const text =
      body !== null && body !== undefined && typeof body.getReader === 'function'
        ? await readStream(body, request)
        : await readWhole(response, request);
    exchange.end(false);
    return text;
  } catch (caught) {
    if (caught instanceof AppFailure) {
      exchange.end(true);
      throw caught;
    }
    throw exchange.failure();
  }
}

export function createFetchTransport(deps: FetchTransportDeps): HttpTransport {
  const { clock, isOnline = navigatorOnline, fetch: send = globalFetch } = deps;

  function init(request: HttpRequest, signal: AbortSignal): RequestInit {
    return {
      method: request.method ?? 'GET',
      signal,
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      redirect: 'follow',
      ...(request.headers === undefined ? {} : { headers: { ...request.headers } }),
      ...(request.body === undefined ? {} : { body: request.body }),
    };
  }

  return {
    kind: 'fetch',
    // A browser can't set `Cookie` or `User-Agent` (ports/http.ts).
    canSetRestrictedHeaders: false,
    async send(request: HttpRequest): Promise<HttpResponse> {
      if (request.signal?.aborted === true) throw fail('UNKNOWN', request.op);
      const exchange = new Exchange(request, clock, isOnline);
      let response: Response;
      try {
        response = await send(request.url, init(request, exchange.signal));
      } catch {
        throw exchange.failure();
      }
      const length = contentLength(response);
      if (request.maxBytes !== undefined && length !== undefined && length > request.maxBytes) {
        // Refused before a byte of the body is read; the abort lets the connection go.
        exchange.end(true);
        throw tooLarge(request, length);
      }
      const contentType = response.headers.get('content-type');
      const retryAfter = retryAfterMs(response.headers.get('retry-after'), clock.now());
      // A body is read once; asking again gives the same text or the same failure.
      let text: Promise<string> | undefined;
      return {
        status: response.status,
        finalUrl: response.url === '' ? request.url : response.url,
        ...(contentType === null ? {} : { contentType }),
        ...(retryAfter === undefined ? {} : { retryAfterMs: retryAfter }),
        text: () => {
          if (text === undefined) text = readBody(response, request, exchange);
          return text;
        },
      };
    },
  };
}
