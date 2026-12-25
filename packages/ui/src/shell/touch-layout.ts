// The layouts within the touch mode (UI-06a; 05 §3.1, §3.5; PRD §5.3). The mode picks the family (US-15,
// UX-1: never the width); the window's size then picks the layout inside it: a phone held upright, a
// phone on its side or a tablet. The shell lays out its navigation from it, and a screen may too; the
// tokens' media queries (tokens.css) use the same numbers. (The laptop's narrower windows are media
// queries of its own stylesheet, desktop/.)
import type { UiMode } from '@salon/core/ports';
import { useEffect, useMemo, useState } from 'preact/hooks';

/**
 * The touch family's three layouts (05 §3.1): `phone`, under 600 wide (the table at the foot);
 * `landscape`, under 500 high whatever the width (the table on its side, icons alone); `tablet`, 600
 * wide and 500 high or more (the table at the foot). The Fold 4 is a phone folded and a tablet
 * unfolded (UNVERIFIED: its widths).
 */
export type TouchLayout = 'phone' | 'landscape' | 'tablet';

/** 600 wide and 500 high or more: a tablet, or the Fold opened (05 §3.1). */
export const TABLET_QUERY = '(min-width: 600px) and (min-height: 500px)';

/** Under 500 high: a phone on its side (05 §3.1, §3.5). */
const SHORT_QUERY = '(max-height: 499.98px)';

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
