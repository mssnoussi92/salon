// The player feature's entry (US-42): its route, where a reload of it opens (never a playback by
// itself, 03 §3.6), and the launcher's hand-over.
import { accountIdFromBytes, libraryKeyOf, sourceKeyOf } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import type { AppContext, Navigation, PageAccount } from '../../shell/types.ts';
import { playerFeature, reloadPathOf } from './index.ts';
import { CHANNEL, contextOf, FILM } from './test-support.tsx';
import type { PlayerSources } from './types.ts';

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

  it('names another saved account’s item in the route, never the account in use (US-69; ADR-0020 §12.2)', () => {
    const film = contextOf(FILM);
    const active = writable<PageAccount | null>({
      id: film.accountId,
      libraryKey: libraryKeyOf(
        sourceKeyOf('xtream', { scheme: 'http', host: 'provider.example', port: 8080 }),
      ),
    });
    const feature = playerFeature({ uiMode: 'tv', session: { active } });
    const navigate = vi.fn(() => true);
    const navigation = { navigate, path: writable('/home') } as unknown as Navigation;
    feature.play(navigation, film);
    const other = accountIdFromBytes(new Array<number>(16).fill(9));
    feature.play(navigation, { ...film, accountId: other });
    expect(navigate.mock.calls).toEqual([
      ['/play/movie/92002'],
      [`/play/movie/92002?acc=${other}`],
    ]);
    // A reload opens that account's film page.
    expect(reloadPathOf({ kind: 'movie', id: '92002', acc: other })).toBe(
      `/movie/92002?acc=${other}`,
    );
  });

  it('a player loaded without other sources loads again once a second account is saved', async () => {
    let saved = 1;
    const sources = vi.fn(() => Promise.resolve(saved < 2 ? null : ({} as PlayerSources)));
    const feature = playerFeature({ uiMode: 'tv', sources, several: () => saved >= 2 });
    const [route] = feature.routes ?? [];
    const ctx = { services: {} } as unknown as AppContext;
    expect(route?.stale?.(ctx)).toBe(false);
    await route?.load(ctx);
    expect(route?.stale?.(ctx)).toBe(false);
    saved = 2;
    expect(route?.stale?.(ctx)).toBe(true);
    await route?.load(ctx);
    expect(route?.stale?.(ctx)).toBe(false);
  });

  it('the route waits for what the accounts have together, and loads again without it (US-69b)', async () => {
    const across = { load: vi.fn(() => Promise.resolve(null)), missing: vi.fn(() => true) };
    const ctx = { services: { across } } as unknown as AppContext;
    const [route] = playerFeature({ uiMode: 'tv' }).routes ?? [];
    await route?.load(ctx);
    expect(across.load).toHaveBeenCalledOnce();
    expect(route?.stale?.(ctx)).toBe(true);
    across.missing.mockReturnValue(false);
    expect(route?.stale?.(ctx)).toBe(false);
  });
});
