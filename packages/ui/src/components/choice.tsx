// Controls that choose (UI-02b; 05 §2.8, §7.3, §8.1): Switch, Tab, SegmentedTabs, Select (the
// trigger) and OptionsMenu (the list it opens). Open is one dot of the lamp's colour and semibold
// words (on touch a lit icon, or a key); chosen, in option lists, is a tick; never colour alone
// (05 §2.3, §2.8, §7.5).
import type { ComponentChildren } from 'preact';
import { useTranslator } from '../i18n/use-translator.ts';
import { Icon, type IconName } from '../icons/index.ts';
import { FocusZone, useFocusEngine } from '../shell/focus/index.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../styles/index.ts';
import buttonStyles from './button.module.css';
import { useReason } from './button.tsx';
import styles from './choice.module.css';
import { cx, useControl, type FocusableProps } from './control.ts';
import { Sheet } from './overlays.tsx';

const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];

export interface SwitchProps extends FocusableProps {
  readonly label: string;
  readonly on: boolean;
  readonly onToggle: (on: boolean) => void;
  readonly disabled?: boolean;
  readonly reason?: string;
  /** The label's language when it is a language's own name: Français, العربية (05 §7.3, §7.6). */
  readonly lang?: string;
}

/**
 * A switch, `role="switch"`, with its word next to the track ("Français, on", 05 §7.3, §8.1). The
 * whole line is the control.
 */
export function Switch(props: SwitchProps) {
  const { t } = useTranslator();
  const { id, on, disabled = false } = props;
  const ref = useControl(id, props.focus);
  const { describedBy, hint } = useReason(id, disabled, props.reason);
  return (
    <>
      <button
        ref={ref}
        type="button"
        role="switch"
        class={cx(styles.switch, ...CONTROL)}
        aria-checked={on ? 'true' : 'false'}
        aria-disabled={disabled ? 'true' : undefined}
        aria-describedby={describedBy}
        onClick={() => {
          if (!disabled) props.onToggle(!on);
        }}
      >
        {/* The bdi isolates a language's own name without moving it: العربية stays at the row's
            start, next to Français, not against "On" (US-63a). */}
        <span class={styles.switchLabel} lang={props.lang}>
          {props.lang === undefined ? props.label : <bdi dir="auto">{props.label}</bdi>}
        </span>
        <span class={styles.word} aria-hidden="true">
          {on ? t('components.switch.on') : t('components.switch.off')}
        </span>
        <span class={cx(styles.track, on && styles.trackOn)} aria-hidden="true">
          <span class={styles.thumb} />
        </span>
      </button>
      {hint}
    </>
  );
}

export interface TabProps extends FocusableProps {
  readonly label: string;
  readonly icon?: IconName;
  /** The current section (`aria-current="page"`) or the chosen tab of a tablist (`aria-selected`). */
  readonly selected: boolean;
  readonly onSelect: () => void;
  /** `page` (default): TopNav, BottomTabBar, SideRail items · `tab`: inside a `role="tablist"`. */
  readonly kind?: 'page' | 'tab';
  /** A count after the label (SegmentedTabs): "98", or "–" while loading or after an error. */
  readonly count?: string;
  /**
   * `inline` (default): the icon before the label · `stacked`: the icon over the label, for a row of
   * equal tabs across the phone (05 §3.1).
   */
  readonly layout?: 'inline' | 'stacked';
  /**
   * The icon alone on screen, the label for screen readers only: the phone's side rail on its side
   * (05 §3.1 "icons only with accessible names"). Needs an `icon`.
   */
  readonly labelHidden?: boolean;
}

/** A tab of the header, the tab bar, the side rail or a segmented control (05 §8.1). */
export function Tab(props: TabProps) {
  const { id, selected, icon, kind = 'page' } = props;
  const stacked = props.layout === 'stacked';
  const hidden = props.labelHidden === true && icon !== undefined;
  const ref = useControl(id, props.focus);
  return (
    <button
      ref={ref}
      type="button"
      role={kind === 'tab' ? 'tab' : undefined}
      class={cx(
        styles.tab,
        kind === 'page' && !stacked && styles.section,
        stacked && styles.stacked,
        hidden && styles.bare,
        selected && styles.selected,
        ...CONTROL,
      )}
      aria-current={kind === 'page' && selected ? 'page' : undefined}
      aria-selected={kind === 'tab' ? (selected ? 'true' : 'false') : undefined}
      onClick={() => props.onSelect()}
    >
      <span class={styles.lamp} aria-hidden="true" />
      {icon !== undefined && <Icon name={icon} lit={selected} />}
      <span
        class={cx(
          icon !== undefined && !stacked && !hidden && styles.afterIcon,
          hidden && UTILITY_CLASSES.visuallyHidden,
        )}
      >
        {props.label}
      </span>
      {props.count !== undefined && <span class={styles.count}>{props.count}</span>}
    </button>
  );
}

/** Shown over total: "113/181" (S20's section tabs, 05 §4.17). */
export interface SegmentRatio {
  readonly shown: number;
  readonly total: number;
}

export interface Segment {
  /** Its local focus ID, and what `onSelect` gets. */
  readonly id: string;
  readonly label: string;
  /**
   * The number, shown over total ("113/181"), or `loading` / `error` for "–" (05 §8.1; the error
   * panel goes in the pane).
   */
  readonly count: number | SegmentRatio | 'loading' | 'error';
}

export interface SegmentedTabsProps {
  /** The row's focus zone; it enters on the selected segment. */
  readonly id: string;
  /** The tablist's accessible name: "Sections". */
  readonly label: string;
  readonly segments: readonly Segment[];
  readonly selected: string;
  readonly onSelect: (id: string) => void;
  /**
   * The phone's three-part control (05 §4.17): equal parts, each with its name over its count.
   * Default: a row of tabs, the count after the name.
   */
  readonly stacked?: boolean;
}

/** Sections with their counts (S20, 05 §4.17, §8.1): a row of tabs over one pane. */
export function SegmentedTabs(props: SegmentedTabsProps) {
  const { format } = useTranslator();
  const stacked = props.stacked === true;
  const countOf = (count: Segment['count']): string => {
    if (count === 'loading' || count === 'error') return '–';
    if (typeof count === 'number') return format.number(count);
    return `${format.number(count.shown)}/${format.number(count.total)}`;
  };
  return (
    <div role="tablist" aria-label={props.label}>
      <FocusZone
        id={props.id}
        layout="row"
        defaultChild={props.selected}
        class={cx(styles.segments, stacked && styles.equal)}
      >
        {props.segments.map((segment) => (
          <Tab
            key={segment.id}
            id={segment.id}
            kind="tab"
            label={segment.label}
            count={countOf(segment.count)}
            selected={segment.id === props.selected}
            onSelect={() => props.onSelect(segment.id)}
            {...(stacked ? { layout: 'stacked' as const } : {})}
          />
        ))}
      </FocusZone>
    </div>
  );
}

export interface SelectProps extends FocusableProps {
  /** "Sort", "Audio". */
  readonly label: string;
  /** The current value: "Provider order", or a track's name (shown with `dir="auto"`). */
  readonly value: string;
  /** Opens the OptionsMenu: a popover on TV and desktop, a Sheet on the phone (05 §8.2). */
  readonly onOpen: () => void;
  /** While its menu is open. */
  readonly expanded?: boolean;
  readonly disabled?: boolean;
  readonly reason?: string;
  /**
   * The value is outside text that can run long, never an interface label (a track's name, a
   * subtitle file's name: PLY-07a): one line, cut with an ellipsis at a reading width and when its
   * row runs short of room (05 §3 truncation). The label and the chevron stay whole; the full value
   * stays in the button's accessible name, and the menu shows it whole.
   */
  readonly truncate?: boolean;
  /**
   * The value alone to the eye ("Action ▾", the phone's Category ▾ in 05 §4.6, §4.7, UI-06b); the
   * label stays in the button's name for screen readers ("Category: Action"), as `Tab`'s.
   */
  readonly labelHidden?: boolean;
  /**
   * As wide as its column, the chevron at its end (05 §4.17's Choices for, US-68): `line`, the
   * label then the value; `stacked`, the label over the value, the touch frame's. The value is
   * outside text, one line cut with an ellipsis where the column ends, as `truncate`'s.
   */
  readonly wide?: 'line' | 'stacked';
  /**
   * What screen readers hear of the button in place of its label and value, when it has more to say
   * (05 §4.7: "Source: Backup. 3 sources for this category."); it names the value too.
   */
  readonly name?: string;
}

/** A select's trigger: "Sort: Provider order ▾", the current value always shown (05 §8.2). */
export function Select(props: SelectProps) {
  const { t } = useTranslator();
  const { id, disabled = false } = props;
  const ref = useControl(id, props.focus);
  const { describedBy, hint } = useReason(id, disabled, props.reason);
  return (
    <>
      <button
        ref={ref}
        type="button"
        class={cx(
          buttonStyles.button,
          buttonStyles.secondary,
          styles.select,
          props.truncate === true && styles.cut,
          props.labelHidden === true && styles.labelHidden,
          props.wide !== undefined && styles.wide,
          props.wide === 'stacked' && styles.stackedSelect,
          ...CONTROL,
        )}
        aria-haspopup="menu"
        aria-expanded={props.expanded === true ? 'true' : 'false'}
        aria-label={props.name}
        aria-disabled={disabled ? 'true' : undefined}
        aria-describedby={describedBy}
        onClick={() => {
          if (!disabled) props.onOpen();
        }}
      >
        <span
          class={cx(
            styles.selectLabel,
            props.labelHidden === true && UTILITY_CLASSES.visuallyHidden,
          )}
        >
          {t('components.select.label', props.label)}
        </span>
        <bdi dir="auto" class={styles.selectValue}>
          {props.value}
        </bdi>
        <Icon name="chevron-down" />
      </button>
      {hint}
    </>
  );
}

export interface MenuOption {
  /** Unique in the menu; what `onChoose` gets. The option's focus ID is `<menu id>.<key>`. */
  readonly key: string;
  readonly label: string;
  /** The label's language when it is a language's own name (05 §4.18 track menus). */
  readonly lang?: string;
  /** After the label, in secondary text: "(automatic)" (05 §4.18). */
  readonly note?: string;
  readonly disabled?: boolean;
}

export interface OptionsMenuProps {
  /** The menu's trap: the focus stays inside until it closes (US-11 AC3); Back closes it. */
  readonly id: string;
  readonly title: string;
  readonly options: readonly MenuOption[];
  /** The option with the check; the focus starts on it. */
  readonly chosen?: string;
  readonly onChoose: (key: string) => void;
  /**
   * The phone's menu (05 §8.2 "Sheet on phone"; UI-06a): the same options in the kit's Sheet, with
   * its handle and ✕, which call `onClose` as Back does. Without it, the panel a host places as a
   * popover or in the middle of the screen (TV, desktop).
   */
  readonly sheet?: { readonly onClose: () => void };
  /**
   * Rows after the options, inside the menu's trap: the player's "Load a subtitle file…" and its
   * timing (PLY-07a). Their focus IDs are the host's own; Down from the last option reaches them.
   */
  readonly children?: ComponentChildren;
}

/**
 * The list a Select or a ⋯ button opens (05 §8.1 Select / OptionsMenu, §8.2): a check on the
 * chosen option, where the focus starts. A panel the host places as a popover on TV and desktop,
 * or a Sheet on the phone (`sheet`).
 */
export function OptionsMenu(props: OptionsMenuProps) {
  const { id, options, chosen, sheet } = props;
  const titleId = `${useFocusEngine().scoped(id)}-title`;
  const start = options.find((o) => o.key === chosen) ?? options[0];
  const entry = start === undefined ? {} : { defaultChild: `${id}.${start.key}` };
  const list = (
    <div role="menu" aria-labelledby={titleId} class={styles.menuList}>
      {options.map((option) => (
        <MenuItem
          key={option.key}
          id={`${id}.${option.key}`}
          option={option}
          chosen={option.key === chosen}
          onChoose={props.onChoose}
        />
      ))}
    </div>
  );
  if (sheet !== undefined) {
    return (
      <Sheet id={id} titleId={titleId} title={props.title} onClose={sheet.onClose} {...entry}>
        {list}
        {props.children}
      </Sheet>
    );
  }
  return (
    <FocusZone id={id} type="trap" layout="column" class={styles.menu} {...entry}>
      <h2 id={titleId} class={styles.menuTitle}>
        {props.title}
      </h2>
      {list}
      {props.children}
    </FocusZone>
  );
}

function MenuItem(props: {
  id: string;
  option: MenuOption;
  chosen: boolean;
  onChoose: (key: string) => void;
}) {
  const { option, chosen } = props;
  const disabled = option.disabled === true;
  const ref = useControl(props.id, undefined);
  return (
    <button
      ref={ref}
      type="button"
      role="menuitemradio"
      class={cx(styles.option, chosen && styles.chosen, ...CONTROL)}
      aria-checked={chosen ? 'true' : 'false'}
      aria-disabled={disabled ? 'true' : undefined}
      data-autofocus={chosen ? '' : undefined}
      onClick={() => {
        if (!disabled) props.onChoose(option.key);
      }}
    >
      <span class={styles.check} aria-hidden="true">
        {chosen && <Icon name="check" />}
      </span>
      <span lang={option.lang} dir="auto" class={styles.optionLabel}>
        {option.label}
      </span>
      {option.note !== undefined && <span class={styles.note}>{option.note}</span>}
    </button>
  );
}
