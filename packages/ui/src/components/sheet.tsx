// Sheet (UI-02b, UI-13c; 05 §2.13, §2.16, §8.2): menus and pickers on touch, in the shell's overlay
// layer as the Dialog is (overlays.tsx).
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { useTranslator } from '../i18n/use-translator.ts';
import { useUiMode } from '../shell/context.ts';
import { FocusZone } from '../shell/focus/index.ts';
import { useTouchLayout } from '../shell/touch-layout.ts';
import { Button } from './button.tsx';
import { cx } from './control.ts';
import styles from './overlays.module.css';
import sides from './side-sheet.module.css';

export interface SheetProps {
  /** The trap's focus ID; the ✕ is `<id>.close`. */
  readonly id: string;
  /** The title's element ID: give the same to `openDialog({ labelledBy })`. */
  readonly titleId: string;
  readonly title: string;
  /** Before the title: a channel's plate (05 §4.6). */
  readonly art?: ComponentChildren;
  /** After the title, before the ✕: a key for the whole of it, Clear (05 §4.7.1). */
  readonly aside?: ComponentChildren;
  /** Under what scrolls, always in sight: a key that closes it with a word (05 §4.7.1). */
  readonly foot?: ComponentChildren;
  /** The laptop: from the inline-end edge, 420 px wide, as `SideSheet` is there (05 §2.13). */
  readonly side?: true;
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
 * What scrolls over a foot says that more is under it (`data-more`): it fades out there, until its end.
 * Without that a line that ends right over the foot looks like the last.
 */
function useMore(hasFoot: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const look = (): void => {
    const body = ref.current;
    if (body === null || !hasFoot) return;
    const { scrollTop, clientHeight, scrollHeight } = body;
    body.toggleAttribute('data-more', scrollTop + clientHeight < scrollHeight - 1);
  };
  // What is in it may be another with each render.
  useLayoutEffect(look);
  useLayoutEffect(() => {
    if (!hasFoot) return undefined;
    addEventListener('resize', look);
    return () => removeEventListener('resize', look);
  }, [hasFoot]);
  return { ref, onScroll: look };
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
  const mode = useUiMode();
  const layout = useTouchLayout(mode);
  const isSide = props.side === true && mode === 'desktop';
  const drag = useSheetDrag(props.onClose, isSide || layout === 'tablet' || layout === 'landscape');
  const more = useMore(props.foot !== undefined);
  return (
    <FocusZone
      id={id}
      type="trap"
      layout="column"
      defaultChild={props.defaultChild ?? `${id}.close`}
      class={cx(styles.sheet, isSide && sides.side)}
    >
      <div
        ref={drag.ref}
        class={cx(styles.grab, props.art !== undefined && styles.withArt)}
        onPointerDown={drag.onPointerDown}
        onPointerMove={drag.onPointerMove}
        onPointerUp={drag.onPointerUp}
        onPointerCancel={drag.onPointerCancel}
      >
        {props.art}
        <h2 id={props.titleId} class={cx(styles.title, styles.sheetTitle)}>
          {props.title}
        </h2>
        {props.aside}
        <Button
          id={`${id}.close`}
          label={t('components.close')}
          icon="close"
          iconOnly
          variant="ghost"
          onPress={props.onClose}
        />
      </div>
      <div class={cx(styles.sheetBody, props.foot !== undefined && styles.overFoot)} {...more}>
        {props.children}
      </div>
      {props.foot !== undefined && (
        <div class={cx(styles.sheetFoot, isSide && sides.sheetFoot)}>{props.foot}</div>
      )}
    </FocusZone>
  );
}
