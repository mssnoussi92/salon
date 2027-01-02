// TextField and PasswordField (UI-02b; 05 §4.2, §6.2, §8.1 TextField, §8.2). On TV a field has two
// states (05 §4.2):
// - focused: the engine's focus and the DOM focus are on the field's box, not its <input>, so no
//   keyboard opens; the arrows move between fields; OK starts editing;
// - editing: the DOM focus is in the <input> (the system keyboard opens) and the engine's focus,
//   with its ring, stays on the box. The keyboard owns the arrows and the digits ('native');
//   Enter/Done ends editing and calls `onCommit` (the form moves on); Back ends editing first.
//   Android's keyboard takes that Back for itself and tells the page nothing: the caret stays in the
//   <input>. So an Up or a Down that reaches the page ends editing and moves between fields. Left to
//   the browser, it would go to the next <input>, whose keyboard opens by itself (AND-04).
// Touch and desktop focus the <input> directly, by a tap, a click or the Tab key. "Editing" is
// read from the DOM focus each time, so no state can drift from what the browser does.
// The line under a field (its hint or its error) comes, changes and goes after the click when a
// press brought the change: leaving the field for a button must not move the button (05 §4.2).
import type { InputEvent } from '@salon/core/ports';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useTranslator } from '../i18n/use-translator.ts';
import { Icon } from '../icons/index.ts';
import { useApp, useUiMode } from '../shell/context.ts';
import { useFocusEngine } from '../shell/focus/index.ts';
import { FOCUS_RING_CLASSES } from '../styles/index.ts';
import { ToggleButton } from './button.tsx';
import { cx, useControl, type FocusableProps } from './control.ts';
import styles from './field.module.css';
import { useStill } from './pointer-press.ts';

/** "Show password shows it for 30 s or until the screen is left" (05 §4.2, US-10 AC2). */
export const SHOW_PASSWORD_MS = 30_000;

export interface TextFieldProps extends FocusableProps {
  readonly label: string;
  readonly value: string;
  readonly onInput: (value: string) => void;
  /** `url`: the URL keyboard (05 §4.2: `type="url"`, `inputmode="url"`). */
  readonly type?: 'text' | 'url' | 'password';
  /** The server field's is `http://provider.example:8080` and nothing else (US-01 AC3). */
  readonly placeholder?: string;
  /** Under the field: what changed after the clean-up, the accepted formats. */
  readonly hint?: string;
  /** Under the field with the danger shape; the border turns danger; the focus stays (05 §4.14.1). */
  readonly error?: string;
  /** Still focusable on TV; it can't be edited. */
  readonly disabled?: boolean;
  /** `username`, `current-password` (05 §4.2: so iOS offers saved passwords), `off`. */
  readonly autoComplete?: string;
  /**
   * No capitalisation, correction or spell check (05 §4.2: server, username, password). Default:
   * true for `url` and `password`.
   */
  readonly verbatim?: boolean;
  /** Editing ended by Enter/Done (TV, keyboard): the form moves the focus on (05 §4.2). */
  readonly onCommit?: () => void;
  /** The <input> lost the focus: the clean-up shows the cleaned value (05 §4.2). */
  readonly onLeave?: () => void;
  /** After the box on the same line: the password's Show button. */
  readonly trailing?: ComponentChildren;
}

export function TextField(props: TextFieldProps) {
  const { t } = useTranslator();
  const tv = useUiMode() === 'tv';
  const { id, type = 'text', disabled = false } = props;
  const { error, hint } = useStill({ error: props.error, hint: props.hint });
  const box = useRef<HTMLElement | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const editing = (): boolean => {
    const field = input.current;
    return field !== null && field.ownerDocument.activeElement === field;
  };
  const startEditing = (): void => {
    if (!disabled) input.current?.focus({ preventScroll: true });
  };
  const stopEditing = (): void => box.current?.focus({ preventScroll: true });
  const latest = useRef(props);
  latest.current = props;
  const ref = useControl(id, props.focus, {
    onAction: (event: InputEvent) => {
      if (!editing()) {
        if (event.action !== 'ok') return undefined;
        if (event.phase === 'down') startEditing();
        return true;
      }
      if (tv && (event.action === 'up' || event.action === 'down')) {
        stopEditing();
        return undefined;
      }
      if (event.action !== 'ok') return 'native';
      if (event.phase === 'down') {
        stopEditing();
        latest.current.onCommit?.();
      }
      return true;
    },
    onBack: () => {
      if (!editing()) return false;
      stopEditing();
      return true;
    },
  });
  const setBox = useRef((element: HTMLElement | null) => {
    box.current = element;
    ref(element);
  });
  const base = useFocusEngine().scoped(id);
  const inputId = `${base}-input`;
  const messageId = `${base}-message`;
  const verbatim = props.verbatim ?? type !== 'text';
  const message = error ?? hint;
  return (
    <div class={cx(styles.field, error !== undefined && styles.invalid)}>
      <label class={styles.label} for={inputId}>
        {props.label}
      </label>
      <div class={styles.line}>
        <div
          ref={setBox.current}
          class={cx(
            styles.box,
            disabled && styles.disabled,
            FOCUS_RING_CLASSES.ring,
            FOCUS_RING_CLASSES.fill,
          )}
          tabIndex={-1}
          aria-disabled={disabled ? 'true' : undefined}
          onClick={(event) => {
            if (event.target !== input.current) startEditing();
          }}
        >
          <input
            ref={input}
            id={inputId}
            class={styles.input}
            type={type}
            value={props.value}
            dir="auto"
            disabled={disabled}
            placeholder={props.placeholder}
            inputMode={type === 'url' ? 'url' : undefined}
            autoComplete={props.autoComplete}
            autoCapitalize={verbatim ? 'off' : undefined}
            autoCorrect={verbatim ? 'off' : undefined}
            spellcheck={verbatim ? false : undefined}
            aria-invalid={error === undefined ? undefined : 'true'}
            aria-describedby={message === undefined ? undefined : messageId}
            onInput={(event) => props.onInput(event.currentTarget.value)}
            onBlur={() => latest.current.onLeave?.()}
          />
        </div>
        {props.trailing}
        <span class={styles.okHint} aria-hidden="true">
          {t('components.field.hint.ok')}
        </span>
      </div>
      {error !== undefined ? (
        <p id={messageId} class={styles.error}>
          <Icon name="alert" />
          <span class={styles.messageText}>{error}</span>
        </p>
      ) : (
        hint !== undefined && (
          <p id={messageId} class={styles.hint}>
            {hint}
          </p>
        )
      )}
    </div>
  );
}

export type PasswordFieldProps = Omit<TextFieldProps, 'type' | 'trailing' | 'verbatim'>;

/**
 * A masked field with Show / Hide at its inline end. Its focus ID is `<id>.show`, linked both ways
 * with the field (05 §4.2: Right from Password → Show; Left in RTL). Shown, it masks itself again
 * after 30 s through the Clock, and when the screen is left (the field unmounts).
 */
export function PasswordField(props: PasswordFieldProps) {
  const { t } = useTranslator();
  const { clock } = useApp();
  const [shown, setShown] = useState(false);
  useEffect(
    () => (shown ? clock.after(SHOW_PASSWORD_MS, () => setShown(false)) : undefined),
    [shown, clock],
  );
  const { id, focus } = props;
  const showId = `${id}.show`;
  return (
    <TextField
      {...props}
      focus={{ ...focus, next: { next: showId, ...focus?.next } }}
      type={shown ? 'text' : 'password'}
      verbatim
      autoComplete={props.autoComplete ?? 'current-password'}
      trailing={
        <ToggleButton
          id={showId}
          focus={{ next: { prev: id } }}
          label={t('components.password.show')}
          labelOn={t('components.password.hide')}
          icon="eye"
          iconOn="eye-off"
          on={shown}
          onToggle={setShown}
          disabled={props.disabled === true}
          class={styles.trailingButton}
        />
      }
    />
  );
}
