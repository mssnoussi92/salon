// List rows (UI-02b; 05 §3.3, §4.4, §4.6, §4.9, §4.12, §4.12.2, §4.17, §7.3, §8.1): ChannelRow
// (+ star), CategoryRow, AccountRow, CheckRow (tiles of a VirtualList, which hands
// them their `control`), SettingsRow and OrderRow (standalone), and RowSkeleton. Focused: the ring
// and the linen fill (TV); open: the lamp's dot and semibold words; provider text in `<bdi>`
// inside a line that follows the interface direction, so the rows line up (05 §7.6).
import type { LanguageChip as ChipCode } from '@salon/core/domain';
import { ProviderText } from '../i18n/provider-text.tsx';
import { useTranslator } from '../i18n/use-translator.ts';
import { Icon, type IconName } from '../icons/index.ts';
import { FocusZone } from '../shell/focus/index.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../styles/index.ts';
import { LanguageChips, StatusBadge, type StatusBadgeProps } from './badges.tsx';
import { Button, useReason } from './button.tsx';
import { Switch } from './choice.tsx';
import { cx, useControl, type ControlBinding, type FocusableProps } from './control.ts';
import { Plate } from './plate.tsx';
import styles from './rows.module.css';
import { Skeleton } from './spinner.tsx';

const CONTROL = [FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill, INTERACTION_CLASSES.control];
const { truncate, visuallyHidden, tabularNums, secondary } = UTILITY_CLASSES;

export interface ChannelRowProps {
  /** The VirtualList's `control`. */
  readonly control: ControlBinding;
  /** The list's `second` control: the star (05 §4.6: "Right on a row focuses its star"). */
  readonly star?: ControlBinding;
  /** The channel number, in tabular digits. */
  readonly number?: string;
  readonly name: string;
  readonly logo?: string;
  /** The programme on now, when EPG data exists (05 §4.6). */
  readonly programme?: string;
  /**
   * Two accounts or more have the channel (US-67; 05 §4.6): "2 sources" at the end of the second
   * line, and what ends the row's accessible name instead, ", also on Backup".
   */
  readonly sources?: { readonly count: string; readonly also: string };
  readonly favourite: boolean;
  /** The channel playing now: ▶, "Playing" for screen readers (05 §2.3). */
  readonly playing?: boolean;
  readonly onSelect?: () => void;
  readonly onToggleFavourite?: (favourite: boolean) => void;
}

/** A Live TV channel: number, logo, name, programme, and its star (05 §3.3, §4.6). No chips. */
export function ChannelRow(props: ChannelRowProps) {
  const { t } = useTranslator();
  const { favourite, star, sources } = props;
  const programme = props.programme !== undefined && (
    <ProviderText
      text={props.programme}
      as="span"
      class={cx(styles.secondary, secondary, truncate)}
    />
  );
  return (
    <span class={styles.pair}>
      <button
        {...props.control}
        type="button"
        class={cx(styles.row, styles.channel, ...CONTROL)}
        onClick={() => props.onSelect?.()}
      >
        <span class={cx(styles.number, tabularNums)}>{props.number}</span>
        <span class={styles.logo}>
          <Plate name={props.name} logo={props.logo} />
        </span>
        <span class={styles.words}>
          <ProviderText text={props.name} as="span" class={cx(styles.line, truncate)} />
          {sources === undefined ? (
            programme
          ) : (
            <span class={styles.second}>
              {programme}
              <span class={cx(styles.tertiary, styles.sources)} aria-hidden="true">
                {sources.count}
              </span>
              <span class={visuallyHidden}>{sources.also}</span>
            </span>
          )}
        </span>
        {props.playing === true && (
          <span class={styles.playing}>
            <Icon name="play" lit />
            <span class={visuallyHidden}>{t('components.playing')}</span>
          </span>
        )}
      </button>
      {star !== undefined && (
        <button
          {...star}
          type="button"
          class={cx(styles.star, ...CONTROL)}
          aria-label={t('components.favourite')}
          aria-pressed={favourite ? 'true' : 'false'}
          onClick={() => props.onToggleFavourite?.(!favourite)}
        >
          <Icon name={favourite ? 'star-filled' : 'star'} />
        </button>
      )}
    </span>
  );
}

export interface CategoryRowProps {
  readonly control: ControlBinding;
  /** The category's name (provider text) or "Favourites" (catalogue). */
  readonly name: string;
  /** ★ for Favourites. */
  readonly icon?: IconName;
  /** What stands where the others have their dot; lit, and the words semibold, while it is on (UI-22). */
  readonly sign?: { readonly icon: IconName; readonly isOn: boolean } | undefined;
  /** Under the name, in the row's own height; of the first of a group, beside the group's name, which
      gives way to it (UI-22). */
  readonly line?: string | undefined;
  /** The open category: the lamp's dot and `aria-current` (05 §2.8). */
  readonly selected?: boolean;
  /** A row under another one, set in: a country of the entry above (US-72). */
  readonly under?: boolean;
  /** The first of a group: the group's name over its own; '': a line alone (US-72). */
  readonly head?: string;
  /** How many it has, at the row's end. */
  readonly count?: string;
  /** OK shows the rows under it, or they show already: a chevron at the row's end (UI-22). */
  readonly expanded?: boolean | undefined;
  /** What a screen reader says in place of the words on the row. */
  readonly label?: string;
  readonly onSelect?: () => void;
}

/** A category of the rail (05 §3.3: 64 TV px, one line). */
export function CategoryRow(props: CategoryRowProps) {
  const { head, line, sign, label } = props;
  const selected = props.selected === true;
  const isHeaded = head !== undefined && head !== '';
  const isLined = line !== undefined && !isHeaded;
  return (
    <button
      {...props.control}
      type="button"
      class={cx(
        styles.row,
        styles.category,
        props.under === true && styles.under,
        head !== undefined && (isHeaded ? styles.headed : styles.ruled),
        ...CONTROL,
      )}
      aria-current={selected ? 'true' : undefined}
      data-lined={isLined ? '' : undefined}
      data-on={sign?.isOn === true ? '' : undefined}
      aria-expanded={props.expanded}
      aria-label={label === undefined || line === undefined ? label : `${label} · ${line}`}
      onClick={() => props.onSelect?.()}
    >
      {sign === undefined ? (
        <span class={styles.lamp} aria-hidden="true" />
      ) : (
        <span class={styles.sign}>
          <Icon name={sign.icon} lit={sign.isOn} />
        </span>
      )}
      {props.icon !== undefined && <Icon name={props.icon} lit={selected} />}
      <span class={styles.words}>
        {isHeaded && (
          <span class={styles.head}>
            <span class={truncate}>{head}</span>
            {line !== undefined && <span class={styles.beside}>{` · ${line}`}</span>}
          </span>
        )}
        <ProviderText text={props.name} as="span" class={cx(styles.line, truncate)} />
        {isLined && <span class={cx(styles.small, truncate)}>{line}</span>}
      </span>
      {props.count !== undefined && (
        <span class={cx(styles.count, tabularNums)}>{props.count}</span>
      )}
      {props.expanded !== undefined && (
        <Icon name={props.expanded ? 'chevron-up' : 'chevron-down'} />
      )}
    </button>
  );
}

export interface AccountRowProps {
  readonly control: ControlBinding;
  /** The nickname (the user's text, `dir="auto"`). */
  readonly nickname: string;
  /** Partly hidden: `http://pro•••:8080` (US-06 AC1). */
  readonly host: string;
  /** The status chip: Active, Expired… (05 §2.3); the error state is a danger chip. */
  readonly status?: StatusBadgeProps;
  /**
   * The expiry: its words ("No expiry", "Expires 8 Jan, 21:40", "on 7 Dec, 09:12"), or within 7
   * days the countdown's chip (05 §2.3: neutral, then warning under 6 h, danger under 1 h).
   */
  readonly expiry?: string | StatusBadgeProps;
  /** The active account: the lamp's dot at its start and "✓ In use" (05 §4.4). */
  readonly inUse?: boolean;
  /**
   * The account chooser's (US-69; 05 §4.4): the dot and the ✓ mark the view shown, `word` in the
   * accessible name, and "In use" stands without them when All accounts is shown. Omitted: both mark
   * the account in use.
   */
  readonly view?: { readonly shown: boolean; readonly word: string };
  /** Tertiary words by the host: "Checking…", "Switching…", "Couldn't check just now". */
  readonly note?: string;
  /**
   * OK, a click or a tap opens the account's menu (05 §4.4): `aria-haspopup`, and ⋯ at the row's
   * end where there's a pointer or a finger (the phone wireframe's ⋯; TV has its OK key).
   */
  readonly menu?: boolean;
  /**
   * The phone's three lines (05 §4.4 phone wireframe): the nickname with "In use", the host, then
   * the status and the expiry. Otherwise one line of columns that line up from row to row: the
   * nickname over the host, the status, the expiry and "In use" (the TV wireframe).
   */
  readonly stacked?: boolean;
  readonly onSelect?: () => void;
}

/** The expiry column: words, or the countdown's chip. */
function AccountExpiry({ expiry }: { readonly expiry: string | StatusBadgeProps }) {
  if (typeof expiry !== 'string') return <StatusBadge {...expiry} />;
  return <span class={cx(styles.secondary, secondary, tabularNums)}>{expiry}</span>;
}

/**
 * A saved account (05 §4.4, §8.1 AccountRow), a tile of the Accounts manager's list. One set of
 * parts placed by a grid, so the phone's lines and the columns elsewhere say the same thing once.
 */
export function AccountRow(props: AccountRowProps) {
  const { t } = useTranslator();
  const { status, expiry, menu, view, note } = props;
  const inUse = props.inUse === true;
  const marked = view?.shown ?? inUse;
  return (
    <button
      {...props.control}
      type="button"
      class={cx(styles.row, styles.account, props.stacked === true && styles.stacked, ...CONTROL)}
      aria-current={marked ? 'true' : undefined}
      aria-haspopup={menu === true ? 'menu' : undefined}
      onClick={() => props.onSelect?.()}
    >
      <span class={styles.lamp} aria-hidden="true" />
      <span class={styles.accountGrid}>
        <ProviderText text={props.nickname} as="span" class={cx(styles.nickname, truncate)} />
        <span class={styles.hostLine}>
          <span class={cx(styles.secondary, secondary, styles.host, truncate)} dir="ltr">
            {props.host}
          </span>
          {note !== undefined && <span class={cx(styles.tertiary, styles.note)}>{note}</span>}
        </span>
        <span class={styles.accountFacts}>
          <span class={styles.statusCol}>
            {status !== undefined && <StatusBadge {...status} />}
          </span>
          <span class={styles.expiryCol}>
            {expiry !== undefined && <AccountExpiry expiry={expiry} />}
          </span>
        </span>
        <span class={styles.inUseCol}>
          {(inUse || marked) && (
            <span class={styles.inUse}>
              {marked && <Icon name="check" />}
              {inUse && <span>{t('components.account.inuse')}</span>}
              {view?.shown === true && <span class={visuallyHidden}>{` ${view.word}`}</span>}
            </span>
          )}
        </span>
        {menu === true && (
          <span class={styles.more} aria-hidden="true">
            <Icon name="more" />
          </span>
        )}
      </span>
    </button>
  );
}

export interface CheckRowProps {
  readonly control: ControlBinding;
  /** The category's name (provider text): up to two lines, the full name in its accessible name. */
  readonly name: string;
  /** Shown (ticked) or hidden. */
  readonly ticked: boolean;
  /** The chips the classifier found ("Other languages" rows have none). */
  readonly chips?: readonly ChipCode[];
  /** The user overrode the automatic choice (US-63 AC6). */
  readonly changed?: boolean;
  readonly onToggle: (ticked: boolean) => void;
}

/**
 * A row of the S20 review list (05 §4.17, §8.1): a check box named from the category and its
 * state ("FR | News, shown", 05 §7.3); the tick box's shape carries the state. The name takes up
 * to two lines; the chips and "Changed by you" sit at the row's end, as 05 §4.17's frames show,
 * so the row keeps 05 §3.3's height. Toggling never moves the row.
 */
export function CheckRow(props: CheckRowProps) {
  const { t } = useTranslator();
  const { ticked } = props;
  const chips = props.chips ?? [];
  const changed = props.changed === true;
  return (
    <button
      {...props.control}
      type="button"
      role="checkbox"
      class={cx(styles.row, styles.check, ...CONTROL)}
      aria-checked={ticked ? 'true' : 'false'}
      onClick={() => props.onToggle(!ticked)}
    >
      <Icon name={ticked ? 'tick-box-on' : 'tick-box-off'} size="feature" />
      <span class={styles.words}>
        <ProviderText text={props.name} as="span" class={cx(styles.line, styles.twoLines)} />
        <span class={visuallyHidden}>
          {t(ticked ? 'components.tick.shown' : 'components.tick.hidden')}
        </span>
      </span>
      {(chips.length > 0 || changed) && (
        <span class={cx(styles.end, styles.meta)}>
          <LanguageChips chips={chips} />
          {changed && <span class={styles.tertiary}>{t('components.tick.changed')}</span>}
        </span>
      )}
    </button>
  );
}

export interface SettingsRowProps extends FocusableProps {
  readonly label: string;
  /** The current value before the chevron: "English", "Automatic (English)". */
  readonly value?: string;
  /**
   * A row that opens a screen: a second line under the label, too long for the value's place
   * ("Français, العربية, English, Subtitled · 214 of 351 shown", 05 §4.12). Part of its name.
   */
  readonly detail?: string;
  /** A switch row: on or off (then `onSelect` toggles it). Omitted: a row that opens a screen. */
  readonly on?: boolean;
  /** A row that does something at once ("Hide this category"): no chevron, which says "more behind". */
  readonly acts?: boolean;
  readonly onSelect: () => void;
  readonly disabled?: boolean;
  readonly reason?: string;
  readonly lang?: string;
}

/** A Settings row: a value and a chevron, or a switch (05 §4.12, §8.1 SettingsRow). */
export function SettingsRow(props: SettingsRowProps) {
  const { id, on, disabled = false } = props;
  if (on !== undefined) {
    return (
      <Switch
        id={id}
        label={props.label}
        on={on}
        onToggle={() => props.onSelect()}
        disabled={disabled}
        {...(props.focus === undefined ? {} : { focus: props.focus })}
        {...(props.reason === undefined ? {} : { reason: props.reason })}
        {...(props.lang === undefined ? {} : { lang: props.lang })}
      />
    );
  }
  return <ValueRow {...props} />;
}

function ValueRow(props: SettingsRowProps) {
  const { id, disabled = false } = props;
  const ref = useControl(id, props.focus);
  const { describedBy, hint } = useReason(id, disabled, props.reason);
  return (
    <>
      <button
        ref={ref}
        type="button"
        class={cx(styles.row, styles.settings, ...CONTROL)}
        aria-disabled={disabled ? 'true' : undefined}
        aria-describedby={describedBy}
        onClick={() => {
          if (!disabled) props.onSelect();
        }}
      >
        <span class={styles.words}>
          <span class={styles.line} lang={props.lang}>
            {props.label}
          </span>
          {props.detail !== undefined && (
            <span class={cx(styles.secondary, secondary)}>{props.detail}</span>
          )}
        </span>
        <span class={styles.end}>
          {props.value !== undefined && (
            <bdi class={cx(styles.secondary, secondary)}>{props.value}</bdi>
          )}
          {props.acts !== true && <Icon name="chevron-end" />}
        </span>
      </button>
      {hint}
    </>
  );
}

export interface OrderRowProps {
  /** The row's focus zone; its items are `<id>.row`, `<id>.up` and `<id>.down`. */
  readonly id: string;
  /** From 1. */
  readonly position: number;
  /** A language's own name: Français, العربية (05 §4.12.2). */
  readonly label: string;
  readonly lang?: string;
  readonly first: boolean;
  readonly last: boolean;
  readonly onMove: (by: -1 | 1) => void;
}

/**
 * A row of a track order (05 §4.12.2): its position, its name, and Move up / Move down, the icon
 * and the word on TV, the icon with its name on the phone. The first row's Move up and the last
 * row's Move down stay focusable with "Already first" / "Already last". No drag.
 */
export function OrderRow(props: OrderRowProps) {
  const { t, format } = useTranslator();
  const { id } = props;
  return (
    <FocusZone id={id} layout="row" defaultChild={`${id}.row`} class={styles.order}>
      <OrderLine
        id={`${id}.row`}
        position={format.number(props.position)}
        label={props.label}
        {...(props.lang === undefined ? {} : { lang: props.lang })}
      />
      <div class={styles.orderButton}>
        <Button
          id={`${id}.up`}
          label={t('components.order.up')}
          icon="move-up"
          iconOnly="touch"
          disabled={props.first}
          reason={t('components.order.first')}
          onPress={() => props.onMove(-1)}
        />
      </div>
      <div class={styles.orderButton}>
        <Button
          id={`${id}.down`}
          label={t('components.order.down')}
          icon="move-down"
          iconOnly="touch"
          disabled={props.last}
          reason={t('components.order.last')}
          onPress={() => props.onMove(1)}
        />
      </div>
    </FocusZone>
  );
}

function OrderLine(props: { id: string; position: string; label: string; lang?: string }) {
  const ref = useControl(props.id, undefined);
  return (
    <button ref={ref} type="button" class={cx(styles.row, styles.orderLine, ...CONTROL)}>
      <span class={cx(styles.number, tabularNums)}>{props.position}</span>
      <span class={styles.words}>
        <span class={styles.line} lang={props.lang} dir="auto">
          {props.label}
        </span>
      </span>
    </button>
  );
}

export interface RowSkeletonProps {
  /** The art at the row's start: a logo (channels), a tick box (S20), none. */
  readonly art?: 'logo' | 'tick';
}

/** A row's skeleton in its final shape, never focusable (05 §4.15.1, §8.1 "skeleton row"). */
export function RowSkeleton({ art }: RowSkeletonProps) {
  return (
    <span class={cx(styles.row, styles.skeletonRow)} aria-hidden="true">
      {art !== undefined && <Skeleton class={styles[`${art}Skeleton`]} />}
      <span class={styles.words}>
        <Skeleton shape="text" />
        <Skeleton shape="text" short class={styles.secondSkeleton} />
      </span>
    </span>
  );
}
