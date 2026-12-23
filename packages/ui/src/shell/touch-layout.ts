// The layouts within a UI mode (UI-06a; 05 §3.1, §3.5; PRD §5.3). The mode picks the family (US-15,
// UX-1: never the width); the window's size then picks the layout inside it: a phone held upright,
// a phone on its side or a tablet in the touch family, and a narrow desktop window. The shell lays
// out its navigation from it, and a screen may too; the tokens' media queries (tokens.css) use the
// same numbers.
import type { UiMode } from '@salon/core/ports';
import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useState } from 'preact/hooks';

/**
 * The touch family's three layouts (05 §3.1): `phone`, under 600 wide (the table at the foot);
 * `landscape`, under 500 high whatever the width (the table on its side, icons alone); `tablet`, 600
 * wide and 500 high or more (the table at the foot). The Fold 4 is a phone folded and a tablet
 * unfolded (UNVERIFIED: its widths).
 */
export type TouchLayout = 'phone' | 'landscape' | 'tablet';

/** 600 wide and 500 high or more: a tablet, or the Fold opened (05 §3.1). */
export const TABLET_QUERY = '(min-width: 600px) and (min-height: 500px)';

/**
 * Two pages side by side, the Fold opened (05 §3.5): the tabs stand under the first, the slot under the
 * second. A narrower tablet has one page and the phone's order.
 */
const PAGES_QUERY = '(min-width: 744px) and (min-height: 500px)';

/** Under 500 high: a phone on its side (05 §3.1, §3.5). */
const SHORT_QUERY = '(max-height: 499.98px)';

/**
 * The desktop's one-line header needs this width: the wordmark, the five tabs and the account chip
 * (05 §3.1: the desktop family is 1,024 wide or more). A narrower window gets two lines.
 */
const WIDE_QUERY = '(min-width: 1024px)';

/**
 * Under 600 wide, a phone's width (05 §3.1): a desktop window this narrow (a phone switched to
 * Desktop) keeps the two lines' strip on one line by dropping the clock and showing the account
 * chip as its icon, as on the phone (header.tsx).
 */
export const PHONE_WIDTH_QUERY = '(max-width: 599.98px)';

/** The touch layout from the two queries. */
function touchLayoutOf(tablet: boolean, short: boolean): TouchLayout {
  if (short) return 'landscape';
  return tablet ? 'tablet' : 'phone';
}

/**
 * Whether `query` matches, following a resize, a rotation or the Fold opening. Null, or a page
 * without `matchMedia`: `fallback`.
 */
export function useMediaQuery(query: string | null, fallback: boolean): boolean {
  const list = useMemo(
    () => (query !== null && typeof matchMedia === 'function' ? matchMedia(query) : null),
    [query],
  );
  const [matches, setMatches] = useState(list?.matches ?? fallback);
  useEffect(() => {
    if (list === null) return undefined;
    const follow = (): void => setMatches(list.matches);
    follow();
    list.addEventListener('change', follow);
    return () => list.removeEventListener('change', follow);
  }, [list]);
  return list === null ? fallback : matches;
}

/**
 * The touch layout a screen lays itself out by (UI-06b: the poster grid's columns), following a
 * rotation or the Fold opening, as the header does; null outside the touch family.
 */
export function useTouchLayout(mode: UiMode): TouchLayout | null {
  const touch = mode === 'touch';
  const tablet = useMediaQuery(touch ? TABLET_QUERY : null, false);
  const short = useMediaQuery(touch ? SHORT_QUERY : null, false);
  return touch ? touchLayoutOf(tablet, short) : null;
}

/**
 * How the table lies on touch (05 §2.13, §3.1): the slot over the tabs (`stacked`, a phone held
 * upright), the tabs at the start and the slot at the end (`beside`, the Fold opened), or on its side
 * at the inline start (`side`, a phone held sideways).
 */
export type TableLayout = 'stacked' | 'beside' | 'side';

export function useTableLayout(layout: TouchLayout | null): TableLayout {
  const pages = useMediaQuery(layout === null ? null : PAGES_QUERY, false);
  if (layout === 'landscape') return 'side';
  return pages ? 'beside' : 'stacked';
}

/**
 * The header's layout (05 §3.1, §8.2): TV, two lines; desktop, one line (`desktop`), or two in a
 * window under 1,024 px (`narrow`). On touch there is no header (shell/touch).
 */
export type HeaderLayout = 'tv' | 'desktop' | 'narrow';

/**
 * The header's layout for the mode, following the window's size. `frame` holds the header: the
 * desktop's one line is measured there (`useOneLineFit`).
 */
export function useHeaderLayout(mode: UiMode, frame: RefObject<HTMLElement>): HeaderLayout {
  const wide = useMediaQuery(mode === 'desktop' ? WIDE_QUERY : null, true);
  const fits = useOneLineFit(mode === 'desktop' && wide, frame);
  if (mode === 'desktop') return wide && fits ? 'desktop' : 'narrow';
  return 'tv';
}

/**
 * Whether the desktop's one line holds (UI-06a): 1,024 px is the least it needs, but a long
 * nickname, the expiry chip or French can need more. Its tabs never wrap: short of room they
 * overflow the header's `<nav>`, measured whenever the frame renders (the header comes and goes
 * with the section) and whenever the nav or a tab changes size (the chip's nickname, the font
 * arriving, the language). Then two lines, until the window is as wide as the one line needed.
 */
function useOneLineFit(oneLine: boolean, frame: RefObject<HTMLElement>): boolean {
  const [needed, setNeeded] = useState(0);
  const [width, setWidth] = useState(viewportWidth);
  useEffect(() => {
    const follow = (): void => setWidth(viewportWidth());
    addEventListener('resize', follow);
    return () => removeEventListener('resize', follow);
  }, []);
  const fits = width >= needed;
  useLayoutEffect(() => {
    const nav = frame.current?.querySelector(':scope > header nav');
    if (!oneLine || !fits || nav === null || nav === undefined) return undefined;
    const measure = (): void => {
      const over = tabsOverflow(nav);
      if (over > 1) setNeeded(viewportWidth() + over);
    };
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(nav);
    for (const tab of nav.firstElementChild?.children ?? []) observer.observe(tab);
    return () => observer.disconnect();
  });
  return fits;
}

/**
 * How far the tabs run past their `<nav>`, from their slots' boxes: from the first slot's edge to
 * the last one's, against the nav's width (in both writing directions). Settings, the last slot,
 * sits at the nav's end while the line has room, and past it once it hasn't (no auto margin is
 * negative). Not the nav's `scrollWidth`: it also counts what a tab draws outside itself, the
 * focus ring 6 px around it, which the desktop draws (unseen until focused) once the keyboard is
 * in use (focus-ring.css). With it, the first key press that changed the section measured 6 px of
 * overflow at Settings and turned the header to two lines for the rest of the page's life
 * (CHORE-UI-8).
 */
function tabsOverflow(nav: Element): number {
  const slots = nav.firstElementChild?.children ?? [];
  let start = Infinity;
  let end = -Infinity;
  for (const slot of slots) {
    const box = slot.getBoundingClientRect();
    start = Math.min(start, box.left);
    end = Math.max(end, box.right);
  }
  return end > start ? end - start - nav.clientWidth : 0;
}

const viewportWidth = (): number => (typeof innerWidth === 'number' ? innerWidth : 0);
