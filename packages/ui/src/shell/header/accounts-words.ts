// What the accounts control says (UI-13c, UI-13b; 05 §4.4): its icon, its accessible name, and the mark on
// the icon's corner when an account ends. Its visible words are each frame's: the title's line on touch has
// them for one account of several only, the laptop's top line always, the TV's while the remote is on it.
import { isolate } from '../../i18n/bidi.ts';
import type { Translator } from '../../i18n/types.ts';
import type { IconName } from '../../icons/index.ts';
import type { HeaderAccountsView, HeaderAccountView } from '../types.ts';
import { accountExpiryChip, expiryChip, hasExpired } from './expiry.ts';

interface AccountsWords {
  readonly icon: IconName;
  /** The view in full, then who ends and in how long, which the mark doesn't say. */
  readonly name: string;
  /** An account ends within 7 days, or has ended (05 §2.3's shapes); null: neither. */
  readonly mark: {
    readonly icon: IconName;
    readonly danger: boolean;
    /** In under 6 h, or it has ended: the TV's mark waits for that. */
    readonly soon: boolean;
  } | null;
  /** The mark in words, "23 h 41 min" or "Expired": the TV's control has them while the remote is on it. */
  readonly left: string | null;
}

/**
 * The control names the view: All accounts, or the account chosen. Its mark is about the account shown;
 * under All accounts about the taking-part one that ends soonest: "All accounts, “Trial Monday” ends in
 * 23 h 41 min".
 */
export function accountsWords(
  account: HeaderAccountView,
  several: HeaderAccountsView | null,
  translator: Pick<Translator, 't' | 'format'>,
): AccountsWords {
  const { t } = translator;
  const all = several?.view === 'all';
  const soonest = all ? several.expiry : null;
  const chip = all
    ? soonest && expiryChip(soonest.countdown, translator)
    : accountExpiryChip(account.status, account.countdown, translator);
  const ended = all
    ? soonest?.countdown.band === 'expired'
    : hasExpired(account.status, account.countdown);
  const view = all
    ? t('header.view.all')
    : t(several === null ? 'header.account' : 'header.view.showing', isolate(account.nickname));
  const whose = soonest === null ? null : isolate(soonest.nickname);
  return {
    icon: all ? 'all-accounts' : 'account',
    name:
      chip === null
        ? view
        : `${view}, ${ended ? t('header.ended', whose) : t('header.ends', whose, chip.text)}`,
    mark:
      chip?.icon === undefined
        ? null
        : { icon: chip.icon, danger: chip.kind === 'danger', soon: chip.kind !== 'neutral' },
    left: chip?.text ?? null,
  };
}
