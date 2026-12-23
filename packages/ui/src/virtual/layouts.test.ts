// The 05 §3.3 sizes as data, and the element budget they leave (UI-04 design; DESIGN.md §3, §14;
// US-56 AC1, US-19 AC4: ≤ 1,500 page elements in TV mode).
import type { UiMode } from '@salon/core/ports';
import { describe, expect, it } from 'vitest';
import { resolveGeometry, type VirtualLayout } from './geometry.ts';
import { CATEGORY_LIST, CHANNEL_LIST, POSTER_GRID } from './layouts.ts';
import { poolCapacity } from './window.ts';

const MODES: readonly UiMode[] = ['tv', 'touch', 'desktop'];
const ALL: readonly (readonly [string, Readonly<Record<UiMode, VirtualLayout>>])[] = [
  ['POSTER_GRID', POSTER_GRID],
  ['CHANNEL_LIST', CHANNEL_LIST],
  ['CATEGORY_LIST', CATEGORY_LIST],
];

/** The TV canvas at 1920 × 1080: 1 rem = 16 px. The content band is 1,004 TV px high with the header slid away (05 §3.2). */
const TV_ROOT = 16;
const TV_CONTENT = 1004;

describe('layouts per UI mode', () => {
  it('scroll by transform on TV and natively in touch and desktop modes', () => {
    for (const [, layouts] of ALL) {
      expect(layouts.tv.scroll).toBe('transform');
      expect(layouts.touch.scroll).toBe('native');
      expect(layouts.desktop.scroll).toBe('native');
    }
  });

  it('keep the row heights: channels 80 and 8 apart on TV, 64, 56; categories 64/48/40 (05 §3.3)', () => {
    expect(MODES.map((mode) => CHANNEL_LIST[mode].tileSize)).toEqual([80, 64, 56]);
    expect(MODES.map((mode) => CHANNEL_LIST[mode].gap)).toEqual([8, 0, 0]);
    expect(MODES.map((mode) => CATEGORY_LIST[mode].tileSize)).toEqual([64, 48, 40]);
  });

  it('give TV mode 16 TV px of ring room on the cross side (05 §2.8)', () => {
    for (const [, layouts] of ALL) expect(layouts.tv.padding.cross).toBe(16);
  });
});

describe('the element budget in TV mode (US-56 AC1)', () => {
  // Elements per tile, counted generously from 05 §4.7 and §4.6: a poster card is li, button,
  // picture box, img, title, year, two language chips, a badge, a progress track and its bar; a
  // channel row is li, button, number, logo box, img, name, now line, star button, its svg and use;
  // a category row is li, button and its name.
  const POSTER_TILE = 11;
  const CHANNEL_TILE = 10;
  const CATEGORY_TILE = 3;
  /** The shell, header, toolbar, focus info line, pill and overlays layer, generously. */
  const SCREEN_REST = 250;

  const capacity = (layout: VirtualLayout, inline: number): number =>
    poolCapacity(resolveGeometry(layout, { inline, block: TV_CONTENT, rootPx: TV_ROOT }));

  it('keeps Movies (S11: category rail and poster grid) under 1,500 elements', () => {
    const grid = capacity(POSTER_GRID.tv, 1388) * POSTER_TILE;
    const rail = capacity(CATEGORY_LIST.tv, 320) * CATEGORY_TILE;
    expect(grid + rail + SCREEN_REST).toBeLessThanOrEqual(1500);
  });

  it('keeps Live TV (S10: category rail and a 2,000-channel list) under 1,500 elements (US-19 AC4)', () => {
    const channels = capacity(CHANNEL_LIST.tv, 800) * CHANNEL_TILE;
    const rail = capacity(CATEGORY_LIST.tv, 320) * CATEGORY_TILE;
    expect(channels + rail + SCREEN_REST).toBeLessThanOrEqual(1500);
  });

  it('does not depend on the number of items', () => {
    const g = resolveGeometry(POSTER_GRID.tv, { inline: 1388, block: TV_CONTENT, rootPx: TV_ROOT });
    expect(poolCapacity(g)).toBe(61);
  });
});
