// The code field of Send to TV (US-05b; 05 §4.3.2 "six boxes that behave as one field", §8.1
// PairingCode): one real <input> laid over its six digits' places, so typing, Backspace, the system's paste
// ("482 913" fills all six), the keyboard's one-time-code suggestion and a screen reader all see
// one field. The places only draw its digits, in two groups of three, the next one marked while it
// is edited.
// - `inputmode="numeric"`, `autocomplete="one-time-code"`; anything but digits is dropped.
// - Focus as the kit's TextField (05 §4.2): on TV the box takes the engine's focus and OK starts
//   editing (the keyboard opens), Enter ends it; touch and desktop edit on a tap, a click or Tab.
//   Enter (TV's OK) ends the editing only through the engine's `ok` (`useControl`'s `onAction`),
//   which it consumes: a keydown of its own would move the focus first, and the same `ok` would
//   then press, and tick, the row it landed on.
// - After the sixth digit the editing ends on a touch screen and on TV, so the keyboard closes and
//   the list shows (`onComplete`); on the desktop Enter moves on (`onCommit`), as 05 says.
import type { InputEvent } from '@salon/core/ports';
import { useRef } from 'preact/hooks';
import { cx, leavesField, useControl, type FocusableProps } from '../../components/control.ts';
import { useUiMode } from '../../shell/context.ts';
import { useFocusEngine } from '../../shell/focus/index.ts';
import { FOCUS_RING_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { Icon } from '../../icons/index.ts';
import { CODE_LENGTH, codeOf } from './send-model.ts';
import styles from './send.module.css';

export interface CodeFieldProps extends FocusableProps {
  readonly label: string;
  /** Read by screen readers after the label: "Six digits". */
  readonly hint: string;
  /** The digits, six at most. */
  readonly value: string;
  readonly onInput: (digits: string) => void;
  /** The sixth digit came: the editing has ended (touch, TV). */
  readonly onComplete?: () => void;
  /** Enter ended the editing. */
  readonly onCommit?: () => void;
  /** Under the boxes with the danger shape; their edges turn danger (05 §4.14.1). */
  readonly error?: string;
}

const SLOTS = Array.from({ length: CODE_LENGTH }, (_, i) => i);

/** The caret after the last digit: the boxes fill from the start, whatever was tapped. */
function toEnd(field: HTMLInputElement): void {
  const end = field.value.length;
  if (field.selectionStart !== end || field.selectionEnd !== end) field.setSelectionRange(end, end);
}

export function CodeField(props: CodeFieldProps) {
  const { id, value, error } = props;
  const mode = useUiMode();
  const box = useRef<HTMLElement | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const editing = (): boolean => {
    const field = input.current;
    return field !== null && field.ownerDocument.activeElement === field;
  };
  const startEditing = (): void => input.current?.focus({ preventScroll: true });
  const stopEditing = (): void => box.current?.focus({ preventScroll: true });
  const commit = (): void => {
    stopEditing();
    latest.current.onCommit?.();
  };
  const ref = useControl(id, props.focus, {
    onAction: (event: InputEvent) => {
      if (!editing()) {
        if (event.action !== 'ok') return undefined;
        if (event.phase === 'down') startEditing();
        return true;
      }
      if (mode === 'tv' && leavesField(event)) {
        stopEditing();
        return undefined;
      }
      if (event.action !== 'ok') return 'native';
      if (event.phase === 'down') commit();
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
  const hintId = `${base}-hint`;
  const messageId = `${base}-message`;
  const next = Math.min(value.length, CODE_LENGTH - 1);
  return (
    <div class={cx(error !== undefined && styles.codeInvalid)}>
      <label class={styles.label} for={inputId}>
        {props.label}
      </label>
      <span id={hintId} class={UTILITY_CLASSES.visuallyHidden}>
        {props.hint}
      </span>
      <div
        ref={setBox.current}
        class={cx(styles.boxes, FOCUS_RING_CLASSES.ring)}
        dir="ltr"
        tabIndex={-1}
        onClick={(event) => {
          if (event.target !== input.current) startEditing();
        }}
      >
        {SLOTS.map((slot) => (
          <span
            key={slot}
            class={cx(
              styles.digit,
              slot === CODE_LENGTH / 2 && styles.group,
              slot === next && styles.next,
            )}
            aria-hidden="true"
          >
            {value.charAt(slot)}
          </span>
        ))}
        <input
          ref={input}
          id={inputId}
          class={styles.codeInput}
          type="text"
          value={value}
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="one-time-code"
          autoCapitalize="off"
          autoCorrect="off"
          spellcheck={false}
          dir="ltr"
          aria-invalid={error === undefined ? undefined : 'true'}
          aria-describedby={error === undefined ? hintId : `${hintId} ${messageId}`}
          onInput={(event) => {
            const field = event.currentTarget;
            const digits = codeOf(field.value);
            // What isn't a digit never shows, even for the moment before the next render.
            if (field.value !== digits) field.value = digits;
            const before = latest.current.value;
            latest.current.onInput(digits);
            if (
              digits.length === CODE_LENGTH &&
              before.length < CODE_LENGTH &&
              mode !== 'desktop'
            ) {
              stopEditing();
              latest.current.onComplete?.();
            }
          }}
          onFocus={(event) => toEnd(event.currentTarget)}
          onClick={(event) => toEnd(event.currentTarget)}
        />
      </div>
      {error !== undefined && (
        <p id={messageId} class={styles.codeError}>
          <Icon name="alert" />
          <span class={styles.codeErrorText}>{error}</span>
        </p>
      )}
    </div>
  );
}
