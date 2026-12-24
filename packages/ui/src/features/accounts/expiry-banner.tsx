// The expiry banner at the top of Home (US-09 AC4, US-07 AC3; NOTIF-01; 05 §4.5 item 1 and its
// wireframes, §4.14.1 "Banner", §2.3, §5.4, §5.8): the kit's Banner, above "Update available".
// - "(!) This account expires in 5 h 12 min." under 6 h, amber, the warning shape; red with the
//   alert shape under 1 h; "(x) This account expired on Mon 7 Dec, 21:40." once it has. The phone
//   says it shorter, "Expires in 5 h 12 min.", as 05's phone wireframe does. The countdown is the
//   header chip's, in the same words (`timeLeft`), and nothing of the host, the user name or the
//   password shows (US-10).
// - **Replace** (first, where the focus lands when the banner is entered) opens the account's
//   replace form (US-08: same nickname, place and favourites); **Switch account** ("Switch" on the
//   phone) opens the account switcher (US-07), or the Accounts manager where there is none, while
//   another saved account is Active; ✕ hides it until the next start or the 1 h mark
//   (expiry-banner-model.ts). With the companion, TV mode adds **Receive from my phone** between
//   Replace and Switch account (US-05a; 05 §4.5), for the account in use's banner.
// - Under All accounts (US-69 AC6; 05 §4.5): up to two, each naming its account ("“Backup” expires
//   in 5 h 12 min."; the account in use's once it has expired: "“Trial” has expired. Its channels
//   and films are left out until you replace its details."), with Replace for it and ✕ only.
// - It never takes the focus: Up from Home's first row reaches it, Up again the tabs (05 §5.4).
// The view and its rules are in Home's chunk (CHORE-SIZE-17): Home puts them in the shell as it
// opens (`expiryBanner`, index.ts), so the banner and Home are drawn together.
import { derived, writable } from '@salon/core/ports';
import { Banner, type PanelAction } from '../../components/feedback.tsx';
import { isolate } from '../../i18n/bidi.ts';
import type { Translator } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { timeLeft } from '../../shell/header/expiry.ts';
import type { HomeBanner } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import {
  createExpiryBanner,
  type ExpiryBannerModel,
  type ExpiryNotice,
} from './expiry-banner-model.ts';
import type { AccountsDeps } from './types.ts';

/**
 * The banner's focus zone in the banner scope: `banner/expiry`, its buttons `banner/expiry.…`; under
 * All accounts the expired account in use's is `banner/expired`, above the soonest-expiring one's.
 */
const idOf = (notice: ExpiryNotice): string =>
  notice.name !== undefined && notice.kind === 'expired' ? 'expired' : 'expiry';

/** The sentence: the phone's shorter one when `short` (05 §4.5 phone wireframe). */
function wordsOf(
  notice: ExpiryNotice,
  short: boolean,
  translator: Pick<Translator, 't' | 'format'>,
): string {
  const { t, format } = translator;
  const name = notice.name === undefined ? undefined : isolate(notice.name);
  if (notice.kind === 'expiring') {
    const left = timeLeft(notice.countdown, translator);
    if (name !== undefined) return t('accounts.banner.expiring.named', name, left);
    return short ? t('accounts.banner.expiring.short', left) : t('accounts.banner.expiring', left);
  }
  if (name !== undefined) return t('accounts.banner.expired.named', name);
  return notice.expiresAt === undefined
    ? t('accounts.banner.expired.unknown')
    : t('accounts.banner.expired', format.dateTime(notice.expiresAt));
}

interface ExpiryBannerProps {
  readonly notice: ExpiryNotice;
  /** Its place among the banners, from the top. */
  readonly order: number;
  readonly model: ExpiryBannerModel;
  readonly replace: AccountsDeps['replace'];
  /** The Accounts manager: Switch account's way where the shell has no switcher. */
  readonly manager: string;
  /** Receive from my phone (US-05a), while the companion offers it. */
  readonly receive: AccountsDeps['receive'];
}

/** No companion: Receive from my phone never shows. */
const NEVER = writable(false);

function ExpiryBanner({ notice, order, model, replace, manager, receive }: ExpiryBannerProps) {
  const translator = useTranslator();
  const { t } = translator;
  const ctx = useApp();
  const mode = useUiMode();
  const short = mode === 'touch';
  const canSwitch = useStore(model.canSwitch);
  const receiving = useStore(receive?.available ?? NEVER);
  const id = idOf(notice);
  const actions: PanelAction[] = [
    {
      id: `${id}.replace`,
      label: t('accounts.banner.replace'),
      onPress: () => void ctx.navigation.navigate(replace(notice.id)),
    },
  ];
  // The account in use's banner on TV, with the companion (05 §4.5): Receive from my phone.
  if (receive !== undefined && receiving && mode === 'tv' && notice.name === undefined) {
    actions.push({
      id: `${id}.receive`,
      label: t('handoff.receive.open'),
      onPress: () => void ctx.navigation.navigate(receive.path),
    });
  }
  if (canSwitch) {
    actions.push({
      id: `${id}.switch`,
      label: t(short ? 'accounts.banner.switch.short' : 'accounts.banner.switch'),
      onPress: () => {
        if (ctx.switcher === undefined) void ctx.navigation.navigate(manager);
        else ctx.switcher.open(ctx, { from: 'screen' });
      },
    });
  }
  const amber = notice.kind === 'expiring' && notice.countdown.band === 'warning';
  return (
    <Banner
      id={id}
      order={order}
      kind={amber ? 'warning' : 'danger'}
      text={wordsOf(notice, short, translator)}
      actions={actions}
      onDismiss={() => model.dismiss(notice.id)}
    />
  );
}

function ExpiryBanners(props: Omit<ExpiryBannerProps, 'notice' | 'order'>) {
  const notices = useStore(props.model.notices);
  return (
    <>
      {notices.map((notice, i) => (
        <ExpiryBanner key={notice.id} {...props} notice={notice} order={i} />
      ))}
    </>
  );
}

/**
 * The account in use's banner for the top of Home, or under All accounts up to two, over the same
 * saved accounts as the manager and the switcher; `manager` is the Accounts manager's route.
 */
export function expiryBannerOf(deps: AccountsDeps, manager: string): HomeBanner {
  const model = createExpiryBanner(deps.accounts, deps.view);
  const { replace, receive } = deps;
  return {
    count: derived([model.notices], ([notices]) => notices.length),
    View: () => (
      <ExpiryBanners model={model} replace={replace} manager={manager} receive={receive} />
    ),
  };
}
