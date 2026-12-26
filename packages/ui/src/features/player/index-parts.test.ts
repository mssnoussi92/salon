// The channel list and the finger's gestures, parts of their own (CHORE-SIZE-18): the player's route
// waits for the list with a channel and for the gestures on touch, never asks for them otherwise,
// asks for the gestures when the interface mode went to touch since the last film, and fails when
// one doesn't come, so the shell offers Try again.
import { writable, type UiMode } from '@salon/core/ports';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppContext, Navigation } from '../../shell/types.ts';
import { playerFeature } from './index.ts';
import { CHANNEL, contextOf, FILM } from './test-support.tsx';

/** Each part's import: how often it was asked for, and whether it comes. */
const FRESH = { asked: 0, comes: true, touch: 0, touchComes: true, table: 0, rows: 0 };
const part = vi.hoisted(() => ({
  asked: 0,
  comes: true,
  touch: 0,
  touchComes: true,
  table: 0,
  rows: 0,
}));
beforeEach(() => {
  vi.resetModules();
  Object.assign(part, FRESH);
  vi.doMock('./table-part.ts', () => {
    part.table += 1;
    return { TableControls: vi.fn() };
  });
  vi.doMock('../live/tv-rows.tsx', () => {
    part.rows += 1;
    return { channelRows: vi.fn() };
  });
  vi.doMock('./touch.ts', () => {
    part.touch += 1;
    if (!part.touchComes) throw new Error('not loaded');
    return { createPlayerTouch: vi.fn() };
  });
  vi.doMock('./guide-part.ts', () => {
    part.asked += 1;
    if (!part.comes) throw new Error('not loaded');
    return {
      createChannelGuide: vi.fn(),
      groupedGuide: vi.fn(),
      Guide: vi.fn(),
    };
  });
});

const ctx = { services: {} } as unknown as AppContext;
const navigation = {
  navigate: () => true,
  path: writable('/home'),
} as unknown as Navigation;

function opened(item: typeof FILM, uiMode: UiMode | (() => UiMode) = 'tv') {
  const feature = playerFeature({
    // The root's is a getter too: the mode may change between two films.
    get uiMode() {
      return typeof uiMode === 'string' ? uiMode : uiMode();
    },
  });
  const [route] = feature.routes ?? [];
  if (route === undefined) throw new Error('no route');
  feature.play(navigation, contextOf(item));
  return { feature, route };
}

describe('the channel list is a part of a channel’s screen alone (CHORE-SIZE-18)', () => {
  it('a film’s screen comes without it; a channel after it loads it once', async () => {
    const { feature, route } = opened(FILM);
    await route.load(ctx);
    expect(part.asked).toBe(0);
    expect(route.stale?.(ctx)).toBe(false);
    feature.play(navigation, contextOf(CHANNEL));
    expect(route.stale?.(ctx)).toBe(true);
    await route.load(ctx);
    expect(part.asked).toBe(1);
    expect(route.stale?.(ctx)).toBe(false);
  });

  it('a channel opened while a film’s screen is on its way waits for it too', async () => {
    const { feature, route } = opened(FILM);
    const loading = route.load(ctx);
    feature.play(navigation, contextOf(CHANNEL));
    await loading;
    expect(part.asked).toBe(1);
    expect(route.stale?.(ctx)).toBe(false);
  });

  it('one that doesn’t come is the screen’s failure, and the next try asks for it again', async () => {
    part.comes = false;
    const { route } = opened(CHANNEL);
    await expect(route.load(ctx)).rejects.toThrow();
    expect(route.stale?.(ctx)).toBe(true);
    part.comes = true;
    await route.load(ctx);
    expect(route.stale?.(ctx)).toBe(false);
  });
});

describe('the table and the TV’s rows are parts of their own too (UI-18)', () => {
  it.each([
    ['tv', FILM, 1, 0],
    ['tv', CHANNEL, 1, 1],
    ['desktop', FILM, 1, 0],
    ['touch', CHANNEL, 1, 0],
  ] as const)(
    '%s, %o: the table %i times, the rows %i times',
    async (uiMode, item, table, rows) => {
      const { route } = opened(item, uiMode);
      await route.load(ctx);
      await route.load(ctx);
      expect(part.table).toBe(table);
      expect(part.rows).toBe(rows);
    },
  );
});

describe('the gestures are a part of a touch device’s player alone (CHORE-SIZE-18)', () => {
  it.each([
    ['tv', 0],
    ['desktop', 0],
    ['touch', 1],
  ] as const)('%s: asked for %i times over two films', async (uiMode, times) => {
    const { route } = opened(FILM, uiMode);
    await route.load(ctx);
    await route.load(ctx);
    expect(part.touch).toBe(times);
    expect(part.asked).toBe(0);
  });

  it('the interface mode switched to touch between two films: asked for once (US-15 AC2)', async () => {
    let mode: UiMode = 'desktop';
    const { feature, route } = opened(FILM, () => mode);
    await route.load(ctx);
    expect(route.stale?.(ctx)).toBe(false);
    expect(part.touch).toBe(0);
    mode = 'touch';
    feature.play(navigation, contextOf(FILM));
    expect(route.stale?.(ctx)).toBe(true);
    await route.load(ctx);
    expect(part.touch).toBe(1);
    expect(route.stale?.(ctx)).toBe(false);
    // Back to the desktop, then touch again: it is kept.
    mode = 'desktop';
    expect(route.stale?.(ctx)).toBe(false);
    mode = 'touch';
    expect(route.stale?.(ctx)).toBe(false);
  });

  it('one that doesn’t come is the screen’s failure, and the next try asks for it again', async () => {
    part.touchComes = false;
    const { route } = opened(FILM, 'touch');
    await expect(route.load(ctx)).rejects.toThrow();
    expect(route.stale?.(ctx)).toBe(true);
    part.touchComes = true;
    await route.load(ctx);
    expect(route.stale?.(ctx)).toBe(false);
  });
});
