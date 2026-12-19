// The connection lease (DESIGN.md §5.1, rules L1–L6; ADR-0005 §1; AGENTS.md rule 4): one holder at a
// time, and a new holder is granted only after the previous holder's `detach` has resolved, so two
// stream requests never overlap (US-20 AC4). It knows routes and engines, never a URL or an
// ItemKey: its log lines carry `via`, `engine` and the reason only.
import type { LeaseGrant, LeaseHolder, LogFields, Logger, StreamLease } from '../../ports/index.ts';
import { writable } from '../../ports/index.ts';
import { LeaseAborted } from './types.ts';

interface Held {
  readonly holder: LeaseHolder;
  readonly detach: () => Promise<void>;
  /** The one detach run (L4), shared by `release()` and a replacing `acquire`. */
  run: Promise<void> | null;
}

/** A `detach` that throws at once rejects instead, so it goes through the same path (L5). */
const call = (fn: () => Promise<void>): Promise<void> =>
  new Promise<void>((resolve) => {
    resolve(fn());
  });

export function createStreamLease(deps: { readonly log: Logger }): StreamLease {
  const { log } = deps;
  const holder = writable<LeaseHolder | null>(null);
  let current: Held | null = null;
  /** `acquire` turns, served one at a time in call order (L2). Never rejects. */
  let queue: Promise<void> = Promise.resolve();

  /** A `holder` listener that throws (a Diagnostics view) must not lock the lease or reject a release. */
  const noteListenerFailure = (): void => {
    log.error('lease: a holder listener failed');
  };

  const fields = (held: Held, reason: string): LogFields => ({
    via: held.holder.via,
    engine: held.holder.engine,
    reason,
  });

  /** Runs the holder's detach once; when it has settled the lease is free if it still held it. */
  function detach(held: Held, reason: string): Promise<void> {
    if (held.run === null) {
      held.run = call(held.detach)
        .catch(() => {
          // L5: an engine bug must not lock playback for good. The error itself is not logged: it
          // could hold the stream URL.
          log.error('lease: detach failed', fields(held, reason));
        })
        .then(() => {
          log.debug('lease: released', fields(held, reason));
          if (current === held) {
            current = null;
            holder.set(null);
          }
        })
        .catch(noteListenerFailure);
    }
    return held.run;
  }

  const grantOf = (held: Held): LeaseGrant => ({
    holder: held.holder,
    release: (reason) => detach(held, reason),
  });

  function acquire(
    next: LeaseHolder,
    detachNext: () => Promise<void>,
    signal: AbortSignal,
  ): Promise<LeaseGrant> {
    if (signal.aborted) return Promise.reject(new LeaseAborted());
    return new Promise<LeaseGrant>((resolve, reject) => {
      let settled = false;
      const onAbort = (): void => {
        if (settled) return;
        settled = true;
        reject(new LeaseAborted());
      };
      signal.addEventListener('abort', onAbort, { once: true });
      const turn = async (): Promise<void> => {
        // L3: aborted before its turn, it leaves the holder alone.
        if (settled) return;
        if (current !== null) await detach(current, 'replaced');
        signal.removeEventListener('abort', onAbort);
        // L3: aborted during the detach, it rejected already, and the lease stays free.
        if (settled) return;
        settled = true;
        const held: Held = { holder: next, detach: detachNext, run: null };
        current = held;
        log.debug('lease: granted', { via: next.via, engine: next.engine });
        resolve(grantOf(held));
        holder.set(next);
      };
      queue = queue.then(turn).catch(noteListenerFailure);
    });
  }

  return { holder, acquire };
}
