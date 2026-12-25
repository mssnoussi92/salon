// A page of the TV layout moved without the arrows (CHORE-SCREEN-20; 05 §5.6). The document never
// scrolls there: a page longer than the screen moves by one transform, and only the focus wrote it. A
// TV's own browser may keep the arrows to itself, for a cursor it draws or for touches it makes: the
// rest of the page was then out of reach. So three things move it too: a finger's drag, the wheel, and
// the cursor held at the screen's upper or lower edge. The page only says how it moves by some px.
// A list that turns by itself (UI-04) knows the wheel alone: a finger over it, or an edge once the
// page has no more to give, turns it by that same event, a row at a time.
import type { Clock, Unsubscribe } from '@salon/core/ports';
import type { RefObject } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { WHEEL_NOTCH_PX } from '../virtual/window.ts';
import { useApp, useUiMode } from './context.ts';

/** A finger that moves further is dragging the page, not pressing a row. */
const SLOP_PX = 10;
/** The click a lifted finger may send comes at once; a later one is another press's. */
const LIFT_CLICK_MS = 400;
/** The edges: the TV's safe area, 54 of its 1,080 px, where no control rests (05 §3.2). */
const EDGE_SHARE = 0.05;
/** The cursor is held there this long first, so one that only passes moves nothing. */
export const EDGE_WAIT_MS = 300;
/** Then the page glides, a step at a time: half a screen in a second. */
export const EDGE_STEP_MS = 150;
const EDGE_STEP_SHARE = 0.075;

const FINGER = 'none';
const WHEEL = 'transform var(--motion-base) var(--ease-out)';
const EDGE = `transform ${String(EDGE_STEP_MS)}ms linear`;

/**
 * Moves the page by `px`, down when positive, drawn with this `transition`; false when it has no
 * more to show that way.
 */
type MovePage = (px: number, transition: string) => boolean;

interface Moved {
  /** None: nothing but the page's list moves (Accounts). */
  readonly move?: MovePage;
  /** After an arrow: a page still where the hand left it (the focus had nowhere to go) shows it. */
  readonly follow?: () => void;
  /** The box of the page's list, if it has one. */
  readonly list?: RefObject<HTMLElement>;
  /**
   * What moves is this list alone, beside another one (UI-21): under a finger or a cursor in its own
   * column, whatever is above it there. It hears the wheel itself.
   */
  readonly column?: () => HTMLElement | null;
}

const holds = (box: HTMLElement | null, target: EventTarget | null): box is HTMLElement =>
  box !== null && target instanceof Node && box.contains(target);

const spans = (box: HTMLElement | null, x: number): boolean => {
  const { left, right } = box?.getBoundingClientRect() ?? { left: 1, right: 0 };
  return left <= x && x <= right;
};

/** Whether the list has more rows that way: its track is as long as all of them (UI-04). */
function turns(box: HTMLElement | null, px: number): box is HTMLElement {
  const track = box?.querySelector('ul')?.getBoundingClientRect();
  if (box === null || track === undefined) return false;
  const { top, bottom } = box.getBoundingClientRect();
  return px > 0 ? track.bottom > bottom + 1 : track.top < top - 1;
}

/** The wheel for as many rows as `px` covers: the list adds up what is less than one. */
function turn(box: HTMLElement, px: number): void {
  const row = box.querySelector('li');
  const track = row?.parentElement;
  const pitch = (track?.offsetHeight ?? 0) / Number(row?.getAttribute('aria-setsize'));
  const deltaY = (px / (pitch || WHEEL_NOTCH_PX)) * WHEEL_NOTCH_PX;
  row?.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY }));
}

/** Whether a box under the finger, one that the browser scrolls, has more to show that way (a list's foot). */
function scrolls(target: EventTarget | null, px: number): boolean {
  for (let at = target instanceof Element ? target : null; at !== null; at = at.parentElement) {
    const left = px > 0 ? at.scrollHeight - at.clientHeight - at.scrollTop : at.scrollTop;
    if (left >= 1 && /^(auto|scroll)$/.test(getComputedStyle(at).overflowY)) return true;
  }
  return false;
}

interface Finger {
  readonly id: number;
  readonly target: EventTarget | null;
  /** Where it went down: a drag that leaves its column still moves what it began on. */
  readonly x: number;
  y: number;
}

/** Listens to the whole screen: the header over the page, and the margins beside it, count too. */
function listen(
  clock: Pick<Clock, 'after'>,
  covered: () => boolean,
  now: () => Moved & { readonly box: HTMLElement | null },
): Unsubscribe {
  let finger: Finger | null = null;
  /** The press became a drag: no click of its own. */
  let dragged = false;
  let forget: Unsubscribe | undefined;
  /** Where the cursor was, to tell a real move from the page moving under it. */
  let at: { readonly x: number; readonly y: number } | null = null;
  /** The edge the cursor is held at: -1 the upper, 1 the lower. */
  let edge = 0;
  let step: Unsubscribe | undefined;
  /** The wheel being heard is `turn`'s. */
  let turning = false;

  const by = (px: number, transition: string, x: number, target: EventTarget | null): boolean => {
    if (covered()) return false;
    const { move, box: list, column } = now();
    if (column !== undefined && !spans(column(), x)) return false;
    const turned = (): boolean => {
      if (!turns(list, px)) return false;
      turning = true;
      turn(list, px);
      turning = false;
      return true;
    };
    if (holds(list, target)) return turned() || move?.(px, transition) === true;
    return move?.(px, transition) === true || turned();
  };

  const leave = (): void => {
    step?.();
    step = undefined;
    edge = 0;
  };
  const glide = (): void => {
    if (by(edge * window.innerHeight * EDGE_STEP_SHARE, EDGE, at?.x ?? 0, null)) {
      step = clock.after(EDGE_STEP_MS, glide);
    } else leave();
  };

  const down = (event: PointerEvent): void => {
    // Nothing moves under a press (05 §4.2).
    leave();
    forget?.();
    dragged = false;
    const drags = event.pointerType !== 'mouse' && event.isPrimary && !covered();
    const { pointerId: id, target, clientX: x, clientY: y } = event;
    finger = drags ? { id, target, x, y } : null;
  };
  const drag = (event: PointerEvent, held: Finger): void => {
    const px = held.y - event.clientY;
    if (!dragged && Math.abs(px) <= SLOP_PX) return;
    if (!dragged && scrolls(held.target, px)) {
      // The browser's from here on, its fling too.
      finger = null;
      return;
    }
    dragged = true;
    held.y = event.clientY;
    if (px !== 0) by(px, FINGER, held.x, held.target);
  };
  const moved = (event: PointerEvent): void => {
    if (finger?.id === event.pointerId) drag(event, finger);
    if (event.pointerType !== 'mouse') return;
    const { clientX: x, clientY: y } = event;
    const still = at === null || (at.x === x && at.y === y);
    at = { x, y };
    if (still) return;
    const share = y / window.innerHeight;
    const near = share < EDGE_SHARE ? -1 : share > 1 - EDGE_SHARE ? 1 : 0;
    if (near === edge) return;
    leave();
    edge = near;
    if (near !== 0) step = clock.after(EDGE_WAIT_MS, glide);
  };
  const up = (event: PointerEvent): void => {
    if (finger?.id !== event.pointerId) return;
    finger = null;
    if (!dragged) return;
    forget = clock.after(LIFT_CLICK_MS, () => {
      dragged = false;
    });
  };
  /**
   * The browser would end a flick with a fling of its own, though nothing scrolls, and take the next tap
   * as the one that stops it: for up to a second a press did nothing (CHORE-FLAKE-22). Two fingers zoom.
   */
  const flick = (event: TouchEvent): void => {
    const [touch] = event.touches;
    if (finger === null || touch === undefined || event.touches.length > 1) return;
    const far = dragged || Math.abs(touch.clientX - finger.x) > SLOP_PX;
    if (far && event.cancelable) event.preventDefault();
  };
  const click = (event: Event): void => {
    if (!dragged) return;
    dragged = false;
    event.stopPropagation();
    event.preventDefault();
  };
  const wheel = (event: WheelEvent): void => {
    // With Ctrl it is the browser's zoom.
    if (turning || event.ctrlKey || covered()) return;
    const px = event.deltaMode === 0 ? event.deltaY : Math.sign(event.deltaY) * WHEEL_NOTCH_PX;
    const { move, box: list, column } = now();
    // The list under the pointer hears it itself, and keeps it up to its last row.
    if (px === 0 || column !== undefined || (holds(list, event.target) && turns(list, px))) return;
    move?.(px, WHEEL);
  };

  /** The window hears a key last, once the focus has moved. */
  const key = (event: KeyboardEvent): void => {
    if (event.key.startsWith('Arrow') && !covered()) now().follow?.();
  };

  const capture = { capture: true, passive: true } as const;
  document.addEventListener('pointerdown', down, capture);
  document.addEventListener('pointermove', moved, capture);
  document.addEventListener('pointerup', up, capture);
  document.addEventListener('pointercancel', up, capture);
  document.addEventListener('touchmove', flick, { capture: true, passive: false });
  document.addEventListener('wheel', wheel, capture);
  document.addEventListener('keydown', leave, capture);
  document.addEventListener('click', click, true);
  window.addEventListener('keydown', key);
  document.documentElement.addEventListener('pointerleave', leave);
  return () => {
    leave();
    forget?.();
    document.removeEventListener('pointerdown', down, true);
    document.removeEventListener('pointermove', moved, true);
    document.removeEventListener('pointerup', up, true);
    document.removeEventListener('pointercancel', up, true);
    document.removeEventListener('touchmove', flick, true);
    document.removeEventListener('wheel', wheel, true);
    document.removeEventListener('keydown', leave, true);
    document.removeEventListener('click', click, true);
    window.removeEventListener('keydown', key);
    document.documentElement.removeEventListener('pointerleave', leave);
  };
}

/**
 * On the TV layout, a finger, the wheel and the cursor at an edge move this page; elsewhere the
 * browser scrolls it. Not while a dialog is over it.
 */
export function usePointerScroll(page: Moved): void {
  const { clock, overlays } = useApp();
  const tv = useUiMode() === 'tv';
  const latest = useRef(page);
  latest.current = page;
  useLayoutEffect(() => {
    if (!tv) return undefined;
    return listen(
      clock,
      () => overlays.dialogOpen.get(),
      () => ({ ...latest.current, box: latest.current.list?.current ?? null }),
    );
  }, [tv, clock, overlays]);
}

/** How far the TV header's slide moves the screen up, in rem (shell.module.css `.collapsed`). */
export const HEADER_SLIDE_REM = 11;

/**
 * The page's top in the document as laid out, in px: 0 on a page of its own; on a top-level screen
 * the header's room less the page margin (UI-07), as the header is fixed over the screen's top and
 * the page's top padding keeps the focus clear of it; on the laptop the table's top (UI-13b). No
 * transform counts (the TV's shift, the header's slide), so a shift or a slide under way never skews
 * the view.
 */
export function layoutTop(page: HTMLElement): number {
  let top = 0;
  for (let at: Element | null = page; at instanceof HTMLElement; at = at.offsetParent) {
    top += at.offsetTop;
  }
  return top;
}
