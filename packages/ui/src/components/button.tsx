// Button and ToggleButton (UI-02b; 05 §2.8, §3.3, §7.3, §8.1, §8.2 "Button family"). The states:
// - focused: the ring and the linen fill (TV), from the engine's class (UI-02a);
// - pressed: `:active`, or `[data-pressed]` for OK on the keys (INTERACTION_CLASSES);
// - disabled: `aria-disabled`, not `disabled`, so it stays focusable on TV; OK and taps do nothing,
//   and the reason shows in a hint line under it (05 §2.8);
// - loading: `aria-busy`, the label stays, a spinner replaces the icon after 500 ms, presses do
//   nothing (a check runs once per press, 05 §4.2).
import type { VNode } from 'preact';
import { Icon, type IconName } from '../icons/index.ts';
import { useFocusEngine } from '../shell/focus/index.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES } from '../styles/index.ts';
import styles from './button.module.css';
import { cx, useControl, type FocusableProps } from './control.ts';
import { Spinner } from './spinner.tsx';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';

interface ButtonBase extends FocusableProps {
  /** The visible label, from the catalogue; an icon-only button's accessible name. */
  readonly label: string;
  /**
   * The accessible name where it says more than the label, which it holds (05 §4.8: "Resume", named
   * "Resume from 42:10").
   */
  readonly name?: string | undefined;
  /** Default `secondary`, a plain key. `primary`: the lamp's colours, on touch and desktop; `destructive`: danger words. */
  readonly variant?: ButtonVariant;
  readonly icon?: IconName;
  /**
   * The label is the accessible name only: player and phone headers (05 §2.10). `touch`: only on
   * the phone and tablet, with the word on TV and desktop (Move up, Move down, 05 §4.12.2).
   */
  readonly iconOnly?: boolean | 'touch';
  /** Still focusable on TV; OK and taps do nothing. */
  readonly disabled?: boolean;
  /** Why it is disabled ("Add a username first"): the hint line under it, its description. */
  readonly reason?: string;
  /** The safe default a dialog focuses first (05 §4.16), for the shell's DOM focus keeper. */
  readonly autofocus?: boolean;
  readonly class?: string | undefined;
}

export interface ButtonProps extends ButtonBase {
  readonly onPress?: () => void;
  /** Running: the label stays, the spinner shows after 500 ms, presses do nothing. */
  readonly loading?: boolean;
  /** For a button that opens a menu or a sheet. */
  readonly expanded?: boolean;
  readonly haspopup?: 'menu' | 'dialog';
}

interface Rendered extends ButtonBase {
  readonly onPress: () => void;
  readonly loading: boolean;
  readonly pressed?: boolean;
  readonly expanded?: boolean;
  readonly haspopup?: 'menu' | 'dialog';
}

/**
 * The hint line under a disabled control (05 §2.8: "shows why … in a hint line"), and the ID that
 * describes the control with it. For the kit's other controls (Switch, Select, SettingsRow).
 */
export function useReason(
  id: string,
  disabled: boolean,
  reason: string | undefined,
): { readonly describedBy: string | undefined; readonly hint: VNode | null } {
  const hintId = `${useFocusEngine().scoped(id)}-reason`;
  if (!disabled || reason === undefined) return { describedBy: undefined, hint: null };
  return {
    describedBy: hintId,
    hint: (
      <p id={hintId} class={styles.reason}>
        {reason}
      </p>
    ),
  };
}

function ButtonView(props: Rendered) {
  const { id, label, icon, iconOnly = false, disabled = false, loading } = props;
  const ref = useControl(id, props.focus);
  const { describedBy, hint } = useReason(id, disabled, props.reason);
  const inert = disabled || loading;
  return (
    <>
      <button
        ref={ref}
        type="button"
        class={cx(
          styles.button,
          styles[props.variant ?? 'secondary'],
          iconOnly === true && styles.iconOnly,
          iconOnly === 'touch' && styles.iconOnlyTouch,
          props.variant === 'ghost' && icon === 'back' && iconOnly !== true && styles.back,
          loading && styles.loading,
          FOCUS_RING_CLASSES.ring,
          FOCUS_RING_CLASSES.fill,
          INTERACTION_CLASSES.control,
          props.class,
        )}
        aria-label={props.name ?? (iconOnly === true ? label : undefined)}
        aria-disabled={disabled ? 'true' : undefined}
        aria-describedby={describedBy}
        aria-busy={loading ? 'true' : undefined}
        aria-pressed={props.pressed}
        aria-expanded={props.expanded}
        aria-haspopup={props.haspopup}
        data-autofocus={props.autofocus === true ? '' : undefined}
        onClick={() => {
          if (!inert) props.onPress();
        }}
      >
        {icon === undefined ? (
          loading && <Spinner size="inline" class={styles.edgeSpinner} />
        ) : (
          <span class={styles.iconSlot}>
            <Icon name={icon} />
            {loading && <Spinner class={styles.iconSpinner} />}
          </span>
        )}
        {iconOnly !== true && (
          <span
            class={cx(
              icon !== undefined && styles.afterIcon,
              iconOnly === 'touch' && styles.touchHidden,
            )}
          >
            {label}
          </span>
        )}
      </button>
      {hint}
    </>
  );
}

/** A button: primary, secondary, ghost, destructive, or icon-only (05 §8.1). */
export function Button(props: ButtonProps) {
  const { onPress, loading = false, ...rest } = props;
  return <ButtonView {...rest} loading={loading} onPress={onPress ?? (() => undefined)} />;
}

export interface ToggleButtonProps extends ButtonBase {
  /**
   * On: the on icon, and `aria-pressed="true"` ("Favourite, on", 05 §7.3). A button whose label
   * changes (Show → Hide) has no `aria-pressed`: the new label says the state.
   */
  readonly on: boolean;
  readonly onToggle: (on: boolean) => void;
  /** The icon when on (☆ → ★); default `icon`. */
  readonly iconOn?: IconName;
  /** The label when on (Show → Hide); default `label`. */
  readonly labelOn?: string;
}

/** A two-state button: favourite, show password (05 §8.1): the icon and the label change. */
export function ToggleButton(props: ToggleButtonProps) {
  const { on, onToggle, iconOn, labelOn, icon, label, ...rest } = props;
  const shownIcon = on ? (iconOn ?? icon) : icon;
  return (
    <ButtonView
      {...rest}
      {...(shownIcon === undefined ? {} : { icon: shownIcon })}
      label={on ? (labelOn ?? label) : label}
      loading={false}
      {...(labelOn === undefined ? { pressed: on } : {})}
      onPress={() => onToggle(!on)}
    />
  );
}
