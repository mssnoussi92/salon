// Dialog and Sheet (UI-02b; 05 §4.16, §5.2 row 2, §7.3, §8.2). The panels a screen renders in the
// shell's overlay layer (`overlays.openDialog({ render, labelledBy })`): the shell draws the scrim
// and the `role="dialog"` frame with `aria-modal`, closes the top one on Back (= Cancel) and gives
// the focus back to the opener (UI-01). The panel is a focus trap (US-11 AC3): the focus enters on
// the safe default (Stay, Cancel), never on a destructive action, and can't leave it.
import type { ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';
import { useTranslator } from '../i18n/use-translator.ts';
import { useUiMode } from '../shell/context.ts';
import { FocusZone } from '../shell/focus/index.ts';
import { useTouchLayout } from '../shell/touch-layout.ts';
import { Button } from './button.tsx';
import { cx } from './control.ts';
import type { PanelAction } from './feedback.tsx';
import styles from './overlays.module.css';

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
   * phone they stack at the foot of the screen, the safe one drawn last, under the thumb.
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
 * the foot like a sheet, without a ✕: its keys are its answers (05 §2.16).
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
      <h2 id={props.titleId} class={styles.title}>
        {props.title}
      </h2>
      {props.children !== undefined && <div class={styles.body}>{props.children}</div>}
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

export interface SheetProps {
  /** The trap's focus ID; the ✕ is `<id>.close`. */
  readonly id: string;
  /** The title's element ID: give the same to `openDialog({ labelledBy })`. */
  readonly titleId: string;
  readonly title: string;
  /** The ✕: closes it, as Back does. */
  readonly onClose: () => void;
  /** The local focus ID entered first (the chosen option); default the ✕. */
  readonly defaultChild?: string;
  readonly children?: ComponentChildren;
}

/** A drag down this far, or a quick flick, closes the sheet (05 §2.16). */
const CLOSE_SHARE = 0.25;
const CLOSE_MAX_PX = 120;
const FLICK_PX_PER_MS = 0.5;
const FLICK_MIN_PX = 24;

/**
 * Dragging a bottom sheet down by its title (UI-06a; 05 §2.16): the sheet follows the finger
 * (one transform per move, written through the CSSOM, never a style attribute: CSP), and closes,
 * as ✕ and Back do, past a quarter of its height (at most 120 px) or on a quick flick; otherwise
 * it settles back. A press that starts on a button (✕) stays that button's, and a sheet that came
 * from the side (`still`) doesn't move.
 */
function useSheetDrag(onClose: () => void, still: boolean) {
  const grab = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; from: number; dy: number; at: number; speed: number } | null>(
    null,
  );
  const sheetOf = (): HTMLElement | null => grab.current?.parentElement ?? null;
  const move = (dy: number): void => {
    const sheet = sheetOf();
    if (sheet === null) return;
    sheet.style.transform = dy > 0 ? `translateY(${String(dy)}px)` : '';
  };
  const end = (event: PointerEvent, cancelled: boolean): void => {
    const now = drag.current;
    if (now === null || now.id !== event.pointerId) return;
    drag.current = null;
    const sheet = sheetOf();
    if (sheet !== null) sheet.style.transition = '';
    const far = Math.min((sheet?.offsetHeight ?? 0) * CLOSE_SHARE, CLOSE_MAX_PX);
    const flick = now.speed > FLICK_PX_PER_MS && now.dy > FLICK_MIN_PX;
    if (!cancelled && now.dy > 0 && (now.dy >= far || flick)) onClose();
    else move(0);
  };
  return {
    ref: grab,
    onPointerDown: (event: PointerEvent): void => {
      if (still || !event.isPrimary || event.button !== 0) return;
      if (event.target instanceof Element && event.target.closest('button') !== null) return;
      drag.current = {
        id: event.pointerId,
        from: event.clientY,
        dy: 0,
        at: event.timeStamp,
        speed: 0,
      };
      grab.current?.setPointerCapture?.(event.pointerId);
      const sheet = sheetOf();
      if (sheet !== null) sheet.style.transition = 'none';
    },
    onPointerMove: (event: PointerEvent): void => {
      const now = drag.current;
      if (now === null || now.id !== event.pointerId) return;
      const dy = Math.max(0, event.clientY - now.from);
      const ms = event.timeStamp - now.at;
      if (ms > 0) now.speed = (dy - now.dy) / ms;
      now.dy = dy;
      now.at = event.timeStamp;
      move(dy);
    },
    onPointerUp: (event: PointerEvent) => end(event, false),
    onPointerCancel: (event: PointerEvent) => end(event, true),
  };
}

/**
 * Whether a dialog's frame holds a Sheet: the shell then treats its scrim as a light one, and a
 * tap on it closes the sheet as Back does (UI-06a; 05 §8.2 Sheet: "scrim").
 */
export function holdsSheet(frame: Element): boolean {
  return frame.querySelector(`.${styles.sheet}`) !== null;
}

/**
 * A sheet of the table's matter, menus and pickers, with a ✕ at the end of its title (05 §2.13, §2.16).
 * On the phone it rises from the foot: a drag down by its title closes it, as ✕, Back and a tap beside
 * it do; on the Fold and on a phone held sideways it comes from the inline-end edge. It keeps clear of
 * the insets. The focus starts on `defaultChild` (the chosen option, the selected row).
 */
export function Sheet(props: SheetProps) {
  const { t } = useTranslator();
  const { id } = props;
  const layout = useTouchLayout(useUiMode());
  const drag = useSheetDrag(props.onClose, layout === 'tablet' || layout === 'landscape');
  return (
    <FocusZone
      id={id}
      type="trap"
      layout="column"
      defaultChild={props.defaultChild ?? `${id}.close`}
      class={styles.sheet}
    >
      <div
        ref={drag.ref}
        class={styles.grab}
        onPointerDown={drag.onPointerDown}
        onPointerMove={drag.onPointerMove}
        onPointerUp={drag.onPointerUp}
        onPointerCancel={drag.onPointerCancel}
      >
        <h2 id={props.titleId} class={cx(styles.title, styles.sheetTitle)}>
          {props.title}
        </h2>
        <Button
          id={`${id}.close`}
          label={t('components.close')}
          icon="close"
          iconOnly
          variant="ghost"
          onPress={props.onClose}
        />
      </div>
      <div class={styles.sheetBody}>{props.children}</div>
    </FocusZone>
  );
}
