// The photos of people (UI-23 PR 4b; ADR-0024 §9.2): from the film database's image server, which is
// another host than the one of its facts (../tmdb/client.ts), for anyone. What may be asked is fixed in
// this file:
//
// - `GET https://image.tmdb.org/t/p/<one of two sizes><a path that the film database has just given>`,
//   its certificate checked, and no redirect followed. `credits.ts` lets no other form of a path through;
// - **without the owner's key,** which this file never sees;
// - four at a time at most, 10 s each, the wait for a turn included;
// - a JPEG of 500 KB at most, or nothing.
//
// A failure is a code: no address and no path is in it. This file logs nothing.
import { Agent, request, type AgentOptions } from 'node:https';
import type { IncomingMessage } from 'node:http';
import type { Result } from '@salon/core/domain';
import type { Clock, PhotoSize } from '@salon/core/ports';
import { retryAfterMs } from '../../retry-after.ts';
import { bodyOf, LONGEST_WAIT_MS, TIMEOUT_MS, WAIT_MS, type TmdbFailure } from '../tmdb/client.ts';

const HOST = 'image.tmdb.org';
/** As the film database makes them: 185 wide for a row, 632 high for the window of an actor's page. */
const SIZES: Readonly<Record<PhotoSize, string>> = { row: 'w185', window: 'h632' };
export const AT_ONCE = 4;
export const MAX_PHOTO_BYTES = 500 * 1024;
/** What a JPEG begins with. */
const JPEG = Buffer.from([0xff, 0xd8, 0xff]);

export interface PhotoClient {
  /** `path`: as `Player.photo` and `Somebody.photo` have it. Never rejects. */
  get(
    path: string,
    size: PhotoSize,
    signal: AbortSignal,
  ): Promise<Result<Buffer<ArrayBuffer>, TmdbFailure>>;
  /** Closes the connections. One asked for later opens another. */
  close(): void;
}

export interface PhotoClientDeps {
  readonly clock: Clock;
  /** How long a connection that nobody uses stays. */
  readonly idleMs: number;
  /** A test's: the address of a server of its own, in the place of the real one. */
  readonly to?: Pick<AgentOptions, 'host' | 'port' | 'ca'>;
}

type Answer = Awaited<ReturnType<PhotoClient['get']>>;
type Code = Exclude<TmdbFailure['code'], 'limited'>;
const failed = (code: Code): Answer => ({ ok: false, error: { code } });

export function createPhotoClient({ clock, idleMs, to }: PhotoClientDeps): PhotoClient {
  const agent = new Agent({ keepAlive: true, maxSockets: AT_ONCE, timeout: idleMs, ...to });

  async function ask(path: string, signal: AbortSignal): Promise<Answer> {
    const headers = { Accept: 'image/jpeg', 'User-Agent': 'Salon' };
    const sent = request({ host: HOST, path, agent, signal, headers });
    let isWhole = false;
    try {
      const response = await new Promise<IncomingMessage>((resolve, reject) => {
        sent.on('response', resolve).on('error', reject).end();
      });
      const { statusCode: status = 0, headers: said } = response;
      if (status === 429) {
        const told = retryAfterMs(said['retry-after'], clock.now()) ?? WAIT_MS;
        return { ok: false, error: { code: 'limited', waitMs: Math.min(told, LONGEST_WAIT_MS) } };
      }
      // Never `refused`: no key goes there, so the owner's isn't what it refuses.
      if (status !== 200) return failed(status === 404 ? 'not-found' : 'unavailable');
      const body = await bodyOf(response, MAX_PHOTO_BYTES);
      if (body === undefined) return failed('too-large');
      isWhole = true;
      return body.subarray(0, JPEG.length).equals(JPEG)
        ? { ok: true, value: body }
        : failed('bad-answer');
    } finally {
      // Its connection too. One whose answer was read whole is kept for the next photo.
      if (!isWhole) sent.destroy();
    }
  }

  return {
    async get(path, size, signal) {
      const limit = new AbortController();
      const cancel = clock.after(TIMEOUT_MS, () => {
        limit.abort();
      });
      try {
        return await ask(`/t/p/${SIZES[size]}${path}`, AbortSignal.any([signal, limit.signal]));
      } catch {
        // The error itself names the host, and may name more.
        if (signal.aborted) return failed('stopped');
        return failed(limit.signal.aborted ? 'timeout' : 'unavailable');
      } finally {
        cancel();
      }
    },
    close() {
      agent.destroy();
    },
  };
}
