// About's licence list (US-54): read from the build's own assets, under Vite's `base` ('/' in a
// test, `/r/<buildId>/` in a build). happy-dom; a made-up package.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchLicences } from './licences.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the licence list', () => {
  it('is read from the build’s own assets', async () => {
    const body = { packages: [{ name: 'alpha-lib', version: '1.2.3', license: 'MIT' }] };
    const fetch = vi.fn(() => Promise.resolve(new Response(JSON.stringify(body))));
    vi.stubGlobal('fetch', fetch);
    await expect(fetchLicences()).resolves.toEqual(body);
    expect(fetch).toHaveBeenCalledWith('/assets/licences.json');
  });

  it('an error answer rejects', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('', { status: 404 })));
    await expect(fetchLicences()).rejects.toThrow('HTTP 404');
  });
});
