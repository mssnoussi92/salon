// The TV Home's rails as UI-04 layouts (05 §3.1, §3.3, §5.3 rule 4; src/virtual/DESIGN.md §3), in
// design px (TV px). A rail runs from the page's margin to the screen's inline end, so the next card
// shows cut at the edge ("8 and a part"); its padding keeps the focused card, its ring and its scale
// inside the page margins (05 §2.8, §3.2).
import { RAIL_ANCHOR, type ListLayout } from '../../virtual/geometry.ts';

/**
 * The rails: poster cards with a sub-label that may take two lines (Continue watching), with a
 * one-line one (Up next: "S02E05"), poster cards, channel tiles.
 */
export type RailKind = 'continue' | 'upnext' | 'posters' | 'channels';

/** 05 §3.3's sizes: 176 × 264 posters, 256 × 144 channel tiles. */
const POSTER = 176;
const CHANNEL = { inline: 256, block: 144 } as const;
/** Under the art: the margin above the words, then one line of them (05 §2.4 secondary). */
const WORDS_GAP = 8;
const LINE = 28;
const GAP = 24;
/** The page's inline margin (05 §3.1): the last card stops there. */
const MARGIN = 96;
/** Ring and scale room (05 §2.8): 16 TV px plus the 1.08 scale of a 264 TV px poster. */
const RING = 24;

/** A card's size along the rail and across it; `named`: a line for its account under the title. */
function tileOf(
  kind: RailKind,
  named: boolean,
): { readonly inline: number; readonly block: number } {
  const account = named ? LINE : 0;
  if (kind === 'channels') {
    return { inline: CHANNEL.inline, block: CHANNEL.block + WORDS_GAP + LINE + account };
  }
  // The sub-label may take two lines: "S02E04 · 12 min left" is wider than a poster (05 §4.5);
  // Up next's "S02E05" takes one.
  const sub = kind === 'continue' ? 2 : kind === 'upnext' ? 1 : 0;
  return { inline: POSTER, block: POSTER * 1.5 + WORDS_GAP + LINE + account + sub * LINE };
}

/**
 * The rail's layout: a VirtualList on the inline axis, its card first when focused. `named`: some of
 * its cards name their account (05 §4.5), so every card has the line's room.
 */
export function railLayout(kind: RailKind, named = false): ListLayout {
  const tile = tileOf(kind, named);
  return {
    kind: 'list',
    scroll: 'transform',
    axis: 'inline',
    tileSize: tile.inline,
    tileCross: tile.block,
    gap: GAP,
    padding: { start: RING, end: MARGIN + RING, cross: RING },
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
