// The account chooser's view and what each choice does (CORE-19e; ADR-0020 §1.5, §9.1, §9.3, §9.6,
// §9.7, §10.4; OD-15; PRD US-69). Main thread, framework-free: US-69a's chooser, the header and
// Home read it.
//
// - The view: the device `Setting` `accounts.view` in salon-library's `settings` store
//   (`{ key, value, updatedAt }`, 03 §5.2), `all` until one is stored. `one` is the account in use,
//   so the record holds no AccountId; it is never in a route or the library. `load()` reads it at
//   start, and a `setView` made meanwhile wins. `setView` applies at once, then stores; a failed
//   write puts the stored view back, unless a newer `setView` was made, and rejects (op
//   `save-settings`), as the other device settings.
// - Taking part (§1.5): taking-part.ts over SessionService.accounts, the account in use first.
// - Together (§4.1, §9.7, §10.1): the view `all` and two or more taking part. Otherwise the screens
//   are the account in use's, exactly as before ADR-0020; always with one saved account.
// - The choices (§9.3): an account that isn't the account in use → US-07's switch (playback stops
//   first), then the view `one`; the account in use → the view `one` only; All accounts → the
//   view `all` only; the Accounts manager's Use this account → the switch only, the view kept.
//   The last choice wins: `chooseAccount` always goes through `activate`, whose queue knows which
//   account will be in use (`accounts` still names the old one while a switch runs), and a switch
//   that ends after a newer choice leaves the view to it.
// - The account a library record plays from (§10.4) and the expiry facts across the taking-part
//   accounts (§9.6): pure, over the same views.
// - Logs carry the view and codes only: never an AccountId, a nickname or a host.
import { toAppError, type AccountId, type LibraryKey } from '../../domain/index.ts';
import { derived, writable } from '../../ports/index.ts';
import type { AccountView, Countdown } from '../accounts/types.ts';
import { failAs } from '../accounts/rules.ts';
import type { LIBRARY_STORES } from '../library/library-db.ts';
import { ACCOUNTS_VIEW_SETTING, DEFAULT_ACCOUNTS_VIEW } from './limits.ts';
import { areTogether, takingPartOf } from './taking-part.ts';
import {
  ACCOUNTS_VIEWS,
  type AccountsExpiry,
  type AccountsViewDeps,
  type AccountsViewHandle,
  type AccountsViewMode,
  type ExpiryBannerFact,
  type ExpiryChipFact,
} from './types.ts';

/** A device `Setting` record (03 §5.2). */
interface SettingRecord {
  readonly key: string;
  readonly value: unknown;
  readonly updatedAt: number;
}

/**
 * salon-library's `settings` store, named here and checked against `LIBRARY_STORES` by its type
 * only, as the other-sources setting does: no runtime import of library-db.ts, so the module can
 * go into whichever chunk reads it. A rename of the store fails the type check here.
 */
const SETTINGS_STORE: typeof LIBRARY_STORES.settings = 'settings';

const isView = (value: unknown): value is AccountsViewMode =>
  (ACCOUNTS_VIEWS as readonly unknown[]).includes(value);

const sameIds = (a: readonly AccountId[], b: readonly AccountId[]): boolean =>
  a.length === b.length && a.every((id, i) => id === b[i]);

type Soon = Countdown & { readonly band: 'week' | 'warning' | 'danger' };
type Urgent = Countdown & { readonly band: 'warning' | 'danger' };

/** Within 7 days and not run out (US-09 AC1): the header chip's bands. */
const isSoon = (countdown: Countdown): countdown is Soon =>
  countdown.band === 'week' || countdown.band === 'warning' || countdown.band === 'danger';

/** Under 6 h (US-09 AC4): the banner's bands. */
const isUrgent = (countdown: Countdown): countdown is Urgent =>
  countdown.band === 'warning' || countdown.band === 'danger';

/** The account has expired: its provider says so, or its countdown ran out (US-07 AC3, US-09 AC5). */
const hasExpired = (view: AccountView): boolean =>
  view.status.state === 'expired' || view.countdown.band === 'expired';

const minutesOf = (countdown: Countdown): number => countdown.minutesLeft ?? 0;

/**
 * The expiry facts across the taking-part accounts (ADR-0020 §9.6; 05 §4.4, §4.5). The chip: the
 * taking-part account with the fewest minutes left within 7 days (each by its own provider's clock,
 * US-09 AC3); a tie keeps the taking-part order (the account in use first). The banners: the
 * account in use's when it has expired, then the chip's account when it has under 6 h left (the
 * soonest within 7 days is the soonest under 6 h, when there is one).
 */
function expiryOf(views: readonly AccountView[], takingPart: readonly AccountId[]): AccountsExpiry {
  const byId = new Map(views.map((view) => [view.id, view]));
  let chip: ExpiryChipFact | null = null;
  for (const id of takingPart) {
    const countdown = byId.get(id)?.countdown;
    if (countdown === undefined || !isSoon(countdown)) continue;
    if (chip === null || minutesOf(countdown) < minutesOf(chip.countdown)) {
      chip = { accountId: id, countdown };
    }
  }
  const banners: ExpiryBannerFact[] = [];
  const inUse = views.find((view) => view.isActive);
  if (inUse !== undefined && hasExpired(inUse)) {
    banners.push({ kind: 'expired', accountId: inUse.id });
  }
  if (chip !== null && isUrgent(chip.countdown)) {
    banners.push({ kind: 'expiring', accountId: chip.accountId, countdown: chip.countdown });
  }
  return { chip, banners };
}

const sameCountdown = (a: Countdown, b: Countdown): boolean =>
  a.band === b.band && a.minutesLeft === b.minutesLeft;

const sameBanner = (a: ExpiryBannerFact, b: ExpiryBannerFact): boolean => {
  if (a.accountId !== b.accountId) return false;
  if (a.kind === 'expired') return b.kind === 'expired';
  return b.kind === 'expiring' && sameCountdown(a.countdown, b.countdown);
};

/** The same facts on screen: no new render while no minute shown has changed. */
function sameExpiry(a: AccountsExpiry, b: AccountsExpiry): boolean {
  const sameChip =
    a.chip === null || b.chip === null
      ? a.chip === b.chip
      : a.chip.accountId === b.chip.accountId && sameCountdown(a.chip.countdown, b.chip.countdown);
  return (
    sameChip &&
    a.banners.length === b.banners.length &&
    a.banners.every((banner, i) => {
      const other = b.banners[i];
      return other !== undefined && sameBanner(banner, other);
    })
  );
}

export function createAccountsView(deps: AccountsViewDeps): AccountsViewHandle {
  const { session, db, clock, log } = deps;
  const view = writable<AccountsViewMode>(DEFAULT_ACCOUNTS_VIEW);
  /** The view the device keeps, as far as this page knows: a failed write goes back to it. */
  let kept: AccountsViewMode = DEFAULT_ACCOUNTS_VIEW;
  /** Counts `setView`: a stored value read after one, or an older write that fails, sets no view. */
  let writes = 0;
  /** Counts `chooseAccount` and `setView`: a switch that ends after a newer one sets no view. */
  let choice = 0;

  const takingPart = derived([session.accounts], ([views]) => takingPartOf(views), sameIds);
  const together = derived(
    [view, takingPart, session.accounts],
    ([shown, ids, views]) => shown === 'all' && areTogether(views, ids),
  );
  const expiry = derived(
    [session.accounts, takingPart],
    ([views, ids]) => expiryOf(views, ids),
    sameExpiry,
  );

  const inUse = (): AccountId | undefined => session.accounts.get().find((v) => v.isActive)?.id;
  const libraryOf = (id: AccountId): LibraryKey | undefined => deps.account(id)?.libraryKey;

  function setView(next: AccountsViewMode): Promise<void> {
    const before = view.get();
    choice += 1;
    writes += 1;
    const mine = writes;
    view.set(next);
    if (next !== before) log.info('accounts view: changed', { view: next });
    const record: SettingRecord = {
      key: ACCOUNTS_VIEW_SETTING,
      value: next,
      updatedAt: clock.now(),
    };
    return new Promise<void>((resolve) => {
      resolve(db.put<SettingRecord>(SETTINGS_STORE, record));
    }).then(
      () => {
        kept = next;
      },
      (caught: unknown) => {
        const failure = failAs(caught, 'save-settings');
        log.warn('accounts view: the view was not saved', { code: failure.error.code });
        if (mine === writes) view.set(kept);
        throw failure;
      },
    );
  }

  return {
    view,
    takingPart,
    together,
    expiry,
    setView,

    async chooseAccount(id) {
      choice += 1;
      const mine = choice;
      // US-07 AC2: SessionService stops playback before a switch, and nothing when the account is
      // in use already. A failure keeps the view.
      await session.activate(id);
      if (mine === choice) await setView('one');
    },

    chooseAll: () => setView('all'),

    use: (id) => session.activate(id),

    playsFrom(libraryKey) {
      if (!together.get()) {
        const id = inUse();
        return id !== undefined && libraryOf(id) === libraryKey ? id : null;
      }
      return takingPart.get().find((id) => libraryOf(id) === libraryKey) ?? null;
    },

    async load() {
      try {
        const record = await db.get<SettingRecord>(SETTINGS_STORE, ACCOUNTS_VIEW_SETTING);
        const value = record?.value;
        if (writes === 0 && isView(value)) {
          kept = value;
          view.set(value);
        }
      } catch (caught) {
        log.warn('accounts view: the view was not read', {
          code: toAppError(caught, 'load-library').code,
        });
      }
    },
  };
}
