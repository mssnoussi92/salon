// The TV's header, which every top-level screen shares (UI-07; 05 UX-5, §3.2, §4.4, §5.4, §8.2 TopNav,
// AccountStrip, AccountChip): the account strip (the wordmark, the clock, the expiry chip, the
// account chip) over the section tabs, two lines that slide up while the screen's list is past its
// first line. The laptop has its own line (shell/desktop, UI-13b), touch its title's line and its table
// (shell/touch, UI-13c); what they share of it is here: the tabs' keys and the switcher. Its focus
// scope sits above every screen's in the engine's root column: Up from a screen's first line reaches the
// current tab, Up from the tabs the account chip, Down from the chip the current tab, Down from a tab the
// screen's remembered zone (05 §5.4). With two or more saved accounts the chip names the view, All
// accounts or the one shown, and the expiry chip is the soonest-expiring account's under All accounts
// (US-69).
import type { InputAction, InputEvent } from '@salon/core/ports';
import type { FocusSource, FocusTarget } from '@salon/focus';
import { useMemo, useState } from 'preact/hooks';
import { StatusBadge, type StatusBadgeProps } from '../../components/badges.tsx';
import { Tab } from '../../components/choice.tsx';
import { cx, useControl } from '../../components/control.ts';
import { isolate } from '../../i18n/bidi.ts';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { useApp } from '../context.ts';
import { FocusScope, FocusZone, useFocusEngine } from '../focus/index.ts';
import type { HeaderAccountsView, HeaderAccountView, TopSection } from '../types.ts';
import { useStore } from '../use-store.ts';
import { accountExpiryChip, expiryChip, hasExpired } from './expiry.ts';
import { HEADER_SCOPE, tabId, tabOf, type HeaderModel } from './header-model.ts';
import styles from './header.module.css';
import { TOP_SECTIONS } from './sections.ts';

const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];
const { truncate, tabularNums, visuallyHidden } = UTILITY_CLASSES;

/** The clock, hours and minutes in the interface language's form ("21:40", 05 §7.6). */
function Clock({ model }: { readonly model: HeaderModel }) {
  const { format } = useTranslator();
  const now = useStore(model.now);
  return <p class={cx(styles.clock, tabularNums)}>{format.time(now)}</p>;
}

/**
 * The expiry chip (US-09 AC1, AC2; 05 §2.3): within 7 days, a shape and the time left (the
 * warning chip under 6 h, the danger chip under 1 h), and `(x) Expired` once it has; nothing for
 * more than 7 days, no expiry or an unknown one. Screen readers hear "Expires in 23 h 41 min".
 * The account in use's: a switch shows the new one's (OD-11). Under All accounts, the taking-part
 * account that expires soonest, which screen readers hear by its name: "“Backup” expires in
 * 23 h 41 min" (US-69 AC6).
 */
function ExpiryChip(props: {
  readonly account: HeaderAccountView;
  readonly several: HeaderAccountsView | null;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const { account, several } = props;
  let chip: StatusBadgeProps | null;
  let before: string | null = null;
  if (several?.view === 'all') {
    const { expiry } = several;
    chip = expiry === null ? null : expiryChip(expiry.countdown, translator);
    if (expiry !== null) before = t('header.expiry.of', isolate(expiry.nickname));
  } else {
    chip = accountExpiryChip(account.status, account.countdown, translator);
    if (!hasExpired(account.status, account.countdown)) before = t('header.expiry.in');
  }
  if (chip === null) return null;
  return (
    <p class={styles.expiry}>
      {before !== null && <span class={visuallyHidden}>{`${before} `}</span>}
      <StatusBadge {...chip} />
    </p>
  );
}

interface AccountChipProps {
  readonly account: HeaderAccountView;
  readonly several: HeaderAccountsView | null;
  readonly order: number;
  readonly open: boolean;
  readonly onOpen: () => void;
}

/**
 * The account chip (05 §4.4): its icon, its words cut to one line and ▾. One saved account: its
 * nickname. Two or more (US-69): the view, "All accounts" or the nickname of the account shown, named
 * "Showing: ‹view›". It opens the account switcher (US-07), which is then the chooser.
 */
function AccountChip({ account, several, order, open, onOpen }: AccountChipProps) {
  const { t } = useTranslator();
  const ref = useControl('account', { order });
  const { nickname } = account;
  const all = several?.view === 'all';
  const view = all ? t('header.view.all') : isolate(nickname);
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.chip, ...CONTROL)}
      aria-haspopup="dialog"
      aria-expanded={open ? 'true' : 'false'}
      aria-label={several === null ? undefined : t('header.view.showing', view)}
      onClick={onOpen}
    >
      <Icon name={all ? 'all-accounts' : 'account'} />
      {all ? (
        <span class={cx(styles.chipName, truncate)}>{view}</span>
      ) : (
        <ProviderText as="span" text={nickname} class={cx(styles.chipName, truncate)} />
      )}
      <Icon name="chevron-down" />
    </button>
  );
}

interface TabsProps {
  readonly model: HeaderModel;
  readonly section: TopSection;
  readonly order: number;
}

/**
 * What the section tabs do with the focus, in the header and on the table (05 UX-5): they select on
 * focus after 350 ms, and the key that leads into the screen (`into`: Down from the header, Up from
 * the table at the foot, Right from the one at the side) on a tab not selected yet selects it at once
 * and goes in.
 */
export function useTabKeys(model: HeaderModel, into: InputAction) {
  return useMemo(
    () => ({
      reveal: (at: FocusTarget, source: FocusSource) => {
        const focused = tabOf(at.id);
        if (focused !== undefined) model.focused(focused, source);
      },
      onAction: (event: InputEvent, at: FocusTarget) => {
        if (event.action !== into || event.phase !== 'down') return undefined;
        const focused = tabOf(at.id);
        return focused !== undefined && model.enter(focused) ? true : undefined;
      },
    }),
    [model, into],
  );
}

/**
 * The section tabs (05 UX-5): OK, a click or a tap selects at once and moves into the content.
 * Entering the band always lands on the current tab.
 */
function Tabs({ model, section, order }: TabsProps) {
  const { t } = useTranslator();
  const keys = useTabKeys(model, 'down');
  return (
    <nav class={styles.nav} aria-label={t('header.sections')}>
      <FocusZone
        id="tabs"
        layout="row"
        order={order}
        rememberLast={false}
        defaultChild={tabId(section)}
        reveal={keys.reveal}
        onAction={keys.onAction}
        class={styles.tabs}
      >
        {TOP_SECTIONS.map((def) => (
          <div key={def.id} class={cx(styles.slot, def.apart === true && styles.apart)}>
            <Tab
              id={tabId(def.id)}
              label={t(def.label)}
              selected={def.id === section}
              onSelect={() => model.choose(def.id)}
              {...(def.apart === true ? { icon: def.icon } : {})}
            />
          </div>
        ))}
      </FocusZone>
    </nav>
  );
}

export interface HeaderProps {
  readonly model: HeaderModel;
  /**
   * The wall's top line over the TV's rebuilt screens (UI-21; 05 §3.2): the sections, then the accounts,
   * on one line, which their sheet draws (shell/tv/tv.module.css). Else the accounts stand over the tabs.
   */
  readonly oneLine: boolean;
}

/** The header of the top screen's section; nothing when the screen has none (03 §3.6). */
export function Header({ model, oneLine }: HeaderProps) {
  const section = useStore(model.section);
  return section === null ? null : <HeaderBar model={model} section={section} oneLine={oneLine} />;
}

/**
 * The account switcher under the control that names the view (US-07; S06): a popover under the TV
 * header's chip and the laptop's, a sheet from the touch line's button. `open` says so (`aria-expanded`).
 */
export function useSwitcher(): { readonly open: boolean; readonly onOpen: () => void } {
  const app = useApp();
  const [open, setOpen] = useState(false);
  return {
    open,
    onOpen() {
      const { switcher } = app;
      if (switcher === undefined || open) return;
      setOpen(true);
      switcher.open(app, { from: 'chip', onClose: () => setOpen(false) });
    },
  };
}

function HeaderBar({ model, section, oneLine }: HeaderProps & { readonly section: TopSection }) {
  const { t } = useTranslator();
  const app = useApp();
  const account = useStore(model.account);
  const several = useStore(model.several);
  const covered = useStore(app.overlays.dialogOpen);
  const collapsed = useStore(model.collapsed);
  const switcher = useSwitcher();
  return (
    <FocusScope scope={HEADER_SCOPE} order={-1}>
      <header
        class={cx(styles.header, collapsed && styles.collapsed)}
        aria-hidden={covered ? true : undefined}
      >
        <FocusZone
          id="bar"
          layout={oneLine ? 'row' : 'column'}
          rememberLast={false}
          defaultChild="tabs"
          class={styles.bar}
        >
          <p class={styles.brand}>
            <span class={styles.wordmark}>{t('shell.app.name')}</span>
            {app.env.staging && <span class={styles.staging}>{t('shell.staging')}</span>}
          </p>
          <div class={styles.status}>
            <Clock model={model} />
            {account !== null && (
              <>
                <ExpiryChip account={account} several={several} />
                <AccountChip
                  account={account}
                  several={several}
                  order={oneLine ? 1 : 0}
                  {...switcher}
                />
              </>
            )}
          </div>
          <Tabs model={model} section={section} order={oneLine ? 0 : 1} />
        </FocusZone>
      </header>
    </FocusScope>
  );
}

/**
 * For a screen's list or grid (UI-04 `onScrolled`): tells the header the list left its first
 * line, so in TV mode both header lines slide away and the screen gains their height (05 §3.2).
 * A no-op without a header.
 */
export function useHeaderSlide(): (scrolled: boolean) => void {
  const { header } = useApp();
  const { scope } = useFocusEngine();
  return useMemo(() => (scrolled: boolean) => header?.scrolled(scope, scrolled), [header, scope]);
}
