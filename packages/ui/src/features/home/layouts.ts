// Home's rails as UI-04 layouts (05 §3.1, §3.3, §5.3 rule 4; src/virtual/DESIGN.md §3), in design
// px: TV px on TV, CSS px elsewhere, 16 = 1 rem in every mode. A rail runs from the page's margin
// to the screen's inline end, so the next card shows cut at the edge ("8 and a part" on TV); its
// padding keeps the focused card, its ring and its scale inside the page margins (05 §2.8, §3.2).
import type { UiMode } from '@salon/core/ports';
import { RAIL_ANCHOR, type ListLayout } from '../../virtual/geometry.ts';

/**
 * The rails: poster cards with a sub-label that may take two lines (Continue watching), with a
 * one-line one (Up next: "S02E05"), poster cards, channel tiles.
 */
export type RailKind = 'continue' | 'upnext' | 'posters' | 'channels';

/** Touch splits by width as the tokens do (05 §3.1): a phone, or a tablet (600 wide, 500 high). */
export type RailScreen = Exclude<UiMode, 'touch'> | 'phone' | 'tablet';

/** One screen's numbers (05 §3.3): card sizes, the gap, and the room around the cards. */
interface RailSizes {
  readonly poster: number;
  readonly channel: { readonly inline: number; readonly block: number };
  /** Under the art: the margin above the words, then one line of them (05 §2.4 secondary). */
  readonly wordsGap: number;
  readonly line: number;
  /** Two title lines on the phone and tablet (05 §4.7). */
  readonly titleLines: number;
  readonly gap: number;
  /** The page's inline margin (05 §3.1): the last card stops there. */
  readonly margin: number;
  /** Ring and scale room (05 §2.8): 16 TV px plus the 1.08 scale of a 264 TV px poster. */
  readonly ring: number;
  readonly scroll: ListLayout['scroll'];
}

const SIZES: Readonly<Record<RailScreen, RailSizes>> = {
  // 176 × 264 posters, 256 × 144 channel tiles; the ring and scale need 24 around them.
  tv: {
    poster: 176,
    channel: { inline: 256, block: 144 },
    wordsGap: 8,
    line: 28,
    titleLines: 1,
    gap: 24,
    margin: 96,
    ring: 24,
    scroll: 'transform',
  },
  // 160 × 240, 192 × 108; the keyboard ring is 10 px outside a card.
  desktop: {
    poster: 160,
    channel: { inline: 192, block: 108 },
    wordsGap: 8,
    line: 20,
    titleLines: 1,
    gap: 16,
    margin: 48,
    ring: 12,
    scroll: 'native',
  },
  // 112 × 168, 144 × 81: "3 and a part" at 390 wide; no ring on touch.
  phone: {
    poster: 112,
    channel: { inline: 144, block: 81 },
    wordsGap: 8,
    line: 20,
    titleLines: 2,
    gap: 8,
    margin: 16,
    ring: 0,
    scroll: 'native',
  },
  tablet: {
    poster: 140,
    channel: { inline: 176, block: 99 },
    wordsGap: 8,
    line: 20,
    titleLines: 2,
    gap: 12,
    margin: 24,
    ring: 0,
    scroll: 'native',
  },
};

/** A card's size along the rail and across it; `named`: a line for its account under the title. */
function tileOf(
  kind: RailKind,
  s: RailSizes,
  named: boolean,
): { readonly inline: number; readonly block: number } {
  const account = named ? s.line : 0;
  if (kind === 'channels') {
    return { inline: s.channel.inline, block: s.channel.block + s.wordsGap + s.line + account };
  }
  // The sub-label may take two lines: "S02E04 · 12 min left" is wider than a poster (05 §4.5);
  // Up next's "S02E05" takes one.
  const sub = kind === 'continue' ? 2 : kind === 'upnext' ? 1 : 0;
  const words = s.titleLines * s.line + account + sub * s.line;
  return { inline: s.poster, block: s.poster * 1.5 + s.wordsGap + words };
}

/**
 * The rail's layout for one screen: a VirtualList on the inline axis, its card first when focused.
 * `named`: some of its cards name their account (05 §4.5), so every card has the line's room.
 */
export function railLayout(kind: RailKind, screen: RailScreen, named = false): ListLayout {
  const s = SIZES[screen];
  const tile = tileOf(kind, s, named);
  // On touch the rail starts at the screen's edge, its first card at the page margin.
  const start = s.ring === 0 ? s.margin : s.ring;
  return {
    kind: 'list',
    scroll: s.scroll,
    axis: 'inline',
    tileSize: tile.inline,
    tileCross: tile.block,
    gap: s.gap,
    padding: { start, end: s.margin + s.ring, cross: s.ring },
    anchor: RAIL_ANCHOR,
  };
}

/**
 * What the rail's box needs from its layout, in rem (16 design px): its height, and how far it
 * reaches before the page margin so its first card lines up with the row's title.
 */
export function railBox(layout: ListLayout): { readonly block: string; readonly start: string } {
  const rem = (px: number): string => `${String(px / 16)}rem`;
  return {
    block: rem((layout.tileCross ?? 0) + 2 * layout.padding.cross),
    start: rem(layout.padding.start),
  };
}
