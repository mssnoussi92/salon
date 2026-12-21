// What a screen shows instead of content, or next to it (UI-02b; 05 §4.14, §4.15.2, §8.2):
// EmptyState, Notice, ErrorPanel (the shell of US-51a's error words) and Banner. Every status is
// a shape and words, never colour alone (05 §2.3, A11Y-05).
import { useEffect, useRef, useState } from 'preact/hooks';
import { useTranslator } from '../i18n/use-translator.ts';
import { Icon, type IconName } from '../icons/index.ts';
import { FocusZone } from '../shell/focus/index.ts';
import { Button, type ButtonVariant } from './button.tsx';
import { cx } from './control.ts';
import styles from './feedback.module.css';

/** One button of a panel, a banner or an empty state. */
export interface PanelAction {
  /** Its local focus ID. */
  readonly id: string;
  readonly label: string;
  readonly onPress: () => void;
  readonly variant?: ButtonVariant;
  readonly icon?: IconName;
}

function ActionButton(props: {
  action: PanelAction;
  variant: ButtonVariant;
  class?: string | undefined;
  /** A place in its row, where one of the row's buttons can come later than the next. */
  order?: number;
}) {
  const { action, variant } = props;
  return (
    <Button
      id={action.id}
      label={action.label}
      onPress={action.onPress}
      variant={action.variant ?? variant}
      {...(action.icon === undefined ? {} : { icon: action.icon })}
      class={cx(styles.action, props.class)}
      {...(props.order === undefined ? {} : { focus: { order: props.order } })}
    />
  );
}

export interface EmptyStateProps {
  /** Why the area is empty, from the screen's catalogue (05 §4.15.2). */
  readonly text: string;
  /** What to do, when a second line helps. */
  readonly secondary?: string;
  /** At most one action (Content languages, Back). */
  readonly action?: PanelAction;
}

/** An empty area says why and what to do: one or two lines, at most one action (05 §4.15.2). */
export function EmptyState({ text, secondary, action }: EmptyStateProps) {
  return (
    <div class={styles.empty}>
      <p class={styles.emptyText}>{text}</p>
      {secondary !== undefined && <p class={styles.emptySecondary}>{secondary}</p>}
      {action !== undefined && (
        <div class={styles.actions}>
          <ActionButton action={action} variant="secondary" />
        </div>
      )}
    </div>
  );
}

export interface NoticeProps {
  /** One line: "Subtitles may not show on this device." */
  readonly text: string;
  /** A status line read by screen readers when it changes (S20, 05 §4.17). */
  readonly live?: boolean;
}

/** Something works in a reduced way: one line with the info icon, never focusable (05 §4.14.1). */
export function Notice({ text, live = false }: NoticeProps) {
  return (
    <p class={styles.notice} role={live ? 'status' : undefined}>
      <Icon name="info" />
      <span class={styles.noticeText}>{text}</span>
    </p>
  );
}

export interface ErrorPanelProps {
  /** The panel's focus zone: its actions, then Details. The screen focuses it (05 §4.14.1). */
  readonly id: string;
  readonly title: string;
  readonly sentence: string;
  /** The first is focused when the panel takes the focus; usually one or two. */
  readonly actions: readonly PanelAction[];
  /**
   * The technical part for the owner, behind **Details**: "HTTP 521 · account check · 21:40:13".
   * Never credentials or a full stream URL (US-51 AC3).
   */
  readonly details?: string;
  /** Default `alert` (the danger shape). */
  readonly icon?: IconName;
  /** `role="alert"`: the player and the check card (05 §7.3). Default true. */
  readonly alert?: boolean;
  /**
   * Over another view rather than in place of it (US-51c: a failure's words above the player's
   * bottom row): less room around the words, and no icon on a short screen (a phone held
   * sideways), so the words and the actions keep to the room left.
   */
  readonly compact?: boolean;
}

/**
 * A part of a screen that can't load (05 §4.14.1 "Panel in place"): icon, title, one sentence,
 * actions and **Details**. The rest of the screen stays usable. US-51a gives the words.
 */
export function ErrorPanel(props: ErrorPanelProps) {
  const { t } = useTranslator();
  const [open, setOpen] = useState(false);
  const shown = useRef<HTMLParagraphElement>(null);
  const { id, details, actions } = props;
  // Opened at the foot of a long screen (the login form on a laptop), the line stays in view.
  useEffect(() => {
    if (open) shown.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);
  const [first] = actions;
  return (
    <div
      class={cx(styles.panel, props.compact === true && styles.compact)}
      role={props.alert === false ? undefined : 'alert'}
    >
      <span class={styles.panelIcon}>
        <Icon name={props.icon ?? 'alert'} size="feature" />
      </span>
      <h2 class={styles.panelTitle}>{props.title}</h2>
      <p class={styles.panelSentence}>{props.sentence}</p>
      {/* Entered on its first action every time, never on Details again (05 §4.14.1). */}
      <FocusZone
        id={id}
        layout="row"
        class={styles.actions}
        rememberLast={false}
        {...(first === undefined ? {} : { defaultChild: first.id })}
      >
        {actions.map((action, i) => (
          <ActionButton
            key={action.id}
            action={action}
            variant={i === 0 ? 'primary' : 'secondary'}
          />
        ))}
        {details !== undefined && (
          <Button
            id={`${id}.details`}
            label={t('components.details')}
            variant="ghost"
            expanded={open}
            onPress={() => setOpen(!open)}
            class={styles.action}
          />
        )}
      </FocusZone>
      {/* Selectable text, left to right whatever the language (codes, an operation, a time):
          the owner reads or copies it by hand; no Clipboard API (ADR-0013). */}
      {details !== undefined && open && (
        <p ref={shown} class={styles.details} dir="ltr">
          {details}
        </p>
      )}
    </div>
  );
}

export type BannerKind = 'info' | 'warning' | 'danger';

const BANNER_ICONS: Readonly<Record<BannerKind, IconName>> = {
  info: 'info',
  warning: 'warning',
  danger: 'alert',
};

export interface BannerProps {
  /** The banner's focus zone (a row): its actions, then ✕. Reachable with Up, never taken (05 §4.14.1). */
  readonly id: string;
  /**
   * Its place among the banners, smaller first, as they are drawn (omitted: 0). One drawn above
   * another already there registers after it, and the keys would reach it last. Its buttons keep
   * their own places the same way.
   */
  readonly order?: number;
  readonly kind: BannerKind;
  /** "Your account expires in 5 h 12 min." */
  readonly text: string;
  readonly actions?: readonly PanelAction[];
  /** The ✕; omitted, the banner can't be dismissed. */
  readonly onDismiss?: () => void;
}

/** A full-width row at the top of Home: expiry, expired, update; at most two (05 §4.14.1, §8.2). */
export function Banner(props: BannerProps) {
  const { t } = useTranslator();
  const { id, order = 0, kind, actions = [] } = props;
  return (
    <FocusZone
      id={id}
      layout="row"
      order={order}
      as="section"
      class={cx(styles.banner, styles[kind])}
    >
      <span class={styles.bannerIcon}>
        <Icon name={BANNER_ICONS[kind]} />
      </span>
      <p class={styles.bannerText}>{props.text}</p>
      <div class={styles.bannerActions}>
        {actions.map((action, i) => (
          <ActionButton
            key={action.id}
            action={action}
            variant={i === 0 ? 'primary' : 'secondary'}
            class={styles.bannerButton}
            order={i}
          />
        ))}
        {props.onDismiss !== undefined && (
          <Button
            id={`${id}.close`}
            label={t('components.close')}
            icon="close"
            iconOnly
            variant="ghost"
            onPress={props.onDismiss}
            class={cx(styles.action, styles.bannerClose)}
            focus={{ order: actions.length }}
          />
        )}
      </div>
    </FocusZone>
  );
}
