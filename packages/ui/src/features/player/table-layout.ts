// How the player is laid out (UI-18; 05 §4.11.3, §4.11.4), and when the upright Fold dims (J17). On the TV a
// film, and a channel that nothing plays of, still have its own rows and panels (./controls.tsx).
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { useApp } from '../../shell/context.ts';
import { useMediaQuery, useTouchLayout } from '../../shell/touch-layout.ts';
import type { PlayerModel } from './player-model.ts';

/**
 * - `upright`: a phone held upright (a narrow tablet too): the picture in 16:9, the table at the foot.
 * - `side`: a phone held sideways, or the Fold in full screen: the picture has the whole height, the
 *   low table comes over it.
 * - `turned`: a tablet wider than tall: the picture across the top, the low table under it.
 * - `fold`: a tablet upright: the picture across the top, then two pages, always there: the table, and the
 *   channel list, the season's episodes or the films of the category.
 * - `laptop`: the TV's table, for the mouse.
 * - `tv`: a channel that plays; the remote's keys are the picture's, nothing on it takes the focus.
 */
export type TableLayout = 'upright' | 'side' | 'turned' | 'fold' | 'laptop' | 'tv';

/** Two pages side by side (05 §3.1): 744 wide or more, and taller than wide. */
const FOLD_QUERY = '(min-width: 744px) and (min-height: 500px) and (orientation: portrait)';
const LANDSCAPE_QUERY = '(orientation: landscape)';

/** There is something for the Fold's second page: a list of channels, a film's or an episode's own. */
const hasPage = (model: PlayerModel): boolean =>
  model.playable && (!model.live || model.guide !== null);

/**
 * The layout now, following a rotation, the Fold opening and full screen. Null on the TV for a film, and
 * while nothing plays (`halted`).
 */
export function useTableLayout(
  model: PlayerModel,
  full: boolean,
  halted: boolean,
): TableLayout | null {
  const touch = model.uiMode === 'touch';
  const place = useTouchLayout(model.uiMode);
  const fold = useMediaQuery(touch ? FOLD_QUERY : null, false);
  const landscape = useMediaQuery(touch ? LANDSCAPE_QUERY : null, false);
  if (model.uiMode === 'tv') return model.live && !halted ? 'tv' : null;
  if (!touch) return 'laptop';
  if (place === 'landscape' || (place === 'tablet' && full)) return 'side';
  if (place === 'phone') return 'upright';
  if (landscape) return 'turned';
  return fold && hasPage(model) ? 'fold' : 'upright';
}

/** The table with its words over its keys (`.tall`); else one low line (`.low`), or the wide ones' below. */
export const isTall = (layout: TableLayout): boolean => layout === 'upright' || layout === 'fold';

/** The TV's drawing: the laptop's too. */
export const isWide = (layout: TableLayout): boolean => layout === 'laptop' || layout === 'tv';

/** The table and the list dim this long after the last touch (J17). */
export const DIM_AFTER_MS = 8_000;

/**
 * Whether the page is dimmed: `dims` for 8 s with no `light()`. `light` says whether it was dimmed: a
 * touch that lights it does nothing else.
 */
export function useDim(dims: boolean): { readonly dim: boolean; readonly light: () => boolean } {
  const { clock } = useApp();
  const [dim, setDim] = useState(false);
  const last = useRef(clock.monotonic());
  const now = useRef(false);
  now.current = dim && dims;
  useEffect(() => {
    if (!dims || dim) return undefined;
    let stop: (() => void) | undefined;
    last.current = clock.monotonic();
    const due = (): void => {
      const rest = last.current + DIM_AFTER_MS - clock.monotonic();
      if (rest > 0) stop = clock.after(rest, due);
      else setDim(true);
    };
    stop = clock.after(DIM_AFTER_MS, due);
    return () => stop?.();
  }, [clock, dims, dim]);
  // What it dims for is over (paused, a sheet): it comes back lit.
  useEffect(() => {
    if (!dims) setDim(false);
  }, [dims]);
  const light = useCallback(() => {
    last.current = clock.monotonic();
    const was = now.current;
    if (was) setDim(false);
    return was;
  }, [clock]);
  return { dim: dim && dims, light };
}
