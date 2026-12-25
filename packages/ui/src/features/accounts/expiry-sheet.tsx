// What the expiry line opens (US-09 AC4; UI-13b b8; 05 §4.5 item 4), a lazy chunk: the banner's sentence
// as the title, and what its buttons did.
// - **Replace** (first) opens the account's replace form (US-08: same nickname, place and favourites).
// - **Receive from my phone** on the TV with the companion, for the account in use (US-05a).
// - **Switch account** opens the switcher (US-07), or the Accounts manager where there is none, while
//   another saved account is Active; not under All accounts, where the others already show (US-69 AC6).
// - **Not now** hides the line until the next start or the 1 h mark (expiry-banner-model.ts).
import { SideSheet, type SideSheetRow } from '../../components/side-sheet.tsx';
import { isolate } from '../../i18n/bidi.ts';
import type { Translator } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useUiMode } from '../../shell/context.ts';
import { timeLeft } from '../../shell/header/expiry.ts';
import type { AppContext } from '../../shell/types.ts';
import type { ExpiryBannerModel, ExpiryNotice } from './expiry-banner-model.ts';
import type { AccountsDeps } from './types.ts';

const ID = 'expiry';
const TITLE_ID = `${ID}-title`;

function wordsOf(notice: ExpiryNotice, translator: Pick<Translator, 't' | 'format'>): string {
  const { t, format } = translator;
  const name = notice.name === undefined ? undefined : isolate(notice.name);
  if (notice.kind === 'expiring') {
    const left = timeLeft(notice.countdown, translator);
    return name === undefined
      ? t('accounts.banner.expiring', left)
      : t('accounts.banner.expiring.named', name, left);
  }
  if (name !== undefined) return t('accounts.banner.expired.named', name);
  return notice.expiresAt === undefined
    ? t('accounts.banner.expired.unknown')
    : t('accounts.banner.expired', format.dateTime(notice.expiresAt));
}

export interface ExpirySheetOptions {
  readonly deps: Pick<AccountsDeps, 'replace' | 'receive'>;
  /** The Accounts manager: Switch account's way where the shell has no switcher. */
  readonly manager: string;
  readonly model: ExpiryBannerModel;
  readonly notice: ExpiryNotice;
}

function ExpirySheet(
  props: ExpirySheetOptions & { readonly ctx: AppContext; readonly close: () => void },
) {
  const translator = useTranslator();
  const { t } = translator;
  const tv = useUiMode() === 'tv';
  const { ctx, close, deps, model, notice } = props;
  const { receive } = deps;
  const go = (path: string) => (): void => {
    close();
    ctx.navigation.navigate(path);
  };
  const rows: SideSheetRow[] = [
    {
      id: 'replace',
      icon: 'edit',
      label: t('accounts.banner.replace'),
      onPress: go(deps.replace(notice.id)),
    },
  ];
  if (tv && receive?.available.get() === true && notice.name === undefined) {
    rows.push({
      id: 'receive',
      icon: 'phone',
      label: t('handoff.receive.open'),
      onPress: go(receive.path),
    });
  }
  if (model.canSwitch.get()) {
    rows.push({
      id: 'switch',
      icon: 'all-accounts',
      label: t('accounts.banner.switch'),
      onPress: () => {
        if (ctx.switcher === undefined) {
          go(props.manager)();
          return;
        }
        close();
        ctx.switcher.open(ctx, { from: 'screen' });
      },
    });
  }
  rows.push({
    id: 'later',
    icon: 'close',
    label: t('accounts.banner.later'),
    onPress: () => {
      close();
      model.dismiss(notice.id);
    },
  });
  return (
    <SideSheet
      id={ID}
      titleId={TITLE_ID}
      title={wordsOf(notice, translator)}
      groups={[{ id: 'actions', rows }]}
      onClose={close}
    />
  );
}

export function openExpirySheet(ctx: AppContext, options: ExpirySheetOptions): void {
  ctx.overlays.openDialog({
    labelledBy: TITLE_ID,
    render: (close) => <ExpirySheet {...options} ctx={ctx} close={close} />,
  });
}
