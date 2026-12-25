// The guard (CMP-03a; DESIGN.md §8; 03 §7.2; ADR-0010 §3): the only way out of a build, and the
// HttpTransport under its scheduler. Someone on the LAN gives the address, and this server has
// routes that a phone may not have, so what may be asked is decided here, for the first URL and for
// every redirect alike:
//
// - `GET /player_api.php` over http or https, without user info, a body or a header of the caller's;
// - of an address that may be connected to (address.ts). An address in the URL is read as the URL
//   parser reads it, so `2130706433` and `0x7f.1` are 127.0.0.1. A name is looked up by the
//   connection itself, through `guardedLookup`: the address that was checked is the one connected
//   to, whatever the name answers next;
// - a redirect to another host or port is followed, 3 times at most; one from https to http isn't:
//   the login would go in clear where the household had chosen that it doesn't.
//
// One connection at a time, each for one request, closed before the next one opens or the answer is
// handed over. The body is read here, unzipped and counted: a small answer that grows stops at the
// limit. A failure is a code and one of three fixed words: never a URL, a host, an address or a
// message of Node's, which holds them. A refusal has the code of a provider that doesn't answer, so
// the API is no way to look around the network; only the log says `not-allowed`.
import type { LookupAddress } from 'node:dns';
import { lookup as addressesOfName } from 'node:dns/promises';
import { once } from 'node:events';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIPv4, type LookupFunction } from 'node:net';
import { pipeline, type Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { AppFailure, fail, type OperationId } from '@salon/core/domain';
import {
  MB,
  type Clock,
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
} from '@salon/core/ports';
import { mayConnect, type AddressRule } from './address.ts';
import { Scales, tooHeavy } from './weigh.ts';
import type { Unbroken } from './worker-end.ts';

const API_PATH = '/player_api.php';
const MAX_REDIRECTS = 3;
const REDIRECTS: readonly number[] = [301, 302, 303, 307, 308];

/** 03 §7.2. Of text, once unzipped; the largest list measured is 24 MB (docs/09 §2.7). */
export const MAX_TEXT_BYTES = 100 * MB;
/**
 * The whole exchange, redirects and body included. The scheduler sends the devices' times (03 §6.2),
 * where a list is one category: 30 s. Here it is the whole kind.
 */
export const LIST_TIMEOUT_MS = 90_000;
export const SMALL_TIMEOUT_MS = 10_000;

/** All the IPv4 addresses of a name. The types hold the two options that `guardedLookup` needs. */
export type AddressesOf = (
  name: string,
  options: { readonly family: 4; readonly all: true },
) => Promise<readonly LookupAddress[]>;

export interface OutboundDeps {
  readonly rule: AddressRule;
  readonly clock: Pick<Clock, 'now' | 'after'>;
  /** Default: the system's resolver. A test has its own names. */
  readonly addressesOf?: AddressesOf;
  /** How much memory there is for an answer, its text and its values, when it begins to come. */
  readonly room: () => number;
  /** For each gunzip stream: the worker must not be ended in the middle of making one. */
  readonly unbroken: Unbroken;
}

const nothing = (): void => undefined;

function unreachable(
  op: OperationId,
  details?: 'not-allowed' | 'redirects' | 'timeout',
): AppFailure {
  return fail('PROVIDER_UNREACHABLE', op, details === undefined ? {} : { details });
}

/** The URL if it may be asked, coming `from` the one that redirected to it. */
function allowed(url: URL | null, op: OperationId, rule: AddressRule, from?: URL): URL {
  const may =
    url !== null &&
    (url.protocol === 'https:' || (url.protocol === 'http:' && from?.protocol !== 'https:')) &&
    url.username === '' &&
    url.password === '' &&
    url.pathname === API_PATH &&
    // Node asks no `lookup` for an address in the URL: IPv6 in brackets, or IPv4 made plain by the
    // URL parser, however it was written.
    !url.hostname.startsWith('[') &&
    (!isIPv4(url.hostname) || mayConnect(url.hostname, rule));
  if (!may) throw unreachable(op, 'not-allowed');
  return url;
}

/**
 * What a connection asks when its host is a name. With `family: 4` Node wants one address and
 * doesn't ask for `all`: this does, and one that may not be connected to refuses the name.
 */
function guardedLookup(
  op: OperationId,
  { rule, addressesOf = addressesOfName }: OutboundDeps,
): LookupFunction {
  return (name, _options, callback) => {
    addressesOf(name, { family: 4, all: true }).then(
      (found) => {
        const [first] = found;
        if (first !== undefined && found.every(({ address }) => mayConnect(address, rule))) {
          callback(null, first.address, 4);
        } else {
          callback(unreachable(op, 'not-allowed'), '', 4);
        }
      },
      (error: NodeJS.ErrnoException) => {
        callback(error, '', 4);
      },
    );
  };
}

/** `Retry-After` is seconds or a date; undefined for one that is over, or neither. */
function retryAfterMs(value: string | undefined, now: number): number | undefined {
  if (value === undefined) return undefined;
  const ms = /^\d+$/.test(value) ? Number(value) * 1_000 : Date.parse(value) - now;
  return ms > 0 ? ms : undefined;
}

/** How much more memory an answer gets each time it has none left. */
const GROWTH_BYTES = MB;

/**
 * Weighed while it is read: the source parses what this gives, whatever it is. Its bytes gather
 * outside the engine's heap, in one piece that grows where it is, become the text in one step, and
 * are gone before anything is parsed. A text put together from pieces would be there twice, in one
 * piece and in pieces that nobody has collected yet: 48 MB more for the longest list (DESIGN.md §7).
 */
async function textOf(
  response: IncomingMessage,
  request: HttpRequest,
  { room: roomNow, unbroken }: OutboundDeps,
): Promise<string> {
  const room = roomNow();
  const limit = Math.min(request.maxBytes ?? MAX_TEXT_BYTES, MAX_TEXT_BYTES);
  const zipped = response.headers['content-encoding']?.toLowerCase() === 'gzip';
  await once(response, 'readable');
  // Nothing at all is no gzip, whatever the headers say: a bare 503 keeps its status.
  const isEmpty = response.readableLength === 0;
  const body: Readable =
    zipped && !isEmpty
      ? pipeline(
          response,
          unbroken(() => createGunzip()),
          nothing,
        )
      : response;
  const scales = new Scales();
  // The limit is only an address range: what isn't written takes no memory.
  const held = new ArrayBuffer(0, { maxByteLength: limit });
  let size = 0;
  try {
    for await (const chunk of body as AsyncIterable<Buffer>) {
      const end = size + chunk.length;
      if (end > limit) throw fail('CATEGORY_TOO_LARGE', request.op, { approxBytes: end });
      if (scales.add(chunk) > room) throw tooHeavy(request.op, end);
      if (end > held.byteLength) held.resize(Math.min(limit, end + GROWTH_BYTES));
      new Uint8Array(held, size).set(chunk);
      size = end;
    }
    return new TextDecoder().decode(new Uint8Array(held, 0, size));
  } finally {
    held.transferToFixedLength(0);
  }
}

/** One request on a connection of its own, closed by the end: the answer, or where it points to. */
async function ask(
  url: URL,
  request: HttpRequest,
  deps: OutboundDeps,
  signal: AbortSignal,
): Promise<HttpResponse | URL> {
  const { op } = request;
  const sent = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, {
    agent: false, // no pool, so `Connection: close`; nor a proxy from the environment
    family: 4,
    lookup: guardedLookup(op, deps),
    headers: { Accept: '*/*', 'Accept-Encoding': 'gzip', 'User-Agent': 'Salon' },
    signal,
  });
  const closed = new Promise<void>((resolve) => {
    sent.once('close', resolve);
  });
  try {
    const response = await new Promise<IncomingMessage>((resolve, reject) => {
      sent.on('response', resolve).on('error', reject).end();
      // An answer that is none (101) closes without an error.
      void closed.then(() => {
        reject(unreachable(op));
      });
    });
    const { statusCode: status = 0, headers } = response;
    if (REDIRECTS.includes(status) && headers.location !== undefined) {
      return allowed(URL.parse(headers.location, url), op, deps.rule, url);
    }
    const text = await textOf(response, request, deps);
    const contentType = headers['content-type'];
    const retryAfter = retryAfterMs(headers['retry-after'], deps.clock.now());
    return {
      status,
      finalUrl: url.href,
      ...(contentType === undefined ? {} : { contentType }),
      ...(retryAfter === undefined ? {} : { retryAfterMs: retryAfter }),
      text: () => Promise.resolve(text),
    };
  } finally {
    sent.destroy();
    await closed;
  }
}

/** One request with its redirects, inside one time limit. */
async function exchange(request: HttpRequest, deps: OutboundDeps): Promise<HttpResponse> {
  const { op, signal, timeoutMs } = request;
  const isBare =
    (request.method ?? 'GET') === 'GET' &&
    request.body === undefined &&
    request.headers === undefined;
  const stop = new AbortController();
  const onAbort = (): void => {
    stop.abort();
  };
  let timedOut = false;
  const stopTimer = deps.clock.after(
    op === 'load-category' ? LIST_TIMEOUT_MS : Math.min(timeoutMs, SMALL_TIMEOUT_MS),
    () => {
      timedOut = true;
      stop.abort();
    },
  );
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    if (signal?.aborted === true) stop.abort();
    let url = allowed(isBare ? URL.parse(request.url) : null, op, deps.rule);
    for (let followed = 0; ; followed += 1) {
      const answer = await ask(url, request, deps, stop.signal);
      if (!(answer instanceof URL)) return answer;
      if (followed === MAX_REDIRECTS) throw unreachable(op, 'redirects');
      url = answer;
    }
  } catch (caught) {
    if (signal?.aborted === true) throw fail('UNKNOWN', op);
    if (caught instanceof AppFailure) throw caught;
    throw unreachable(op, timedOut ? 'timeout' : undefined);
  } finally {
    stopTimer();
    signal?.removeEventListener('abort', onAbort);
  }
}

export function createOutboundTransport(deps: OutboundDeps): HttpTransport {
  /** Settles when no connection is open. It holds no answer: a list is 24 MB. */
  let last: Promise<void> = Promise.resolve();
  return {
    kind: 'native',
    canSetRestrictedHeaders: false,
    send(request) {
      const answer = last.then(() => exchange(request, deps));
      last = answer.then(nothing, nothing);
      return answer;
    },
  };
}
