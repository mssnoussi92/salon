// The Android app's HttpTransport (AND-03; ADR-0021 §3; ports/native.ts `NATIVE_GET`, `http.send`):
// the page and its worker call nothing but their own host (`connect-src 'self'`).
//
// - A `GET` is a request to `/native/`, with the real address in a header. The answer is a 200 whose
//   headers have the real status or the kind of a failure; its body comes as a stream, counted and
//   timed by the web transport's own code (platform-web's Exchange and readBody). So a time-out, the
//   byte guard, an abort and a cut give the errors they give on the web.
// - `POST` and `PUT` go through the bridge, on the page only: the worker sends none, and one that it
//   sent would fail.
// - The app keeps the time and the size too. Both do, because the one that is wrong may be the other.
//   For a `GET` its limits are a little above the page's: past one, with the 200 already sent, it can
//   only cut the body, and the page would see an unreachable provider, which the scheduler tries again.
// - Giving up is told to the app by the request's name (`http.abort`).
//
// The address is a secret (`HttpRequest.url`): it is in that header, in that message, and nowhere else;
// an error has a code, the op, `approxBytes` and the detail `timeout`.
import { fail, type AppFailure } from '@salon/core/domain';
import {
  NATIVE_GET,
  NATIVE_HTTP_FAILURES,
  NATIVE_REQUEST_HEADERS,
  type Clock,
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
  type NativeHttpFailure,
  type NativeHttpResult,
  type NativeRequestHeader,
} from '@salon/core/ports';
import { Exchange, readBody, retryAfterMs } from '@salon/platform-web/exchange';
import type { NativeBridge } from '../bridge/index.ts';

export interface NativeTransportDeps {
  readonly clock: Pick<Clock, 'now' | 'after'>;
  /** A new name for each request (request-names.ts). */
  readonly names: () => string;
  /** Tells the app that a request is given up: the bridge's `http.abort`, or `tellAborts`. */
  readonly abort: (request: string) => void;
  /** The page's bridge, for `POST` and `PUT`. Absent in the worker. */
  readonly bridge?: Pick<NativeBridge, 'ask'>;
  /** Default: `navigator.onLine`. */
  readonly isOnline?: () => boolean;
  /** The global `fetch`, unless a test has its own. */
  readonly fetch?: (path: string, init: RequestInit) => Promise<Response>;
}

/** The contract's longest exchange (`http.send`, core/schemas/native.ts). */
const LONGEST_MS = 10 * 60_000;
/** After the page's own time-out, so that the exchange's timer is the one that speaks. */
const GRACE_MS = 2_000;
/** Above the page's own byte guard, so that its count speaks first: many reads of the app's pipe. */
const GRACE_BYTES = 1024 * 1024;

const timeOf = ({ timeoutMs }: HttpRequest): number =>
  Math.min(LONGEST_MS, Math.max(1, Math.ceil(timeoutMs)));
const appTimeOf = (request: HttpRequest): number =>
  Math.min(LONGEST_MS, timeOf(request) + GRACE_MS);
const appBytesOf = (maxBytes: number): number =>
  Math.min(Number.MAX_SAFE_INTEGER, Math.floor(maxBytes) + GRACE_BYTES);

/** The address as `fetch` would send it, in ASCII: a header takes nothing else. Throws on no address. */
function addressOf(request: HttpRequest): string {
  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new TypeError('not http');
  return url.href;
}

/** The headers that the app sends for the page, under the contract's own names; no other goes. */
function headersOf(request: HttpRequest): Partial<Record<NativeRequestHeader, string>> {
  const headers: Partial<Record<NativeRequestHeader, string>> = {};
  for (const [name, value] of Object.entries(request.headers ?? {})) {
    const known = NATIVE_REQUEST_HEADERS.find((one) => one.toLowerCase() === name.toLowerCase());
    if (known !== undefined) headers[known] = value;
  }
  return headers;
}

function failureOf(
  { op }: HttpRequest,
  failure: NativeHttpFailure,
  approxBytes?: number,
): AppFailure {
  switch (failure) {
    case 'offline':
      return fail('DEVICE_OFFLINE', op);
    case 'timeout':
      return fail('PROVIDER_UNREACHABLE', op, { details: 'timeout' });
    case 'too-large':
      return fail('CATEGORY_TOO_LARGE', op, approxBytes === undefined ? {} : { approxBytes });
    case 'aborted':
      return fail('UNKNOWN', op);
    case 'unreachable':
    case 'refused':
      return fail('PROVIDER_UNREACHABLE', op);
  }
}

const isFailure = (value: string): value is NativeHttpFailure =>
  (NATIVE_HTTP_FAILURES as readonly string[]).includes(value);
const wholeNumber = (value: string | null): number | undefined =>
  value !== null && /^\d{1,15}$/.test(value) ? Number(value) : undefined;
const navigatorOnline = (): boolean => navigator.onLine !== false;

export function createNativeTransport(deps: NativeTransportDeps): HttpTransport {
  const { clock, names, abort, bridge, isOnline = navigatorOnline } = deps;
  const send = deps.fetch ?? ((path: string, init: RequestInit) => fetch(path, init));

  async function get(
    request: HttpRequest,
    exchange: Exchange,
    name: string,
  ): Promise<HttpResponse> {
    const { ask, answer } = NATIVE_GET;
    let response: Response;
    try {
      response = await send(NATIVE_GET.path, {
        signal: exchange.signal,
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        // The app follows the provider's redirects itself: one that comes here is not the app's.
        redirect: 'error',
        headers: {
          ...headersOf(request),
          [ask.url]: addressOf(request),
          [ask.request]: name,
          [ask.timeoutMs]: String(appTimeOf(request)),
          ...(request.maxBytes === undefined
            ? {}
            : { [ask.maxBytes]: String(appBytesOf(request.maxBytes)) }),
        },
      });
    } catch {
      throw exchange.failure();
    }
    const told = response.headers.get(answer.failure);
    if (told !== null && isFailure(told)) {
      // The app has ended it: nothing to give up.
      exchange.end(false);
      throw failureOf(request, told, wholeNumber(response.headers.get(answer.approxBytes)));
    }
    const status = wholeNumber(response.headers.get(answer.status));
    // Not an answer of the app's: no `/native/` there, or a failure that this page doesn't know.
    if (!response.ok || status === undefined || status < 100 || status > 599) {
      throw exchange.failure();
    }
    const contentType = response.headers.get('content-type');
    const retryAfter = retryAfterMs(response.headers.get(answer.retryAfter), clock.now());
    let text: Promise<string> | undefined;
    return {
      status,
      finalUrl: response.headers.get(answer.finalUrl) ?? request.url,
      ...(contentType === null ? {} : { contentType }),
      ...(retryAfter === undefined ? {} : { retryAfterMs: retryAfter }),
      text: () => {
        text ??= readBody(response, request, exchange);
        return text;
      },
    };
  }

  async function post(
    request: HttpRequest,
    method: 'POST' | 'PUT',
    exchange: Exchange,
    name: string,
  ): Promise<HttpResponse> {
    if (bridge === undefined) throw exchange.failure();
    const headers = headersOf(request);
    let result: NativeHttpResult;
    try {
      const url = addressOf(request);
      const givenUp = new Promise<never>((_resolve, reject) => {
        exchange.signal.addEventListener('abort', () => reject(new Error('given up')));
      });
      const asked = bridge.ask<'http.send'>(
        {
          type: 'http.send',
          request: name,
          method,
          url,
          timeoutMs: timeOf(request),
          ...(Object.keys(headers).length === 0 ? {} : { headers }),
          ...(request.body === undefined ? {} : { body: request.body }),
          ...(request.maxBytes === undefined ? {} : { maxBytes: Math.floor(request.maxBytes) }),
        },
        { timeoutMs: timeOf(request) + GRACE_MS },
      );
      ({ result } = await Promise.race([asked, givenUp]));
    } catch {
      throw exchange.failure();
    }
    exchange.end(false);
    if (!result.ok) throw failureOf(request, result.failure, result.approxBytes);
    const { status, finalUrl, contentType, retryAfter, body } = result;
    // At least one byte a character: past it, the app didn't keep the limit.
    if (request.maxBytes !== undefined && body.length > request.maxBytes) {
      throw failureOf(request, 'too-large', body.length);
    }
    const wait = retryAfterMs(retryAfter ?? null, clock.now());
    return {
      status,
      finalUrl,
      ...(contentType === undefined ? {} : { contentType }),
      ...(wait === undefined ? {} : { retryAfterMs: wait }),
      text: () => Promise.resolve(body),
    };
  }

  return {
    kind: 'native',
    // The contract's list of headers has neither `Cookie` nor `User-Agent`.
    canSetRestrictedHeaders: false,
    async send(request) {
      if (request.signal?.aborted === true) throw fail('UNKNOWN', request.op);
      const { method = 'GET' } = request;
      const exchange = new Exchange(request, clock, isOnline);
      const name = names();
      exchange.signal.addEventListener('abort', () => abort(name));
      return method === 'GET'
        ? get(request, exchange, name)
        : post(request, method, exchange, name);
    },
  };
}
