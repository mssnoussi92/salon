// The header every top-level screen shares (UI-07; 05 UX-5, §3.2, §4.4, §5.4, §8.2 TopNav,
// AccountStrip, AccountChip, BottomTabBar, SideRail): the account strip (the wordmark, the clock,
// the expiry chip, the account chip) and the section tabs. TV: two lines, which slide up while the
// screen's list is past its first line; desktop: one line, or two where it doesn't fit; touch
// (UI-06a): a strip with the section's name, the expiry chip, the account chip and ⚙ Settings, and
// the four content tabs in a bottom bar (a phone held upright) or a side rail (a phone on its side:
// icons; a tablet: icons and labels); a desktop window under 600 px keeps its strip on one line
// without the clock and with the chip as its icon. Its focus scope sits above every screen's in
// the engine's root column: Up from a screen's first line reaches the current tab, Up from the tabs
// the account chip, Down from the chip the current tab, Down from a tab the screen's remembered
// zone (05 §5.4).
import type { InputEvent } from '@salon/core/ports';
import type { FocusSource, FocusTarget } from '@salon/focus';
import { useMemo, useState } from 'preact/hooks';
import { StatusBadge } from '../../components/badges.tsx';
import { Tab } from '../../components/choice.tsx';
import { cx, useControl } from '../../components/control.ts';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { useApp, useUiMode } from '../context.ts';
import { FocusScope, FocusZone, useFocusEngine } from '../focus/index.ts';
import { PHONE_WIDTH_QUERY, useMediaQuery, type HeaderLayout } from '../touch-layout.ts';
import type { HeaderAccountView, TopSection } from '../types.ts';
import { useStore } from '../use-store.ts';
import { accountExpiryChip, hasExpired } from './expiry.ts';
import { HEADER_SCOPE, tabId, tabOf, type HeaderModel } from './header-model.ts';
import styles from './header.module.css';
import { sectionDef, TOP_SECTIONS } from './sections.ts';

const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];
const { truncate, tabularNums, visuallyHidden } = UTILITY_CLASSES;

/** Each layout's class on the header (05 §3.1): its lines, and on touch where the tabs go. */
const LAYOUT_CLASS: Readonly<Record<HeaderLayout, string | undefined>> = {
  tv: undefined,
  desktop: styles.oneLine,
  narrow: styles.twoLines,
  phone: styles.bottomBar,
  landscape: styles.iconRail,
  tablet: styles.sideRail,
};

const isTouch = (layout: HeaderLayout): boolean =>
  layout === 'phone' || layout === 'landscape' || layout === 'tablet';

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
 * Always the account in use's: a switch shows the new one's (OD-11).
 */
function ExpiryChip({ account }: { readonly account: HeaderAccountView }) {
  const translator = useTranslator();
  const chip = accountExpiryChip(account.status, account.countdown, translator);
  if (chip === null) return null;
  return (
    <p class={styles.expiry}>
      {!hasExpired(account.status, account.countdown) && (
        <span class={visuallyHidden}>{`${translator.t('header.expiry.in')} `}</span>
      )}
      <StatusBadge {...chip} />
    </p>
  );
}

interface AccountChipProps {
  readonly account: HeaderAccountView;
  /** The account icon alone: the phone, and a desktop window under 600 px. */
  readonly icon: boolean;
  readonly order: number;
  readonly open: boolean;
  readonly onOpen: () => void;
}

/**
 * The account chip (05 §4.4): the nickname, cut to one line, and ▾ on TV and desktop; the account
 * icon alone on the phone and in a desktop window as narrow, named "Account: ‹nickname›". It opens
 * the account switcher (US-07).
 */
function AccountChip({ account, icon, order, open, onOpen }: AccountChipProps) {
  const { t } = useTranslator();
  const ref = useControl('account', { order });
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.chip, icon && styles.chipIcon, ...CONTROL)}
      aria-haspopup="dialog"
      aria-expanded={open ? 'true' : 'false'}
      aria-label={icon ? t('header.account', account.nickname) : undefined}
      onClick={onOpen}
    >
      <Icon name="account" />
      {!icon && (
        <>
          <ProviderText as="span" text={account.nickname} class={cx(styles.chipName, truncate)} />
          <Icon name="chevron-down" />
        </>
      )}
    </button>
  );
}

/**
 * ⚙ Settings in the touch strip (05 §4.5–§4.7 phone wireframes): the bottom bar and the side rail
 * hold the four content tabs only (05 §8.2), so Settings is a round icon button beside the account
 * chip, named "Settings". It opens Settings as a page of its own, with ‹ Back and no tabs
 * (05 §4.12 phone wireframe).
 */
function SettingsButton(props: { readonly model: HeaderModel }) {
  const { t } = useTranslator();
  const ref = useControl('settings', { order: 1 });
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.chip, styles.chipIcon, styles.settings, ...CONTROL)}
      aria-label={t('header.tab.settings')}
      onClick={() => props.model.choose('settings')}
    >
      <Icon name="settings" />
    </button>
  );
}

interface TabsProps {
  readonly model: HeaderModel;
  readonly section: TopSection;
  readonly layout: HeaderLayout;
  readonly order: number;
}

/**
 * The section tabs (05 UX-5): they select on focus after 350 ms, OK, a click or a tap selects at
 * once and moves into the content, and Down on a tab not selected yet does the same. Entering the
 * band always lands on the current tab. On touch (05 §8.2): the four content tabs, the icon over
 * the label, in a bottom bar or a side rail (a column); on a phone on its side, icons only, each
 * named by its label.
 */
function Tabs({ model, section, layout, order }: TabsProps) {
  const { t } = useTranslator();
  const handlers = useMemo(
    () => ({
      reveal: (at: FocusTarget, source: FocusSource) => {
        const focused = tabOf(at.id);
        if (focused !== undefined) model.focused(focused, source);
      },
      onAction: (event: InputEvent, at: FocusTarget) => {
        if (event.action !== 'down' || event.phase !== 'down') return undefined;
        const focused = tabOf(at.id);
        return focused !== undefined && model.down(focused) ? true : undefined;
      },
    }),
    [model],
  );
  const touch = isTouch(layout);
  const stacked = touch || layout === 'narrow';
  const rail = layout === 'landscape' || layout === 'tablet';
  // Touch: Settings is the strip's ⚙, not a tab (05 §8.2 BottomTabBar, SideRail).
  const sections = touch ? TOP_SECTIONS.filter((def) => def.apart !== true) : TOP_SECTIONS;
  const current = sections.some((def) => def.id === section) ? tabId(section) : undefined;
  return (
    <nav class={styles.nav} aria-label={t('header.sections')}>
      <FocusZone
        id="tabs"
        layout={rail ? 'column' : 'row'}
        order={order}
        rememberLast={false}
        {...(current === undefined ? {} : { defaultChild: current })}
        reveal={handlers.reveal}
        onAction={handlers.onAction}
        class={styles.tabs}
      >
        {sections.map((def) => (
          <div key={def.id} class={cx(styles.slot, def.apart === true && !stacked && styles.apart)}>
            <Tab
              id={tabId(def.id)}
              label={t(def.label)}
              selected={def.id === section}
              onSelect={() => model.choose(def.id)}
              {...(stacked || def.apart === true ? { icon: def.icon } : {})}
              {...(stacked ? { layout: 'stacked' as const } : {})}
              {...(layout === 'landscape' ? { labelHidden: true } : {})}
            />
          </div>
        ))}
      </FocusZone>
    </nav>
  );
}

export interface HeaderProps {
  readonly model: HeaderModel;
  /** The layout for the mode and the window's size; the shell's frame keeps its room. */
  readonly layout: HeaderLayout;
}

/**
 * Whether the header shows over a screen of `section`: not when the screen has none (03 §3.6); on
 * touch, not over Settings either, a page of its own behind ⚙ with ‹ Back and no tabs (05 §4.12
 * phone wireframe).
 */
export function headerShows(
  section: TopSection | null,
  layout: HeaderLayout,
): section is TopSection {
  return section !== null && !(section === 'settings' && isTouch(layout));
}

/** The header of the top screen's section; nothing when the screen has none (03 §3.6). */
export function Header({ model, layout }: HeaderProps) {
  const section = useStore(model.section);
  return headerShows(section, layout) ? (
    <HeaderBar model={model} section={section} layout={layout} />
  ) : null;
}

function HeaderBar({
  model,
  section,
  layout,
}: {
  readonly model: HeaderModel;
  readonly section: TopSection;
  readonly layout: HeaderLayout;
}) {
  const { t } = useTranslator();
  const app = useApp();
  const mode = useUiMode();
  const account = useStore(model.account);
  const covered = useStore(app.overlays.dialogOpen);
  const collapsed = useStore(model.collapsed);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  // One line on a wide desktop: the tabs, then the chip; two lines elsewhere: the chip above the
  // tabs (on touch, the tabs at the bottom or the side).
  const oneLine = layout === 'desktop';
  const touch = isTouch(layout);
  // A desktop window of a phone's width (a phone switched to Desktop): the strip holds one line
  // only without the clock and with the chip as its icon, as on the phone (UI-06a). The shell
  // keeps the room of two lines, never three.
  const small = useMediaQuery(layout === 'narrow' ? PHONE_WIDTH_QUERY : null, false);
  // The account switcher (US-07; S06): a popover under the chip, a sheet on the phone.
  const openSwitcher = (): void => {
    const { switcher } = app;
    if (switcher === undefined || switcherOpen) return;
    setSwitcherOpen(true);
    switcher.open(app, { from: 'chip', onClose: () => setSwitcherOpen(false) });
  };
  const chip = account !== null && (
    <AccountChip
      account={account}
      icon={touch || small}
      order={oneLine ? 1 : 0}
      open={switcherOpen}
      onOpen={openSwitcher}
    />
  );
  return (
    <FocusScope scope={HEADER_SCOPE} order={-1}>
      <header
        class={cx(
          styles.header,
          touch && styles.touch,
          LAYOUT_CLASS[layout],
          small && styles.small,
          collapsed && mode === 'tv' && styles.collapsed,
        )}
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
            {/* Touch: the section's name, as 05's phone wireframes have it; Home, the wordmark. */}
            {touch && section !== 'home' ? (
              <span class={cx(styles.place, truncate)}>{t(sectionDef(section).label)}</span>
            ) : (
              <span class={styles.wordmark}>{t('shell.app.name')}</span>
            )}
            {app.env.staging && <span class={styles.staging}>{t('shell.staging')}</span>}
          </p>
          {touch ? (
            <FocusZone id="actions" layout="row" order={0} class={styles.status}>
              {account !== null && <ExpiryChip account={account} />}
              {chip}
              <SettingsButton model={model} />
            </FocusZone>
          ) : (
            <div class={styles.status}>
              {!small && <Clock model={model} />}
              {account !== null && <ExpiryChip account={account} />}
              {chip}
            </div>
          )}
          <Tabs model={model} section={section} layout={layout} order={oneLine ? 0 : 1} />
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
