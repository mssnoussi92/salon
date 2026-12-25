// The expiry line at the top of Home (US-09 AC4, US-07 AC3; NOTIF-01; UI-13b b8; 05 §4.5 item 4,
// §4.14.1, §5.4): one line under the title's or the top line, a pill with its icon, "“Trial” ends in
// 5 h 12 min", which opens a sheet with what one can do (expiry-sheet.tsx, a chunk of its own).
// - Under 6 h, amber with the warning shape; under 1 h and once expired, red with the alert shape. The
//   countdown is the accounts control's, in the same words (`timeLeft`), and nothing of the host, the
//   user name or the password shows (US-10).
// - It names its account where two or more are saved (05 §4.5), a long nickname cut before the time is;
//   with one, "This account" (US-69 AC8: no account names).
// - One at a time, the most urgent (expiry-banner-model.ts); the next takes its place. "Update available"
//   comes after any (shell-view.tsx).
// - It never takes the focus: Up from Home's first row reaches it, Up again the sections (05 §5.4).
// The line and its rules are in Home's chunk (CHORE-SIZE-17), so the line and Home are drawn together.
import type { ComponentType } from 'preact';
import { isolate } from '../../i18n/bidi.ts';
import type { Translator } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp } from '../../shell/context.ts';
import { timeLeft } from '../../shell/header/expiry.ts';
import { useNoticeLine } from '../../shell/stage/use-stage.ts';
import type { AppContext } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { createExpiryBanner, type ExpiryNotice } from './expiry-banner-model.ts';
import type { AccountsDeps, ManagedAccount } from './types.ts';

/** The longest nickname the line takes: with it and the longest time, it keeps to one line on a TV. */
const NAME_MAX = 24;

function shortened(name: string): string {
  const letters = Array.from(name);
  return letters.length <= NAME_MAX
    ? name
    : `${letters
        .slice(0, NAME_MAX - 1)
        .join('')
        .trimEnd()}…`;
}

function lineOf(
  notice: ExpiryNotice,
  list: readonly ManagedAccount[],
  translator: Pick<Translator, 't' | 'format'>,
): string {
  const { t } = translator;
  const nickname =
    list.length < 2 ? undefined : list.find((each) => each.id === notice.id)?.nickname;
  const name = nickname === undefined ? undefined : isolate(shortened(nickname));
  if (notice.kind === 'expired') {
    return name === undefined ? t('accounts.line.ended') : t('accounts.line.ended.named', name);
  }
  const left = timeLeft(notice.countdown, translator);
  return name === undefined
    ? t('accounts.line.ends', left)
    : t('accounts.line.ends.named', name, left);
}

/**
 * What Home draws (nothing of its own: the line is the shell's), over the same saved accounts as the
 * manager and the switcher; `manager` is the Accounts manager's route. Made once for the page's life, so
 * what Not now hid stays hidden.
 */
export function expiryLineOf(deps: AccountsDeps, manager: string): ComponentType {
  const model = createExpiryBanner(deps.accounts, deps.view);
  const open = async (ctx: AppContext, notice: ExpiryNotice): Promise<void> => {
    try {
      const { openExpirySheet } = await import('./expiry-sheet.tsx');
      openExpirySheet(ctx, { deps, manager, model, notice });
    } catch {
      // The chunk didn't come: what the sheet offers first.
      ctx.navigation.navigate(deps.replace(notice.id));
    }
  };
  return function ExpiryLine() {
    const ctx = useApp();
    const translator = useTranslator();
    const notice = useStore(model.notices)[0];
    const list = useStore(deps.accounts.list);
    useNoticeLine(
      notice === undefined
        ? null
        : {
            icon:
              notice.kind === 'expiring' && notice.countdown.band === 'warning'
                ? 'warning'
                : 'alert',
            text: lineOf(notice, list, translator),
            onOpen: () => void open(ctx, notice),
          },
    );
    return null;
  };
}
