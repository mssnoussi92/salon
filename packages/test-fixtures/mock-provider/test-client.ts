// A small HTTP client for the mock provider's own tests: one new connection per request (no pool
// to reuse a socket the mock cut), redirects not followed, the raw status and headers.
import { request, type IncomingHttpHeaders, type IncomingMessage } from 'node:http';

export interface RequestInit {
  readonly method?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  /** Gives up (rejects with `timeout`) when nothing arrives for this long. */
  readonly timeoutMs?: number;
}

export interface Reply {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: Buffer;
  readonly text: string;
}

/** An answer whose body is still coming: read its first bytes, then close it. */
export interface OpenReply {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  firstBytes(): Promise<Buffer>;
  /**
   * Reads on and resolves when the connection is gone, whoever closed it (a paused response
   * leaves the socket unread, so it never sees the end).
   */
  whenClosed(): Promise<void>;
  close(): void;
}

function start(url: string, init: RequestInit): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const req = request(url, {
      method: init.method ?? 'GET',
      headers: init.headers,
      agent: false,
    });
    if (init.timeoutMs !== undefined) {
      req.setTimeout(init.timeoutMs, () => {
        req.destroy(new Error('timeout'));
      });
    }
    req.once('response', resolve);
    req.once('error', reject);
    req.end(init.body);
  });
}

/** The whole answer. Rejects when the connection drops before the body is complete. */
export async function send(url: string, init: RequestInit = {}): Promise<Reply> {
  const res = await start(url, init);
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    res.on('data', (chunk: Buffer) => chunks.push(chunk));
    res.once('end', resolve);
    res.once('error', reject);
    res.once('close', () => {
      if (!res.complete) reject(new Error('aborted'));
    });
  });
  const body = Buffer.concat(chunks);
  return { status: res.statusCode ?? 0, headers: res.headers, body, text: body.toString('utf8') };
}

/** The answer's status and headers; the body is left to `firstBytes()` and `close()`. */
export async function open(url: string, init: RequestInit = {}): Promise<OpenReply> {
  const res = await start(url, init);
  const gone = new Promise<void>((resolve) => {
    res.once('close', resolve);
  });
  // An error after a cut connection is expected here; `whenClosed()` reports the end.
  res.on('error', () => undefined);
  return {
    status: res.statusCode ?? 0,
    headers: res.headers,
    firstBytes: () =>
      new Promise<Buffer>((resolve, reject) => {
        res.once('data', (chunk: Buffer) => {
          res.pause();
          resolve(chunk);
        });
        res.once('error', reject);
      }),
    whenClosed: () => {
      res.resume();
      return gone;
    },
    close: () => {
      res.destroy();
    },
  };
}

/** Follows one 302 (a stream URL to its token) and sends the same request there. */
export async function follow(url: string, init: RequestInit = {}): Promise<Reply> {
  const first = await send(url, init);
  const location = first.headers.location;
  if (first.status !== 302 || location === undefined) return first;
  return send(location, init);
}
