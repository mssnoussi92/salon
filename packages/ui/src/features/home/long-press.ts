// The long press on a Continue watching card (touch; 05 §5.8: "Long press on a card or category:
// Opens its ⋯ menu (always also reachable by a visible ⋯ button)"; US-40 AC4). A finger held
// 500 ms without moving opens the card's menu, and the browser's own long-press menu (a poster's
// "Save image") stays shut. The rail holds the timer, not a tile (UI-04: tiles hold no timer). A
// mouse or a pen never does this, and TV never needs it (05 §6.3). The same gesture as US-25's on
// a channel row (live-screen.tsx), for a card found by its `data-focus-index`.
import type { Clock, Unsubscribe } from '@salon/core/ports';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { useApp } from '../../shell/context.ts';

/** A press this long opens the card's menu (05 §5.8). */
export const LONG_PRESS_MS = 500;
/** A finger that moves further is scrolling the rail, not pressing a card. */
const SLACK_PX = 10;
/** The click a lifted finger sends comes at once; a later one is another press's. */
const LIFT_CLICK_MS = 400;

/**
 * After a long press opened the menu, the press's own click (iOS sends one when the finger lifts)
 * is swallowed wherever it lands, so it neither plays the card nor closes the new sheet through its
 * scrim. Only that click: the watch ends at the next press, or soon after the finger lifts.
 */
function swallowLiftClick(clock: Clock, pointer: number): void {
  let timer: Unsubscribe | undefined;
  const swallow = (event: Event): void => {
    event.stopPropagation();
    event.preventDefault();
    stop();
  };
  const lifted = (event: PointerEvent): void => {
    if (event.pointerId === pointer) timer ??= clock.after(LIFT_CLICK_MS, stop);
  };
  const stop = (): void => {
    timer?.();
    document.removeEventListener('click', swallow, true);
    document.removeEventListener('pointerdown', stop, true);
    document.removeEventListener('pointerup', lifted, true);
    document.removeEventListener('pointercancel', lifted, true);
  };
  document.addEventListener('click', swallow, true);
  document.addEventListener('pointerdown', stop, true);
  document.addEventListener('pointerup', lifted, true);
  document.addEventListener('pointercancel', lifted, true);
}

interface Press {
  readonly pointer: number;
  readonly x: number;
  readonly y: number;
  readonly index: number;
  readonly cancel: Unsubscribe;
}

/** What the rail's box spreads. */
export interface LongPressHandlers {
  onPointerDown(event: PointerEvent): void;
  onPointerMove(event: PointerEvent): void;
  onPointerUp(): void;
  onPointerCancel(): void;
  onContextMenu(event: Event): void;
}

/**
 * The card under a pointer: its index in the rail, from the tile's `data-focus-index`. Also a
 * rail's category (US-63b's category options).
 */
export function indexAt(target: EventTarget | null): number | undefined {
  const tile = target instanceof Element ? target.closest('[data-focus-index]') : null;
  const index = Number(tile?.getAttribute('data-focus-index') ?? NaN);
  return Number.isInteger(index) && index >= 0 ? index : undefined;
}

/**
 * The long press on a rail's cards: `open(index)` after 500 ms held still. `at`: which card is under the
 * pointer, for a row that isn't a virtual list.
 */
export function useLongPress(
  open: (index: number) => void,
  at: typeof indexAt = indexAt,
): LongPressHandlers {
  const { clock } = useApp();
  const press = useRef<Press | null>(null);
  const latest = useRef(open);
  latest.current = open;
  const end = (): void => {
    press.current?.cancel();
    press.current = null;
  };
  useLayoutEffect(() => end, []);
  const fire = (index: number, pointer: number): void => {
    end();
    swallowLiftClick(clock, pointer);
    latest.current(index);
  };
  return {
    onPointerDown(event) {
      end();
      if (event.pointerType !== 'touch' || !event.isPrimary) return;
      const index = at(event.target);
      if (index === undefined) return;
      const pointer = event.pointerId;
      press.current = {
        pointer,
        x: event.clientX,
        y: event.clientY,
        index,
        cancel: clock.after(LONG_PRESS_MS, () => fire(index, pointer)),
      };
    },
    onPointerMove(event) {
      const now = press.current;
      if (now === null || now.pointer !== event.pointerId) return;
      const moved = Math.max(Math.abs(event.clientX - now.x), Math.abs(event.clientY - now.y));
      if (moved > SLACK_PX) end();
    },
    onPointerUp: end,
    onPointerCancel: end,
    // Android's own long press: the same gesture, so the menu opens at once instead.
    onContextMenu(event) {
      const now = press.current;
      if (now === null) return;
      event.preventDefault();
      fire(now.index, now.pointer);
    },
  };
}
