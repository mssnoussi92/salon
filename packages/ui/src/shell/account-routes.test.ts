// Routes that name a saved account (US-69 AC3; ADR-0020 §12.2): what writes `?acc=`, and where a
// route opens when its account is gone or the view can't show it. Placeholders only.
import { accountIdFromBytes, type AccountId } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import { accountPath, accountRedirect, acrossAccounts } from './account-routes.ts';
import type { AccountPages, AppContext, RouteDef, ScreenModule } from './types.ts';

const idOf = (n: number): AccountId => accountIdFromBytes(new Array<number>(16).fill(n));
const A = idOf(1);
const B = idOf(2);

function pages(together: boolean): AccountPages {
  const saved = [A, B].map((id, i) => ({
    id,
    nickname: `Example ${String(i + 1)}`,
    status: { state: 'active', checkedAt: 0 } as const,
    isActive: i === 0,
  }));
  return { list: writable(saved), together: writable(together) } as unknown as AccountPages;
}

const load = (): Promise<ScreenModule> => Promise.reject(new Error('not opened'));
const film: RouteDef = { pattern: '/movie/:id', load };
const category: RouteDef = { pattern: '/live/c/:catId', section: 'live', load };

describe('accountPath', () => {
  it('names the account, its ID only, when it isn’t the one in use', () => {
    expect(accountPath('/movie/1', B, A)).toBe(`/movie/1?acc=${B}`);
    expect(accountPath('/movie/1', A, A)).toBe('/movie/1');
    expect(accountPath('/movie/1', undefined, A)).toBe('/movie/1');
    // No account in use known (a test's shell): as before.
    expect(accountPath('/movie/1', B, undefined)).toBe('/movie/1');
  });
});

describe('accountRedirect', () => {
  it('no acc, or no saved accounts at all: as the route says', () => {
    expect(accountRedirect(pages(true), { route: film, params: { id: '1' } })).toBeNull();
    expect(accountRedirect(undefined, { route: film, params: { id: '1', acc: B } })).toBeNull();
  });

  it('an account no longer saved, or an ID that is none: Home', () => {
    for (const acc of [idOf(9), 'nonsense', '']) {
      expect(accountRedirect(pages(true), { route: film, params: { id: '1', acc } })).toBe('/home');
    }
  });

  it('a film of another account: its page, whatever the view; its category: only under All accounts', () => {
    for (const together of [true, false]) {
      expect(
        accountRedirect(pages(together), { route: film, params: { id: '1', acc: B } }),
      ).toBeNull();
    }
    const other = { route: category, params: { catId: '3', acc: B } };
    expect(accountRedirect(pages(true), other)).toBeNull();
    expect(accountRedirect(pages(false), other)).toBe('/live');
    const own = { route: category, params: { catId: '3', acc: A } };
    expect(accountRedirect(pages(false), own)).toBeNull();
  });
});

describe('acrossAccounts (US-69b)', () => {
  const screen = {} as ScreenModule;
  const chunk = (): Promise<ScreenModule> => Promise.resolve(screen);

  it('the screen waits for what the accounts have together, and loads again while that is missing', async () => {
    let arrive: () => void = () => undefined;
    const across = {
      load: () =>
        new Promise<null>((resolve) => {
          arrive = () => resolve(null);
        }),
      missing: vi.fn(() => true),
    };
    const ctx = { services: { across } } as unknown as AppContext;
    const route = acrossAccounts(chunk);
    const opened = vi.fn();
    const loading = route.load(ctx).then(opened);
    await Promise.resolve();
    expect(opened).not.toHaveBeenCalled();
    arrive();
    await loading;
    expect(opened).toHaveBeenCalledExactlyOnceWith(screen);
    expect(route.stale(ctx)).toBe(true);
    across.missing.mockReturnValue(false);
    expect(route.stale(ctx)).toBe(false);
  });

  it('a browser that keeps no account: its chunk alone', async () => {
    const ctx = { services: {} } as unknown as AppContext;
    const route = acrossAccounts(chunk);
    expect(await route.load(ctx)).toBe(screen);
    expect(route.stale(ctx)).toBe(false);
  });
});
