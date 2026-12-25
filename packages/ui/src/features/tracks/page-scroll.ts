// Keeps the focus in view on the Audio and subtitles page (US-44a; 05 §5.3 rule 4, UX-2). The
// page is taller than a TV screen, and on TV the document never scrolls (base.css): the page moves
// by one transform, as the virtualiser's lists do. With keys on the desktop the window scrolls,
// because the focus never scrolls natively (packages/focus dom.ts). The places are measured after
// a render, a resize or a change of the page's size, never in `reveal`: the engine's contract is no
// layout read there. About's Open-source licences page and Settings with About (US-54) move the
// same way, with `usePageReveal`; Settings sits under the header, whose room the page keeps.
import type { UiMode } from '@salon/core/ports';
import { FOCUS_ID_ATTRIBUTE, type FocusSource, type FocusTarget } from '@salon/focus';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { useFocusEngine } from '../../shell/focus/index.ts';
import { useHeaderSlide } from '../../shell/header/header.tsx';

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

/** Reads the page's places: called after a render and on a resize, outside `reveal`. */
export function measurePage(page: HTMLElement, view: number): PagePlaces {
  const origin = page.getBoundingClientRect().top;
  const items = new Map<string, Place>();
  const found = page.querySelectorAll<HTMLElement>(`[${FOCUS_ID_ATTRIBUTE}]`);
  for (let i = 0; i < found.length; i += 1) {
    const element = found[i];
    const id = element?.getAttribute(FOCUS_ID_ATTRIBUTE);
    if (element === undefined || id === null || id === undefined) continue;
    const box = element.getBoundingClientRect();
    items.set(id, { top: box.top - origin, bottom: box.bottom - origin });
  }
  const margin = Number.parseFloat(getComputedStyle(page).paddingTop) || 0;
  return { items, end: page.offsetHeight, view, margin };
}

/**
 * The page's top in the document as laid out, in px: 0 on a page of its own; on a top-level screen
 * (Settings) the header's room less the page margin (UI-07), as the header is fixed over the
 * screen's top and the page's top padding keeps the focus clear of it; on the laptop the table's
 * top (UI-13b). No transform counts (the TV's shift, the header's slide), so a shift or a slide
 * under way never skews the view.
 */
export function layoutTop(page: HTMLElement): number {
  let top = 0;
  for (let at: Element | null = page; at instanceof HTMLElement; at = at.offsetParent) {
    top += at.offsetTop;
  }
  return top;
}

/** How far the TV header's slide moves the screen up, in rem (shell.module.css `.collapsed`). */
const HEADER_SLIDE_REM = 11;

export interface PageRevealOptions {
  /**
   * The page sits under the header (a top-level screen: Settings, UI-07). On TV a move slides the
   * header away first, as a list leaving its first line does (05 §3.2): the page gains its room and
   * moves up with the screen; the page's own transform does the rest. A move back to the top brings
   * the header back.
   */
  readonly underHeader?: boolean;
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
 */
export function usePageReveal(mode: UiMode, options: PageRevealOptions = {}) {
  const { engine } = useFocusEngine();
  const slideHeader = useHeaderSlide();
  const underHeader = options.underHeader === true;
  const page = useRef<HTMLDivElement>(null);
  const places = useRef<PagePlaces | null>(null);
  /** How far the page is moved up in all, in px: the header's slide, then the page's transform. */
  const shift = useRef(0);
  /** The header's slide in px, measured with the places (TV px scale with the width, UX-2). */
  const slide = useRef(0);
  /** The focus the last `reveal` brought into view by keys or by the app (not a pointer's). */
  const revealed = useRef<string | null>(null);
  /** On the desktop, the focus the app restored, which the next measure scrolls the window to. */
  const restored = useRef<string | null>(null);
  const write = (y: number): void => {
    shift.current = y;
    const sliding = underHeader && mode === 'tv' && y > 0;
    if (underHeader) slideHeader(sliding);
    const own = sliding ? Math.max(0, y - slide.current) : y;
    const element = page.current;
    if (element === null) return;
    element.style.transform = own === 0 ? '' : `translateY(${String(-own)}px)`;
  };
  const measure = (): void => {
    const element = page.current;
    if (element === null) return;
    const known = measurePage(element, window.innerHeight - layoutTop(element));
    places.current = known;
    if (mode !== 'tv') {
      if (shift.current !== 0) write(0);
      const id = restored.current;
      restored.current = null;
      if (id !== null && engine.focused.get()?.id === id) {
        window.scrollTo(0, shiftFor(known, id, window.pageYOffset));
      }
      return;
    }
    if (underHeader) {
      const rootPx = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 0;
      slide.current = HEADER_SLIDE_REM * rootPx;
    }
    const id = revealed.current;
    if (id !== null && engine.focused.get()?.id === id) write(shiftFor(known, id, shift.current));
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
    revealed.current = source === 'pointer' ? null : at.id;
    if (mode === 'desktop' && source === 'restore') {
      // It may land before the page's first measure (Back) or with no render to follow (a dialog
      // closed): measured once the restore's work is done, whether or not the page renders again.
      restored.current = at.id;
      void Promise.resolve().then(() => {
        latest.current();
      });
      return;
    }
    const known = places.current;
    if (known === null || source === 'pointer' || mode === 'touch') return;
    if (mode === 'tv') write(shiftFor(known, at.id, shift.current));
    else if (source === 'keys') window.scrollTo(0, shiftFor(known, at.id, window.pageYOffset));
  };
  return { page, reveal };
}
