import { describe, expect, it, vi } from 'vitest';
import { browserAddressBar, buildPath, createRouteTable } from './router.ts';
import type { RouteDef } from './types.ts';

const route = (pattern: string, extra: Partial<RouteDef> = {}): RouteDef => ({
  pattern,
  load: () => Promise.reject(new Error('not loaded in router tests')),
  ...extra,
});

describe('createRouteTable', () => {
  const home = route('/home');
  const movies = route('/movies');
  const category = route('/movies/c/:catId');
  const play = route('/play/:kind/:id');
  const send = route('/send');
  const table = createRouteTable([home, movies, category, play, send]);

  it('matches literal routes from a hash or a path, and nothing for an unknown or empty one', () => {
    expect(table.match('#/home')).toEqual({ route: home, path: '/home', params: {} });
    expect(table.match('/movies')?.route).toBe(movies);
    expect(table.match('#/nope')).toBeNull();
    expect(table.match('')).toBeNull();
    expect(table.match('#')).toBeNull();
    expect(table.match('#/movies/c')).toBeNull();
  });

  it('captures and decodes parameters; the path stays as the address bar shows it', () => {
    expect(table.match('#/play/movie/42')).toEqual({
      route: play,
      path: '/play/movie/42',
      params: { kind: 'movie', id: '42' },
    });
    const spaced = table.match('#/movies/c/a%20b%2Fc');
    expect(spaced?.params).toEqual({ catId: 'a b/c' });
    expect(spaced?.path).toBe('/movies/c/a%20b%2Fc');
  });

  it('ignores empty segments, so a trailing slash still matches', () => {
    expect(table.match('#/movies/c/7/')?.path).toBe('/movies/c/7');
    expect(table.match('//movies')?.route).toBe(movies);
  });

  it('adds the query to the parameters; a path parameter wins over the same name', () => {
    expect(table.match('#/send?code=123456')).toEqual({
      route: send,
      path: '/send?code=123456',
      params: { code: '123456' },
    });
    expect(table.match('#/movies/c/7?catId=9&sort=az')?.params).toEqual({
      catId: '7',
      sort: 'az',
    });
  });

  it('a malformed escape matches no route instead of throwing', () => {
    expect(table.match('#/movies/c/%E0%A4%A')).toBeNull();
  });

  it('refuses a route defined twice (also with other parameter names) and a bad parameter', () => {
    expect(() => createRouteTable([route('/movie/:id'), route('/movie/:other')])).toThrow(
      /defined twice/,
    );
    expect(() => createRouteTable([route('/movie/:1d')])).toThrow(/bad parameter/);
  });
});

describe('buildPath', () => {
  it('fills and encodes the parameters', () => {
    expect(buildPath('/movies/c/:catId', { catId: 'a b/c' })).toBe('/movies/c/a%20b%2Fc');
    expect(buildPath('/home', {})).toBe('/home');
  });

  it('refuses a missing parameter', () => {
    expect(() => buildPath('/movie/:id', {})).toThrow(/no value for :id/);
  });
});

describe('browserAddressBar', () => {
  it('reads the hash and writes with replaceState only, keeping the entry state', () => {
    const location = { hash: '#/home' };
    const replaceState = vi.fn((_state: unknown, _unused: string, url: string) => {
      location.hash = url;
    });
    const history = { state: { trap: true }, replaceState };
    const bar = browserAddressBar({ location, history });
    expect(bar.read()).toBe('#/home');
    bar.write('#/home');
    expect(replaceState).not.toHaveBeenCalled();
    bar.write('#/movies');
    expect(replaceState).toHaveBeenCalledWith({ trap: true }, '', '#/movies');
  });
});
