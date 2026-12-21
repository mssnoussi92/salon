// The player feature's entry (US-42): its route, where a reload of it opens (never a playback by
// itself, 03 §3.6), and the launcher's hand-over.
import { writable } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import type { Navigation } from '../../shell/types.ts';
import { playerFeature, reloadPathOf } from './index.ts';
import { CHANNEL, contextOf, FILM } from './test-support.tsx';

describe('the player feature', () => {
  it('a reload opens Live TV, the film’s page, or Home', () => {
    expect(reloadPathOf({ kind: 'live', id: '501' })).toBe('/live');
    expect(reloadPathOf({ kind: 'movie', id: 'a b' })).toBe('/movie/a%20b');
    expect(reloadPathOf({ kind: 'movie' })).toBe('/home');
    expect(reloadPathOf({ kind: 'episode', id: '9' })).toBe('/home');
  });

  it('play hands the item over and opens /play/:kind/:id', () => {
    const feature = playerFeature({ uiMode: 'tv' });
    expect(feature.routes?.map((route) => route.pattern)).toEqual(['/play/:kind/:id']);
    const navigate = vi.fn(() => true);
    const navigation = { navigate, path: writable('/home') } as unknown as Navigation;
    expect(feature.play(navigation, contextOf(FILM))).toBe(true);
    expect(
      feature.play(navigation, { ...contextOf(CHANNEL), item: { ...CHANNEL, id: '5/1' } }),
    ).toBe(true);
    expect(navigate.mock.calls).toEqual([['/play/movie/92002'], ['/play/live/5%2F1']]);
  });
});
