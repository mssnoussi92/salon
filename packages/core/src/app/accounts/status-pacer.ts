// The account-check pacing (CORE-11a; US-06 AC4, US-55 AC4; 03 §6.2, §6.3), moved here from the
// scheduler (CORE-06): the DataClient throttles nothing. Per account, in memory, for the page:
// - a check running is shared by every caller;
// - within 30 s of the last check sent, a call gets that check's answer again (its status, or its
//   failure: a refused login is never retried by itself);
// - `play-refused` (the classifier, 03 §6.3) sends one anyway, once per window: a check it sent
//   doesn't open a second bypass until 30 s have passed, so at most two checks per 30 s;
// - a check forgotten (the account removed or replaced) is aborted and its answer dropped.
// What `timer` does while a stream plays is the session's (OD-08): it never reaches here then.
import { AppFailure, fail, toAppError, type AccountId } from '../../domain/index.ts';
import type { AccountStatus, AppError } from '../../domain/index.ts';
import type { Clock } from '../../ports/index.ts';
import type { StatusReason } from './types.ts';

/** At most one account check per account in this window (US-06 AC4, US-55 AC4). */
export const STATUS_MIN_INTERVAL_MS = 30_000;

type Outcome =
  | { readonly ok: true; readonly status: AccountStatus; readonly at: number }
  | { readonly ok: false; readonly error: AppError };

interface Entry {
  flight: Promise<AccountStatus> | null;
  abort: AbortController | null;
  /** `Clock.monotonic()` when the last check was sent. */
  sentAt: number | null;
  /** That check was a `play-refused` bypass. */
  bypass: boolean;
  last: Outcome | null;
}

/** A check made outside the pacer that counts as one (validate before save or replace). */
export interface CheckMade {
  readonly status: AccountStatus;
  /** `Clock.monotonic()` when it was sent, and when it answered. */
  readonly sentAt: number;
  readonly answeredAt: number;
}

export interface StatusPacerDeps {
  readonly clock: Clock;
  /** Sends the check (an async function: it never throws); a clean status, or an AppFailure. */
  readonly send: (id: AccountId, signal: AbortSignal) => Promise<AccountStatus>;
  /** A check answered (before its callers get it): the session stores the status. */
  readonly onAnswer: (id: AccountId, status: AccountStatus) => void;
  /** A check started or settled: the views' `checking` and `checkError`. */
  readonly onChange: () => void;
}

export interface StatusPacer {
  /** The account's status by the rules above. Rejects with an AppFailure, op `check-account`. */
  refresh(id: AccountId, why: StatusReason): Promise<AccountStatus>;
  /** A check is running. */
  checking(id: AccountId): boolean;
  /** The last check's failure, until a check answers. */
  error(id: AccountId): AppError | null;
  /**
   * The provider's time now by the last check answered in this page (US-09 AC3): its server time,
   * moved on by the monotonic clock, so a device clock set right after the check doesn't move
   * it. Undefined with no such check, or one whose answer carried no server time.
   */
  serverNow(id: AccountId): number | undefined;
  /** `Clock.monotonic()` when the account's last check was sent; undefined with none. */
  sentAt(id: AccountId): number | undefined;
  seed(id: AccountId, check: CheckMade): void;
  forget(id: AccountId): void;
  dispose(): void;
}

export function createStatusPacer(deps: StatusPacerDeps): StatusPacer {
  const { clock } = deps;
  const entries = new Map<AccountId, Entry>();

  const entryOf = (id: AccountId): Entry => {
    let entry = entries.get(id);
    if (entry === undefined) {
      entry = { flight: null, abort: null, sentAt: null, bypass: false, last: null };
      entries.set(id, entry);
    }
    return entry;
  };

  function replay(last: Outcome): Promise<AccountStatus> {
    return last.ok ? Promise.resolve(last.status) : Promise.reject(new AppFailure(last.error));
  }

  function send(id: AccountId, entry: Entry, bypass: boolean): Promise<AccountStatus> {
    const abort = new AbortController();
    entry.sentAt = clock.monotonic();
    entry.bypass = bypass;
    entry.abort = abort;
    const mine = (): boolean => entries.get(id) === entry;
    const flight = deps.send(id, abort.signal).then(
      (status) => {
        // Forgotten meanwhile: the answer is about credentials that are gone.
        if (!mine()) throw fail('UNKNOWN', 'check-account');
        entry.last = { ok: true, status, at: clock.monotonic() };
        deps.onAnswer(id, status);
        return status;
      },
      (caught: unknown) => {
        const error: AppError = { ...toAppError(caught, 'check-account'), op: 'check-account' };
        if (mine()) entry.last = { ok: false, error };
        throw new AppFailure(error);
      },
    );
    entry.flight = flight;
    const settled = (): void => {
      if (entry.flight === flight) {
        entry.flight = null;
        entry.abort = null;
      }
      if (mine()) deps.onChange();
    };
    flight.then(settled, settled);
    deps.onChange();
    return flight;
  }

  return {
    refresh(id, why) {
      const entry = entryOf(id);
      if (entry.flight !== null) return entry.flight;
      const { sentAt, last } = entry;
      const recent =
        sentAt !== null && last !== null && clock.monotonic() - sentAt < STATUS_MIN_INTERVAL_MS;
      if (!recent) return send(id, entry, false);
      if (why === 'play-refused' && !entry.bypass) return send(id, entry, true);
      return replay(last);
    },
    checking: (id) => (entries.get(id)?.flight ?? null) !== null,
    error(id) {
      const last = entries.get(id)?.last;
      return last !== undefined && last !== null && !last.ok ? last.error : null;
    },
    serverNow(id) {
      const last = entries.get(id)?.last;
      if (last === undefined || last === null || !last.ok) return undefined;
      const { checkedAt, clockOffsetMs } = last.status;
      if (clockOffsetMs === undefined) return undefined;
      return checkedAt + clockOffsetMs + (clock.monotonic() - last.at);
    },
    sentAt: (id) => entries.get(id)?.sentAt ?? undefined,
    seed(id, check) {
      const entry = entryOf(id);
      entry.sentAt = check.sentAt;
      entry.bypass = false;
      entry.last = { ok: true, status: check.status, at: check.answeredAt };
    },
    forget(id) {
      entries.get(id)?.abort?.abort();
      entries.delete(id);
    },
    dispose() {
      for (const entry of entries.values()) entry.abort?.abort();
      entries.clear();
    },
  };
}
