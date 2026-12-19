// Keeps the focus in view on the Audio and subtitles page (US-44a; 05 §5.3 rule 4, UX-2). The
// page is taller than a TV screen, and on TV the document never scrolls (base.css): the page moves
// by one transform, as the virtualiser's lists do. With keys on the desktop the window scrolls,
// because the focus never scrolls natively (packages/focus dom.ts). The places are measured after
// a render or a resize, never in `reveal`: the engine's contract is no layout read there. About's
// Open-source licences page (US-54) moves the same way, with `usePageReveal`.
import type { UiMode } from '@salon/core/ports';
import { FOCUS_ID_ATTRIBUTE, type FocusSource, type FocusTarget } from '@salon/focus';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';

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
 * The page's `reveal` (05 §5.3 rule 4): on TV one transform on the page, on the desktop the
 * window's scroll for a key move; a pointer or a finger already shows what it touches. The places
 * are measured after each render and on a resize, so `reveal` reads no layout.
 */
export function usePageReveal(mode: UiMode) {
  const page = useRef<HTMLDivElement>(null);
  const places = useRef<PagePlaces | null>(null);
  const shift = useRef(0);
  const write = (y: number): void => {
    shift.current = y;
    const element = page.current;
    if (element !== null) element.style.transform = y === 0 ? '' : `translateY(${String(-y)}px)`;
  };
  useLayoutEffect(() => {
    const element = page.current;
    if (element === null) return;
    const known = measurePage(element, window.innerHeight);
    places.current = known;
    // A shorter page (the hint under the switch went away) never stays scrolled past its end.
    if (mode === 'tv') write(Math.max(0, Math.min(shift.current, known.end - known.view)));
  });
  useEffect(() => {
    const resized = (): void => {
      if (page.current !== null) places.current = measurePage(page.current, window.innerHeight);
    };
    window.addEventListener('resize', resized);
    return () => window.removeEventListener('resize', resized);
  }, []);
  const reveal = (at: FocusTarget, source: FocusSource): void => {
    const known = places.current;
    if (known === null || source === 'pointer' || mode === 'touch') return;
    if (mode === 'tv') write(shiftFor(known, at.id, shift.current));
    else if (source === 'keys') window.scrollTo(0, shiftFor(known, at.id, window.pageYOffset));
  };
  return { page, reveal };
}
