// The TV's side of the handoff (CORE-17; ADR-0012 §1, §8–§10; 03 §4.7; 05 §4.3.1; US-05).
//
// - The code: asked for once, then polled every 2 s, one request at a time (the companion hands the
//   accounts over once, so a second one under way could take them). The last poll falls on the end
//   of the code's 10 minutes. They are counted here from the request, on the clock that never
//   jumps: a TV's wall clock is often wrong, so the companion's `expiresAt` says nothing to it.
//   After 3 failed polls in a row the screen says the helper isn't responding; the polling goes on,
//   and the code comes back with the first answer.
// - Back in front (`lifecycle`, AND-03e): the page was hidden, its timers late or stopped. The code is asked
//   for at once, and one that ended meanwhile gives way to a new one by itself. A poll still under way is
//   left alone: it may hold the accounts, which come once. A check that got no answer while the page was
//   hidden is made again: Android may have cut it.
// - What came: read as this build's drafts, or refused whole (`unreadable`). The match by server
//   and user name comes first, then the checks, in the list's order: 4 at a time, one at a time per
//   server, each once. They tick, untick and lock the rows, and make the offers to replace.
// - Keep: the ticked rows through `AccountService.keepAll`, in one go. Until then the received
//   accounts are in this closure only; `dispose` and `newCode` drop them.
// - A TV without any account keeps them without a press (`byItself`, ADR-0012 §8.1), when all of them
//   answered Active and nobody changed a tick. Anything else ends that for good: the list waits.
// - The poll token stays in the closure. Logs carry counts and error codes: no code, no token, no
//   account.
import {
  splitSourceKey,
  toAppError,
  type AccountId,
  type AccountStatus,
  type ErrorCode,
  type SourceKey,
} from '../../domain/index.ts';
import { writable, type HandoffEnvelope, type Unsubscribe } from '../../ports/index.ts';
import { countdownOf, maskHost } from '../accounts/countdown.ts';
import { maskNickname } from '../accounts/nickname.ts';
import { UNCHECKED } from '../accounts/records.ts';
import { cleanNickname, outReason } from '../accounts/rules.ts';
import type { AccountDraft, AccountView, Countdown } from '../accounts/types.ts';
import { draftFrom, identityOf, savedOn, serverOf, type SavedThere } from './same-account.ts';
import type {
  HandoffReceiver,
  HandoffServiceDeps,
  KeepOutcome,
  ReceivedAccount,
  ReceivedCounts,
  ReceivedResult,
  ReceiveState,
  ReplaceOffer,
} from './types.ts';

/** A code's life (ADR-0012 §6). */
const HANDOFF_CODE_LIFETIME_MS = 10 * 60_000;
/** ADR-0012 §1: delivery takes about 2 s plus the network's time. */
const HANDOFF_POLL_MS = 2_000;
/** 03 §6.2: this many failed polls in a row, and the helper isn't responding. */
const HANDOFF_MAX_FAILED_POLLS = 3;
/** ADR-0012 §8. */
const MAX_CHECKS = 4;

/** An account received: what its row shows, and what only this module holds. */
interface Entry {
  readonly draft: AccountDraft;
  readonly server: SourceKey;
  /** The nickname as the phone has it, for a new account. */
  readonly nickname: string;
  /** Waits for its check. */
  queued: boolean;
  /** Was ticked by hand without an answer when it was checked again. */
  anyway: boolean;
  /** The app was hidden during its check: no answer then says nothing of its server. */
  cut: boolean;
  /** The accounts saved here whose login is lost, as this row was matched. */
  lost: SavedThere['lost'];
  row: ReceivedAccount;
}

/** One code, and what comes on it. A new one ends it (`signal`). */
interface Run {
  readonly signal: AbortSignal;
  readonly end: () => void;
  /** Servers with a check under way. */
  readonly checking: Set<SourceKey>;
}

/** The code on the screen. */
interface OpenCode {
  readonly code: string;
  readonly pollToken: string;
  /** `Clock.monotonic()`. */
  readonly endsAt: number;
  readonly shown: ReceiveState;
  failures: number;
  polling: boolean;
  /** The app came back, and no poll sent since was answered: if the code is over, nobody saw it end. */
  back: boolean;
}

function newRun(): Run {
  const controller = new AbortController();
  return { signal: controller.signal, end: () => controller.abort(), checking: new Set() };
}

function resultOf(status: AccountStatus, countdown: Countdown): ReceivedResult {
  if (status.state === 'banned' || status.state === 'disabled') return 'disabled';
  if (status.state === 'expired' || countdown.band === 'expired') return 'expired';
  return status.state === 'active' ? 'active' : 'unknown';
}

/** A check that failed with one of these got its answer; any other code got none. */
const REFUSALS: Readonly<Partial<Record<ErrorCode, ReceivedResult>>> = {
  AUTH_REFUSED: 'refused',
  ACCOUNT_EXPIRED: 'expired',
  ACCOUNT_DISABLED: 'disabled',
  NOT_XTREAM: 'not-xtream',
};

/** Whether a row with this result can be ticked (05 §4.3.1): a match needs an answer. */
function keepable(result: ReceivedResult, isMatch: boolean): boolean {
  if (result === 'no-answer') return !isMatch;
  return result === 'checking' || result === 'active' || result === 'unknown';
}

/** Why a saved account may give its place to a new one (ADR-0012 §10), or null. */
function offerable(view: AccountView): ReplaceOffer['why'] | null {
  const out = outReason(view);
  if (out !== null) return out;
  const { band } = view.countdown;
  return band === 'warning' || band === 'danger' ? 'expiring' : null;
}

function countsOf(rows: readonly ReceivedAccount[]): ReceivedCounts {
  const count = (test: (row: ReceivedAccount) => boolean): number => rows.filter(test).length;
  return {
    total: rows.length,
    answered: count((row) => row.result !== 'checking'),
    ticked: count((row) => row.ticked),
    canKeep: count((row) => row.canKeep),
    waiting: rows.some((row) => row.ticked && row.result === 'checking'),
    noAnswer: count((row) => row.result === 'no-answer' && !row.kept),
  };
}

export function createReceiver(deps: HandoffServiceDeps): HandoffReceiver {
  const { calls, accounts, session, clock, log } = deps;
  const state = writable<ReceiveState>({ phase: 'opening' });
  const secondsLeft = writable(0);
  let run = newRun();
  let open: OpenCode | null = null;
  let entries: readonly Entry[] = [];
  let saving = false;
  let byItself = false;
  let hidden = false;
  let disposed = false;
  let stopPoll: Unsubscribe | undefined;
  let stopTick: Unsubscribe | undefined;

  /** The code is over: no timer, no countdown. What came on it stays. */
  function closeCode(): void {
    stopPoll?.();
    stopTick?.();
    open = null;
    secondsLeft.set(0);
  }

  /** Everything of the last code goes, its accounts and their checks included. */
  function restart(): Run {
    run.end();
    run = newRun();
    closeCode();
    entries = [];
    byItself = false;
    return run;
  }

  // --- The code ---

  /** `renewed`: nothing came on the last one, and nobody asked for this one. */
  async function start(renewed = false): Promise<void> {
    const mine = restart();
    state.set({ phase: 'opening' });
    const askedAt = clock.monotonic();
    try {
      const { code, pollToken } = await calls.open();
      if (mine.signal.aborted) return;
      open = {
        code,
        pollToken,
        endsAt: askedAt + HANDOFF_CODE_LIFETIME_MS,
        shown: { phase: 'waiting', code, ...(renewed ? { renewed } : {}) },
        failures: 0,
        polling: false,
        back: false,
      };
      log.info('handoff: a code is open');
      state.set(open.shown);
      tickSeconds(open);
      pollIn(HANDOFF_POLL_MS, mine, open);
    } catch (caught) {
      if (mine.signal.aborted) return;
      const error = toAppError(caught, 'receive-handoff');
      log.warn('handoff: no code', { code: error.code, httpStatus: error.httpStatus });
      state.set({ phase: 'unavailable', error });
    }
  }

  function tickSeconds(current: OpenCode): void {
    const left = Math.max(0, current.endsAt - clock.monotonic());
    secondsLeft.set(Math.ceil(left / 1000));
    if (left > 0) stopTick = clock.after(left % 1000 || 1000, () => tickSeconds(current));
  }

  function pollIn(ms: number, mine: Run, current: OpenCode): void {
    stopPoll = clock.after(ms, () => void poll(mine, current));
  }

  async function poll(mine: Run, current: OpenCode): Promise<void> {
    const sentAt = clock.monotonic();
    const { back } = current;
    let envelope: HandoffEnvelope | null = null;
    current.polling = true;
    try {
      envelope = await calls.poll(current.code, current.pollToken, mine.signal);
      current.failures = 0;
    } catch (caught) {
      if (mine.signal.aborted) return;
      const error = toAppError(caught, 'receive-handoff');
      if (error.code === 'HANDOFF_CODE_EXPIRED') return expire(current);
      if (error.code === 'UNKNOWN') return unreadable(error.details);
      current.failures += 1;
      if (current.failures >= HANDOFF_MAX_FAILED_POLLS) {
        // Said once, not at each poll.
        if (current.failures === HANDOFF_MAX_FAILED_POLLS) {
          log.warn('handoff: the companion stopped answering', { code: error.code });
        }
        state.set({ phase: 'unavailable', error });
      }
    }
    current.polling = false;
    if (mine.signal.aborted) return;
    if (envelope !== null) return receive(envelope, mine);
    const now = clock.monotonic();
    const left = current.endsAt - now;
    const failing = current.failures >= HANDOFF_MAX_FAILED_POLLS;
    if (left <= 0) {
      // Still not answering: it stays said, and `retry` then asks for a new code.
      if (failing) closeCode();
      else expire(current);
      return;
    }
    if (!failing) state.set(current.shown);
    if (back && current.failures === 0) current.back = false;
    pollIn(Math.min(left, Math.max(0, sentAt + HANDOFF_POLL_MS - now)), mine, current);
  }

  /** The code is over; a new one by itself when the app has just come back. */
  function expire({ back }: OpenCode): void {
    endWith({ phase: 'expired' });
    if (back) void start(true);
  }

  /** The code shows again, and is asked for at once. */
  function askNow(current: OpenCode): void {
    state.set(current.shown);
    if (current.polling) return;
    stopPoll?.();
    void poll(run, current);
  }

  /** Android may cut the checks under way: those that get no answer are made again. */
  function hide(): void {
    hidden = true;
    for (const entry of entries) {
      if (entry.row.result === 'checking' && !entry.queued) entry.cut = true;
    }
  }

  function comeBack(): void {
    hidden = false;
    pump(run);
    if (open !== null) {
      open.back = true;
      open.failures = 0;
      askNow(open);
      return;
    }
    const { phase } = state.get();
    if (phase === 'expired') void start(true);
    else if (phase === 'unavailable') void start();
  }

  function endWith(next: ReceiveState): void {
    restart();
    log.info('handoff: the code is over', { phase: next.phase });
    state.set(next);
  }

  /** `paths`: the fields' names (`accounts.0.secrets.password`), never a value. */
  function unreadable(paths: string | undefined): void {
    log.warn('handoff: what came can’t be read', { paths });
    endWith({ phase: 'unreadable' });
  }

  // --- The accounts received ---

  /** The envelope's accounts as this build's; null when one can't be read. The first of two alike. */
  function read(envelope: HandoffEnvelope): Entry[] | null {
    const list: Entry[] = [];
    const seen = new Set<string>();
    for (const [i, account] of envelope.accounts.entries()) {
      const draft = draftFrom(accounts, account);
      const server = draft === null ? null : serverOf(draft, deps.sources);
      if (draft === null || server === null) return null;
      const { username = '', password = '' } = draft.secrets;
      const identity = identityOf(server, username);
      if (identity !== null) {
        if (seen.has(identity)) continue;
        seen.add(identity);
      }
      const nickname =
        cleanNickname(account.nickname) ?? maskNickname(splitSourceKey(server)?.host ?? '', server);
      list.push({
        draft,
        server,
        nickname,
        queued: true,
        anyway: false,
        cut: false,
        lost: new Set(),
        row: {
          key: String(i),
          nickname: maskNickname(nickname, server, [username, password]),
          maskedHost: maskHost(server),
          result: 'checking',
          status: null,
          countdown: null,
          error: null,
          updates: null,
          canKeep: true,
          ticked: true,
          offer: null,
          kept: false,
          saveError: null,
        },
      });
    }
    return list;
  }

  /** Which rows update an account saved here (ADR-0012 §9). */
  async function match(list: readonly Entry[]): Promise<void> {
    const { known, lost } = await savedOn(new Set(list.map((entry) => entry.server)), deps);
    for (const entry of list) {
      entry.lost = lost;
      const identity = identityOf(entry.server, entry.draft.secrets.username);
      const updates = identity === null ? undefined : known.get(identity);
      if (updates !== undefined) entry.row = { ...entry.row, updates };
    }
  }

  async function receive(envelope: HandoffEnvelope, mine: Run): Promise<void> {
    closeCode();
    const list = read(envelope);
    if (list === null) {
      unreadable(undefined);
      return;
    }
    await match(list);
    if (mine.signal.aborted) return;
    entries = list;
    byItself = deps.noAccounts?.() === true;
    log.info('handoff: accounts received', {
      count: list.length,
      known: list.filter((entry) => entry.row.updates !== null).length,
    });
    publish();
    pump(mine);
  }

  function publish(): void {
    const rows = entries.map((entry) => entry.row);
    state.set({ phase: 'received', accounts: rows, counts: countsOf(rows), saving, byItself });
  }

  /** Starts the checks that may run now; one that was cut waits for the app to be shown. */
  function pump(mine: Run): void {
    for (const entry of entries) {
      if (mine.checking.size >= MAX_CHECKS) return;
      if (!entry.queued || (entry.cut && hidden) || mine.checking.has(entry.server)) continue;
      entry.queued = false;
      entry.cut = hidden;
      mine.checking.add(entry.server);
      void check(entry, mine);
    }
  }

  async function check(entry: Entry, mine: Run): Promise<void> {
    let answer: Pick<ReceivedAccount, 'result' | 'status' | 'countdown' | 'error'>;
    try {
      const status = await accounts.validate(entry.draft, mine.signal);
      const countdown = countdownOf(status, status.checkedAt + (status.clockOffsetMs ?? 0));
      answer = { result: resultOf(status, countdown), status, countdown, error: null };
    } catch (caught) {
      const error = toAppError(caught, 'check-account');
      const result = REFUSALS[error.code] ?? 'no-answer';
      answer = { result, status: null, countdown: null, error };
    }
    if (mine.signal.aborted) return;
    mine.checking.delete(entry.server);
    const { result } = answer;
    if (result === 'no-answer' && entry.cut) {
      // Its row goes on saying "Checking…", ticked as it was.
      entry.queued = true;
      pump(mine);
      return;
    }
    const canKeep = keepable(result, entry.row.updates !== null);
    const stays = result === 'active' || (result === 'no-answer' && entry.anyway);
    entry.row = { ...entry.row, ...answer, canKeep, ticked: entry.row.ticked && canKeep && stays };
    if (result === 'active') offerOn(entry);
    else byItself = false;
    publish();
    pump(mine);
  }

  /**
   * ADR-0012 §10: a new account that answered Active is offered the place of a saved one of its
   * server that is out, or nearly, or whose login is lost: the first in Accounts' order that no
   * received account matches and no other row is offered. The checks of one server run in the list's
   * order, so the first such row gets the first offer; an offer never moves.
   */
  function offerOn(entry: Entry): void {
    if (entry.row.updates !== null || entry.row.offer !== null) return;
    const taken = new Set<AccountId>();
    for (const { row } of entries) {
      if (row.updates !== null) taken.add(row.updates);
      if (row.offer !== null) taken.add(row.offer.id);
    }
    for (const view of session.accounts.get()) {
      const why = entry.lost.has(view.id) ? 'lost' : offerable(view);
      if (why === null || taken.has(view.id)) continue;
      if (deps.account(view.id)?.sourceKey !== entry.server) continue;
      const { id, nickname, countdown } = view;
      entry.row = { ...entry.row, offer: { id, nickname, why, countdown, ticked: false } };
      return;
    }
  }

  // --- The ticks ---

  /** Changes the rows `which` names, while they can change. */
  function change(
    which: (row: ReceivedAccount) => boolean,
    to: (row: ReceivedAccount) => ReceivedAccount,
  ): void {
    if (saving || state.get().phase !== 'received') return;
    byItself = false;
    for (const entry of entries) {
      if (entry.row.canKeep && which(entry.row)) entry.row = to(entry.row);
    }
    publish();
  }

  const ticked =
    (on: boolean) =>
    (row: ReceivedAccount): ReceivedAccount => ({
      ...row,
      ticked: on,
      // Nothing saved is replaced without a tick of its own: it doesn't come back with the row's.
      offer: row.offer === null || on ? row.offer : { ...row.offer, ticked: false },
    });

  function checkAgain(): void {
    if (saving || state.get().phase !== 'received') return;
    for (const entry of entries) {
      const { row } = entry;
      if (row.result !== 'no-answer' || row.kept) continue;
      entry.queued = true;
      entry.anyway = row.ticked;
      entry.row = { ...row, result: 'checking', error: null, canKeep: true, ticked: true };
    }
    publish();
    pump(run);
  }

  async function keep(): Promise<KeepOutcome | null> {
    const now = state.get();
    if (now.phase !== 'received' || saving) return null;
    if (now.counts.ticked === 0 || now.counts.waiting) return null;
    const chosen = entries.filter((entry) => entry.row.ticked);
    byItself = false;
    saving = true;
    publish();
    const mine = run;
    const into = ({ row }: Entry): AccountId | undefined =>
      row.updates ?? (row.offer?.ticked === true ? row.offer.id : undefined);
    try {
      const { kept, opened, openError } = await accounts.keepAll(
        chosen.map((entry) => {
          const id = into(entry);
          return {
            draft: entry.draft,
            status: entry.row.status ?? UNCHECKED,
            nickname: entry.nickname,
            ...(id === undefined ? {} : { into: id }),
          };
        }),
      );
      let [saved, updated, replaced, failed] = [0, 0, 0, 0];
      let first: AccountId | null = null;
      for (const [i, entry] of chosen.entries()) {
        const one = kept[i];
        if (one === undefined) continue;
        if (!one.ok) {
          failed += 1;
          entry.row = { ...entry.row, saveError: one.error };
          continue;
        }
        first ??= one.value;
        if (entry.row.updates !== null) updated += 1;
        else if (entry.row.offer?.ticked === true) replaced += 1;
        else saved += 1;
        entry.row = { ...entry.row, kept: true, canKeep: false, ticked: false, saveError: null };
      }
      log.info('handoff: accounts kept', { saved, updated, replaced, failed });
      return { saved, updated, replaced, failed, first, opened, openError };
    } finally {
      saving = false;
      // Closed meanwhile, or another code asked for: nothing of this list shows any more.
      if (!mine.signal.aborted) publish();
    }
  }

  async function keepByItself(): Promise<KeepOutcome | null> {
    const now = state.get();
    if (now.phase !== 'received' || saving || !byItself) return null;
    if (now.counts.answered < now.counts.total) return null;
    if (deps.noAccounts?.() === true) return keep();
    // An account was saved meanwhile: the person chooses, with the rows matched again.
    const mine = run;
    byItself = false;
    saving = true;
    publish();
    await match(entries);
    saving = false;
    if (mine.signal.aborted) return null;
    log.info('handoff: an account was saved meanwhile, the list waits');
    for (const entry of entries) offerOn(entry);
    publish();
    return null;
  }

  function waitForKeep(): void {
    if (!byItself || saving) return;
    byItself = false;
    publish();
  }

  const stopWatching = [
    deps.lifecycle?.on('hidden', hide),
    deps.lifecycle?.on('visible', comeBack),
  ];
  void start();
  return {
    state,
    secondsLeft,
    newCode() {
      if (!disposed && !saving) void start();
    },
    retry() {
      if (disposed || state.get().phase !== 'unavailable') return;
      if (open === null) {
        void start();
        return;
      }
      // The code shows again; one more failed poll says so again.
      open.failures = HANDOFF_MAX_FAILED_POLLS - 1;
      askNow(open);
    },
    tick: (key, on) => change((row) => row.key === key, ticked(on)),
    tickAll: (on) => change(() => true, ticked(on)),
    tickOffer: (key, on) =>
      change(
        (row) => row.key === key && row.offer !== null,
        (row) => ({
          ...row,
          ticked: row.ticked || on,
          offer: row.offer === null ? null : { ...row.offer, ticked: on },
        }),
      ),
    checkAgain,
    keep,
    keepByItself,
    waitForKeep,
    dispose() {
      disposed = true;
      for (const stop of stopWatching) stop?.();
      restart();
    },
  };
}
