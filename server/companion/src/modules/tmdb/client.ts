// The way to TMDB (CMP-06; US-73 AC2, AC5; docs/briefs/CMP-06.md §3, §8; ADR-0024 §9). It is not the
// guard of the builds (search-index/outbound.ts): there someone on the LAN names the address, here
// nobody does. What may be asked is fixed in this file:
//
// - `GET https://api.themoviedb.org/3/…`, its certificate checked, and no redirect followed;
// - one request at a time, on one connection that is kept, 4 a second at most, whoever asks. After a
//   429 none leaves before the time TMDB gave;
// - the owner's key goes in the `Authorization` header and nowhere else. An address, a title or the
//   key is in no failure: that is a code. This file logs nothing.
//
// The worker of a stretch has one (tmdb-worker.ts), and the pages that are opened have another, on a
// connection of their own (../people/people.ts).
import { Agent, request } from 'node:https';
import type { IncomingMessage } from 'node:http';
import { gunzipSync } from 'node:zlib';
import type { Result } from '@salon/core/domain';
import type { Clock } from '@salon/core/ports';
import { retryAfterMs } from '../../retry-after.ts';
import type { Unbroken } from '../search-index/worker-end.ts';

const HOST = 'api.themoviedb.org';

/** Between two requests, from the start of one to the next: 4 a second. */
export const GAP_MS = 250;
/** The whole exchange, body included. */
export const TIMEOUT_MS = 10_000;
/** Of text, once unzipped. A film with its title and its plot in a hundred languages is under it. */
export const MAX_ANSWER_BYTES = 1024 * 1024;
/** After a 429 that doesn't say how long: TMDB's documentation has the 429, and no `Retry-After`. */
export const WAIT_MS = 10_000;
/** It is asked again after a day, whatever it said; and a timer has no room for 25 days. */
export const LONGEST_WAIT_MS = 24 * 60 * 60_000;

export type TmdbFailure =
  /** Too many requests. The client waits by itself; whoever counts them ends the pass (stretch.ts). */
  | { readonly code: 'limited'; readonly waitMs: number }
  | {
      readonly code:
        /** The key: 401 or 403. */
        | 'refused'
        /** 404: a number that TMDB doesn't have. */
        | 'not-found'
        /** No answer, a server in trouble, a redirect, or a status that nobody expects. */
        | 'unavailable'
        | 'timeout'
        | 'too-large'
        /** No JSON, or not what the documentation says. */
        | 'bad-answer'
        /** By our own signal: the companion stops, or a build wants the machine. */
        | 'stopped';
    };

export interface TmdbClient {
  /** `path` as under `/3/`. The answer's JSON, unread; never rejects. */
  get(
    path: string,
    params: Readonly<Record<string, string>>,
    signal: AbortSignal,
  ): Promise<Result<unknown, TmdbFailure>>;
  /** For the log: how many were sent, and the bytes of their answers' bodies, as they came. */
  sent(): { readonly requests: number; readonly bytes: number };
  /** Closes the connection. One asked for later opens another. */
  close(): void;
}

export interface TmdbClientDeps {
  /** The owner's key, "API Read Access Token" at TMDB. */
  readonly token: string;
  readonly clock: Clock;
  /** Of text, once unzipped. Default: `MAX_ANSWER_BYTES`. */
  readonly maxAnswerBytes?: number;
  /** A test's, which connects to a server of its own. */
  readonly agent?: Agent;
  /** In a worker that can be ended, for each answer that is unzipped (worker-end.ts). */
  readonly unbroken?: Unbroken;
}

type Answer = Result<unknown, TmdbFailure>;
type Code = Exclude<TmdbFailure['code'], 'limited'>;
const failed = (code: Code): Answer => ({ ok: false, error: { code } });

const REFUSED: Readonly<Record<number, Code>> = {
  401: 'refused',
  403: 'refused',
  404: 'not-found',
};

/** The body as it came, or undefined as soon as it is too large. */
export async function bodyOf(
  response: IncomingMessage,
  most: number,
): Promise<Buffer<ArrayBuffer> | undefined> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of response as AsyncIterable<Buffer>) {
    bytes += chunk.length;
    if (bytes > most) return undefined;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Undefined for one that would be too large. */
function unzipped(body: Buffer, most: number): Buffer | undefined {
  try {
    return gunzipSync(body, { maxOutputLength: most });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') return undefined;
    throw error;
  }
}

function parsed(body: Buffer): Answer {
  try {
    return { ok: true, value: JSON.parse(body.toString('utf8')) as unknown };
  } catch {
    return failed('bad-answer');
  }
}

/** Until then, or until `signal` says stop. */
export const pause = (
  clock: Pick<Clock, 'after'>,
  ms: number,
  signal: AbortSignal,
): Promise<void> =>
  new Promise((resolve) => {
    const done = (): void => {
      cancel();
      signal.removeEventListener('abort', done);
      resolve();
    };
    const cancel = clock.after(ms, done);
    signal.addEventListener('abort', done);
    // Said already: nothing would say it again.
    if (signal.aborted) done();
  });

export function createTmdbClient({
  token,
  clock,
  maxAnswerBytes = MAX_ANSWER_BYTES,
  agent = new Agent({ keepAlive: true, maxSockets: 1 }),
  unbroken = (make) => make(),
}: TmdbClientDeps): TmdbClient {
  /** Settles when no request is under way. */
  let last: Promise<unknown> = Promise.resolve();
  /** On the clock that never goes back. */
  let notBefore = -Infinity;
  let requests = 0;
  let bytes = 0;

  async function ask(path: string, signal: AbortSignal): Promise<Answer> {
    const sent = request({
      host: HOST,
      path,
      agent,
      signal,
      headers: {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'Salon',
      },
    });
    let isWhole = false;
    try {
      const response = await new Promise<IncomingMessage>((resolve, reject) => {
        sent.on('response', resolve).on('error', reject).end();
      });
      const { statusCode: status = 0, headers } = response;
      if (status === 429) {
        const told = retryAfterMs(headers['retry-after'], clock.now()) ?? WAIT_MS;
        const waitMs = Math.min(told, LONGEST_WAIT_MS);
        // Never sooner than what is known already.
        notBefore = Math.max(notBefore, clock.monotonic() + waitMs);
        return { ok: false, error: { code: 'limited', waitMs } };
      }
      if (status !== 200) return failed(REFUSED[status] ?? 'unavailable');
      const body = await bodyOf(response, maxAnswerBytes);
      if (body === undefined) return failed('too-large');
      isWhole = true;
      bytes += body.length;
      const isZipped = headers['content-encoding']?.toLowerCase() === 'gzip';
      const text = isZipped ? unbroken(() => unzipped(body, maxAnswerBytes)) : body;
      return text === undefined ? failed('too-large') : parsed(text);
    } finally {
      // Its connection too. One whose answer was read whole is kept for the next request.
      if (!isWhole) sent.destroy();
    }
  }

  async function exchange(path: string, signal: AbortSignal): Promise<Answer> {
    for (;;) {
      if (signal.aborted) return failed('stopped');
      const wait = notBefore - clock.monotonic();
      if (wait <= 0) break;
      await pause(clock, wait, signal);
    }
    notBefore = clock.monotonic() + GAP_MS;
    requests += 1;
    const limit = new AbortController();
    const cancel = clock.after(TIMEOUT_MS, () => {
      limit.abort();
    });
    try {
      return await ask(path, AbortSignal.any([signal, limit.signal]));
    } catch {
      // The error itself names the host, and may name more.
      if (signal.aborted) return failed('stopped');
      return failed(limit.signal.aborted ? 'timeout' : 'unavailable');
    } finally {
      cancel();
    }
  }

  return {
    get(path, params, signal) {
      const asked = `/3/${path}?${new URLSearchParams(params).toString()}`;
      const answer = last.then(() => exchange(asked, signal));
      last = answer;
      return answer;
    },
    sent: () => ({ requests, bytes }),
    close() {
      agent.destroy();
    },
  };
}
