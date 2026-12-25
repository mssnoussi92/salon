// The whole list of one kind (US-37: the filter, or "Show all 50"), as UI-04 grids per screen: the
// posters of Movies and Series, and the channels as Home's plates. The rails under All are Home's own
// (../home/layouts.ts). In design px (05 §3.1, §3.3), 16 = 1 rem.
import type { CatalogueKind } from '@salon/core/domain';
import type { UiMode } from '@salon/core/ports';
import type { TouchLayout } from '../../shell/touch-layout.ts';
import type { GridLayout } from '../../virtual/geometry.ts';
import { POSTER_GRID } from '../../virtual/layouts.ts';

/** What a screen draws the results for: the mode, or which of the touch family's three. */
export type ResultScreen = Exclude<UiMode, 'touch'> | TouchLayout;

const { tv, touch, desktop } = POSTER_GRID;

/** As Movies': 3 columns on a phone held upright, 112 px or more on its side, 140 on the Fold. */
const POSTERS: Readonly<Record<ResultScreen, GridLayout>> = {
  tv,
  desktop,
  phone: { ...touch, columns: { count: 3 } },
  landscape: touch,
  tablet: { ...touch, columns: { minTileInline: 140 } },
};

/** 16:9 plates, one line under them. A phone held upright has rows instead. */
const plates = (base: GridLayout, inline: number, line: number): GridLayout => ({
  ...base,
  columns: base === tv ? tv.columns : { minTileInline: inline },
  tileBlock: { perInline: 9 / 16, plus: 8 + line },
});

const PLATES: Readonly<Record<ResultScreen, GridLayout>> = {
  tv: plates(tv, 0, 28),
  desktop: plates(desktop, 180, 20),
  phone: plates(touch, 140, 20),
  landscape: plates(touch, 144, 20),
  tablet: plates(touch, 160, 20),
};

/** One object per grid: a new one makes the list measure again. */
const made = new Map<string, GridLayout>();

/** `named`: some of its cards name their account, so every card has the line's room (05 §4.5). */
export function gridLayout(kind: CatalogueKind, screen: ResultScreen, named: boolean): GridLayout {
  const base = (kind === 'live' ? PLATES : POSTERS)[screen];
  if (!named) return base;
  const key = `${kind === 'live' ? 'live' : 'poster'} ${screen}`;
  let layout = made.get(key);
  if (layout === undefined) {
    const { perInline, plus } = base.tileBlock;
    layout = { ...base, tileBlock: { perInline, plus: plus + (screen === 'tv' ? 28 : 20) } };
    made.set(key, layout);
  }
  return layout;
}
