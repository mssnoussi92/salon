// The account form's paste box (US-03; 05 §4.2 "Paste the link or message from your provider"): a
// multi-line field, so a provider's message keeps its lines. Desktop and touch only: the TV has no
// clipboard, so the form hides it there (05 §4.2). It is a focus item of its own: the engine
// focuses the textarea (a desktop or touch keyboard is already there), Left, Right and OK stay with
// the text, and Up or Down leave it only from the first or last caret position.
// The browser's own paste only (US-03 AC3, ADR-0013): the box reads its value after the paste's
// input event, never the clipboard (no Clipboard API, no `clipboardData`). Pasted text is read at
// once; several characters at once (a phone keyboard's clipboard) are read if they are recognised;
// typed text when the box is left.
import { useRef } from 'preact/hooks';
import type { InputEvent } from '@salon/core/ports';
import type { FocusEngine } from '@salon/focus';
import { Button } from '../../components/button.tsx';
import { cx } from '../../components/control.ts';
import { Notice } from '../../components/feedback.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useFocusEngine, useFocusItem } from '../../shell/focus/index.ts';
import { FOCUS_RING_CLASSES } from '../../styles/index.ts';
import type { PasteHow } from './account-form-model.ts';
import styles from './account-form.module.css';
import type { PasteWait } from './paste-reading.ts';

/**
 * At least this many characters arriving in one input event are taken as a paste. A phone
 * keyboard's own clipboard (Gboard, Samsung Keyboard) may insert its text as typing, not as a paste:
 * UNVERIFIED which `inputType` each sends. Typing, even a word the keyboard offers, rarely adds this
 * many at once, and such text fills only when it is recognised (`PasteHow`).
 */
export const PASTE_CHUNK = 8;

/** The `inputType`s of the system's paste and of a drop (Chromium 60+, iOS Safari 10.3+). */
const PASTED = ['insertFromPaste', 'insertFromPasteAsQuotation', 'insertFromDrop'];

/**
 * How an input event brought a field from `before` to `after`: the system's paste or a drop,
 * several characters at once, or typing (null). The event's own data would need the clipboard.
 */
export function pasteHow(event: Event, before: string, after: string): PasteHow | null {
  if (event instanceof globalThis.InputEvent && PASTED.includes(event.inputType)) return 'paste';
  return after.length - before.length >= PASTE_CHUNK ? 'insert' : null;
}

/** The box is its column's first control: its Try again, which joins later, comes right after it. */
const PASTE_ORDER = -3;

export interface PasteBoxProps {
  readonly id: string;
  readonly label: string;
  readonly placeholder: string;
  readonly value: string;
  readonly onPaste: (text: string, how: PasteHow) => void;
  readonly onType: (text: string) => void;
  readonly onLeave: () => void;
}

/** Whether the arrow stays in the text (`'native'`) or moves the focus (`undefined`). */
function caretKeeps(area: HTMLTextAreaElement | null, event: InputEvent): 'native' | undefined {
  if (area === null) return undefined;
  const { selectionStart, selectionEnd, value } = area;
  switch (event.action) {
    case 'left':
    case 'right':
    case 'ok':
      return 'native';
    case 'up':
      return selectionStart === 0 && selectionEnd === 0 ? undefined : 'native';
    case 'down':
      return selectionStart === value.length ? undefined : 'native';
    default:
      return undefined;
  }
}

export function PasteBox(props: PasteBoxProps) {
  const area = useRef<HTMLTextAreaElement | null>(null);
  const ref = useFocusItem(props.id, {
    order: PASTE_ORDER,
    onAction: (event) => caretKeeps(area.current, event),
  });
  const setArea = useRef((element: HTMLTextAreaElement | null) => {
    area.current = element;
    ref(element);
  });
  // The text before an input event: as rendered, then as the last event left it.
  const before = useRef(props.value);
  before.current = props.value;
  const inputId = `${useFocusEngine().scoped(props.id)}-input`;
  return (
    <div class={styles.paste}>
      <label class={styles.pasteLabel} for={inputId}>
        {props.label}
      </label>
      <textarea
        ref={setArea.current}
        id={inputId}
        class={cx(styles.pasteBox, FOCUS_RING_CLASSES.ring)}
        rows={3}
        value={props.value}
        placeholder={props.placeholder}
        dir="auto"
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        spellcheck={false}
        onInput={(event) => {
          const text = event.currentTarget.value;
          const was = before.current;
          const how = pasteHow(event, was, text);
          before.current = text;
          if (how !== null) props.onPaste(text, how);
          // Several lines at once send an event for each (Chromium), all after the first with the
          // same text: nothing was typed, and the text goes on waiting for its reader.
          else if (text !== was) props.onType(text);
        }}
        onBlur={() => props.onLeave()}
      />
    </div>
  );
}

/** `PasteWaitNote`'s Try again. */
export const PASTE_AGAIN = 'paste-again';

/**
 * Whether the focus is still where a paste was made, or on its Try again. Only then does a paste
 * that waited for its reader move it on (US-03 AC2): anywhere else, the person has gone on and stays
 * there. Asked while rendering, before Try again leaves the page and the focus with it.
 */
export function stillAtPaste(
  engine: Pick<FocusEngine, 'focused'>,
  scoped: (id: string) => string,
): boolean {
  const at = engine.focused.get()?.id;
  return at === undefined || ['paste', PASTE_AGAIN, 'server'].some((id) => at === scoped(id));
}

/**
 * A pasted text whose reader isn't there yet, or didn't load (CHORE-SIZE-17; 05 §4.2): what is going
 * on, then Try again, which stays while the reader is asked for again.
 */
export function PasteWaitNote({
  wait,
  order = PASTE_ORDER + 1,
  onAgain,
}: {
  readonly wait: PasteWait;
  /** Try again's place in the column: after the box, or after the field the text is in. */
  readonly order?: number;
  readonly onAgain: () => void;
}) {
  const { t } = useTranslator();
  const loading = wait.s === 'reading';
  return (
    <div>
      <Notice
        live
        text={t(loading ? 'onboarding.form.paste.reading' : 'onboarding.form.paste.unread')}
      />
      {(!loading || wait.again) && (
        <Button
          id={PASTE_AGAIN}
          label={t('onboarding.form.paste.again')}
          loading={loading}
          focus={{ order }}
          class={styles.again}
          onPress={onAgain}
        />
      )}
    </div>
  );
}
