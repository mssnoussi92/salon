// Dialog and Sheet (UI-02b; 05 §4.16, §5.2 row 2, §7.3, §8.2). The panels a screen renders in the
// shell's overlay layer (`overlays.openDialog({ render, labelledBy })`): the shell draws the scrim
// and the `role="dialog"` frame with `aria-modal`, closes the top one on Back (= Cancel) and gives
// the focus back to the opener (UI-01). The panel is a focus trap (US-11 AC3): the focus enters on
// the safe default (Stay, Cancel), never on a destructive action, and can't leave it.
import type { ComponentChildren } from 'preact';
import { FocusZone } from '../shell/focus/index.ts';
import { Button } from './button.tsx';
import { cx } from './control.ts';
import type { PanelAction } from './feedback.tsx';
import styles from './overlays.module.css';

// Of its own: the shell needs the dialog in the first download ("Leave Salon?"), and no sheet
// (UI-13c).
export { Sheet, type SheetProps } from './sheet.tsx';

export interface DialogProps {
  /** The trap's focus ID; the actions are a row zone `<id>.actions`. */
  readonly id: string;
  /** The title's element ID: give the same to `openDialog({ labelledBy })`. */
  readonly titleId: string;
  readonly title: string;
  /** The sentence, or a check box ("Don't show this again", 05 §4.16). */
  readonly children?: ComponentChildren;
  /**
   * In the order of 05 §4.16; they wrap, or stack on a narrow TV dialog, keeping the order. On the
   * phone they stand at the foot of the screen, one above the other, side by side when it is held
   * sideways, the safe one drawn last, under the thumb.
   */
  readonly actions: readonly PanelAction[];
  /** The safe default's ID, focused first; default the first action. */
  readonly safe?: string;
  /**
   * A control of `children` the focus enters first instead of the actions: a dialog that asks for
   * a value (Rename, US-06) starts on its field. The actions keep `safe` as theirs.
   */
  readonly entry?: string;
}

/**
 * A small dialog: title, words, actions; the safe default focused (05 §4.16). On the phone it stands at
 * the foot like a sheet, without a ✕: its keys are its answers (05 §2.16), so they never leave the
 * screen: what is too long for it scrolls above them.
 */
export function Dialog(props: DialogProps) {
  const { id, actions } = props;
  const safe = props.safe ?? actions[0]?.id;
  const actionsId = `${id}.actions`;
  return (
    <FocusZone
      id={id}
      type="trap"
      layout="column"
      defaultChild={props.entry ?? actionsId}
      class={styles.dialog}
    >
      <div class={styles.words}>
        <h2 id={props.titleId} class={styles.title}>
          {props.title}
        </h2>
        {props.children !== undefined && <div class={styles.body}>{props.children}</div>}
      </div>
      <FocusZone
        id={actionsId}
        layout="row"
        class={styles.actions}
        {...(safe === undefined ? {} : { defaultChild: safe })}
      >
        {actions.map((action) => (
          <Button
            key={action.id}
            id={action.id}
            label={action.label}
            variant={action.variant ?? 'secondary'}
            onPress={action.onPress}
            autofocus={action.id === safe}
            class={cx(styles.action, action.id === safe && styles.safe)}
            {...(action.icon === undefined ? {} : { icon: action.icon })}
          />
        ))}
      </FocusZone>
    </FocusZone>
  );
}

/**
 * Whether a dialog's frame holds a Sheet: the shell then treats its scrim as a light one, and a
 * tap on it closes the sheet as Back does (UI-06a; 05 §8.2 Sheet: "scrim").
 */
export function holdsSheet(frame: Element): boolean {
  return frame.querySelector(`.${styles.sheet}`) !== null;
}
