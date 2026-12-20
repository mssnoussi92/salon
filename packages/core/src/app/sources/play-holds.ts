// PlayHolds (CORE-19a; ADR-0020 §1.1): the one owner of `play` holds, around the controller's
// resolver. Main thread.
//
// - Before a resolve for an account that isn't the active one (or while no account is active: a
//   switch running), it holds that account's session for `play`, so a session the idle delay or
//   the limit closed opens again first: the worker answers a closed session with UNKNOWN.
// - One hold, for the account of the last resolve: more resolves of that account share it (US-24's
//   tries, a reopen, the busy retry, Try again); a resolve for another account, the active one
//   included, lets it go.
// - It goes when playback leaves its account: the state `idle`, or a context of another account.
//   `failed` on that account keeps it (Try again); `releasing` names no account and keeps it.
// - A hold whose session ended under it (the account removed or replaced) is forgotten: the next
//   resolve holds again. A hold that fails rejects the resolve with its AppFailure, op `play`.
import type { AccountId } from '../../domain/index.ts';
import type { PlaybackState, Unsubscribe } from '../../ports/index.ts';
import type { PlayHolds, PlayHoldsDeps, SessionHold } from './types.ts';

/** The hold of the account playing, as the pool answers it (it may still be opening). */
interface Current {
  readonly accountId: AccountId;
  readonly hold: Promise<SessionHold>;
}

const noop = (): void => undefined;

export function createPlayHolds(deps: PlayHoldsDeps): PlayHolds {
  const { pool, data, activeId, log } = deps;
  let current: Current | null = null;
  let following: Unsubscribe | undefined;

  function letGo(): void {
    const was = current;
    if (was === null) return;
    current = null;
    // Still opening: released once it has.
    was.hold.then((held) => held.release(), noop);
  }

  function holdFor(accountId: AccountId): Promise<SessionHold> {
    if (current?.accountId === accountId) return current.hold;
    letGo();
    const mine: Current = { accountId, hold: pool.hold(accountId, 'play', 'play') };
    current = mine;
    const forget = (): void => {
      if (current === mine) current = null;
    };
    mine.hold.then((held) => {
      if (held.ended.aborted) forget();
      held.ended.addEventListener('abort', () => {
        if (current === mine) log.info('play holds: the session ended under playback');
        forget();
      });
    }, forget);
    return mine.hold;
  }

  /** Playback left the account held: idle, or another account's context. */
  function watch(state: PlaybackState): void {
    if (current === null) return;
    if (state.s === 'idle' || ('ctx' in state && state.ctx.accountId !== current.accountId)) {
      letGo();
    }
  }

  return {
    resolver: {
      async resolvePlayback(accountId, target, prefs) {
        if (accountId === activeId.get()) letGo();
        else await holdFor(accountId);
        return data.resolvePlayback(accountId, target, prefs);
      },
    },
    follow(state) {
      following?.();
      const stop = state.subscribe(watch);
      following = stop;
      return () => {
        stop();
        if (following === stop) following = undefined;
      };
    },
    dispose() {
      following?.();
      following = undefined;
      letGo();
    },
  };
}
