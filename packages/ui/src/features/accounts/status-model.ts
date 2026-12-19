// An account's Status (S08, `#/accounts/:id`; US-50 AC1–AC2; 05 §4.13, §4.14.1, §4.15.2): the
// screen's model, framework-free so its rules are tested without a view. It shows the saved account
// the route names as the root lists it (CORE-11a's view, its countdown republished as minutes
// pass): the account menu's Status opens the row's account, an error about the account in use opens
// that one's (OD-11: any number saved, nothing here assumes one).
// - Check now: CORE-11a's paced check (`refreshStatus(id, 'user')`, at most one per 30 s per
//   account, US-06 AC4, US-55 AC4). It works again 30 s after the last check, pressed here or made
//   elsewhere (the manager's opening, a start, the 30 min timer: the status's `checkedAt`), and
//   the screen says how long until then, each second (05 §4.13).
// - Its answer in place: the rows follow the account; a check that failed is the account's
//   `checkError` until one answers (a check made elsewhere too). Never retried by itself (03 §6.2).
// - The user name partly hidden (`US•••`, US-50 AC2): the root reads the stored login and masks it.
// - Opening the screen sends nothing: the household asks with Check now.
import { parseAccountId, type AccountId } from '@salon/core/domain';
import { derived, writable, type ReadableStore } from '@salon/core/ports';
import type { AppContext, RouteParams, ScreenModel } from '../../shell/types.ts';
import { usable } from './expiry-banner-model.ts';
import type { AccountsDeps, ManagedAccount } from './types.ts';

/** At most one check per account in this window (05 §4.13; CORE-11a's `STATUS_MIN_INTERVAL_MS`). */
export const CHECK_INTERVAL_MS = 30_000;

const SECOND_MS = 1000;

/** "Last checked 2 min ago" is renewed this often while Check now works. */
const QUIET_TICK_MS = 30_000;

/** What Check now pressed on this screen did: nothing yet, running, answered, or failed. */
type CheckPress = 'idle' | 'checking' | 'checked' | 'failed';

export interface StatusModel extends ScreenModel {
  /** The account the route names, as the root lists it; null when it isn't saved (any more). */
  readonly account: ReadableStore<ManagedAccount | null>;
  /** Its user name partly hidden (`US•••`); undefined while it's read; null when none is stored. */
  readonly user: ReadableStore<string | null | undefined>;
  readonly pressed: ReadableStore<CheckPress>;
  /** Whole seconds until Check now works again, at most 30; 0: it works now. */
  readonly wait: ReadableStore<number>;
  /** The Clock's now: renewed each second while Check now waits, else every 30 s. */
  readonly now: ReadableStore<number>;
  /** Another saved account is Active: a failed check offers Switch account (US-51 AC2). */
  readonly canSwitch: ReadableStore<boolean>;
  /** Check now: the paced check, once Check now works; nothing while it waits or one runs. */
  checkNow(): Promise<void>;
  /** Replace details… (US-08): the account form's replace mode for this account. */
  replace(): void;
  /** ‹ Back (05 P4): the previous screen. */
  back(): void;
}

/** Whole seconds left of the window that started at `since`; 0 once it has passed. */
function secondsLeft(since: number, now: number): number {
  const left = Math.ceil((since + CHECK_INTERVAL_MS - now) / SECOND_MS);
  return Math.max(0, Math.min(CHECK_INTERVAL_MS / SECOND_MS, left));
}

export function createStatusModel(
  ctx: AppContext,
  deps: Pick<AccountsDeps, 'accounts' | 'replace'>,
  params: RouteParams,
): StatusModel {
  const { accounts } = deps;
  const { clock } = ctx;
  const id: AccountId | null = parseAccountId(params['id'] ?? '');
  const account = derived(
    [accounts.list],
    ([list]) => (id === null ? undefined : list.find((each) => each.id === id)) ?? null,
  );
  const canSwitch = derived([accounts.list], ([list]) =>
    list.some((each) => each.id !== id && usable(each)),
  );
  const user = writable<string | null | undefined>(id === null ? null : undefined);
  const pressed = writable<CheckPress>('idle');
  const now = writable(clock.now());
  /** When Check now was last pressed here (the Clock's time); 0: not yet. */
  const sent = writable(0);
  const wait = derived([account, sent, now], ([shown, pressedAt, at]) =>
    shown === null ? 0 : secondsLeft(Math.max(pressedAt, shown.status.checkedAt), at),
  );
  let disposed = false;

  // One timer: each second while Check now waits, else every 30 s for "Last checked".
  let stop = (): void => undefined;
  const tick = (): void => {
    stop();
    if (disposed) return;
    stop = clock.after(wait.get() > 0 ? SECOND_MS : QUIET_TICK_MS, () => {
      now.set(clock.now());
      tick();
    });
  };
  // A check answered elsewhere starts the wait again: the timer follows.
  const unfollow = account.subscribe(() => {
    now.set(clock.now());
    tick();
  });
  tick();

  if (id !== null) {
    accounts.maskedUser(id).then(
      (shown) => {
        if (!disposed) user.set(shown);
      },
      () => {
        if (!disposed) user.set(null);
      },
    );
  }

  return {
    account,
    user,
    pressed,
    wait,
    now,
    canSwitch,

    async checkNow() {
      const shown = account.get();
      if (shown === null || shown.checking || pressed.get() === 'checking' || wait.get() > 0) {
        return;
      }
      const at = clock.now();
      sent.set(at);
      now.set(at);
      pressed.set('checking');
      tick();
      await accounts.refresh(shown.id);
      if (disposed) return;
      pressed.set((account.get()?.checkError ?? null) === null ? 'checked' : 'failed');
    },

    replace() {
      if (id !== null && account.get() !== null) ctx.navigation.navigate(deps.replace(id));
    },

    back() {
      ctx.navigation.back();
    },

    dispose() {
      disposed = true;
      unfollow();
      stop();
    },
  };
}
