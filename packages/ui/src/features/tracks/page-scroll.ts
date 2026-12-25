// Keeps the focus in view on the Audio and subtitles page (US-44a; 05 §5.3 rule 4, UX-2). The
// page is taller than a TV screen, and on TV the document never scrolls (base.css): the page moves
// by one transform, as the virtualiser's lists do. With keys on the desktop the window scrolls,
// because the focus never scrolls natively (packages/focus dom.ts). The places are measured after
// a render, a resize or a change of the page's size, never in `reveal`: the engine's contract is no
// layout read there. About's Open-source licences page, Settings with About (US-54) and Diagnostics
// move the same way, with `usePageReveal`; Settings sits under the header, whose room the page keeps.
// On TV a finger, the wheel and the cursor at the screen's edge move it too (CHORE-SCREEN-20).
import type { UiMode } from '@salon/core/ports';
import { FOCUS_ID_ATTRIBUTE, type FocusSource, type FocusTarget } from '@salon/focus';
import type { RefObject } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { useFocusEngine } from '../../shell/focus/index.ts';
import { useHeaderSlide } from '../../shell/header/header.tsx';
import { HEADER_SLIDE_REM, layoutTop, usePointerScroll } from '../../shell/pointer-scroll.ts';

/** A focusable's top and bottom, in px from the page's top. */
interface Place {
  readonly top: number;
  readonly bottom: number;
}

export interface PagePlaces {
  /** By focus ID: the items and the zones of the page. */
  readonly items: ReadonlyMap<string, Place>;
  /** The page's whole height, its bottom padding included. */
  readonly end: number;
  /** The height that shows. */
  readonly view: number;
  /** The space kept between the focus and the screen's top or bottom edge. */
  readonly margin: number;
}

/**
 * How far the page is scrolled once `id` has the focus, from `current`: none while everything
 * from the top to the focus shows, the whole way while everything from the focus to the end shows
 * (so the closing line under the last row shows), else just enough to keep `margin` around it.
 */
export function shiftFor(places: PagePlaces, id: string, current: number): number {
  const item = places.items.get(id);
  const max = Math.max(0, places.end - places.view);
  if (item === undefined) return Math.min(max, current);
  const { margin, view } = places;
  let y = current;
  if (item.bottom + margin <= view) y = 0;
  else if (places.end - (item.top - margin) <= view) y = max;
  else if (item.top - margin < y) y = item.top - margin;
  else if (item.bottom + margin > y + view) y = item.bottom + margin - view;
  return Math.min(max, Math.max(0, y));
}

/** The box of the page's list, among its places: where every row of the list is revealed. */
const LIST_BOX = 'list-box';

/** Reads the page's places: called after a render and on a resize, outside `reveal`. */
function measurePage(page: HTMLElement, view: number, list: HTMLElement | null): PagePlaces {
  const origin = page.getBoundingClientRect().top;
  const items = new Map<string, Place>();
  const add = (id: string, element: HTMLElement): void => {
    const box = element.getBoundingClientRect();
    items.set(id, { top: box.top - origin, bottom: box.bottom - origin });
  };
  const found = page.querySelectorAll<HTMLElement>(`[${FOCUS_ID_ATTRIBUTE}]`);
  for (let i = 0; i < found.length; i += 1) {
    const element = found[i];
    const id = element?.getAttribute(FOCUS_ID_ATTRIBUTE);
    if (element !== undefined && id !== null && id !== undefined) add(id, element);
  }
  if (list !== null) add(LIST_BOX, list);
  const margin = Number.parseFloat(getComputedStyle(page).paddingTop) || 0;
  return { items, end: page.offsetHeight, view, margin };
}

export interface PageRevealOptions {
  /**
   * The page sits under the header (a top-level screen: Settings, UI-07). On TV a move slides the
   * header away first, as a list leaving its first line does (05 §3.2): the page gains its room and
   * moves up with the screen; the page's own transform does the rest. A move back to the top brings
   * the header back.
   */
  readonly underHeader?: boolean;
  /**
   * The box of a list in the page (UI-04; Diagnostics' logs). The list moves its rows inside it, and
   * they come and go: each is revealed by the whole box.
   */
  readonly list?: RefObject<HTMLElement>;
  /** What a focus is revealed by when it isn't itself: a button by the section it closes. */
  readonly placeOf?: (at: FocusTarget, places: PagePlaces) => string;
}

/**
 * The page's `reveal` (05 §5.3 rule 4): on TV one transform on the page, on the desktop the
 * window's scroll for a key move; a pointer or a finger already shows what it touches. The places
 * are measured after each render, on a resize and when the page's size changes (a pane replaced by
 * a taller one, a version that loaded), so `reveal` reads no layout; the view is the window below
 * the page's top. On TV each measure brings the focus it last revealed back into view if it still
 * has it: a focus restored before the first measure (Back to the page), a row moved by what loaded
 * above it. Off TV the page keeps no shift (a switch from TV to Desktop). On the desktop a focus
 * the app restored (Back to the page, a dialog closed) gets the window's scroll once, from a measure
 * taken after the restore: Settings comes back at the window's top, where About's last row can sit
 * under the window's bottom (US-54 review). Once only, so a later render never fights the wheel.
 *
 * By hand (usePointerScroll) the TV's page follows no focus until the next arrow, and a dialog that
 * closes moves it only if what had the focus is out of the screen.
 */
export function usePageReveal(mode: UiMode, options: PageRevealOptions = {}) {
  const { engine, scope } = useFocusEngine();
  const slideHeader = useHeaderSlide();
  const { list, placeOf } = options;
  const underHeader = options.underHeader === true;
  const page = useRef<HTMLDivElement>(null);
  const places = useRef<PagePlaces | null>(null);
  /** How far the page is moved up in all, in px: the header's slide, then the page's transform. */
  const shift = useRef(0);
  /** The header's slide in px, measured with the places (TV px scale with the width, UX-2). */
  const slide = useRef(0);
  /** The focus the last `reveal` brought into view by keys or by the app (not a pointer's). */
  const revealed = useRef<FocusTarget | null>(null);
  /** On the desktop, the focus the app restored, which the next measure scrolls the window to. */
  const restored = useRef<FocusTarget | null>(null);
  /** How the last move was drawn when it was by hand; '' after a key's, as the stylesheet has it. */
  const byHand = useRef('');
  const placeIn = (known: PagePlaces, at: FocusTarget): string => {
    if (at.index !== undefined && known.items.has(LIST_BOX)) return LIST_BOX;
    return placeOf?.(at, known) ?? at.id;
  };
  const hasFocus = (at: FocusTarget | null): at is FocusTarget =>
    at !== null && engine.focused.get()?.id === at.id;
  const write = (y: number): void => {
    shift.current = y;
    const sliding = underHeader && mode === 'tv' && y > 0;
    if (underHeader) slideHeader(sliding);
    const own = sliding ? Math.max(0, y - slide.current) : y;
    const element = page.current;
    if (element === null) return;
    element.style.transition = byHand.current;
    element.style.transform = own === 0 ? '' : `translateY(${String(-own)}px)`;
  };
  const measure = (): void => {
    const element = page.current;
    if (element === null) return;
    const view = window.innerHeight - layoutTop(element);
    const known = measurePage(element, view, list?.current ?? null);
    places.current = known;
    if (mode !== 'tv') {
      byHand.current = '';
      if (shift.current !== 0) write(0);
      const at = restored.current;
      restored.current = null;
      if (hasFocus(at)) window.scrollTo(0, shiftFor(known, placeIn(known, at), window.pageYOffset));
      return;
    }
    if (underHeader) {
      const rootPx = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 0;
      slide.current = HEADER_SLIDE_REM * rootPx;
    }
    const at = revealed.current;
    if (hasFocus(at)) write(shiftFor(known, placeIn(known, at), shift.current));
    // A shorter page (the hint under the switch went away) never stays scrolled past its end.
    else write(Math.max(0, Math.min(shift.current, known.end - known.view)));
  };
  const latest = useRef(measure);
  latest.current = measure;
  useLayoutEffect(() => {
    latest.current();
  });
  useLayoutEffect(() => {
    const again = (): void => {
      latest.current();
    };
    window.addEventListener('resize', again);
    const element = page.current;
    const observer =
      element === null || typeof ResizeObserver !== 'function' ? null : new ResizeObserver(again);
    if (element !== null) observer?.observe(element);
    return () => {
      window.removeEventListener('resize', again);
      observer?.disconnect();
    };
  }, []);
  const reveal = (at: FocusTarget, source: FocusSource): void => {
    const known = places.current;
    if (source === 'restore' && byHand.current !== '' && known !== null) {
      const place = known.items.get(at.id);
      const y = shift.current;
      if (place !== undefined && place.top >= y && place.bottom <= y + known.view) return;
    }
    revealed.current = source === 'pointer' ? null : at;
    if (mode === 'desktop' && source === 'restore') {
      // It may land before the page's first measure (Back) or with no render to follow (a dialog
      // closed): measured once the restore's work is done, whether or not the page renders again.
      restored.current = at;
      void Promise.resolve().then(() => {
        latest.current();
      });
      return;
    }
    if (known === null || source === 'pointer' || mode === 'touch') return;
    const id = placeIn(known, at);
    byHand.current = '';
    if (mode === 'tv') write(shiftFor(known, id, shift.current));
    else if (source === 'keys') window.scrollTo(0, shiftFor(known, id, window.pageYOffset));
  };
  const move = (px: number, transition: string): boolean => {
    const known = places.current;
    if (known === null) return false;
    const y = Math.max(0, Math.min(shift.current + px, known.end - known.view));
    if (y === shift.current) return false;
    // A focus in the header would keep it there, over the page (05 §3.2).
    if (underHeader && engine.focused.get()?.id.startsWith(`${scope}/`) !== true) {
      engine.focus(scope, { source: 'pointer' });
    }
    revealed.current = null;
    byHand.current = transition;
    write(y);
    return true;
  };
  const follow = (): void => {
    if (byHand.current === '') return;
    const at = engine.focused.get();
    if (at?.id.startsWith(`${scope}/`) === true) reveal(at, 'keys');
    else {
      // Up to the header: it comes back over the page's top.
      byHand.current = '';
      write(0);
    }
  };
  usePointerScroll({ move, follow, ...(list === undefined ? {} : { list }) });
  return { page, reveal };
}
