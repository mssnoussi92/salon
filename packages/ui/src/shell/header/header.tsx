// The header every top-level screen shares (UI-07; 05 UX-5, §3.2, §4.4, §5.4, §8.2 TopNav,
// AccountStrip, AccountChip): the account strip (the wordmark, the clock, the expiry chip, the
// account chip) and the section tabs. TV: two lines, which slide up while the screen's list is past
// its first line; desktop: one line, or two where it doesn't fit; under 600 px the strip keeps to
// one line without the clock and with the chip as its icon. On touch there is none: the title's line
// and the table hold what it held (shell/touch, UI-13c). Its focus scope sits above every screen's in
// the engine's root column: Up from a screen's first line reaches the current tab, Up from the tabs
// the account chip, Down from the chip the current tab, Down from a tab the screen's remembered
// zone (05 §5.4). With two or more saved accounts the chip names the view, All accounts or the one
// shown, and the expiry chip is the soonest-expiring account's under All accounts (US-69).
import type { InputAction, InputEvent } from '@salon/core/ports';
import type { FocusSource, FocusTarget } from '@salon/focus';
import type { ComponentChildren } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { StatusBadge, type StatusBadgeProps } from '../../components/badges.tsx';
import { Tab } from '../../components/choice.tsx';
import { cx, useControl } from '../../components/control.ts';
import { isolate } from '../../i18n/bidi.ts';
import { ProviderText } from '../../i18n/provider-text.tsx';
import type { Translator } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { useApp, useUiMode } from '../context.ts';
import { FocusScope, FocusZone, useFocusEngine } from '../focus/index.ts';
import { PHONE_WIDTH_QUERY, useMediaQuery, type HeaderLayout } from '../touch-layout.ts';
import type { HeaderAccountsView, HeaderAccountView, TopSection } from '../types.ts';
import { useStore } from '../use-store.ts';
import { accountExpiryChip, expiryChip, hasExpired } from './expiry.ts';
import { HEADER_SCOPE, tabId, tabOf, type HeaderModel } from './header-model.ts';
import styles from './header.module.css';
import { TOP_SECTIONS } from './sections.ts';

const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];
const { truncate, tabularNums, visuallyHidden } = UTILITY_CLASSES;

/** Each layout's class on the header (05 §3.1): its lines. */
const LAYOUT_CLASS: Readonly<Record<HeaderLayout, string | undefined>> = {
  tv: undefined,
  desktop: styles.oneLine,
  narrow: styles.twoLines,
};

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
 * 23 h 41 min" (US-69 AC6). `short`: the strip of a narrow window (05 §4.4).
 */
function ExpiryChip(props: {
  readonly account: HeaderAccountView;
  readonly several: HeaderAccountsView | null;
  readonly short: boolean;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const { account, several, short } = props;
  let chip: StatusBadgeProps | null;
  let before: string | null = null;
  if (several?.view === 'all') {
    const { expiry } = several;
    chip = expiry === null ? null : expiryChip(expiry.countdown, translator, short);
    if (expiry !== null) before = t('header.expiry.of', isolate(expiry.nickname));
  } else {
    chip = accountExpiryChip(account.status, account.countdown, translator, short);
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

/** What the chip shows and is called. */
interface ChipWords {
  /** Null: the words alone, where the strip is short of room for a nickname. */
  readonly icon: 'account' | 'all-accounts' | null;
  /** Null: the icon alone. */
  readonly text: ComponentChildren;
  /** The accessible name, where the words shown don't say it all. */
  readonly name: string | undefined;
}

/**
 * The chip's words (05 §4.4). One saved account: its nickname; in a narrow window the account icon
 * alone, named "Account: ‹nickname›". Two or more (US-69): the view, "All accounts" or the nickname
 * of the account shown, named "Showing: ‹view›" in every mode. Where `small` (a narrow window),
 * "All" for All accounts, and a nickname without the account icon, for the room.
 */
function chipWords(
  account: HeaderAccountView,
  several: HeaderAccountsView | null,
  small: boolean,
  { t }: Pick<Translator, 't'>,
): ChipWords {
  const { nickname } = account;
  const name = <ProviderText as="span" text={nickname} class={cx(styles.chipName, truncate)} />;
  if (several === null) {
    return {
      icon: 'account',
      text: small ? null : name,
      name: small ? t('header.account', nickname) : undefined,
    };
  }
  if (several.view === 'one') {
    return {
      icon: small ? null : 'account',
      text: name,
      name: t('header.view.showing', isolate(nickname)),
    };
  }
  const all = t('header.view.all');
  return {
    icon: 'all-accounts',
    text: (
      <span class={cx(styles.chipName, truncate)}>{small ? t('header.view.all.short') : all}</span>
    ),
    name: t('header.view.showing', all),
  };
}

interface AccountChipProps {
  readonly words: ChipWords;
  readonly order: number;
  readonly open: boolean;
  readonly onOpen: () => void;
}

/**
 * The account chip (05 §4.4): its icon, its words cut to one line and ▾, or the icon alone. It
 * opens the account switcher (US-07), which is the chooser with two or more accounts (US-69).
 */
function AccountChip({ words, order, open, onOpen }: AccountChipProps) {
  const ref = useControl('account', { order });
  const icon = words.text === null;
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.chip, icon && styles.chipIcon, ...CONTROL)}
      aria-haspopup="dialog"
      aria-expanded={open ? 'true' : 'false'}
      aria-label={words.name}
      onClick={onOpen}
    >
      {words.icon !== null && <Icon name={words.icon} />}
      {!icon && (
        <>
          {words.text}
          <Icon name="chevron-down" />
        </>
      )}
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
function Tabs({ model, section, layout, order }: TabsProps) {
  const { t } = useTranslator();
  const keys = useTabKeys(model, 'down');
  const stacked = layout === 'narrow';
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
          <div key={def.id} class={cx(styles.slot, def.apart === true && !stacked && styles.apart)}>
            <Tab
              id={tabId(def.id)}
              label={t(def.label)}
              selected={def.id === section}
              onSelect={() => model.choose(def.id)}
              {...(stacked || def.apart === true ? { icon: def.icon } : {})}
              {...(stacked ? { layout: 'stacked' as const } : {})}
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
  /** The TV's one line on the wall (05 §3.2; UI-21), over a screen that stands on the stage. */
  readonly staged?: boolean;
}

/** The header of the top screen's section; nothing when the screen has none (03 §3.6). */
export function Header({ model, layout, staged = false }: HeaderProps) {
  const section = useStore(model.section);
  return section === null ? null : (
    <HeaderBar model={model} section={section} layout={layout} staged={staged} />
  );
}

/**
 * The account switcher under the control that names the view (US-07; S06): a popover under the
 * header's chip, a sheet from the touch line's button. `open` says so (`aria-expanded`).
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

function HeaderBar({
  model,
  section,
  layout,
  staged,
}: Required<HeaderProps> & { readonly section: TopSection }) {
  const translator = useTranslator();
  const { t } = translator;
  const app = useApp();
  const mode = useUiMode();
  const account = useStore(model.account);
  const several = useStore(model.several);
  const covered = useStore(app.overlays.dialogOpen);
  const collapsed = useStore(model.collapsed);
  const switcher = useSwitcher();
  // One line on a wide desktop: the tabs, then the chip; two lines elsewhere: the chip above the tabs.
  const oneLine = layout === 'desktop' || staged;
  // A desktop window of a phone's width (a phone switched to Desktop): the strip holds one line
  // only without the clock and with the chip as its icon, as on the phone (UI-06a). The shell
  // keeps the room of two lines, never three.
  const small = useMediaQuery(layout === 'narrow' ? PHONE_WIDTH_QUERY : null, false);
  const chip = account !== null && (
    <AccountChip
      words={chipWords(account, several, small, translator)}
      order={oneLine ? 1 : 0}
      open={switcher.open}
      onOpen={switcher.onOpen}
    />
  );
  return (
    <FocusScope scope={HEADER_SCOPE} order={-1}>
      <header
        class={cx(
          styles.header,
          staged ? cx(styles.oneLine, styles.staged) : LAYOUT_CLASS[layout],
          small && styles.small,
          several !== null && styles.several,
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
            <span class={styles.wordmark}>{t('shell.app.name')}</span>
            {app.env.staging && <span class={styles.staging}>{t('shell.staging')}</span>}
          </p>
          <div class={styles.status}>
            {!small && <Clock model={model} />}
            {account !== null && <ExpiryChip account={account} several={several} short={small} />}
            {chip}
          </div>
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
