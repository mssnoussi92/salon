// The channel list, a part of its own (CHORE-SIZE-18): the player's route waits for it with a
// channel, never asks for it with a film, and says it didn't load when it doesn't come, so the
// shell offers Try again.
import { writable } from '@salon/core/ports';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppContext, Navigation } from '../../shell/types.ts';
import { playerFeature } from './index.ts';
import { CHANNEL, contextOf, FILM } from './test-support.tsx';

/** The part's import: how often it was asked for, and whether it comes. */
const part = vi.hoisted(() => ({ asked: 0, comes: true }));
beforeEach(() => {
  vi.resetModules();
  Object.assign(part, { asked: 0, comes: true });
  vi.doMock('./guide-part.ts', () => {
    part.asked += 1;
    if (!part.comes) throw new Error('not loaded');
    return { createChannelGuide: vi.fn(), groupedGuide: vi.fn(), Guide: vi.fn() };
  });
});

const ctx = { services: {} } as unknown as AppContext;
const navigation = {
  navigate: () => true,
  path: writable('/home'),
} as unknown as Navigation;

function opened(item: typeof FILM) {
  const feature = playerFeature({ uiMode: 'tv' });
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
