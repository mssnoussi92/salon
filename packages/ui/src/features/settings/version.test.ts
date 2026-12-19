// `/version.json` as About reads it (UI-08; FND-07): field by field, never "undefined" on screen.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchVersionJson, parseVersionInfo } from './version.ts';

const BODY = {
  version: '0.1.0',
  buildId: '20261211-1405-abc1234',
  builtAt: '2026-12-11T14:05:00.000Z',
  mode: 'production',
};

describe('parseVersionInfo', () => {
  it('reads what the build writes', () => {
    expect(parseVersionInfo(BODY)).toEqual({
      version: '0.1.0',
      buildId: '20261211-1405-abc1234',
      builtAt: Date.UTC(2026, 11, 11, 14, 5),
      test: false,
    });
    expect(parseVersionInfo({ ...BODY, mode: 'test' })?.test).toBe(true);
  });

  it.each([
    ['not an object', 'version'],
    ['null', null],
    ['no version', { ...BODY, version: undefined }],
    ['an empty version', { ...BODY, version: ' ' }],
    ['a build ID of another shape', { ...BODY, buildId: 'latest' }],
    ['a build time that is no date', { ...BODY, builtAt: 'yesterday' }],
    ['an unknown mode', { ...BODY, mode: 'debug' }],
  ])('refuses %s', (_name, body) => {
    expect(parseVersionInfo(body)).toBeNull();
  });
});

describe('fetchVersionJson', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks the page’s own server, past the cache', async () => {
    const fetch = vi.fn(() => Promise.resolve(new Response(JSON.stringify(BODY))));
    vi.stubGlobal('fetch', fetch);
    await expect(fetchVersionJson()).resolves.toEqual(BODY);
    expect(fetch).toHaveBeenCalledWith('/version.json', { cache: 'no-store' });
  });

  it('rejects an error answer', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('', { status: 404 })));
    await expect(fetchVersionJson()).rejects.toThrow('HTTP 404');
  });
});
